// Public-only AI ranking. No user prompt, private records, identity, tools,
// remote URLs, scheduler or credentials accepted from the browser.
// Separate source-rights and genuinely free-only account verification are
// required before host composition. No inference when either is absent.
import type {AuthDatabase} from '../../auth/auth-storage';
import type {PublicHeadline} from './upstream/public-feeds';

import {MODELS,technicalTopics,providerEndpoint,invokePublicProvider,validatePublicOrder,type Model,type ProviderKeys,type ProviderResult} from './public-ai-providers';
export {validatePublicOrder} from './public-ai-providers';
type Lane=Readonly<{id:Model;requests24h:number;tokens24h:number;requestsMinute:number;tokensMinute:number;verifiedUntilMs:number;freeOnly:true}>;
export type PublicAIConfig=Readonly<{mode:'public-ai-rank-v1';validUntilMs:number;rightsUntilMs:number;source:'arxiv-ai';rights:'arxiv-cc0-descriptive-metadata-ranking';newsRevision:number;lanes:readonly Lane[]}>;
type Attempt=Readonly<{digest:string;ordinal:number;model_id:Model;started_ms:number;reserved_tokens:number;state:'claimed'|'rejected'|'unknown'|'complete';output_json:string|null;actual_tokens:number|null}>;
type Guard=Readonly<{sql:string;args:readonly (string|number|null)[]}>;
type Ledger={
 read(digest:string):Promise<Attempt[]>;
 claim(digest:string,ordinal:number,lane:Lane,reserve:number,now:number):Promise<boolean>;
 finish(digest:string,ordinal:number,lane:Lane,result:ProviderResult,now:number):Promise<boolean>;
 usage(now:number):Promise<unknown>;
};
export type PublicAIOptions=Readonly<{config:PublicAIConfig;keys:ProviderKeys;db:AuthDatabase;guard:Guard;fresh:()=>Promise<void>;clock:()=>number;signal:AbortSignal;fetcher:typeof fetch}>;
const DAY=86400000,RETAIN=2*DAY,COOLDOWN=21600000,RESERVE=4096;
const enc=new TextEncoder();
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,ks:readonly string[]):x is Record<string,unknown>=>obj(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const integer=(x:unknown,min=0,max=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
// Strict config parser: no URL, custom model, prompt, billing mode or fallback
// credentials from a request. Policy expires quickly and model ceilings are
// intentionally below normal free limits; operator may lower, never raise them.
export function parsePublicAIConfig(raw:unknown,now:number):PublicAIConfig|null{
 try{
  if(typeof raw!=='string'||raw.length>4096||!integer(now))return null;
  const p:unknown=JSON.parse(raw);
  if(!exact(p,['mode','validUntilMs','rightsUntilMs','source','rights','newsRevision','lanes'])||p.mode!=='public-ai-rank-v1'||p.source!=='arxiv-ai'||p.rights!=='arxiv-cc0-descriptive-metadata-ranking'||!integer(p.newsRevision,1)||!integer(p.validUntilMs,now+1,now+DAY)||!integer(p.rightsUntilMs,now+1,now+7*DAY)||!Array.isArray(p.lanes)||p.lanes.length<1||p.lanes.length>3)return null;
  const ids=new Set<string>(),lanes:Lane[]=[];
  for(const x of p.lanes){
   if(!exact(x,['id','requests24h','tokens24h','requestsMinute','tokensMinute','verifiedUntilMs','freeOnly'])||typeof x.id!=='string'||!Object.hasOwn(MODELS,x.id)||ids.has(x.id)||x.freeOnly!==true||!integer(x.requests24h,1,4)||!integer(x.tokens24h,RESERVE,16384)||!integer(x.requestsMinute,1,1)||!integer(x.tokensMinute,RESERVE,8192)||!integer(x.verifiedUntilMs,now+1,now+DAY))return null;
   ids.add(x.id);lanes.push({id:x.id as Model,requests24h:x.requests24h,tokens24h:x.tokens24h,requestsMinute:x.requestsMinute,tokensMinute:x.tokensMinute,verifiedUntilMs:x.verifiedUntilMs,freeOnly:true});
  }
  return {mode:'public-ai-rank-v1',source:'arxiv-ai',rights:p.rights,newsRevision:p.newsRevision,validUntilMs:p.validUntilMs,rightsUntilMs:p.rightsUntilMs,lanes};
 }catch{return null;}
}
// Only call from the existing verified public cache after canonical source
// revalidation. This extra exact allowlist excludes every other source,
// private data, free text instructions, author names, abstracts and URLs.
// Raw titles never leave the host: only enumerated topic labels and indices.
function publicInput(rows:readonly PublicHeadline[],now:number){
 const seen=new Set<string>(),selected:PublicHeadline[]=[];
 for(const x of rows){
  if(x.source!=='arxiv-ai')continue;
  if(x.kind!=='research_preprint'||x.publisher!=='arXiv'||!/^https:\/\/arxiv\.org\/abs\/\d{4}\.\d{4,5}$/.test(x.url)||typeof x.title!=='string'||x.title.length<1||x.title.length>240||x.title.trim()!==x.title||/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(x.title)||!integer(Date.parse(x.observedAt),Math.max(0,now-DAY),now)||seen.has(x.url))return null;
  seen.add(x.url);selected.push(x);
 }
 if(selected.length<2||selected.length>4)return null;
 selected.sort((a,b)=>a.url<b.url?-1:a.url>b.url?1:0);
 const topics=selected.map((x,i)=>({i,topics:technicalTopics(x.title)}));
 if(enc.encode(JSON.stringify(topics)).length>2048)return null;
 return {selected,topics};
}
const DB_NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
// One INSERT...SELECT RETURNING atomically reserves the full upper-bound
// budget. Durable attempt is the dedup fence; ambiguous ACK never sends.
// Rejection allows only ordinal 2, a different model, and explicit prior 429.
// No separate job engine, no per-user identifier or provider response stored.
export const AI_CLAIM_SQL=(g:string)=>`INSERT INTO pcc_public_ai_attempt(digest,ordinal,model_id,started_ms,reserved_tokens,state,output_json,actual_tokens)
 SELECT ?,?,?,${DB_NOW},?,'claimed',NULL,NULL WHERE ${g}
 AND ${DB_NOW} BETWEEN ? AND ?
 AND (SELECT COUNT(*) FROM pcc_public_ai_attempt)<128
 AND (SELECT COUNT(*) FROM pcc_public_ai_attempt WHERE started_ms>?)<8
 AND (SELECT COALESCE(SUM(reserved_tokens),0) FROM pcc_public_ai_attempt WHERE started_ms>?) + ?<=32768
 AND (SELECT COUNT(*) FROM pcc_public_ai_attempt WHERE model_id=? AND started_ms>?)<?
 AND (SELECT COALESCE(SUM(reserved_tokens),0) FROM pcc_public_ai_attempt WHERE model_id=? AND started_ms>?) + ?<=?
 AND (SELECT COUNT(*) FROM pcc_public_ai_attempt WHERE model_id=? AND started_ms>?)<?
 AND (SELECT COALESCE(SUM(reserved_tokens),0) FROM pcc_public_ai_attempt WHERE model_id=? AND started_ms>?) + ?<=?
 AND NOT EXISTS(SELECT 1 FROM pcc_public_ai_attempt WHERE model_id=? AND started_ms>? AND state IN('claimed','unknown','rejected'))
 AND ((?=1 AND NOT EXISTS(SELECT 1 FROM pcc_public_ai_attempt WHERE digest=?))
 OR (?=2 AND EXISTS(SELECT 1 FROM pcc_public_ai_attempt WHERE digest=? AND ordinal=1 AND state='rejected' AND model_id<>? AND started_ms>?)
 AND NOT EXISTS(SELECT 1 FROM pcc_public_ai_attempt WHERE digest=? AND ordinal=2)))
 RETURNING ordinal`;
function createLedger(o:PublicAIOptions):Ledger{
 const g=o.guard;
 async function rows(sql:string,args:(string|number|null)[]){
  await o.fresh();if(o.signal.aborted)throw Error('unavailable');
  const result=await o.db.batch([o.db.prepare(sql).bind(...args)]);
  await o.fresh();if(result.length!==1||result[0]?.success!==true||!Array.isArray(result[0].results))throw Error('unavailable');
  return result[0].results;
 }
 return {
  async read(digest){
   const r=await rows('SELECT digest,ordinal,model_id,started_ms,reserved_tokens,state,output_json,actual_tokens FROM pcc_public_ai_attempt WHERE digest=? AND '+g.sql+' ORDER BY ordinal',[digest,...g.args]);
   if(r.length>2)throw Error('unavailable');return r as Attempt[];
  },
  async claim(digest,ordinal,lane,reserve,now){
   // Bounded opportunistic expiry only; no scheduled task. Never remove a
   // reservation during the public cache lifetime or rolling quota window.
   await rows('DELETE FROM pcc_public_ai_attempt WHERE started_ms<? AND '+g.sql+' RETURNING ordinal',[now-RETAIN,...g.args]);
   const r=await rows(AI_CLAIM_SQL(g.sql),[digest,ordinal,lane.id,reserve,...g.args,now-2000,now+2000,now-DAY,now-DAY,reserve,lane.id,now-DAY,lane.requests24h,lane.id,now-DAY,reserve,lane.tokens24h,lane.id,now-60000,lane.requestsMinute,lane.id,now-60000,reserve,lane.tokensMinute,lane.id,now-COOLDOWN,ordinal,digest,ordinal,digest,lane.id,now-15000,digest]);
   return r.length===1&&obj(r[0])&&r[0].ordinal===ordinal;
  },
  async finish(digest,ordinal,lane,result,now){
   const r=await rows('UPDATE pcc_public_ai_attempt SET state=?,output_json=?,actual_tokens=? WHERE digest=? AND ordinal=? AND model_id=? AND state=\'claimed\' AND started_ms>? AND '+g.sql+' RETURNING ordinal',[result.state,result.state==='complete'?JSON.stringify({order:result.order}):null,result.state==='complete'?result.tokens:null,digest,ordinal,lane.id,now-15000,...g.args]);
   return r.length===1&&obj(r[0])&&r[0].ordinal===ordinal;
  },
  async usage(now){return rows('SELECT model_id,COUNT(*) requests,SUM(reserved_tokens) reserved_tokens,SUM(COALESCE(actual_tokens,0)) confirmed_tokens,SUM(CASE WHEN state=\'claimed\' OR state=\'unknown\' THEN 1 ELSE 0 END) uncertain,MAX(CASE WHEN state IN(\'claimed\',\'unknown\',\'rejected\') THEN started_ms ELSE NULL END) last_failure FROM pcc_public_ai_attempt WHERE started_ms>? AND '+g.sql+' GROUP BY model_id',[now-DAY,...g.args]);}
 };
}
// The default response is the exact original deterministic view. Only a
// validated permutation changes the positions of existing public arXiv rows.
export async function rankPublicResearch(rows:readonly PublicHeadline[],o:PublicAIOptions):Promise<readonly PublicHeadline[]>{
 try{
  const start=o.clock(),p=o.config,input=publicInput(rows,start);
  if(!input||p.source!=='arxiv-ai'||p.rights!=='arxiv-cc0-descriptive-metadata-ranking'||start>=p.validUntilMs||start>=p.rightsUntilMs||o.signal.aborted)return rows;
  const deadline=Math.min(start+4500,p.validUntilMs,p.rightsUntilMs),ledger=createLedger(o);
  const digest=await sha(JSON.stringify(['public-research-topics-v1',input.selected.map(x=>[x.url,x.title,x.date])]));
  const reorder=(order:readonly number[])=>{let index=0;return rows.map(x=>x.source==='arxiv-ai'?input.selected[order[index++]!]!:x);};
  const old=await ledger.read(digest);
  if(old.length){const hit=old.find(x=>x.state==='complete'&&x.started_ms>start-DAY&&x.started_ms<=start&&typeof x.output_json==='string');if(!hit)return rows;const order=validatePublicOrder(JSON.parse(hit.output_json!),input.selected.length);return order?reorder(order):rows;}
  let ordinal=1;
  for(const lane of p.lanes){
   const now=o.clock(),endpoint=providerEndpoint(lane.id,o.keys);
   if(!endpoint||lane.freeOnly!==true||now<start||now>=Math.min(deadline,lane.verifiedUntilMs)||o.signal.aborted)continue;
   // No provider dispatch without positive durable quota/dedup reservation.
   if(!await ledger.claim(digest,ordinal,lane,RESERVE,now))continue;
   await o.fresh();const at=o.clock();if(at<now||at>=Math.min(deadline,lane.verifiedUntilMs)||o.signal.aborted)return rows;
   const result=await invokePublicProvider(lane.id,input.topics,o.keys,AbortSignal.any([o.signal,AbortSignal.timeout(Math.min(2500,deadline-at,lane.verifiedUntilMs-at))]),o.fetcher);
   if(!await ledger.finish(digest,ordinal,lane,result,o.clock()))return rows;
   if(result.state==='complete')return reorder(result.order);
   // Only confirmed HTTP429 rejection permits one alternative attempt. An
   // ambiguous timeout/5xx/invalid result may have consumed inference: stop.
   if(result.state!=='rejected'||ordinal===2)return rows;
   ordinal=2;
  }
  return rows;
 }catch{return rows;}
}
export type PublicAIUsage=Readonly<{model:string;requests:number;reservedTokens:number;confirmedTokens:number;uncertain:number;circuitUntil:string|null}>;
export async function readPublicAIUsage(o:PublicAIOptions):Promise<readonly PublicAIUsage[]|null>{
 try{
  await o.fresh();const now=o.clock(),raw=await createLedger(o).usage(now);if(!Array.isArray(raw)||raw.length>3)return null;
  const result:PublicAIUsage[]=[];
  for(const x of raw){
   if(!exact(x,['model_id','requests','reserved_tokens','confirmed_tokens','uncertain','last_failure'])||typeof x.model_id!=='string'||!Object.hasOwn(MODELS,x.model_id)||!integer(x.requests,1,8)||!integer(x.reserved_tokens,RESERVE,32768)||x.reserved_tokens!==x.requests*RESERVE||!integer(x.confirmed_tokens,0,x.reserved_tokens)||!integer(x.uncertain,0,x.requests)||!(x.last_failure===null||integer(x.last_failure,now-DAY,now)))return null;
   result.push({model:x.model_id,requests:x.requests,reservedTokens:x.reserved_tokens,confirmedTokens:x.confirmed_tokens,uncertain:x.uncertain,circuitUntil:typeof x.last_failure==='number'&&x.last_failure+COOLDOWN>now?new Date(x.last_failure+COOLDOWN).toISOString():null});
  }
  return result;
 }catch{return null;}
}
