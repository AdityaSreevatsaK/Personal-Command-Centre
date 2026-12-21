import {FEEDS,importRecordedPublic,importFestivalCalendar,projectPublic,civil,type Source,type SourcePolicy,type SourceBatch,type PublicHeadline,type FestivalRow} from './public-feeds.ts';
import type {RequestBinding} from './persistent-store.ts';
export type Acquisition='recorded_public'|'feed';
type NewsAdmission=Readonly<{source:Source;digest:string;policy:SourcePolicy;acquisition:Acquisition}>;
type CalendarAdmission=Readonly<{digest:string;revision:number;validUntil:string;display:true;store:true}>;
export type V2Admission=Readonly<{ownerScope:string;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;purgeEpoch:number;stateRevision:number;authorityExpiresAtMs:number;retainFromLocalDate:string;purgedThroughLocalDate:string|null;reconciled:true;revoked:false;runFailed:boolean;news:readonly NewsAdmission[];calendar:CalendarAdmission|null}>;
export type V2SnapshotRow=Readonly<{key:Source|'calendar';digest:string;snapshotJson:string}>;
// Host owns the single bounded primary SELECT and independently current admission.
// It must enforce exact request session/scope/authority/deadline and expected row inventory
// in that statement, never construct expected digests from the restored rows.
export interface PublicV2Port {readAuthority(binding:RequestBinding,signal:AbortSignal):Promise<unknown>;readExact(binding:RequestBinding,admission:V2Admission,signal:AbortSignal):Promise<unknown>}
const enc=new TextEncoder();
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const identity=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000-330*60000;
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const day=(n:number)=>new Date(n+330*60000).toISOString().slice(0,10);
// Independent V2 is unchanged. Personal newsreader publisher licences do not grant private recovery/admission.
const source=(v:unknown):v is Source=>typeof v==='string'&&['pib','un-geneva','arxiv-ai','arxiv-se','nist-it'].includes(v)&&Object.hasOwn(FEEDS,v);
const bindingValid=(b:RequestBinding,n:number)=>ms(n)&&b.principal.kind==='owner'&&b.principal.revoked===false&&opaque(b.principal.ownerId)&&opaque(b.principal.sessionId)&&identity(b.principal.issuer)&&identity(b.principal.subject)&&opaque(b.recipientScope)&&positive(b.authorityEpoch)&&positive(b.recoveryEpoch)&&positive(b.configRevision)&&ms(b.requestNowMs)&&b.requestNowMs<=n&&ms(b.scopeExpiresAtMs)&&ms(b.principal.expiresAtMs)&&b.scopeExpiresAtMs<=b.principal.expiresAtMs&&n<b.scopeExpiresAtMs;
function canonicalPolicy(v:unknown,s:Source,now:number):SourcePolicy|null{
 if(!exact(v,['source','revision','validUntil','display','store','firstPartyMetadataOnly','allowFetch','allowAI'])||v.source!==s||!positive(v.revision)||!instant(v.validUntil)||Date.parse(v.validUntil)<=now||v.display!==true||v.store!==true||v.firstPartyMetadataOnly!==true||typeof v.allowFetch!=='boolean'||v.allowAI!==false)return null;
 return {source:s,revision:v.revision,validUntil:v.validUntil,display:true,store:true,firstPartyMetadataOnly:true,allowFetch:v.allowFetch,allowAI:false};
}
function authority(v:unknown,b:RequestBinding,n:number):V2Admission|null{
 if(!bindingValid(b,n)||!exact(v,['ownerScope','recipientScope','authorityEpoch','recoveryEpoch','configRevision','purgeEpoch','stateRevision','authorityExpiresAtMs','retainFromLocalDate','purgedThroughLocalDate','reconciled','revoked','runFailed','news','calendar'])||v.ownerScope!==b.principal.ownerId||v.recipientScope!==b.recipientScope||v.authorityEpoch!==b.authorityEpoch||v.recoveryEpoch!==b.recoveryEpoch||v.configRevision!==b.configRevision||!positive(v.purgeEpoch)||!positive(v.stateRevision)||!ms(v.authorityExpiresAtMs)||v.authorityExpiresAtMs<=n||!civil(v.retainFromLocalDate)||v.retainFromLocalDate>day(n)||!(v.purgedThroughLocalDate===null||civil(v.purgedThroughLocalDate))||v.reconciled!==true||v.revoked!==false||typeof v.runFailed!=='boolean'||!Array.isArray(v.news)||v.news.length>4)return null;
 const news:NewsAdmission[]=[];
 for(const x of v.news){if(!exact(x,['source','digest','policy','acquisition'])||!source(x.source)||!hex(x.digest)||(x.acquisition!=='recorded_public'&&x.acquisition!=='feed')||news.some(y=>y.source===x.source))return null;const p=canonicalPolicy(x.policy,x.source,n);if(!p)return null;news.push({source:x.source,digest:x.digest,policy:p,acquisition:x.acquisition});}
 news.sort((a,b)=>a.source.localeCompare(b.source));
 let calendar:CalendarAdmission|null=null;const c=v.calendar;
 if(c!==null){if(!exact(c,['digest','revision','validUntil','display','store'])||!hex(c.digest)||!positive(c.revision)||!instant(c.validUntil)||Date.parse(c.validUntil)<=n||c.display!==true||c.store!==true)return null;calendar={digest:c.digest,revision:c.revision,validUntil:c.validUntil,display:true,store:true};}
 return {ownerScope:b.principal.ownerId,recipientScope:b.recipientScope,authorityEpoch:b.authorityEpoch,recoveryEpoch:b.recoveryEpoch,configRevision:b.configRevision,purgeEpoch:v.purgeEpoch,stateRevision:v.stateRevision,authorityExpiresAtMs:v.authorityExpiresAtMs,retainFromLocalDate:v.retainFromLocalDate,purgedThroughLocalDate:v.purgedThroughLocalDate,reconciled:true,revoked:false,runFailed:v.runFailed,news,calendar};
}
async function digestBytes(s:string,limit:number):Promise<string|null>{if(s.length>limit||/[\p{Cs}]/u.test(s))return null;const bytes=enc.encode(s);if(bytes.length>limit)return null;return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');}
const retained=(observedAt:string,a:V2Admission,n:number)=>instant(observedAt)&&Date.parse(observedAt)<=n&&day(Date.parse(observedAt))>=a.retainFromLocalDate&&(a.purgedThroughLocalDate===null||day(Date.parse(observedAt))>a.purgedThroughLocalDate);
// Re-normalise all untrusted rows with the original adapter; compare every field.
function decodeBatch(v:unknown,p:SourcePolicy,now:string):SourceBatch|null{
 if(!exact(v,['policy','observedAt','items'])||!instant(v.observedAt)||v.observedAt>now||!Array.isArray(v.items)||v.items.length<1||v.items.length>4)return null;
 const q=canonicalPolicy(v.policy,p.source,Date.parse(now));if(!q||JSON.stringify(q)!==JSON.stringify(p))return null;
 const keys=['id','source','title','category','date','dateKind','publisher','url','kind','observedAt'] as const;
 const inputs:unknown[]=[];
 for(const x of v.items){if(!exact(x,keys))return null;inputs.push({title:x.title,url:x.url,date:x.date});}
 const normalized=importRecordedPublic(p.source,inputs,p,v.observedAt,now);if(!normalized)return null;
 for(let i=0;i<normalized.items.length;i++){const original=v.items[i],expected=normalized.items[i]!;if(keys.some(k=>original[k]!==expected[k]))return null;}
 return normalized;
}
export type V2VerifiedState=Readonly<{ownerScope:string;admission:V2Admission;batches:readonly SourceBatch[];calendar:Readonly<{observedAt:string;rows:readonly FestivalRow[]}>|null}>;
async function decodeRows(rows:unknown,a:V2Admission,n:number):Promise<V2VerifiedState|null>{
 if(!Array.isArray(rows)||rows.length!==a.news.length+(a.calendar?1:0)||rows.length>5)return null;
 const batches:SourceBatch[]=[];let calendar:V2VerifiedState['calendar']=null;const seen=new Set<string>();
 for(const row of rows){if(!exact(row,['key','digest','snapshotJson'])||typeof row.key!=='string'||seen.has(row.key)||!hex(row.digest)||typeof row.snapshotJson!=='string')return null;seen.add(row.key);
  if(row.key==='calendar'){
   if(!a.calendar||row.digest!==a.calendar.digest||await digestBytes(row.snapshotJson,32768)!==row.digest)return null;
   const v:unknown=JSON.parse(row.snapshotJson);if(!exact(v,['observedAt','rows'])||!instant(v.observedAt)||!retained(v.observedAt,a,n))return null;
   const events=importFestivalCalendar(v.rows);if(!events)return null;calendar={observedAt:v.observedAt,rows:events};
  }else{
   const expected=a.news.find(x=>x.source===row.key);if(!expected||row.digest!==expected.digest||await digestBytes(row.snapshotJson,8192)!==row.digest)return null;
   const v=decodeBatch(JSON.parse(row.snapshotJson),expected.policy,new Date(n).toISOString());if(!v||!retained(v.observedAt,a,n))return null;batches.push(v);
  }
 }
 return {ownerScope:a.ownerScope,admission:a,batches,calendar};
}
export type V2Headline=PublicHeadline&Readonly<{acquisition:Acquisition}>;
export type V2Projection<T>=Readonly<{freshness:Readonly<{status:'fresh'|'stale';observedAt:string}>;coverage:'partial';data:T}>|Readonly<{freshness:Readonly<{status:'unavailable';observedAt:null}>;coverage:'unknown';data:null}>;
export type V2View=Readonly<{version:2;briefing:V2Projection<Readonly<{categories:ReturnType<typeof projectPublic>['categories'];items:readonly V2Headline[]}>>;calendar:V2Projection<readonly FestivalRow[]>}>;
const unavailable=()=>({freshness:{status:'unavailable' as const,observedAt:null},coverage:'unknown' as const,data:null});
export interface V2BoundStore {readVerified(scope:string):Promise<V2VerifiedState|null>;recheckCurrent():Promise<boolean>;validAt(now:number,projectedAt:number):boolean}
export function createPublicV2ReadStore(port:PublicV2Port,input:RequestBinding,signal:AbortSignal,clock:()=>number=Date.now):V2BoundStore{
 const p=input.principal;const b:RequestBinding=Object.freeze({principal:Object.freeze({kind:p.kind,ownerId:p.ownerId,sessionId:p.sessionId,issuer:p.issuer,subject:p.subject,expiresAtMs:p.expiresAtMs,revoked:p.revoked}),recipientScope:input.recipientScope,authorityEpoch:input.authorityEpoch,recoveryEpoch:input.recoveryEpoch,configRevision:input.configRevision,requestNowMs:input.requestNowMs,scopeExpiresAtMs:input.scopeExpiresAtMs});let used=false,accepted:V2Admission|null=null,last=0,acceptedDay:string|null=null;
 const valid=(n:number)=>!!accepted&&!signal.aborted&&bindingValid(b,n)&&n>=last&&acceptedDay===day(n)&&n<accepted.authorityExpiresAtMs&&accepted.news.every(x=>Date.parse(x.policy.validUntil)>n)&&(!accepted.calendar||Date.parse(accepted.calendar.validUntil)>n);
 return Object.freeze({async readVerified(scope:string){if(used||scope!==b.principal.ownerId||signal.aborted)return null;used=true;try{
  const start=clock();if(!bindingValid(b,start))return null;const raw=await port.readAuthority(b,signal),queryAt=clock();if(signal.aborted||queryAt<start)return null;const a=authority(raw,b,queryAt);if(!a)return null;
  // Do not pass mutable authority objects to a host callback.
  const frozen=Object.freeze({...a,news:Object.freeze(a.news.map(x=>Object.freeze({...x,policy:Object.freeze({...x.policy})}))),calendar:a.calendar?Object.freeze({...a.calendar}):null});
  const rows=await port.readExact(b,frozen,signal),decodedAt=clock();if(signal.aborted||decodedAt<queryAt||!authority(a,b,decodedAt))return null;
  const state=await decodeRows(rows,a,decodedAt);if(!state)return null;const afterRaw=await port.readAuthority(b,signal),end=clock(),after=authority(afterRaw,b,end);
  if(signal.aborted||end<decodedAt||!after||JSON.stringify(after)!==JSON.stringify(a)||day(end)!==day(queryAt))return null;accepted=after;last=end;acceptedDay=day(end);return state;
 }catch{return null;}},async recheckCurrent(){if(!accepted)return false;try{const raw=await port.readAuthority(b,signal),end=clock(),next=authority(raw,b,end);if(!valid(end)||!next||JSON.stringify(next)!==JSON.stringify(accepted)){accepted=null;return false;}last=end;return true;}catch{accepted=null;return false;}},validAt(now:number,projectedAt:number){return valid(now)&&ms(projectedAt)&&projectedAt>=b.requestNowMs&&now>=projectedAt&&day(now)===day(projectedAt);}});
}
// Compose with the existing readAuthenticatedIntelligence generic request wrapper.
export async function readPublicV2(store:Pick<V2BoundStore,'readVerified'>,ownerScope:string,now:string,localDay:string):Promise<V2View>{
 const empty:V2View={version:2,briefing:unavailable(),calendar:unavailable()};try{if(!instant(now)||day(Date.parse(now))!==localDay)return empty;const state=await store.readVerified(ownerScope);if(!state||state.ownerScope!==ownerScope)return empty;
 const a=state.admission,n=Date.parse(now);if(n>=a.authorityExpiresAtMs||a.news.some(x=>Date.parse(x.policy.validUntil)<=n)||(a.calendar&&Date.parse(a.calendar.validUntil)<=n))return empty;
 const projected=projectPublic(state.batches,a.news.map(x=>x.policy),now,a.runFailed);const briefing:V2View['briefing']=projected.freshness==='unavailable'||projected.observedAt===null?unavailable():{freshness:{status:projected.freshness,observedAt:projected.observedAt},coverage:'partial',data:{categories:projected.categories,items:projected.items.map(x=>({...x,acquisition:a.news.find(y=>y.source===x.source)!.acquisition}))}};
 const c=state.calendar,calendar:V2View['calendar']=!c?unavailable():{freshness:{status:a.runFailed||day(Date.parse(c.observedAt))!==localDay?'stale':'fresh',observedAt:c.observedAt},coverage:'partial',data:c.rows};return {version:2,briefing,calendar};
 }catch{return empty;}
}
// Validate a refresh candidate before handing it to S01's existing atomic admission.
// Current policy/prior digest supplied by independent authority, never the primary row.
// Returned row is not a write receipt; no ledger, no retries, no persistence.
export async function checkPublicV2Refresh(candidate:unknown,current:SourcePolicy,expectedPriorDigest:string|null,now:string):Promise<Readonly<{row:V2SnapshotRow;expectedPriorDigest:string|null;policyRevision:number;observedAt:string}>|null>{try{
 if(!instant(now)||!source(current.source)||!(expectedPriorDigest===null||hex(expectedPriorDigest))||!exact(candidate,['source','policyRevision','expectedPriorDigest','snapshotJson','candidateDigest','observedAt'])||candidate.source!==current.source||candidate.policyRevision!==current.revision||candidate.expectedPriorDigest!==expectedPriorDigest||!hex(candidate.candidateDigest)||typeof candidate.snapshotJson!=='string'||!instant(candidate.observedAt)||candidate.observedAt>now||day(Date.parse(candidate.observedAt))!==day(Date.parse(now)))return null;
 const p=canonicalPolicy(current,current.source,Date.parse(now));if(!p||!p.allowFetch||await digestBytes(candidate.snapshotJson,8192)!==candidate.candidateDigest)return null;
 const b=decodeBatch(JSON.parse(candidate.snapshotJson),p,now);if(!b||b.observedAt!==candidate.observedAt)return null;
 return Object.freeze({row:Object.freeze({key:p.source,digest:candidate.candidateDigest,snapshotJson:candidate.snapshotJson}),expectedPriorDigest,policyRevision:p.revision,observedAt:b.observedAt});
 }catch{return null;}}

// NIST admission must re-check the independently current reviewed metadata, not
// only the self-consistent candidate or its source-policy revision. The host
// still owns review identity, rights, scope/fence, and atomic invalidation.
// No provider request or receipt is produced here.
export async function checkReviewedNistV2Refresh(candidate:unknown,current:SourcePolicy,expectedPriorDigest:string|null,review:unknown,clock:()=>number):ReturnType<typeof checkPublicV2Refresh>{try{
 const c=structuredClone(candidate),pinned=structuredClone(current),capture=structuredClone(review),start=clock();
 if(!ms(start)||pinned.source!=='nist-it'||!exact(capture,['policy','reviewedAt','validUntil','rows'])||!instant(capture.reviewedAt)||!instant(capture.validUntil)||Date.parse(capture.reviewedAt)>start||Date.parse(capture.validUntil)<=start||capture.reviewedAt>=capture.validUntil)return null;
 const p=canonicalPolicy(pinned,'nist-it',start),q=canonicalPolicy(capture.policy,'nist-it',start);
 if(!p||!q||!p.allowFetch||JSON.stringify(p)!==JSON.stringify(q)||capture.validUntil>p.validUntil)return null;
 const approved=importRecordedPublic('nist-it',capture.rows,p,capture.reviewedAt,new Date(start).toISOString());
 if(!approved)return null;
 const checked=await checkPublicV2Refresh(c,p,expectedPriorDigest,new Date(start).toISOString()),end=clock();
 if(!checked||!ms(end)||end<start||day(end)!==day(start)||end>=Math.min(Date.parse(capture.validUntil),Date.parse(p.validUntil))||checked.observedAt<capture.reviewedAt)return null;
 const batch=decodeBatch(JSON.parse(checked.row.snapshotJson),p,new Date(end).toISOString());
 if(!batch||batch.items.some(item=>!approved.items.some(row=>row.id===item.id&&row.title===item.title&&row.url===item.url&&row.date===item.date)))return null;
 return checked;
 }catch{return null;}}
