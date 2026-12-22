// Explicit opt-in reconstructible PUBLIC metadata only, not a private recovery witness.
// No browser-supplied provider, query, identity, policy or credentials.
import type {PilotConfig} from '../../auth/pilot-readiness';
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import type {AuthDatabase} from '../../auth/auth-storage';
import {canonicalIssuedAt,canonicalProductivityGuard} from '../../core/productivity-canonical-guard';
import {fetchFeed,importRecordedPublic,projectPublic,projectPublicReader,readerHeadlineLink,type SourcePolicy,type SourceBatch} from './upstream/public-feeds';
import type {V2View} from './upstream/v2-projection';
import {refreshPublicNewsSources,getMorningRefreshWindow,createPublicRefreshTimeGate,verifyMorningRefreshBearer,PUBLIC_NEWS_REFRESH_INTERVAL_MS,type RefreshGate} from './public-refresh-engine';
import {reviewedKarnatakaCalendar,CALENDAR_CHECKED_AT} from './reviewed-karnataka-calendar';
import {PUBLIC_NEWS_ROUTES} from './public-news-routes';
export const PUBLIC_READER_SOURCES=['nist-it','ht-business','ht-india','ht-world','ht-technology'] as const;
const SOURCES=PUBLIC_READER_SOURCES;
type Source=typeof SOURCES[number];
const INTERVAL=PUBLIC_NEWS_REFRESH_INTERVAL_MS,MAX_AGE=86400000;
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
type PublicAcquisitionPolicy=Pick<PublicNewsPolicy,'revision'|'validUntil'>;
const policy=(p:PublicAcquisitionPolicy,source:Source):SourcePolicy=>({source,revision:p.revision,validUntil:p.validUntil,display:true,store:true,firstPartyMetadataOnly:true,allowFetch:true,allowAI:false});
// UN Geneva permits RSS display on personal pages; arXiv descriptive metadata
// is CC0. No general PIB/NIST third-party rights are inferred from a hostname.
export function publicReaderLink(s:Source,url:string):boolean{
 if(s==='nist-it')return /^https:\/\/www\.nist\.gov\/news-events\/news\/\d{4}\/(?:0[1-9]|1[0-2])\/[a-z0-9][a-z0-9-]{0,179}$/.test(url);
 return readerHeadlineLink(s,url)?.url===url;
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
export type PublicNewsCachePort=Readonly<{db:AuthDatabase;policy:PublicNewsPolicy;fetcher:typeof fetch}>;
const unavailable=()=>({freshness:{status:'unavailable' as const,observedAt:null},coverage:'unknown' as const,data:null});
const identity=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
const failure=(id:string)=>Response.json({ok:false,error:{code:'UNAVAILABLE',correlationId:id}},{status:503});
type ReadPort=Pick<PublicNewsCachePort,'db'|'policy'>;
type RefreshAccess=Readonly<{guard:RefreshGate;fresh:()=>Promise<void>;clock:()=>number;deadline:number;signal:AbortSignal}>;
type CacheRows=readonly (readonly unknown[])[];
async function readAll(db:AuthDatabase,guard:RefreshGate,now:()=>number):Promise<CacheRows>{
 // One indexed statement per read phase, same existing guard and positional
 // CacheRows contract. Missing row is a legitimate cache miss, not a missing
 // response slot. Never trust the provider result ordering.
 const sql="SELECT source,attempted_ms,next_ms,snapshot_json FROM pcc_public_news_cache WHERE source IN("+SOURCES.map(()=>'?').join(',')+") AND (snapshot_json IS NULL OR length(CAST(snapshot_json AS BLOB))<=8192) AND "+guard.sql;
 const out=await db.batch([db.prepare(sql).bind(...SOURCES,...guard.args)]);now();
 const slot=out[0];if(out.length!==1||slot?.success!==true||!Array.isArray(slot.results)||slot.results.length>SOURCES.length)throw Error('UNAVAILABLE');
 const rows=new Map<string,unknown>();
 for(const row of slot.results){
  if(!exact(row,['source','attempted_ms','next_ms','snapshot_json'])||typeof row.source!=='string'||!SOURCES.some(s=>s===row.source)||rows.has(row.source))throw Error('UNAVAILABLE');
  rows.set(row.source,{attempted_ms:row.attempted_ms,next_ms:row.next_ms,snapshot_json:row.snapshot_json});
 }
 return SOURCES.map(s=>rows.has(s)?[rows.get(s)]:[]);
}
// One tested engine for both actors; only a positively acknowledged reservation permits fetch.
async function acquirePublicNews(port:Readonly<{db:AuthDatabase;policy:PublicAcquisitionPolicy;fetcher:typeof fetch}>,sources:readonly Source[],gate:RefreshGate,current:()=>Promise<boolean>,clock:()=>number,signal:AbortSignal,deadline:number){
 const p=port.policy;
 return refreshPublicNewsSources({db:port.db,sources,gate,current,clock,signal,deadline,fetchSnapshot:async(s,attempted,fetchSignal)=>{
  const start=clock();if(!ms(start)||start<attempted||start>=deadline)return null;
  const batch=await fetchFeed(s,policy(p,s),new Date(start).toISOString(),fetchSignal,port.fetcher,url=>publicReaderLink(s,url));
  if(!batch||fetchSignal.aborted)return null;const bytes=JSON.stringify(batch),end=clock();
  return ms(end)&&end>=start&&end<deadline&&cached(s,{attempted_ms:attempted,snapshot_json:bytes},policy(p,s),end)?bytes:null;
 }});
}
// Preserve S03/S07 manual POST contract and batched warm-read optimisation.
export async function refreshPublicNewsCache(port:Readonly<{db:AuthDatabase;policy:PublicAcquisitionPolicy;fetcher:typeof fetch}>,access:RefreshAccess):Promise<Readonly<{snapshots:CacheRows;claimed:number;published:number;stale:boolean}>>{
 const {guard:gate,fresh,clock:now,deadline,signal}=access;
 await fresh();let snapshots=await readAll(port.db,gate,now);
 const dueAt=now(),due=SOURCES.filter((_s,i)=>{const row=snapshots[i]?.[0];return !exact(row,['attempted_ms','next_ms','snapshot_json'])||!ms(row.next_ms)||row.next_ms<=dueAt;});
 if(!due.length){await fresh();return {snapshots,claimed:0,published:0,stale:false};}
 const result=await acquirePublicNews(port,due,gate,async()=>{await fresh();return true;},now,signal,deadline);
 if(!result)throw Error('UNAVAILABLE');
 await fresh();snapshots=await readAll(port.db,gate,now);await fresh();
 return {snapshots,claimed:result.attempted,published:result.published,stale:result.failed>0};
}
function createReadHandler(port:ReadPort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number,acquire?: (access:RefreshAccess)=>Promise<Readonly<{snapshots:CacheRows;claimed:number;published:number;stale:boolean}>>):ModuleHandler{
 const p=structuredClone(port.policy);
 return async(r,b,id)=>{
  try{
   const u=new URL(r.url);
   if(r.method!==(acquire?'POST':'GET')||u.origin!==p.origin||!(acquire?(u.pathname===PUBLIC_NEWS_ROUTES.refreshNews||u.pathname===PUBLIC_NEWS_ROUTES.getNews):(u.pathname===PUBLIC_NEWS_ROUTES.getNews||u.pathname===PUBLIC_NEWS_ROUTES.getCalendar))||u.search||r.body!==null||(acquire&&(r.headers.get('Origin')!==p.origin||r.headers.get('X-CSRF-Token')!==b.principal.csrf)))return Response.json({ok:false,error:{code:'NOT_FOUND',correlationId:id}},{status:404});
   if(b.principal.ownerId!==p.ownerId||b.principal.revoked!==false||b.recipientScope!==p.recipient||b.authorityEpoch!==p.authorityEpoch||b.recoveryEpoch!==p.recoveryEpoch||b.configRevision!==p.configRevision)return failure(id);
   const deadline=Math.min(b.scopeExpiresAtMs,b.principal.expiresAtMs,Date.parse(p.validUntil),...(acquire?[clock()+30000]:[]));let last=b.requestNowMs;
   const now=()=>{const n=clock();if(r.signal.aborted||!ms(n)||n<last||n>=deadline)throw Error('UNAVAILABLE');last=n;return n;};
   const fresh=async()=>{now();const next=await resolve(r),n=now();if(!next||identity(next)!==identity(b)||next.requestNowMs<b.requestNowMs||next.requestNowMs>n)throw Error('UNAVAILABLE');};
   await fresh();const issued=await canonicalIssuedAt(port.db,b,deadline,now);if(issued===null)return failure(id);
   const gate=canonicalProductivityGuard(b,deadline,issued);
   if(u.pathname===PUBLIC_NEWS_ROUTES.getCalendar){
    await fresh();const at=now(),calendar=reviewedKarnatakaCalendar(at);
    const data:V2View={version:2,briefing:unavailable(),calendar:calendar?{freshness:{status:at-Date.parse(CALENDAR_CHECKED_AT)<MAX_AGE?'fresh':'stale',observedAt:CALENDAR_CHECKED_AT},coverage:'partial',data:calendar}:unavailable()};
    await fresh();return Response.json({ok:true,data});
   }
   const result=acquire?await acquire({guard:gate,fresh,clock:now,deadline,signal:r.signal}):null;
   const snapshots=result?result.snapshots:await readAll(port.db,gate,now);
   let stale=result?.stale??false;
   const batches:SourceBatch[]=[];
   const sources:{source:Source;status:'fresh'|'stale'|'unavailable';observedAt:string|null;nextAttemptAt:string|null}[]=[];
   for(let i=0;i<SOURCES.length;i++){
    const s=SOURCES[i]!,row=snapshots[i]?.[0],t=now();
    const valid=exact(row,['attempted_ms','next_ms','snapshot_json'])&&ms(row.attempted_ms)&&ms(row.next_ms)&&row.next_ms===row.attempted_ms+INTERVAL&&row.attempted_ms<=t;
    const accepted=valid?cached(s,{attempted_ms:row.attempted_ms,snapshot_json:row.snapshot_json},policy(p,s),t):null;
    const projected=accepted?projectPublic([accepted.batch],[policy(p,s)],new Date(t).toISOString(),accepted.stale):null;
    sources.push({source:s,status:projected?.freshness??'unavailable',observedAt:projected?.observedAt??null,nextAttemptAt:valid?new Date(row.next_ms as number).toISOString():null});
    if(accepted){batches.push(accepted.batch);stale||=projected?.freshness!=='fresh';}else stale=true;
   }
   await fresh();const at=now(),view=projectPublicReader(batches,SOURCES.map(s=>policy(p,s)),new Date(at).toISOString(),stale);
   const calendar=reviewedKarnatakaCalendar(at);
   const data:V2View&{sources:typeof sources}={version:2,sources,briefing:view.freshness==='unavailable'||view.observedAt===null?unavailable():{freshness:{status:view.freshness,observedAt:view.observedAt},coverage:'partial',data:{categories:view.categories,items:view.items.map(x=>({...x,acquisition:'feed' as const}))}},calendar:calendar?{freshness:{status:at-Date.parse(CALENDAR_CHECKED_AT)<MAX_AGE?'fresh':'stale',observedAt:CALENDAR_CHECKED_AT},coverage:'partial',data:calendar}:unavailable()};
   // Final scoped release, no private history or authoritative receipt claim.
   await fresh();if(now()-at>1000)return failure(id);
   return Response.json(result?{ok:true,data,refresh:{claimed:result.claimed,published:result.published}}:{ok:true,data});
  }catch{return failure(id);}
 };
}

// No transport is required or retained by the read-only route.
export function createPublicNewsCacheRead(port:ReadPort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number):ModuleHandler{return createReadHandler({db:port.db,policy:port.policy},resolve,clock);}
export function createPublicNewsCacheRefresh(port:PublicNewsCachePort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number):ModuleHandler{return createReadHandler({db:port.db,policy:port.policy},resolve,clock,access=>refreshPublicNewsCache({db:port.db,policy:{revision:port.policy.revision,validUntil:port.policy.validUntil},fetcher:port.fetcher},access));}

// Production Pages route only. No owner session lookup, no cookies, private table,
// owner credential, arbitrary source/URL, AI call or credential forwarded upstream.
export async function handleMorningNewsRefresh(r:Request,port:{db:AuthDatabase;policy:PublicAcquisitionPolicy&Readonly<{origin:string}>;fetcher:typeof fetch},secret:unknown,clock:()=>number):Promise<Response>{
 const headers={'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'};
 const reply=(status:number,data:unknown)=>Response.json(data,{status,headers});
 try{
  const u=new URL(r.url),p=port.policy;
  if(r.method!=='POST'||u.origin!==p.origin||u.pathname!==PUBLIC_NEWS_ROUTES.refreshMorningNews||u.search||u.hash||r.body!==null||r.headers.has('Cookie')||r.headers.has('Origin')||r.headers.has('X-CSRF-Token')||!await verifyMorningRefreshBearer(r.headers.get('Authorization'),secret))return reply(404,{ok:false});
  const start=clock(),window=getMorningRefreshWindow(start);
  if(!window)return reply(409,{ok:false});
  const deadline=Math.min(window.end,Date.parse(p.validUntil),start+30000);
  if(!ms(deadline)||deadline<=start)return reply(503,{ok:false});
  const current=async()=>{const n=clock();return !r.signal.aborted&&ms(n)&&n>=start&&n<deadline;};
  const result=await acquirePublicNews(port,SOURCES,createPublicRefreshTimeGate(window.start,deadline),current,clock,r.signal,deadline);
  return result?reply(200,{ok:true,data:result}):reply(503,{ok:false});
 }catch{return reply(503,{ok:false});}
}
