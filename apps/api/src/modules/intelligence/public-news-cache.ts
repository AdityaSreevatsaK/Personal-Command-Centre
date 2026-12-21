// Explicit opt-in reconstructible PUBLIC metadata only, not a private recovery witness.
// No browser-supplied provider, query, identity, policy or credentials.
import type {PilotConfig} from '../../auth/pilot-readiness';
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import type {AuthDatabase} from '../../auth/auth-storage';
import {canonicalIssuedAt,canonicalProductivityGuard} from '../../core/productivity-canonical-guard';
import {fetchFeed,importRecordedPublic,projectPublic,projectPublicReader,readerHeadlineLink,type SourcePolicy,type SourceBatch} from './upstream/public-feeds';
import type {V2View} from './upstream/v2-projection';
import {rankPublicResearch,readPublicAIUsage,type PublicAIConfig,type PublicAIUsage} from './public-ai-orchestration';
import {type ProviderKeys,technicalTopics} from './public-ai-providers';
import {reviewedKarnatakaCalendar,CALENDAR_CHECKED_AT} from './reviewed-karnataka-calendar';
export const PUBLIC_READER_SOURCES=['un-geneva','arxiv-ai','ht-india','ht-world','ht-technology'] as const;
const SOURCES=PUBLIC_READER_SOURCES;
type Source=typeof SOURCES[number];
const INTERVAL=21600000,MAX_AGE=86400000,DB_NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const enc=new TextEncoder();
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,ks:readonly string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export type PublicNewsPolicy=Readonly<{mode:'public-metadata-cache-v1';origin:string;ownerId:string;recipient:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;revision:number;validUntil:string}>;
const keys=['mode','origin','ownerId','recipient','authorityEpoch','recoveryEpoch','configRevision','revision','validUntil'] as const;
export function readPublicNewsPolicy(raw:unknown,c:PilotConfig,now:number):PublicNewsPolicy|null{
 try{
  if(c.mode!=='owner-read-only'||typeof raw!=='string'||raw.length>2048||!ms(now))return null;
  const p:unknown=JSON.parse(raw);
  if(!exact(p,keys)||p.mode!=='public-metadata-cache-v1'||p.origin!==c.origin||p.ownerId!==c.ownerId||p.recipient!==c.recipient||p.authorityEpoch!==c.authorityEpoch||p.recoveryEpoch!==c.recoveryEpoch||p.configRevision!==c.configRevision||!ms(p.revision)||p.revision<1||!instant(p.validUntil)||Date.parse(p.validUntil)<=now||Date.parse(p.validUntil)-now>90*MAX_AGE)return null;
  return Object.freeze({mode:'public-metadata-cache-v1',origin:c.origin,ownerId:c.ownerId,recipient:c.recipient,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,revision:p.revision,validUntil:p.validUntil});
 }catch{return null;}
}
const policy=(p:PublicNewsPolicy,source:Source):SourcePolicy=>({source,revision:p.revision,validUntil:p.validUntil,display:true,store:true,firstPartyMetadataOnly:true,allowFetch:true,allowAI:false});
// UN Geneva permits RSS display on personal pages; arXiv descriptive metadata
// is CC0. No general PIB/NIST third-party rights are inferred from a hostname.
export function publicReaderLink(s:Source,url:string):boolean{
 if(s==='ht-india'||s==='ht-world'||s==='ht-technology')return readerHeadlineLink(s,url)?.url===url;
 if(s==='arxiv-ai')return /^https:\/\/arxiv\.org\/abs\/\d{4}\.\d{4,5}$/.test(url);
 return /^https:\/\/www\.ungeneva\.org\/en\/news-media\/press-release\/\d{4}\/\d{2}\/[a-z0-9-]{1,180}$/.test(url);
}
function cached(s:Source,row:unknown,p:SourcePolicy,now:number):{batch:SourceBatch;stale:boolean}|null{
 try{
  if(!exact(row,['attempted_ms','snapshot_json'])||!ms(row.attempted_ms)||row.attempted_ms>now||typeof row.snapshot_json!=='string'||enc.encode(row.snapshot_json).length>8192)return null;
  const raw:unknown=JSON.parse(row.snapshot_json);
  if(!exact(raw,['policy','observedAt','items'])||JSON.stringify(raw.policy)!==JSON.stringify(p)||!instant(raw.observedAt)||Date.parse(raw.observedAt)>now||now-Date.parse(raw.observedAt)>=MAX_AGE||!Array.isArray(raw.items)||raw.items.length<1||raw.items.length>4)return null;
  const metadata=raw.items.map((x:unknown)=>{if(!object(x)||typeof x.url!=='string'||!publicReaderLink(s,x.url))throw Error('metadata');return {title:x.title,url:x.url,date:x.date};});
  const normalized=importRecordedPublic(s,metadata,p,raw.observedAt,new Date(now).toISOString());
  if(!normalized||JSON.stringify(normalized)!==row.snapshot_json)return null;
  return {batch:normalized,stale:row.attempted_ms>Date.parse(raw.observedAt)||now-Date.parse(raw.observedAt)>=INTERVAL};
 }catch{return null;}
}
export type PublicNewsCachePort=Readonly<{db:AuthDatabase;policy:PublicNewsPolicy;fetcher:typeof fetch;ai?:Readonly<{config:PublicAIConfig;keys:ProviderKeys}>}>;
const unavailable=()=>({freshness:{status:'unavailable' as const,observedAt:null},coverage:'unknown' as const,data:null});
const identity=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
const failure=(id:string)=>Response.json({ok:false,error:{code:'UNAVAILABLE',correlationId:id}},{status:503});
export function createPublicNewsCacheRead(port:PublicNewsCachePort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number):ModuleHandler{
 const p=structuredClone(port.policy);
 return async(r,b,id)=>{
  try{
   const u=new URL(r.url);
   if(r.method!=='GET'||u.origin!==p.origin||u.pathname!=='/api/v1/intelligence/v2'||u.search)return Response.json({ok:false,error:{code:'NOT_FOUND',correlationId:id}},{status:404});
   if(b.principal.ownerId!==p.ownerId||b.principal.revoked!==false||b.recipientScope!==p.recipient||b.authorityEpoch!==p.authorityEpoch||b.recoveryEpoch!==p.recoveryEpoch||b.configRevision!==p.configRevision)return failure(id);
   const deadline=Math.min(b.scopeExpiresAtMs,b.principal.expiresAtMs,Date.parse(p.validUntil));let last=b.requestNowMs;
   const now=()=>{const n=clock();if(r.signal.aborted||!ms(n)||n<last||n>=deadline)throw Error('UNAVAILABLE');last=n;return n;};
   const fresh=async()=>{now();const next=await resolve(r),n=now();if(!next||identity(next)!==identity(b)||next.requestNowMs<b.requestNowMs||next.requestNowMs>n)throw Error('UNAVAILABLE');};
   await fresh();const issued=await canonicalIssuedAt(port.db,b,deadline,now);if(issued===null)return failure(id);
   const gate=canonicalProductivityGuard(b,deadline,issued);
   async function rows(sql:string,args:(string|number|null)[]){
    const out=await port.db.batch([port.db.prepare(sql).bind(...args)]);now();
    if(out.length!==1||out[0]?.success!==true||!Array.isArray(out[0].results)||out[0].results.length>1)throw Error('UNAVAILABLE');
    return out[0].results;
   }
   // No external request without positive durable CAS acknowledgement. Source
   // rows contain no owner/session/IP/credentials, just public metadata and quota.
   async function refresh(s:Source){
    await fresh();
    const claim=await rows("INSERT INTO pcc_public_news_cache(source,attempted_ms,next_ms,snapshot_json) SELECT ?,"+DB_NOW+","+DB_NOW+"+"+INTERVAL+",NULL WHERE "+gate.sql+" ON CONFLICT(source) DO UPDATE SET attempted_ms=excluded.attempted_ms,next_ms=excluded.next_ms WHERE pcc_public_news_cache.next_ms<="+DB_NOW+" RETURNING attempted_ms",[s,...gate.args]);
    if(claim.length===0)return;
    const c=claim[0];if(!exact(c,['attempted_ms'])||!ms(c.attempted_ms)||c.attempted_ms>now())throw Error('UNAVAILABLE');
    await fresh();
    const started=now(),signal=AbortSignal.any([r.signal,AbortSignal.timeout(Math.min(5000,deadline-started))]);
    const batch=await fetchFeed(s,policy(p,s),new Date(started).toISOString(),signal,port.fetcher,url=>publicReaderLink(s,url));
    if(signal.aborted||!batch)return;
    const bytes=JSON.stringify(batch);
    if(enc.encode(bytes).length>8192||!cached(s,{attempted_ms:c.attempted_ms,snapshot_json:bytes},policy(p,s),now()))return;
    await fresh();
    // Prior cache remains on failure; an expired or superseded claim cannot
    // publish. A lost write ACK is never a reason to retry the provider.
    await rows("UPDATE pcc_public_news_cache SET snapshot_json=? WHERE source=? AND attempted_ms=? AND next_ms>"+DB_NOW+" AND "+gate.sql+" RETURNING attempted_ms",[bytes,s,c.attempted_ms,...gate.args]);
   }
   // Five fixed feeds, one arXiv query and one durable 6h reservation per
   // source across sessions/isolates: at most 20 requests/day in normal
   // operation. No automatic retry, forced refresh or user-provided URL.
   const outcomes=await Promise.allSettled(SOURCES.map(refresh));await fresh();
   const batches:SourceBatch[]=[];let stale=outcomes.some(x=>x.status==='rejected');
   const sources:{source:Source;status:'fresh'|'stale'|'unavailable';observedAt:string|null;nextAttemptAt:string|null}[]=[];
   for(const s of SOURCES){
    const result=await rows("SELECT attempted_ms,next_ms,snapshot_json FROM pcc_public_news_cache WHERE source=? AND (snapshot_json IS NULL OR length(CAST(snapshot_json AS BLOB))<=8192) AND "+gate.sql,[s,...gate.args]);
    const row=result[0],t=now();
    const valid=exact(row,['attempted_ms','next_ms','snapshot_json'])&&ms(row.attempted_ms)&&ms(row.next_ms)&&row.next_ms===row.attempted_ms+INTERVAL&&row.attempted_ms<=t;
    const accepted=valid?cached(s,{attempted_ms:row.attempted_ms,snapshot_json:row.snapshot_json},policy(p,s),t):null;
    const projected=accepted?projectPublic([accepted.batch],[policy(p,s)],new Date(t).toISOString(),accepted.stale):null;
    sources.push({source:s,status:projected?.freshness??'unavailable',observedAt:projected?.observedAt??null,nextAttemptAt:valid?new Date(row.next_ms as number).toISOString():null});
    if(accepted){batches.push(accepted.batch);stale||=projected?.freshness!=='fresh';}else stale=true;
   }
   await fresh();const projectedAt=now(),initialView=projectPublicReader(batches,SOURCES.map(s=>policy(p,s)),new Date(projectedAt).toISOString(),stale);
   // Public-only AI sees only canonical validated public feed metadata. No
   // session, reminders, owner attributes, arbitrary prompt or private data.
   const ai=port.ai&&port.ai.config.newsRevision===p.revision&&port.ai.config.validUntilMs<=Date.parse(p.validUntil)&&projectedAt<port.ai.config.validUntilMs&&projectedAt<port.ai.config.rightsUntilMs?{...port.ai,db:port.db,guard:gate,fresh,clock:now,signal:r.signal,fetcher:port.fetcher}:null;
   // The base policy allows display/store only. A separate short-lived
   // reviewed arXiv descriptive-metadata grant is mandatory; other feeds
   // remain excluded. A failed AI operation cannot block the base briefing.
   const ranked=ai?await rankPublicResearch(initialView.items,ai):initialView.items;
   const aiUsage=ai?await readPublicAIUsage(ai):null;
   await fresh();const at=now(),view=projectPublicReader(batches,SOURCES.map(s=>policy(p,s)),new Date(at).toISOString(),stale);
   const items=JSON.stringify(view.items)===JSON.stringify(initialView.items)&&(!ai||at<ai.config.validUntilMs&&at<ai.config.rightsUntilMs)?ranked:view.items;
   const calendar=reviewedKarnatakaCalendar(at);
   // Extractive briefing: same admitted source links and exact local titles.
   // Group exact normalized duplicate titles in this summary only; never delete base headlines.
   const seenTitles=new Set<string>(),researchBrief=items.filter(x=>{if(x.source!=='arxiv-ai')return false;const k=x.title.toLowerCase().replace(/\s+/g,' ').trim();if(seenTitles.has(k))return false;seenTitles.add(k);return true;}).map(x=>({id:x.id,topics:technicalTopics(x.title)}));
   const data:V2View&{sources:typeof sources;aiUsage?:readonly PublicAIUsage[];researchBrief?:readonly {id:string;topics:readonly string[]}[]}={version:2,sources,...(ai&&at<ai.config.validUntilMs&&at<ai.config.rightsUntilMs&&researchBrief.length?{researchBrief}:{}),...(aiUsage&&ai&&at<ai.config.validUntilMs&&at<ai.config.rightsUntilMs?{aiUsage}:{}),briefing:view.freshness==='unavailable'||view.observedAt===null?unavailable():{freshness:{status:view.freshness,observedAt:view.observedAt},coverage:'partial',data:{categories:view.categories,items:items.map(x=>({...x,acquisition:'feed' as const}))}},calendar:calendar?{freshness:{status:at-Date.parse(CALENDAR_CHECKED_AT)<MAX_AGE?'fresh':'stale',observedAt:CALENDAR_CHECKED_AT},coverage:'partial',data:calendar}:unavailable()};
   // Final scoped release, no private history or authoritative receipt claim.
   await fresh();if(now()-at>1000)return failure(id);
   return Response.json({ok:true,data});
  }catch{return failure(id);}
 };
}
