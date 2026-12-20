// Owner-scoped, persistent shortcut preferences. Only the shared guard executes writes.
// The directory port must be the independently retained, current gateway reader.
export type Ref=Readonly<{id:string;revision:number}>;
export type Preferences=Readonly<{revision:number;favourites:readonly Ref[];recent:readonly Ref[]}>;
export type Binding=Readonly<{ownerId:string;sessionId:string;issuer:string;subject:string;sessionExpiresAtMs:number;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;expiresAtMs:number}>;
export type Command=Readonly<{kind:'toggle-favourite'|'launch';link:Ref}>|Readonly<{kind:'clear-recent'}>;
export type Row=Readonly<{revision:number;favourites:string;recent:string}>;
export type Read=Readonly<{preferences:Preferences;admission:'clear'|'blocked'}>;
export type Proof=Readonly<{bindingKey:string;sourceKey:string;revision:number;allowed:true;observedAtMs:number;validUntilMs:number}>;
export interface ReadPort {
 current():Promise<Binding|null>;
 directory(binding:Binding):Promise<readonly Ref[]|null>;
 // Primary read must check exact current session/recipient/epochs and expiry in the same statement.
 row(binding:Binding):Promise<Row|null>;
 retention(binding:Binding,sourceKey:string,revision:number,signal:AbortSignal):Promise<Proof|null>;
}
export type Plan=Readonly<{binding:Binding;sourceKey:string;attemptKey:string;digest:string;command:Command;expectedRevision:number;directory:readonly Ref[];before:Row;after:Row;effect:Readonly<{sql:string;bindings:readonly (string|number)[]}>|null}>;
export type Outcome=Readonly<{attemptKey:string;outcome:'committed'|'not-applied'|'unresolved'}>;
export interface SharedGuard {
 admission(binding:Binding):Promise<'clear'|'blocked'>;
 // MUST atomically revalidate capture, full preimage, current directory and metadata retention,
 // live authority, shared owner admission and one-use execution, receipt and mutation epoch.
 commit(plan:Plan):Promise<Outcome>;
 reconcile(binding:Binding,attemptKey:string):Promise<Outcome>;
}
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const identity=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(x);
const integer=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const eq=(a:Ref,b:Ref)=>a.id===b.id&&a.revision===b.revision;
function ref(x:unknown):Ref|null {return object(x)&&Object.keys(x).length===2&&opaque(x.id)&&integer(x.revision)?Object.freeze({id:x.id,revision:x.revision}):null;}
function refs(x:unknown,limit:number):readonly Ref[]|null{
 if(!Array.isArray(x)||x.length>limit)return null;
 const out:Ref[]=[],seen=new Set<string>();for(const v of x){const r=ref(v);if(!r||seen.has(r.id))return null;seen.add(r.id);out.push(r);}return Object.freeze(out);
}
function parse(x:unknown,limit:number){if(typeof x!=='string'||x.length>65536)return null;try{const r=refs(JSON.parse(x),limit);return r&&JSON.stringify(r)===x?r:null;}catch{return null;}}
function decode(row:Row):Preferences|null{
 if(!object(row)||Object.keys(row).length!==3||!integer(row.revision))return null;
 const favourites=parse(row.favourites,300),recent=parse(row.recent,20);return favourites&&recent?Object.freeze({revision:row.revision,favourites,recent}):null;
}
function bindingCopy(b:Binding|null,now:number):Binding|null{
 if(!b||!opaque(b.ownerId)||!opaque(b.sessionId)||!identity(b.issuer)||!identity(b.subject)||!integer(b.sessionExpiresAtMs)||!integer(b.requestNowMs,0)||b.requestNowMs>now||!opaque(b.recipientScope)||!integer(b.authorityEpoch)||!integer(b.recoveryEpoch)||!integer(b.configRevision)||!integer(now,0)||!integer(b.expiresAtMs)||b.expiresAtMs<=now||b.expiresAtMs>b.sessionExpiresAtMs)return null;
 return Object.freeze({ownerId:b.ownerId,sessionId:b.sessionId,issuer:b.issuer,subject:b.subject,sessionExpiresAtMs:b.sessionExpiresAtMs,requestNowMs:b.requestNowMs,recipientScope:b.recipientScope,authorityEpoch:b.authorityEpoch,recoveryEpoch:b.recoveryEpoch,configRevision:b.configRevision,expiresAtMs:b.expiresAtMs});
}
export const bindingKey=(b:Binding)=>JSON.stringify([b.ownerId,b.sessionId,b.issuer,b.subject,b.sessionExpiresAtMs,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.expiresAtMs]);
export const sourceKey=(b:Binding)=>JSON.stringify([b.ownerId,'gateway-shortcuts','preferences']);
function command(x:unknown):Command|null{
 if(!object(x))return null;if(x.kind==='clear-recent'&&Object.keys(x).length===1)return Object.freeze({kind:x.kind});
 if((x.kind==='launch'||x.kind==='toggle-favourite')&&Object.keys(x).length===2){const l=ref(x.link);if(l)return Object.freeze({kind:x.kind,link:l});}return null;
}
function project(p:Preferences,d:readonly Ref[]):Preferences{
 const present=(r:Ref)=>d.some(l=>eq(l,r));return Object.freeze({revision:p.revision,favourites:Object.freeze(p.favourites.filter(present)),recent:Object.freeze(p.recent.filter(present))});
}
const serial=(p:Preferences):Row=>Object.freeze({revision:p.revision,favourites:JSON.stringify(p.favourites),recent:JSON.stringify(p.recent)});
const UPDATE='UPDATE gateway_shortcut_preferences SET revision=?,favourites=?,recent=? WHERE owner_id=? AND revision=? AND favourites=? AND recent=?';
// Read-only primary adapter; bound SQL checks authority, metadata retention and scope
// in the same statement. An independent proof and second read remain required.
export interface PrimaryStatement {bind(...values:(string|number)[]):PrimaryStatement;all<T>():Promise<{results:T[]}>}
export interface PrimaryDatabase {prepare(sql:string):PrimaryStatement}
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const PRIMARY=`SELECT p.revision,CASE WHEN typeof(p.favourites)='text' AND length(CAST(p.favourites AS BLOB))<=65536 THEN p.favourites END AS favourites,CASE WHEN typeof(p.recent)='text' AND length(CAST(p.recent AS BLOB))<=65536 THEN p.recent END AS recent FROM gateway_shortcut_preferences p JOIN auth_session s ON s.owner=p.owner_id JOIN auth_owner_authority a ON a.owner=s.owner AND a.issuer=s.issuer AND a.subject=s.subject AND a.epoch=s.epoch JOIN app_owner_scope b ON b.owner=s.owner AND b.authority_epoch=s.epoch JOIN tx_retention t ON t.source_key=? AND t.owner=s.owner AND t.recipient=b.recipient AND t.recovery_epoch=b.recovery_epoch AND t.allowed=1 WHERE s.owner=? AND s.session_id=? AND s.issuer=? AND s.subject=? AND s.epoch=? AND s.expires_at=? AND s.revoked=0 AND s.issued_at>=0 AND s.issued_at<=${dbNow} AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND b.enabled=1 AND b.reconciled=1 AND ${dbNow}>=? AND ${dbNow}<s.expires_at AND ${dbNow}<? LIMIT 2`;
export function createPrimaryShortcutRowReader(db:PrimaryDatabase,clock:()=>number=Date.now){
 return async(input:Binding):Promise<Row|null>=>{try{
  const now=clock(),b=bindingCopy(input,now);if(!b)return null;
  const result=await db.prepare(PRIMARY).bind(sourceKey(b),b.ownerId,b.sessionId,b.issuer,b.subject,b.authorityEpoch,b.sessionExpiresAtMs,b.recipientScope,b.recoveryEpoch,b.configRevision,now,b.expiresAtMs).all<Row>();
  const end=clock();if(!integer(end,0)||end<now||!bindingCopy(b,end)||!Array.isArray(result.results)||result.results.length!==1)return null;
  const row=result.results[0],p=row&&decode(row);return p?serial(p):null;
 }catch{return null;}};
}
export function createShortcutPreferences(port:ReadPort,guard:SharedGuard,clock:()=>number=Date.now){
 const current=async()=>bindingCopy(await port.current(),clock());
 const still=async(b:Binding)=>{const x=await current();return !!x&&bindingKey(x)===bindingKey(b);};
 async function snapshot(b:Binding){
  if(!await still(b))return null;
  const d=refs(await port.directory(b),300),r=await port.row(b),p=r&&decode(r);if(!d||!r||!p||!await still(b))return null;
  const before=serial(p),start=clock();if(!integer(start,0)||start>=b.expiresAtMs)return null;
  const signal=AbortSignal.timeout(Math.min(5000,b.expiresAtMs-start)),key=sourceKey(b),proof=await port.retention(b,key,p.revision,signal),observed=clock();
  if(signal.aborted||!proof||Object.keys(proof).length!==6||proof.bindingKey!==bindingKey(b)||proof.sourceKey!==key||proof.revision!==p.revision||proof.allowed!==true||!integer(observed,0)||observed<start||!integer(proof.observedAtMs,0)||proof.observedAtMs<start||proof.observedAtMs>observed||!integer(proof.validUntilMs)||proof.validUntilMs<=observed||proof.validUntilMs>b.expiresAtMs)return null;
  const until=proof.validUntilMs;if(!await still(b))return null;
  const d2=refs(await port.directory(b),300),r2=await port.row(b),p2=r2&&decode(r2);
  if(!d2||!p2||JSON.stringify(d2)!==JSON.stringify(d)||JSON.stringify(serial(p2))!==JSON.stringify(before)||!await still(b))return null;
  const end=clock();if(signal.aborted||!integer(end,0)||end<observed||end>=until)return null;
  return Object.freeze({before,directory:d,preferences:project(p,d)});
 }
 async function readBound(b:Binding):Promise<Read|null>{
  const admission=await guard.admission(b);if(admission!=='clear'&&admission!=='blocked')return null;
  const s=await snapshot(b);return s?Object.freeze({preferences:s.preferences,admission}):null;
 }
 async function read():Promise<Read|null>{try{const b=await current();return b?await readBound(b):null;}catch{return null;}}
 async function plan(attemptKey:unknown,expectedRevision:unknown,raw:unknown):Promise<Plan|null>{
  try{
   const c=command(raw),b=await current();if(!c||!b||!opaque(attemptKey)||!integer(expectedRevision))return null;
   const s=await snapshot(b);if(!s||s.before.revision!==expectedRevision)return null;
   const p=s.preferences;let favourites=p.favourites,recent=p.recent;
   if(c.kind==='clear-recent')recent=[];
   else {const link=c.link;if(!s.directory.some(l=>eq(l,link)))return null;
    if(c.kind==='toggle-favourite')favourites=favourites.some(l=>eq(l,link))?favourites.filter(l=>!eq(l,link)):[...favourites,link];
    else recent=[link,...recent.filter(l=>!eq(l,link))].slice(0,20);
   }
   const next={revision:expectedRevision,favourites,recent},encoded=serial(next),changed=encoded.favourites!==s.before.favourites||encoded.recent!==s.before.recent;
   if(changed&&expectedRevision===Number.MAX_SAFE_INTEGER)return null;
   const after=serial({...next,revision:expectedRevision+(changed?1:0)}),key=sourceKey(b);
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['gateway-shortcuts-v1',bindingKey(b),key,attemptKey,expectedRevision,c])));
   const digest=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
   if(!await still(b))return null;
   const effect=changed?Object.freeze({sql:UPDATE,bindings:Object.freeze([after.revision,after.favourites,after.recent,b.ownerId,s.before.revision,s.before.favourites,s.before.recent])}):null;
   return Object.freeze({binding:b,sourceKey:key,attemptKey,digest,command:c,expectedRevision,directory:s.directory,before:s.before,after,effect});
  }catch{return null;}
 }
 const unresolved=(attemptKey:string)=>Object.freeze({attemptKey,outcome:'unresolved' as const});
 async function finish(b:Binding,key:string,o:Outcome){
  if(!o||o.attemptKey!==key||(o.outcome!=='committed'&&o.outcome!=='not-applied')||!await still(b))return unresolved(key);
  const snapshot=await readBound(b);return snapshot?Object.freeze({attemptKey:key,outcome:o.outcome,snapshot}):unresolved(key);
 }
 async function submit(key:unknown,revision:unknown,raw:unknown){const k=opaque(key)?key:'';try{const p=await plan(key,revision,raw);return p?await finish(p.binding,k,await guard.commit(p)):unresolved(k);}catch{return unresolved(k);}}
 async function reconcile(key:unknown){const k=opaque(key)?key:'';try{const b=await current();return b&&k?await finish(b,k,await guard.reconcile(b,k)):unresolved(k);}catch{return unresolved(k);}}
 return Object.freeze({read,plan,submit,reconcile});
}
