import {controllerPath,controllerLegacyClientPath} from '../../../../../packages/shared-core/controller-routes';
import type {ApiResult,Page} from '../../../../../packages/shared-core/contracts';
import type {Detail,Receipt} from '../../../../api/src/modules/productivity/handler';
import type {Kind,Priority} from '../../../../api/src/modules/productivity/domain';
import {ReadError} from '../../core/scoped-read';
import {SaveClash} from '../../core/scoped-write';
export type FormData = {title:string;due:string|null;priority:Priority;category:string|null;repeat?:string|null};
export type Action = ({op:'edit'}&FormData)|{op:'complete'|'reopen'|'restore'}|{op:'arm';confirmDuplicateRisk:boolean}|{op:'milestone';id:string;title:string;done:boolean}|{op:'milestone-remove';id:string};
// Migration captures the attempt key before dispatch. This is not permission to replay.
export type MutationAttempt=Readonly<{key:string;signal:AbortSignal}>;
// Original attempt identity is an opaque lookup, not authority or a replay.
export type ReceiptLookup=Readonly<{key:string;kind:Kind;method:'POST'|'PATCH'|'DELETE';id:string|null;expectedRevision:number}>;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
export interface ProductivityClient {
 list(kind:Kind,cursor:string|null,signal:AbortSignal):Promise<Page<Detail>>;
 create(kind:Kind,form:FormData,attempt?:MutationAttempt):Promise<Receipt>;
 change(item:Detail,action:Action,attempt?:MutationAttempt):Promise<Receipt>;
 remove(item:Detail,attempt?:MutationAttempt):Promise<Receipt>;
 get?(kind:Kind,id:string,signal:AbortSignal):Promise<Detail>;
 reconcile?(original:ReceiptLookup,signal:AbortSignal):Promise<Receipt>;
}
const getCollectionPath=(kind:Kind)=>controllerPath(kind==='task'?'getTasks':'getGoals');
const addCollectionPath=(kind:Kind)=>controllerPath(kind==='task'?'addTask':'addGoal');
function itemPath(item:Detail,operation:'update'|'delete'){return controllerPath(operation==='update'?(item.kind==='task'?'updateTask':'updateGoal'):(item.kind==='task'?'deleteTask':'deleteGoal'),item.id);}
// No automatic mutation retry. On uncertain response, refresh before any new user action.
export function createProductivityClient(csrf:()=>string,transport:typeof fetch=fetch,recoveryCsrf?:()=>string):ProductivityClient{
 async function call<T>(url:string,init:RequestInit):Promise<T>{const r=await transport(url,{...init,credentials:'same-origin',cache:'no-store',redirect:'error'});const envelope=await r.json() as ApiResult<T>;if(!r.ok||!envelope.ok)throw Error('REQUEST_FAILED');return envelope.data}
 async function write(url:string,method:'POST'|'PATCH'|'DELETE',revision:number|null,body?:unknown,attempt?:MutationAttempt):Promise<Receipt>{
  const key=attempt===undefined?crypto.randomUUID():attempt.key,signal=attempt?.signal;
  if(typeof key!=='string'||key.length<1||key.length>128||/[^A-Za-z0-9_-]/.test(key)||(attempt!==undefined&&(!signal||signal.aborted)))throw Error('UNAVAILABLE');
  const token=csrf();if(!token||signal?.aborted)throw Error('UNAVAILABLE');const headers=new Headers({'X-CSRF-Token':token,'Idempotency-Key':key});if(revision!==null)headers.set('If-Match',`"${revision}"`);if(body!==undefined)headers.set('Content-Type','application/json');
  const receipt=await call<Receipt>(url,{method,headers,...(signal?{signal}:{}),...(body!==undefined?{body:JSON.stringify(body)}:{})});
  if(signal?.aborted)throw Error('UNAVAILABLE');return receipt;
 }
 const reconcile=async(original:ReceiptLookup,signal:AbortSignal):Promise<Receipt>=>{
  const x=structuredClone(original);if(!recoveryCsrf||signal.aborted||!opaque(x.key)||(x.kind!=='task'&&x.kind!=='goal')||!Number.isSafeInteger(x.expectedRevision)||x.expectedRevision<1||(x.method==='POST'?(x.id!==null||x.expectedRevision!==1):((x.method!=='PATCH'&&x.method!=='DELETE')||!opaque(x.id)||x.expectedRevision<2)))throw Error('UNAVAILABLE');
  const token=recoveryCsrf();if(!token||signal.aborted)throw Error('UNAVAILABLE');
  const operation=x.method+':'+x.kind+':'+(x.id??'collection');
  const receipt=await call<Receipt>(controllerPath('reconcileProductivityMutation'),{method:'POST',headers:new Headers({'X-CSRF-Token':token,'Idempotency-Key':x.key,'X-PCC-Productivity-Operation':operation}),signal});
  if(signal.aborted||recoveryCsrf()!==token||!receipt||Object.keys(receipt).length!==3||!opaque(receipt.id)||receipt.kind!==x.kind||receipt.revision!==x.expectedRevision||(x.id!==null&&receipt.id!==x.id))throw Error('UNAVAILABLE');
  return receipt;
 };
 return {...(recoveryCsrf?{reconcile}:{}),get:(kind,id,signal)=>call<Detail>(controllerPath(kind==='task'?'getTask':'getGoal',id),{method:'GET',signal}),list:(kind,cursor,signal)=>call<Page<Detail>>(getCollectionPath(kind)+'?limit=25'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{method:'GET',signal}),create:(kind,form,attempt)=>write(addCollectionPath(kind),'POST',null,form,attempt),change:(item,action,attempt)=>write(itemPath(item,'update'),'PATCH',item.revision,action,attempt),remove:(item,attempt)=>write(itemPath(item,'delete'),'DELETE',item.revision,undefined,attempt)};
}

// Someone else changed the item first. `newer` is what the planner holds now, or null once it is deleted.
export type Clash=Readonly<{newer:Detail|null}>;
// The item is read before anything is sent, so most clashes cost no save. When the read fails
// the save goes ahead, and the server refuses an old version by name (SaveClash).
export async function findClash(client:ProductivityClient,item:Pick<Detail,'id'|'kind'|'revision'>,signal:AbortSignal,restoring=false):Promise<Clash|null>{
 if(!client.get)return null;
 try{const newer=await client.get(item.kind,item.id,signal);return newer.id===item.id&&newer.kind===item.kind&&newer.revision>item.revision?{newer}:null;}
 catch(error){return !restoring&&error instanceof ReadError&&error.missing?{newer:null}:null;}
}

export type ProductivityWriteStatus=Readonly<{writable:boolean;migration:boolean}>;
export function decodeProductivityWriteStatus(x:unknown):ProductivityWriteStatus|null{
 if(!x||typeof x!=='object'||Array.isArray(x))return null;
 const r=x as Record<string,unknown>;
 if(typeof r.writable!=='boolean'||!Object.keys(r).every(k=>k==='writable'||k==='migrationRecoveryReady')||Object.hasOwn(r,'migrationRecoveryReady')&&(typeof r.migrationRecoveryReady!=='boolean'||r.migrationRecoveryReady&&!r.writable))return null;
 return Object.freeze({writable:r.writable,migration:r.writable&&r.migrationRecoveryReady===true});
}
type DispatchGate=Readonly<{enabled:boolean;migration:boolean}>;
type DispatchOptions=Readonly<{
 read:typeof fetch;write:typeof fetch;
 check:(signal:AbortSignal)=>Promise<ProductivityWriteStatus|null>;
 current:()=>DispatchGate;deny:()=>void;loseMigration:()=>void;
}>;
// One fresh status check per dispatched mutation (including every batch row).
// The write transport still verifies scope before and after; the server still
// owns canonical admission. No caching, automatic retries or reconciliation replay.
export function createProductivityDispatch(options:DispatchOptions,batch=false):typeof fetch{
 return async(input,init)=>{
  if(init?.method==='GET')return options.read(input,init);
  if(typeof input==='string'&&controllerLegacyClientPath(input,init?.method??'')==='/api/v1/productivity/reconcile')return options.write(input,init);
  if(!options.current().enabled||batch&&!options.current().migration)throw Error('UNAVAILABLE');
  const signal=init?.signal??new AbortController().signal;
  if(signal.aborted)throw Error('UNAVAILABLE');
  const status=await options.check(signal);
  if(signal.aborted||!status?.writable||!options.current().enabled){options.deny();throw Error('UNAVAILABLE');}
  if(!status.migration)options.loseMigration();
  if(batch&&(!status.migration||!options.current().migration))throw Error('UNAVAILABLE');
  // A clash says nothing against the next change. An import stops at any failure.
  try{return await options.write(input,init);}catch(e){if(batch||!(e instanceof SaveClash))options.deny();throw e;}
 };
}
