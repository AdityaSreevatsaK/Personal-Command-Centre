// Persistent preferences adapter for authenticated core composition. No default
// owner, authority resolver or production migration is provided. Nothing seeds a
// preference row: an admitted owner without one reads the defaults, and the first
// save creates it.
import {earliestDbTime} from './clock-tolerance';
type Value=string|number|null;
type Row=Record<string,unknown>;
interface Statement {bind(...values:Value[]):Statement}
export interface PreferencesDatabase {prepare(sql:string):Statement;batch(stmts:Statement[]):Promise<readonly {success:boolean;results?:unknown[]}[]>}
export type PreferenceBinding=Readonly<{principal:Readonly<{kind:'owner';ownerId:string;sessionId:string;issuer:string;subject:string;expiresAtMs:number;revoked:boolean}>;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;scopeExpiresAtMs:number}>;
export type PreferenceValues=Readonly<{theme:'light'|'dark';density:'compact'|'comfortable'}>;
export type StoredPreferences=Readonly<PreferenceValues&{revision:number}>;
// Fixed, non-sensitive codes naming which check refused a read.
export type PreferenceReadFailure='BINDING_REJECTED'|'NOT_ADMITTED'|'RESULT_INVALID'|'CLOCK_UNVERIFIED'|'STORAGE_ERROR';
type Report=(reason:PreferenceReadFailure)=>void;
// A save is stored within this time of the check that admitted it, or not at all. The database clock decides.
const UPDATE_MS=15000;
const UNSAVED:StoredPreferences=Object.freeze({theme:'dark',density:'comfortable',revision:1});
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const identity=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(x);
const integer=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const row=(x:unknown):x is Row=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const values=(x:unknown):x is PreferenceValues=>row(x)&&(x.theme==='light'||x.theme==='dark')&&(x.density==='compact'||x.density==='comfortable');
// Exact live auth row, current owner authority and local scope mirror checked in
// the same statement as the preference read/CAS. The caller must supply current
// independently verified recovery/config/recipient scope, never browser claims.
const gate=`EXISTS(SELECT 1 FROM auth_session s JOIN auth_owner_authority a ON a.owner=s.owner AND a.issuer=s.issuer AND a.subject=s.subject AND a.epoch=s.epoch JOIN app_owner_scope b ON b.owner=s.owner AND b.authority_epoch=s.epoch WHERE s.owner=? AND s.session_id=? AND s.issuer=? AND s.subject=? AND s.epoch=? AND s.expires_at=? AND s.revoked=0 AND s.issued_at<=${dbNow} AND ${dbNow}>=? AND s.expires_at>${dbNow} AND ${dbNow}<? AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND b.enabled=1 AND b.reconciled=1)`;
function argumentsFor(ctx:PreferenceBinding,now:number):Value[]|null{
 const p=ctx.principal;
 if(p.kind!=='owner'||p.revoked!==false||!opaque(p.ownerId)||!opaque(p.sessionId)||!identity(p.issuer)||!identity(p.subject)||!opaque(ctx.recipientScope)||!integer(ctx.authorityEpoch)||!integer(ctx.recoveryEpoch)||!integer(ctx.configRevision)||!integer(now,0)||!integer(ctx.requestNowMs,0)||ctx.requestNowMs>now||!integer(p.expiresAtMs)||p.expiresAtMs<=now||!integer(ctx.scopeExpiresAtMs)||ctx.scopeExpiresAtMs<=now||ctx.scopeExpiresAtMs>p.expiresAtMs)return null;
 return [p.ownerId,p.sessionId,p.issuer,p.subject,ctx.authorityEpoch,p.expiresAtMs,earliestDbTime(now),ctx.scopeExpiresAtMs,ctx.recipientScope,ctx.recoveryEpoch,ctx.configRevision];
}
function project(r:unknown):StoredPreferences|null{
 if(!row(r)||!integer(r.revision)||!values(r))return null;
 return Object.freeze({theme:r.theme,density:r.density,revision:(r as Row).revision as number});
}
export function createPreferencesStorage(db:PreferencesDatabase,clock:()=>number=Date.now){
 async function one(sql:string,args:Value[]):Promise<Row|null>{
  const out=await db.batch([db.prepare(sql).bind(...args)]),r=out[0];
  if(out.length!==1||r?.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('invalid response');
  if(r.results.length===0)return null;if(!row(r.results[0]))throw Error('invalid row');return r.results[0];
 }
 async function readAt(ctx:PreferenceBinding,now:number,report?:Report):Promise<StoredPreferences|null>{
  const refuse=(reason:PreferenceReadFailure)=>{report?.(reason);return null;};
  const args=argumentsFor(ctx,now);if(!args)return refuse('BINDING_REJECTED');
  // No row back means the gate refused; a null owner means admitted with nothing saved.
  const found=await one(`SELECT p.owner,p.theme,p.density,p.revision FROM (SELECT 1) LEFT JOIN app_preferences p ON p.owner=? WHERE ${gate}`,[ctx.principal.ownerId,...args]);
  if(!found)return refuse('NOT_ADMITTED');
  const r=found.owner===null?UNSAVED:project(found);if(!r)return refuse('RESULT_INVALID');
  const end=clock();return integer(end,0)&&end>=now&&end<ctx.scopeExpiresAtMs?r:refuse('CLOCK_UNVERIFIED');
 }
 return Object.freeze({
  async read(input:PreferenceBinding,report?:Report):Promise<StoredPreferences|null>{try{return await readAt(structuredClone(input),clock(),report);}catch{report?.('STORAGE_ERROR');return null;}},
  async update(input:PreferenceBinding,expected:number,requested:PreferenceValues):Promise<{ok:true;data:StoredPreferences}|{ok:false;code:'INVALID_INPUT'|'PRECONDITION_FAILED'|'UNAVAILABLE'}>{
   try{
    const ctx={...structuredClone(input),scopeExpiresAtMs:Math.min(input.scopeExpiresAtMs,input.requestNowMs+UPDATE_MS)},v=structuredClone(requested),now=clock(),args=argumentsFor(ctx,now);
    if(!args)return {ok:false,code:'UNAVAILABLE'};
    if(!integer(expected)||!values(v)||Object.keys(v).length!==2)return {ok:false,code:'INVALID_INPUT'};
    // No-op save returns the current revision; changed values increment it once.
    let changedRow=await one(`UPDATE app_preferences SET theme=?,density=?,revision=revision+CASE WHEN theme IS NOT ? OR density IS NOT ? THEN 1 ELSE 0 END WHERE owner=? AND revision=? AND revision<9007199254740991 AND ${gate} RETURNING theme,density,revision`,[v.theme,v.density,v.theme,v.density,ctx.principal.ownerId,expected,...args]);
    // An owner with nothing saved holds revision 1: create the row under the same gate.
    if(changedRow===null&&expected===UNSAVED.revision)changedRow=await one(`INSERT INTO app_preferences(owner,theme,density,revision) SELECT ?,?,?,? WHERE ${gate} ON CONFLICT(owner) DO NOTHING RETURNING theme,density,revision`,[ctx.principal.ownerId,v.theme,v.density,v.theme===UNSAVED.theme&&v.density===UNSAVED.density?expected:expected+1,...args]);
    const changed=project(changedRow);if(changedRow!==null&&(!changed||changed.theme!==v.theme||changed.density!==v.density||(changed.revision!==expected&&changed.revision!==expected+1)))return {ok:false,code:'UNAVAILABLE'};
    const end=clock();if(!integer(end,0)||end<now||end>=ctx.scopeExpiresAtMs)return {ok:false,code:'UNAVAILABLE'};
    if(changed)return {ok:true,data:changed};
    // A zero-row CAS is not a terminal effect receipt. A fresh authorised read
    // can identify a revision conflict; transport failure remains unavailable.
    const current=await readAt(ctx,end);return {ok:false,code:current&&current.revision!==expected?'PRECONDITION_FAILED':'UNAVAILABLE'};
   }catch{return {ok:false,code:'UNAVAILABLE'};}
  }
 });
}
