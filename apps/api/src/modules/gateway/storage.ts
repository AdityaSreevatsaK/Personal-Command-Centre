import {apply,httpsUrl,LIMITS,type Command,type Directory,type Failure,type Category} from './domain';
import {projectDirectory,type ViewScope} from './view-acceptance';
import {PRIMARY_GATEWAY_ROWS,primaryArguments,bindingIdentity,approvedRows,type GatewayPrimaryBinding} from './primary-read';
import {retainedSnapshot,type RetentionPort} from './retained-snapshot';
export type GatewayRetentionProof=RetentionPort<GatewayPrimaryBinding>;

// Proposed namespaced table; S01 owns migration, primary DB, field approval and atomic guard.
export interface GatewayStatement {bind(...values:unknown[]):GatewayStatement;all<T>():Promise<{results:T[]}>}
export interface GatewayDatabase {prepare(sql:string):GatewayStatement}
export interface GatewayAuthority {current():Promise<GatewayPrimaryBinding|null>}
export type GatewayRead=Readonly<{scope:ViewScope;projection:unknown;writeAdmission:'clear'|'blocked';importReady?:true;rollbackKey?:string|null}>;
export type GatewayOutcome=Readonly<{attemptKey:string;outcome:'unresolved'}>|Readonly<{attemptKey:string;outcome:'committed'|'not-applied';code?:Failure}>;
export type GatewayReply=Readonly<{attemptKey:string;outcome:'unresolved'}>|Readonly<{attemptKey:string;outcome:'committed'|'not-applied';snapshot:GatewayRead;code?:Failure}>;
export type GatewayCapture=Readonly<{scope:ViewScope;recipientScope:string;recoveryEpoch:number;configRevision:number;attemptKey:string;commandDigest:string;command:Readonly<Command>;allocatedId:string|null}>;
export type GatewayRow=Readonly<{ownerId:string;id:string;kind:'category'|'link';visibility:'approved';label:string;order:number;revision:number;categoryId:string|null;destination:string|null}>;
export type GatewayEffect=Readonly<{kind:'insert'|'update'|'delete'|'noop';before:GatewayRow|null;after:GatewayRow|null}>;
export type GatewayPlan=Readonly<{capture:GatewayCapture;binding:GatewayPrimaryBinding;before:readonly GatewayRow[];after:readonly GatewayRow[];effect:GatewayEffect}>;
export type PlanResult={ok:true;plan:GatewayPlan}|{ok:false;code:Failure|'UNAVAILABLE'};
// Only the shared guard can admit/commit or resolve an original exact durable attempt.
// commit must verify capture digest, full owner pre/post image, authority/retention,
// membership/capacity, atomic admission, one-use effect + receipt + epoch, or roll back.
export interface GatewayGuard {
 admission(binding:GatewayPrimaryBinding):Promise<'clear'|'blocked'>;
 commit(plan:GatewayPlan):Promise<GatewayOutcome>;
 reconcile(binding:GatewayPrimaryBinding,attemptKey:string):Promise<GatewayOutcome>;
}
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const same=(a:ViewScope,b:ViewScope|null)=>!!b&&a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch&&b.visibility==='approved';
const validScope=(s:ViewScope|null):s is ViewScope=>!!s&&!!projectDirectory(s,{scope:s,complete:true,categories:[],links:[]});
const failures:readonly Failure[]=['INVALID_INPUT','FORBIDDEN','NOT_FOUND','CONFLICT','PRECONDITION_REQUIRED','PRECONDITION_FAILED','RATE_LIMITED'];
// Only the canonical primary-authority SQL reader is used.
export const READ_GATEWAY_ROWS=PRIMARY_GATEWAY_ROWS;
function rowsFor(scope:ViewScope,directory:Directory):readonly GatewayRow[]{
 const base=(r:Category)=>({ownerId:scope.ownerId,id:r.id,visibility:'approved' as const,label:r.label,order:r.order,revision:r.revision});
 return Object.freeze([...directory.categories.map(c=>Object.freeze({...base(c),kind:'category' as const,categoryId:null,destination:null})),...directory.links.map(l=>Object.freeze({...base(l),kind:'link' as const,categoryId:l.categoryId,destination:l.url}))].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0));
}
function projection(scope:ViewScope,rows:readonly GatewayRow[]){
 const base=(r:GatewayRow)=>({ownerId:r.ownerId,visibility:r.visibility,id:r.id,label:r.label,order:r.order,revision:r.revision});
 return {scope,complete:true,categories:rows.filter(r=>r.kind==='category').map(base),links:rows.filter(r=>r.kind==='link').map(r=>({...base(r),categoryId:r.categoryId,url:r.destination}))};
}
function scopeOf(b:GatewayPrimaryBinding):ViewScope{return Object.freeze({ownerId:b.principal.ownerId,viewKey:b.viewKey,authorityEpoch:b.authorityEpoch,visibility:'approved'});}
async function readRows(db:GatewayDatabase,binding:GatewayPrimaryBinding,clock:()=>number):Promise<{rows:readonly GatewayRow[];directory:Directory}|null>{
 const now=clock(),args=primaryArguments(binding,now);if(!args)return null;
 const scope=scopeOf(binding);
 const result=await db.prepare(READ_GATEWAY_ROWS).bind(...args).all<unknown>();
 const rows=approvedRows(result.results) as GatewayRow[]|null;
 const end=clock();if(!rows||!primaryArguments(binding,end)||end<now||rows.length>LIMITS.categories+LIMITS.links)return null;
 for(const r of rows){if(!r||Object.keys(r).length!==9||r.ownerId!==scope.ownerId||r.visibility!=='approved'||!opaque(r.id))return null;
  if(r.kind==='category'){if(r.categoryId!==null||r.destination!==null)return null;}
  else if(r.kind==='link'){if(!opaque(r.categoryId)||typeof r.destination!=='string'||httpsUrl(r.destination)?.url!==r.destination)return null;}
  else return null;
 }
 const directory=projectDirectory(scope,projection(scope,rows));if(!directory)return null;
 return {rows:rowsFor(scope,directory),directory};
}
function captureCopy(x:GatewayCapture):GatewayCapture|null{
 if(!x||!validScope(x.scope)||!opaque(x.recipientScope)||!positive(x.recoveryEpoch)||!positive(x.configRevision)||!opaque(x.attemptKey)||typeof x.commandDigest!=='string'||x.commandDigest.length!==64||/[^a-f0-9]/.test(x.commandDigest)||!x.command||typeof x.command!=='object'||Array.isArray(x.command))return null;
 const command=Object.freeze({...x.command});if(typeof command.kind!=='string')return null;
 if(command.kind.startsWith('create')?!opaque(x.allocatedId):x.allocatedId!==null)return null;
 return Object.freeze({scope:Object.freeze({...x.scope}),recipientScope:x.recipientScope,recoveryEpoch:x.recoveryEpoch,configRevision:x.configRevision,attemptKey:x.attemptKey,commandDigest:x.commandDigest,command,allocatedId:x.allocatedId});
}
// These are statement descriptors for the trusted shared atomic batch, never run
// here. The exact row CAS alone is insufficient: the full owner snapshot and
// current durable admission/authority/receipt/epoch must be guarded by S01.
const INSERT='INSERT INTO gateway_directory_rows(owner_id,id,kind,visibility,label,sort_order,revision,category_id,destination) VALUES(?,?,?,?,?,?,?,?,?)';
const MATCH='owner_id=? AND id=? AND kind=? AND visibility=? AND label=? AND sort_order=? AND revision=? AND category_id IS ? AND destination IS ?';
const UPDATE='UPDATE gateway_directory_rows SET label=?,sort_order=?,revision=?,category_id=?,destination=? WHERE '+MATCH;
const DELETE='DELETE FROM gateway_directory_rows WHERE '+MATCH;
const values=(r:GatewayRow)=>[r.ownerId,r.id,r.kind,r.visibility,r.label,r.order,r.revision,r.categoryId,r.destination];
export function gatewayEffectStatement(plan:GatewayPlan):Readonly<{sql:string;bindings:readonly unknown[]}>|null{
 const e=plan.effect;if(e.kind==='noop')return null;
 if(e.kind==='insert'&&e.before===null&&e.after)return Object.freeze({sql:INSERT,bindings:Object.freeze(values(e.after))});
 if(e.kind==='update'&&e.before&&e.after)return Object.freeze({sql:UPDATE,bindings:Object.freeze([e.after.label,e.after.order,e.after.revision,e.after.categoryId,e.after.destination,...values(e.before)])});
 if(e.kind==='delete'&&e.before&&e.after===null)return Object.freeze({sql:DELETE,bindings:Object.freeze(values(e.before))});
 throw Error('UNAVAILABLE');
}
export function createGatewayStorage(db:GatewayDatabase,authority:GatewayAuthority,guard:GatewayGuard,clock:()=>number=Date.now,retention?:GatewayRetentionProof){
 async function verified():Promise<GatewayPrimaryBinding|null>{
  const b=await authority.current();if(!b||!primaryArguments(b,clock()))return null;
  const {kind,ownerId,sessionId,issuer,subject,expiresAtMs,revoked}=b.principal;
  return Object.freeze({principal:Object.freeze({kind,ownerId,sessionId,issuer,subject,expiresAtMs,revoked}),recipientScope:b.recipientScope,authorityEpoch:b.authorityEpoch,recoveryEpoch:b.recoveryEpoch,configRevision:b.configRevision,requestNowMs:b.requestNowMs,scopeExpiresAtMs:b.scopeExpiresAtMs,viewKey:b.viewKey});
 }
 async function still(b:GatewayPrimaryBinding){const current=await verified();return !!current&&bindingIdentity(current)===bindingIdentity(b)&&!!primaryArguments(b,clock());}
 async function retained(binding:GatewayPrimaryBinding){return retainedSnapshot(binding,bindingIdentity(binding),binding.scopeExpiresAtMs,()=>readRows(db,binding,clock),()=>still(binding),retention,clock);}
 async function read(expected?:ViewScope,expectedBinding?:GatewayPrimaryBinding):Promise<GatewayRead|null>{
  try{const binding=await verified();if(!binding||(expectedBinding&&bindingIdentity(binding)!==bindingIdentity(expectedBinding)))return null;
   const scope=scopeOf(binding);if(expected&&!same(expected,scope))return null;
   if(!retention)return null;
   const writeAdmission=await guard.admission(binding);if(writeAdmission!=='clear'&&writeAdmission!=='blocked')return null;
   const snapshot=await retained(binding);if(!snapshot)return null;
   return Object.freeze({scope,projection:projection(scope,snapshot.rows),writeAdmission});
  }catch{return null;}
 }
 async function plan(raw:GatewayCapture):Promise<PlanResult>{
  try{const capture=captureCopy(raw),binding=await verified();if(!capture||!binding||!same(capture.scope,scopeOf(binding))||capture.recipientScope!==binding.recipientScope||capture.recoveryEpoch!==binding.recoveryEpoch||capture.configRevision!==binding.configRevision)return {ok:false,code:'FORBIDDEN'};
   const snapshot=await retained(binding);if(!snapshot)return {ok:false,code:'UNAVAILABLE'};
   const result=apply({ownerId:capture.scope.ownerId,directory:snapshot.directory},capture.scope.ownerId,capture.command,capture.allocatedId??undefined);
   if(!result.ok)return result;
   const after=rowsFor(capture.scope,result.state.directory);if(!projectDirectory(capture.scope,projection(capture.scope,after)))return {ok:false,code:'UNAVAILABLE'};
   const target=capture.allocatedId??('id' in capture.command?capture.command.id:null);
   const beforeRow=snapshot.rows.find(r=>r.id===target)??null,afterRow=after.find(r=>r.id===target)??null;
   const kind=!result.changed?'noop':!beforeRow?'insert':!afterRow?'delete':'update';
   return {ok:true,plan:Object.freeze({capture,binding,before:snapshot.rows,after,effect:Object.freeze({kind,before:beforeRow,after:afterRow})})};
  }catch{return {ok:false,code:'UNAVAILABLE'};}
 }
 const unresolved=(attemptKey:string):GatewayReply=>({attemptKey,outcome:'unresolved'});
 async function reply(binding:GatewayPrimaryBinding,key:string,outcome:GatewayOutcome):Promise<GatewayReply>{
  if(!outcome||outcome.attemptKey!==key||(outcome.outcome!=='committed'&&outcome.outcome!=='not-applied'))return unresolved(key);
  const snapshot=await read(scopeOf(binding),binding);if(!snapshot)return unresolved(key);
  return {attemptKey:key,outcome:outcome.outcome,snapshot,...(outcome.outcome==='not-applied'&&outcome.code&&failures.includes(outcome.code)?{code:outcome.code}:{})};
 }
 async function submit(raw:GatewayCapture):Promise<GatewayReply>{
  const key=opaque(raw?.attemptKey)?raw.attemptKey:'';
  try{const candidate=await plan(raw);if(!candidate.ok||candidate.plan.capture.attemptKey!==key||!await still(candidate.plan.binding))return unresolved(key);
   return await reply(candidate.plan.binding,key,await guard.commit(candidate.plan));
  }catch{return unresolved(key);}
 }
 async function reconcile(attemptKey:string):Promise<GatewayReply>{
  if(!opaque(attemptKey))return unresolved('');
  try{const binding=await verified();if(!binding)return unresolved(attemptKey);return await reply(binding,attemptKey,await guard.reconcile(binding,attemptKey));}catch{return unresolved(attemptKey);}
 }
 return Object.freeze({read,plan,submit,reconcile});
}
