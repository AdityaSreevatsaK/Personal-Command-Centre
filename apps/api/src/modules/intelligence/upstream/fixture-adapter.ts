/** Disabled-by-default metadata adapter. Synthetic inputs only; no network or AI path. */
export const CATEGORIES = ['national','international','politics','ai_ml','technology','economy'] as const;
export type Category = typeof CATEGORIES[number];
export const FESTIVAL_RULE_ID = 'festival.event' as const;
export const SOURCE_ID = 'fixture-metadata' as const;
const MAX_BYTES = 32 * 1024;
const MAX_RECORDS = 4;
const MAX_RECORD_BYTES = 1024;
const encoder = new TextEncoder();
export type Policy = Readonly<{mode:'disabled'|'synthetic'; enabled:boolean; sourceId:string; revision:number; validUntil:string; display:boolean; store:boolean; ai:false}>;
export const DEFAULT_POLICY: Policy = Object.freeze({mode:'disabled',enabled:false,sourceId:SOURCE_ID,revision:1,validUntil:'2000-01-01T00:00:00.000Z',display:false,store:false,ai:false});
export type Metadata = Readonly<{externalId:string; canonicalUrl:string; title:string; category:Category; publishedAt:string; eventDate:string|null}>;
export type Snapshot = Readonly<{version:1; id:string; sourceId:typeof SOURCE_ID; policyRevision:number; localDate:string; timeZone:'Asia/Kolkata'; observedAt:string; generatedAt:string; items:readonly Metadata[]}>;
export type Context = Readonly<{localDate:string; now:string; observedAt:string}>;
export type IngestResult = {status:'ok'; snapshot:Snapshot}|{status:'disabled'|'policy_denied'|'invalid_payload'|'empty'; snapshot:null};
export type HomeData = {digestId:string; localDate:string; timeZone:'Asia/Kolkata'; generatedAt:string; headlines:readonly (Metadata & {id:string;sourceId:typeof SOURCE_ID;publisher:string})[]; upcomingEvents:readonly []; eventCoverage:'unknown'; categoryCoverage:Record<Category,'partial'|'unknown'>};
export type BriefingProjection = ({freshness:{status:'fresh'|'stale';observedAt:string};coverage:'partial';data:HomeData}|{freshness:{status:'unavailable';observedAt:null};coverage:'unknown';data:null}) & {safeReason:'NONE'|'STALE'|'NO_CACHE'|'POLICY_DENIED'|'INVALID_CACHE'|'RUN_FAILED';lastVerifiedSuccess:string|null};
const obj = (v:unknown):v is Record<string,unknown> => typeof v==='object' && v!==null && !Array.isArray(v);
function exact(v:unknown, keys:readonly string[]): v is Record<string,unknown> {
  return obj(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
}
function instant(v:unknown):v is string {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return false;
  const d=new Date(v);return Number.isFinite(d.getTime())&&d.toISOString()===v;
}
function date(v:unknown):v is string {return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&instant(`${v}T00:00:00.000Z`);}
function localDay(utc:string):string|null {
  if(!instant(utc))return null;
  const d=new Date(Date.parse(utc)+330*60_000);return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):null;
}
function plain(v:unknown,max:number):v is string {return typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(v);}
function opaque(v:unknown):v is string {return typeof v==='string'&&v.length<=96&&/^[A-Za-z0-9_-]+$/.test(v)&&!/[^A-Za-z0-9_-]/.test(v);}
function canonical(v:unknown):v is string {
  if(typeof v!=='string'||v.length>220||!/^https:\/\/fixture\.example\/articles\/[A-Za-z0-9_-]+$/.test(v)||/[^A-Za-z0-9_:/.-]/.test(v))return false;
  try {const u=new URL(v);return u.href===v&&u.hostname==='fixture.example'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash;}catch{return false;}
}
function permitted(policy:Policy,now:string):boolean {
  return exact(policy,['mode','enabled','sourceId','revision','validUntil','display','store','ai'])&&policy.mode==='synthetic'&&policy.enabled===true&&policy.sourceId===SOURCE_ID&&Number.isSafeInteger(policy.revision)&&policy.revision>0&&instant(now)&&instant(policy.validUntil)&&policy.validUntil>now&&policy.display===true&&policy.store===true&&policy.ai===false;
}
function item(v:unknown,observedAt:string):Metadata|null {
  if(!exact(v,['externalId','canonicalUrl','title','category','publishedAt','eventDate'])||!opaque(v.externalId)||!canonical(v.canonicalUrl)||!plain(v.title,160)||!CATEGORIES.includes(v.category as Category)||!instant(v.publishedAt)||v.publishedAt>observedAt||Date.parse(observedAt)-Date.parse(v.publishedAt)>48*3600_000||!(v.eventDate===null||date(v.eventDate)))return null;
  const row:Metadata={externalId:v.externalId,canonicalUrl:v.canonicalUrl,title:v.title,category:v.category as Category,publishedAt:v.publishedAt,eventDate:v.eventDate};
  return encoder.encode(JSON.stringify(row)).byteLength<=MAX_RECORD_BYTES?row:null;
}
function rows(v:unknown,observedAt:string):Metadata[]|null {
  if(!Array.isArray(v)||v.length>MAX_RECORDS)return null;
  const byId=new Map<string,Metadata>(),byUrl=new Map<string,Metadata>();
  for(const raw of v){const r=item(raw,observedAt);if(!r)return null;const prevId=byId.get(r.externalId),prevUrl=byUrl.get(r.canonicalUrl);
    if(prevId||prevUrl){if(!prevId||!prevUrl||JSON.stringify(prevId)!==JSON.stringify(r)||JSON.stringify(prevUrl)!==JSON.stringify(r))return null;continue;}
    byId.set(r.externalId,r);byUrl.set(r.canonicalUrl,r);
  }
  return [...byId.values()].sort((a,b)=>a.publishedAt>b.publishedAt?-1:a.publishedAt<b.publishedAt?1:a.externalId<b.externalId?-1:a.externalId>b.externalId?1:0);
}
/** Pure metadata ingestion: accepts an explicitly supplied synthetic JSON fixture, not an HTTP body. */
export function ingestFixture(payload:string,ctx:Context,policy:Policy=DEFAULT_POLICY):IngestResult {
  if(!obj(policy))return {status:'policy_denied',snapshot:null};
  if(policy.mode==='disabled'||policy.enabled!==true)return {status:'disabled',snapshot:null};
  if(!obj(ctx)||!permitted(policy,ctx.now))return {status:'policy_denied',snapshot:null};
  if(!date(ctx.localDate)||localDay(ctx.now)!==ctx.localDate||!instant(ctx.observedAt)||localDay(ctx.observedAt)!==ctx.localDate||ctx.observedAt>ctx.now||typeof payload!=='string'||payload.length>MAX_BYTES||encoder.encode(payload).byteLength>MAX_BYTES)return {status:'invalid_payload',snapshot:null};
  let raw:unknown;try{raw=JSON.parse(payload);}catch{return {status:'invalid_payload',snapshot:null};}
  if(!exact(raw,['sourceId','items'])||raw.sourceId!==SOURCE_ID)return {status:'invalid_payload',snapshot:null};
  const items=rows(raw.items,ctx.observedAt);if(!items)return {status:'invalid_payload',snapshot:null};if(!items.length)return {status:'empty',snapshot:null};
  return {status:'ok',snapshot:{version:1,id:`fixture-${ctx.localDate}`,sourceId:SOURCE_ID,policyRevision:policy.revision,localDate:ctx.localDate,timeZone:'Asia/Kolkata',observedAt:ctx.observedAt,generatedAt:ctx.now,items}};
}
const unavailable=(safeReason:BriefingProjection['safeReason']):BriefingProjection=>({freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null,safeReason,lastVerifiedSuccess:null});
/** Read-only cache projection. Revalidates persisted data and current policy; never fetches a provider. */
export function projectCachedBriefing(snapshot:unknown,ctx:Readonly<{localDate:string;now:string;runFailed:boolean}>,policy:Policy=DEFAULT_POLICY):BriefingProjection {
  if(!obj(ctx)||!permitted(policy,ctx.now))return unavailable('POLICY_DENIED');
  if(!date(ctx.localDate)||localDay(ctx.now)!==ctx.localDate||typeof ctx.runFailed!=='boolean')return unavailable('INVALID_CACHE');
  if(snapshot===null)return unavailable('NO_CACHE');
  if(!exact(snapshot,['version','id','sourceId','policyRevision','localDate','timeZone','observedAt','generatedAt','items'])||snapshot.version!==1||snapshot.sourceId!==SOURCE_ID||snapshot.timeZone!=='Asia/Kolkata'||!date(snapshot.localDate)||snapshot.localDate>ctx.localDate||snapshot.id!==`fixture-${snapshot.localDate}`||!instant(snapshot.generatedAt)||!instant(snapshot.observedAt)||snapshot.observedAt>snapshot.generatedAt||snapshot.generatedAt>ctx.now||localDay(snapshot.generatedAt)!==snapshot.localDate)return unavailable('INVALID_CACHE');
  if(snapshot.policyRevision!==policy.revision)return unavailable('POLICY_DENIED');
  const items=rows(snapshot.items,snapshot.observedAt);if(!items||!items.length)return unavailable('INVALID_CACHE');
  const categoryCoverage=Object.fromEntries(CATEGORIES.map(c=>[c,items.some(x=>x.category===c)?'partial':'unknown'])) as Record<Category,'partial'|'unknown'>;
  const stale=ctx.runFailed||snapshot.localDate!==ctx.localDate||localDay(snapshot.observedAt)!==snapshot.localDate;
  return {freshness:{status:stale?'stale':'fresh',observedAt:snapshot.observedAt},coverage:'partial',safeReason:ctx.runFailed?'RUN_FAILED':stale?'STALE':'NONE',lastVerifiedSuccess:snapshot.generatedAt,data:{digestId:snapshot.id,localDate:snapshot.localDate,timeZone:'Asia/Kolkata',generatedAt:snapshot.generatedAt,headlines:items.slice(0,6).map(x=>({...x,id:`fixture-${x.externalId}`,sourceId:SOURCE_ID,publisher:'Synthetic fixture publisher'})),upcomingEvents:[],eventCoverage:'unknown',categoryCoverage}};
}
