// Explicit opt-in reconstructible PUBLIC metadata only, not a private recovery witness.
// No browser-supplied provider, query, identity, policy or credentials.
import type {PilotConfig} from '../../auth/pilot-readiness';
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import type {AuthDatabase} from '../../auth/auth-storage';
import {emptyBody} from '../../core/empty-body';
import {canonicalIssuedAt,canonicalProductivityGuard} from '../../core/productivity-canonical-guard';
import {fetchReaderGroup,importReaderSnapshot,projectReader,readerBatchStale,readerHeadlineLink,readerSnapshot,READER_SNAPSHOT_BYTES,type ReaderHeadline,type SourcePolicy,type SourceBatch} from './upstream/public-feeds';
import type {V2Projection,V2View} from './upstream/v2-projection';
import {fetchNewsImage,NEWS_IMAGE_TIMEOUT} from './news-image';
import {isNewsImageKey,newsImageKey,NEWS_IMAGE_PATH} from '../../../../../packages/shared-core/news-image';
import {NEWS_PRESSED_HEADER} from '../../../../../packages/shared-core/news-refresh';
import type {NewsDesk} from '../../../../../packages/shared-core/news-importance';
import {reviewedKarnatakaCalendar,CALENDAR_CHECKED_AT} from './reviewed-karnataka-calendar';
// News publishers only. Rows saved earlier for arXiv and UN Geneva stay in the
// table unread: preprints are not news, and the UN feed address now redirects.
export const PUBLIC_READER_SOURCES=['ht-india','ht-world','ht-technology'] as const;
const SOURCES=PUBLIC_READER_SOURCES;
type Source=typeof SOURCES[number];
type ReaderSourceState=Readonly<{source:Source;status:'fresh'|'stale'|'unavailable';observedAt:string|null;nextAttemptAt:string|null}>;
export type ReaderView=Readonly<{version:2;sources:readonly ReaderSourceState[];briefing:V2Projection<Readonly<{categories:Readonly<Record<NewsDesk,'partial'|'unknown'>>;items:readonly (ReaderHeadline&Readonly<{acquisition:'feed'}>)[]}>>;calendar:V2View['calendar']}>;
const MAX_CLOCK_LEAD=2000,MAX_AGE=86400000,DB_NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
// A ledger is one cache table and the waiting period its CHECK constraint enforces.
type Ledger=Readonly<{table:'pcc_public_news_cache'|'pcc_public_news_cache_4h';interval:number}>;
const BASE_LEDGER:Ledger={table:'pcc_public_news_cache',interval:21600000};
const SCHEDULED_LEDGER:Ledger={table:'pcc_public_news_cache_4h',interval:14400000};
// GitHub starts scheduled runs late by varying amounts. Without this margin, a
// run that follows a more delayed one would skip every feed for four more hours.
const SCHEDULE_EARLY=1800000,SCHEDULE_DEADLINE=30000;
// A pressed refresh waits only this long after a feed's last attempt, so repeated
// presses do not reach the publishers.
const PRESS_PAUSE=300000;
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
export function publicReaderLink(s:Source,url:string):boolean{
 return readerHeadlineLink(s,url)?.url===url;
}
function cached(s:Source,row:unknown,p:SourcePolicy,now:number,interval:number):{batch:SourceBatch;stale:boolean}|null{
 try{
  if(!exact(row,['attempted_ms','snapshot_json'])||!ms(row.attempted_ms)||row.attempted_ms>now||typeof row.snapshot_json!=='string'||enc.encode(row.snapshot_json).length>READER_SNAPSHOT_BYTES)return null;
  const batch=importReaderSnapshot(s,row.snapshot_json,p,new Date(now).toISOString());if(!batch)return null;
  const age=now-Date.parse(batch.observedAt);if(age>=MAX_AGE)return null;
  return {batch,stale:row.attempted_ms>Date.parse(batch.observedAt)||age>=interval};
 }catch{return null;}
}
// `scheduled` is set only when a scheduler token is configured.
export type PublicNewsCachePort=Readonly<{db:AuthDatabase;policy:PublicNewsPolicy;fetcher:typeof fetch;scheduled?:boolean}>;
const unavailable=()=>({freshness:{status:'unavailable' as const,observedAt:null},coverage:'unknown' as const,data:null});
// Compiled into the release: needs no policy, storage or feed.
function festivalDates(at:number):V2View['calendar']{const data=reviewedKarnatakaCalendar(at);return data?{freshness:{status:at-Date.parse(CALENDAR_CHECKED_AT)<MAX_AGE?'fresh':'stale',observedAt:CALENDAR_CHECKED_AT},coverage:'partial',data}:unavailable();}
const festivalsOnly=(at:number):V2View=>({version:2,briefing:unavailable(),calendar:festivalDates(at)});
const identity=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
const notFound=(id:string)=>Response.json({ok:false,error:{code:'NOT_FOUND',correlationId:id}},{status:404});
const failure=(id:string)=>Response.json({ok:false,error:{code:'UNAVAILABLE',correlationId:id}},{status:503});
type ReadPort=Pick<PublicNewsCachePort,'db'|'policy'|'scheduled'>;
type RefreshGate=Readonly<{sql:string;args:(string|number|null)[]}>;
type RefreshAccess=Readonly<{guard:RefreshGate;fresh:()=>Promise<void>;clock:()=>number;deadline:number;signal:AbortSignal;earlyMs?:number}>;
type CacheRows=readonly (readonly unknown[])[];
async function batchRows(db:AuthDatabase,statements:readonly {sql:string;args:(string|number|null)[]}[],now:()=>number):Promise<CacheRows>{
 if(!statements.length||statements.length>SOURCES.length)throw Error('UNAVAILABLE');
 const out=await db.batch(statements.map(x=>db.prepare(x.sql).bind(...x.args)));now();
 if(out.length!==statements.length||out.some(x=>x?.success!==true||!Array.isArray(x.results)||x.results.length>1))throw Error('UNAVAILABLE');
 return out.map(x=>x.results!);
}
// Null until the optional four-hour table has been created.
async function scheduledLedger(db:AuthDatabase,now:()=>number):Promise<Ledger|null>{
 const [rows]=await batchRows(db,[{sql:"SELECT 1 AS ready FROM sqlite_master WHERE type='table' AND name=?",args:[SCHEDULED_LEDGER.table]}],now);
 return rows!.length?SCHEDULED_LEDGER:null;
}
// Sessions and the scheduler share one ledger, so a feed is never claimed twice.
// Without a scheduler token nothing changes and no extra query is made.
const activeLedger=async(port:ReadPort,now:()=>number):Promise<Ledger>=>port.scheduled?await scheduledLedger(port.db,now)??BASE_LEDGER:BASE_LEDGER;
async function readAll(db:AuthDatabase,ledger:Ledger,guard:RefreshGate,now:()=>number):Promise<CacheRows>{
 // One indexed statement per read phase, same existing guard and positional
 // CacheRows contract. Missing row is a legitimate cache miss, not a missing
 // response slot. Never trust the provider result ordering.
 const sql="SELECT source,attempted_ms,next_ms,snapshot_json FROM "+ledger.table+" WHERE source IN("+SOURCES.map(()=>'?').join(',')+") AND (snapshot_json IS NULL OR length(CAST(snapshot_json AS BLOB))<="+READER_SNAPSHOT_BYTES+") AND "+guard.sql;
 const out=await db.batch([db.prepare(sql).bind(...SOURCES,...guard.args)]);now();
 const slot=out[0];if(out.length!==1||slot?.success!==true||!Array.isArray(slot.results)||slot.results.length>SOURCES.length)throw Error('UNAVAILABLE');
 const rows=new Map<string,unknown>();
 for(const row of slot.results){
  if(!exact(row,['source','attempted_ms','next_ms','snapshot_json'])||typeof row.source!=='string'||!SOURCES.some(s=>s===row.source)||rows.has(row.source))throw Error('UNAVAILABLE');
  rows.set(row.source,{attempted_ms:row.attempted_ms,next_ms:row.next_ms,snapshot_json:row.snapshot_json});
 }
 return SOURCES.map(s=>rows.has(s)?[rows.get(s)]:[]);
}
// Acquisition is a separate internal operation, never callable by a GET.
// Two adapters below construct an access witness: the authenticated POST and the
// token-checked scheduler, each with its own public-cache-only authority and SQL
// predicate; no session emulation or unsigned HTTP trigger.
export async function refreshPublicNewsCache(port:Readonly<{db:AuthDatabase;policy:PublicAcquisitionPolicy;fetcher:typeof fetch;ledger?:Ledger}>,access:RefreshAccess):Promise<Readonly<{snapshots:CacheRows;claimed:number;published:number;stale:boolean}>>{
 const {guard:gate,fresh,clock:now,deadline,signal:requestSignal,earlyMs=0}=access;
 const p=port.policy,ledger=port.ledger??BASE_LEDGER;
 await fresh();let snapshots=await readAll(port.db,ledger,gate,now);
 const dueAt=now()+earlyMs,due=SOURCES.filter((_s,i)=>{const row=snapshots[i]?.[0];return !exact(row,['attempted_ms','next_ms','snapshot_json'])||!ms(row.next_ms)||row.next_ms<=dueAt;});
 let stale=false,claimed=0,published=0;
 if(due.length){
  await fresh();
  const claimSQL="INSERT INTO "+ledger.table+"(source,attempted_ms,next_ms,snapshot_json) SELECT ?,"+DB_NOW+","+DB_NOW+"+"+ledger.interval+",NULL WHERE "+gate.sql+" ON CONFLICT(source) DO UPDATE SET attempted_ms=excluded.attempted_ms,next_ms=excluded.next_ms WHERE "+ledger.table+".next_ms<="+DB_NOW+"+"+earlyMs+" RETURNING attempted_ms";
  const claims=await batchRows(port.db,due.map(s=>({sql:claimSQL,args:[s,...gate.args]})),now);
  const accepted=due.flatMap((s,i)=>{const c=claims[i]?.[0];if(c===undefined)return [];if(!exact(c,['attempted_ms'])||!ms(c.attempted_ms))throw Error('UNAVAILABLE');return [{s,attempted:c.attempted_ms}];});
  claimed=accepted.length;
  if(accepted.length){
   // The claim already spends each feed's waiting period. If the D1 clock leads
   // this Worker slightly, wait it out instead of discarding the claim. Later
   // validation stays strict: an attempt is never accepted from the future.
   const latest=Math.max(...accepted.map(x=>x.attempted)),lead=latest-now();
   if(lead>MAX_CLOCK_LEAD)throw Error('UNAVAILABLE');
   if(lead>0)await new Promise<void>(done=>{setTimeout(done,lead+2);});
   if(latest>now())throw Error('UNAVAILABLE');
   await fresh();
   const outcomes=await Promise.allSettled(accepted.map(async({s,attempted})=>{
    const started=now(),signal=AbortSignal.any([requestSignal,AbortSignal.timeout(Math.min(5000,deadline-started))]);
    // The timeout may drop a slow further feed while the group's other feeds still count.
    const batch=await fetchReaderGroup(s,policy(p,s),new Date(started).toISOString(),signal,port.fetcher,url=>publicReaderLink(s,url));
    if(requestSignal.aborted||!batch)return null;
    const bytes=readerSnapshot(batch);
    return cached(s,{attempted_ms:attempted,snapshot_json:bytes},policy(p,s),now(),ledger.interval)?{s,attempted,bytes}:null;
   }));
   stale=outcomes.some(x=>x.status==='rejected'||x.value===null);
   const publish=outcomes.flatMap(x=>x.status==='fulfilled'&&x.value!==null?[x.value]:[]);
   if(publish.length){
    await fresh();
    const updateSQL="UPDATE "+ledger.table+" SET snapshot_json=? WHERE source=? AND attempted_ms=? AND next_ms>"+DB_NOW+" AND "+gate.sql+" RETURNING attempted_ms";
    const written=await batchRows(port.db,publish.map(x=>({sql:updateSQL,args:[x.bytes,x.s,x.attempted,...gate.args]})),now);
    for(const [i,rows] of written.entries()){const row=rows[0];if(row===undefined)continue;if(!exact(row,['attempted_ms'])||row.attempted_ms!==publish[i]?.attempted)throw Error('UNAVAILABLE');published++;}
    stale||=published!==publish.length;
   }
  }
  await fresh();snapshots=await readAll(port.db,ledger,gate,now);
 }
 await fresh();return {snapshots,claimed,published,stale};
}
// Exact owner, scope and lease checks shared by every news route. Null denies.
async function admit(db:AuthDatabase,p:PublicNewsPolicy,r:Request,b:ApplicationContext,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number){
 if(b.principal.ownerId!==p.ownerId||b.principal.revoked!==false||b.recipientScope!==p.recipient||b.authorityEpoch!==p.authorityEpoch||b.recoveryEpoch!==p.recoveryEpoch||b.configRevision!==p.configRevision)return null;
 const deadline=Math.min(b.scopeExpiresAtMs,b.principal.expiresAtMs,Date.parse(p.validUntil));let last=b.requestNowMs;
 const now=()=>{const n=clock();if(r.signal.aborted||!ms(n)||n<last||n>=deadline)throw Error('UNAVAILABLE');last=n;return n;};
 const fresh=async()=>{now();const next=await resolve(r),n=now();if(!next||identity(next)!==identity(b)||next.requestNowMs<b.requestNowMs||next.requestNowMs>n)throw Error('UNAVAILABLE');};
 await fresh();const issued=await canonicalIssuedAt(db,b,deadline,now);
 return issued===null?null:{deadline,now,fresh,gate:canonicalProductivityGuard(b,deadline,issued)};
}
function createReadHandler(port:ReadPort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number,acquire?: (access:RefreshAccess,ledger:Ledger)=>Promise<Readonly<{snapshots:CacheRows;claimed:number;published:number;stale:boolean}>>):ModuleHandler{
 const p=structuredClone(port.policy);
 return async(r,b,id)=>{
  try{
   const u=new URL(r.url);
   if(r.method!==(acquire?'POST':'GET')||u.origin!==p.origin||!(u.pathname==='/api/v1/intelligence/v2'||!acquire&&u.pathname==='/api/v1/intelligence/calendar')||u.search||(acquire?r.headers.get('Origin')!==p.origin||r.headers.get('X-CSRF-Token')!==b.principal.csrf||!await emptyBody(r):r.body!==null))return notFound(id);
   const access=await admit(port.db,p,r,b,resolve,clock);if(!access)return failure(id);
   const {deadline,now,fresh,gate}=access;
   if(u.pathname==='/api/v1/intelligence/calendar'){
    await fresh();const data=festivalsOnly(now());
    await fresh();return Response.json({ok:true,data});
   }
   const ledger=await activeLedger(port,now);
   const result=acquire?await acquire({guard:gate,fresh,clock:now,deadline,signal:r.signal,earlyMs:r.headers.get(NEWS_PRESSED_HEADER)==='1'?ledger.interval-PRESS_PAUSE:0},ledger):null;
   const snapshots=result?result.snapshots:await readAll(port.db,ledger,gate,now);
   // Final scoped release: nothing below awaits, so the validated cache, its
   // projection and this authority check cannot drift apart on slow round trips.
   // No private history or authoritative receipt claim.
   await fresh();let stale=result?.stale??false;
   const batches:SourceBatch[]=[];
   const sources:ReaderSourceState[]=[];
   for(let i=0;i<SOURCES.length;i++){
    const s=SOURCES[i]!,row=snapshots[i]?.[0],t=now();
    const valid=exact(row,['attempted_ms','next_ms','snapshot_json'])&&ms(row.attempted_ms)&&ms(row.next_ms)&&row.next_ms===row.attempted_ms+ledger.interval&&row.attempted_ms<=t;
    const accepted=valid?cached(s,{attempted_ms:row.attempted_ms,snapshot_json:row.snapshot_json},policy(p,s),t,ledger.interval):null;
    const status=!accepted?'unavailable':accepted.stale||readerBatchStale(accepted.batch,new Date(t).toISOString())?'stale':'fresh';
    sources.push({source:s,status,observedAt:accepted?.batch.observedAt??null,nextAttemptAt:valid?new Date(row.next_ms as number).toISOString():null});
    if(accepted)batches.push(accepted.batch);stale||=status!=='fresh';
   }
   const at=now(),view=projectReader(batches,new Date(at).toISOString(),stale);
   const data:ReaderView={version:2,sources,briefing:view.freshness==='unavailable'||view.observedAt===null?unavailable():{freshness:{status:view.freshness,observedAt:view.observedAt},coverage:'partial',data:{categories:view.categories,items:view.items.map(({image,...x})=>{const key=image===undefined?null:newsImageKey(x.id);return {...x,...(key===null?{}:{image:key}),acquisition:'feed' as const};})}},calendar:festivalDates(at)};
   return Response.json(result?{ok:true,data,refresh:{claimed:result.claimed,published:result.published}}:{ok:true,data});
  }catch{return failure(id);}
 };
}

// Takes a story key only. The address comes from the saved, revalidated snapshot.
function createImageHandler(port:PublicNewsCachePort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number):ModuleHandler{
 const {db,fetcher}=port,p=structuredClone(port.policy);
 return async(r,b,id)=>{
  try{
   const u=new URL(r.url),key=u.pathname.slice(NEWS_IMAGE_PATH.length);
   if(r.method!=='GET'||u.origin!==p.origin||!u.pathname.startsWith(NEWS_IMAGE_PATH)||u.search||r.body!==null||!isNewsImageKey(key))return notFound(id);
   const access=await admit(db,p,r,b,resolve,clock);if(!access)return failure(id);
   const ledger=await activeLedger(port,access.now),rows=await readAll(db,ledger,access.gate,access.now),at=access.now();let url:string|undefined;
   for(const [i,s] of SOURCES.entries()){
    const row=rows[i]?.[0];if(!exact(row,['attempted_ms','next_ms','snapshot_json']))continue;
    url=cached(s,{attempted_ms:row.attempted_ms,snapshot_json:row.snapshot_json},policy(p,s),at,ledger.interval)?.batch.items.find(h=>newsImageKey(h.id)===key)?.image;if(url!==undefined)break;
   }
   if(url===undefined)return notFound(id);
   const image=await fetchNewsImage(url,fetcher,AbortSignal.any([r.signal,AbortSignal.timeout(NEWS_IMAGE_TIMEOUT)]));
   await access.fresh();return image??notFound(id);
  }catch{return failure(id);}
 };
}
// Mounted when there is no valid news policy. The homepage takes its festivals from the news address, so that
// one answers as well, with news unavailable. The caller has verified the session, and nothing here waits.
export function createFestivalRead(clock:()=>number):ModuleHandler{
 return async(r,_b,id)=>{const u=new URL(r.url);return ['/api/v1/intelligence/v2','/api/v1/intelligence/calendar'].includes(u.pathname)&&!u.search&&r.body===null?Response.json({ok:true,data:festivalsOnly(clock())}):notFound(id);};
}
// Saved headlines never reach a publisher; only the image route uses a transport.
export function createPublicNewsRead(port:PublicNewsCachePort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number):ModuleHandler{
 const headlines=createReadHandler({db:port.db,policy:port.policy,scheduled:port.scheduled===true},resolve,clock),image=createImageHandler(port,resolve,clock);
 return (r,b,id)=>new URL(r.url).pathname.startsWith(NEWS_IMAGE_PATH)?image(r,b,id):headlines(r,b,id);
}
export function createPublicNewsCacheRefresh(port:PublicNewsCachePort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number):ModuleHandler{return createReadHandler({db:port.db,policy:port.policy,scheduled:port.scheduled===true},resolve,clock,(access,ledger)=>refreshPublicNewsCache({db:port.db,policy:{revision:port.policy.revision,validUntil:port.policy.validUntil},fetcher:port.fetcher,ledger},access));}
// Unattended refresh of public metadata only. There is no session, so the SQL
// predicate requires the policy's owner scope to still be active and reconciled.
// Null until the four-hour table exists.
export async function refreshScheduledNews(port:PublicNewsCachePort,signal:AbortSignal,clock:()=>number):Promise<Readonly<{claimed:number;published:number}>|null>{
 const p=port.policy,start=clock(),deadline=Math.min(start+SCHEDULE_DEADLINE,Date.parse(p.validUntil));let last=start;
 const now=()=>{const n=clock();if(signal.aborted||!ms(n)||n<last||n>=deadline)throw Error('UNAVAILABLE');last=n;return n;};
 const ledger=await scheduledLedger(port.db,now);if(!ledger)return null;
 const guard:RefreshGate={sql:"EXISTS(SELECT 1 FROM auth_owner_authority a JOIN app_owner_scope s ON s.owner=a.owner AND s.authority_epoch=a.epoch WHERE a.owner=? AND a.epoch=? AND a.active=1 AND a.reconciled=1 AND s.recipient=? AND s.recovery_epoch=? AND s.config_revision=? AND s.enabled=1 AND s.reconciled=1) AND "+DB_NOW+"<?",args:[p.ownerId,p.authorityEpoch,p.recipient,p.recoveryEpoch,p.configRevision,deadline]};
 const {claimed,published}=await refreshPublicNewsCache({db:port.db,policy:{revision:p.revision,validUntil:p.validUntil},fetcher:port.fetcher,ledger},{guard,fresh:async()=>{now();},clock:now,deadline,signal,earlyMs:SCHEDULE_EARLY});
 return {claimed,published};
}
