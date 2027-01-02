import {controllerPath,controllerLegacyClientPath} from '../../../../../packages/shared-core/controller-routes';
import type {ApiResult,Page} from '../../../../../packages/shared-core/contracts';
import type {Detail,Receipt} from '../../../../api/src/modules/productivity/handler';
import type {Kind,Milestone,Priority} from '../../../../api/src/modules/productivity/domain';
import {ReadError} from '../../core/scoped-read';
import {WriteRefused} from '../../core/scoped-write';
import {tellSaved} from './planner-saves';
import {milestoneTitleCommand} from './milestone-title';
export type FormData = {title:string;due:string|null;priority:Priority;category:string|null;repeat?:string|null};
// A new task may bring its checklist. The key is left out without one, as the server asks.
export type NewTask = FormData&Readonly<{milestones?:readonly Milestone[]}>;
// The most steps the server keeps with one task.
export const STEP_LIMIT=50;
// The typed steps as they are sent, without the empty ones, or null when one cannot be stored.
export function newSteps(typed:readonly Milestone[]):readonly Milestone[]|null{
 const steps=typed.filter(step=>step.title.trim()!=='').map(({id,title})=>milestoneTitleCommand(title,null,()=>id));
 return steps.includes(null)?null:steps.flatMap(step=>step?[{id:step.id,title:step.title,done:false}]:[]);
}
export type Action = ({op:'edit'}&FormData)|{op:'complete'|'reopen'|'restore'}|{op:'arm';confirmDuplicateRisk:boolean}|{op:'milestone';id:string;title:string;done:boolean}|{op:'milestone-remove';id:string};
// Migration captures the attempt key before dispatch. This is not permission to replay.
// `saved` gets the item as the confirmed save left it. It is not called when the server sent
// none (a deletion, or an item too long for the reply), so the caller then reads it.
export type MutationAttempt=Readonly<{key:string;signal:AbortSignal;saved?:(item:Detail)=>void}>;
// Original attempt identity is an opaque lookup, not authority or a replay.
export type ReceiptLookup=Readonly<{key:string;kind:Kind;method:'POST'|'PATCH'|'DELETE';id:string|null;expectedRevision:number}>;
// The server holds nothing of that save now. Before it can no longer arrive, this is not final: see save-lookup.ts.
export class NotRecorded extends Error{
 readonly reserved:boolean;
 constructor(reserved:boolean){super('UNAVAILABLE');this.reserved=reserved;}
}
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
export interface ProductivityClient {
 list(kind:Kind,cursor:string|null,signal:AbortSignal):Promise<Page<Detail>>;
 create(kind:Kind,form:NewTask,attempt?:MutationAttempt):Promise<Receipt>;
 change(item:Detail,action:Action,attempt?:MutationAttempt):Promise<Receipt>;
 remove(item:Detail,attempt?:MutationAttempt):Promise<Receipt>;
 get?(kind:Kind,id:string,signal:AbortSignal):Promise<Detail>;
 reconcile?(original:ReceiptLookup,signal:AbortSignal):Promise<Receipt>;
}
const getCollectionPath=(kind:Kind)=>controllerPath(kind==='task'?'getTasks':'getGoals');
const addCollectionPath=(kind:Kind)=>controllerPath(kind==='task'?'addTask':'addGoal');
function itemPath(item:Detail,operation:'update'|'delete'){return controllerPath(operation==='update'?(item.kind==='task'?'updateTask':'updateGoal'):(item.kind==='task'?'deleteTask':'deleteGoal'),item.id);}
// Only the version the receipt confirms is ever shown as saved.
const storedItem=(x:unknown,receipt:Receipt):x is Detail=>{const item=x as Detail|null|undefined;return !!item&&typeof item==='object'&&item.id===receipt?.id&&item.kind===receipt.kind&&item.revision===receipt.revision&&typeof item.title==='string'&&Array.isArray(item.milestones);};
// No automatic mutation retry. On uncertain response, refresh before any new user action.
export function createProductivityClient(csrf:()=>string,transport:typeof fetch=fetch,recoveryCsrf?:()=>string):ProductivityClient{
 const call=async<T,>(url:string,init:RequestInit):Promise<T>=>(await reply<T>(url,init)).data;
 async function reply<T>(url:string,init:RequestInit):Promise<Readonly<{data:T;item?:unknown}>>{const r=await transport(url,{...init,credentials:'same-origin',cache:'no-store',redirect:'error'});const envelope=await r.json() as ApiResult<T>;if(!r.ok||!envelope.ok)throw Error('REQUEST_FAILED');return envelope}
 async function write(url:string,method:'POST'|'PATCH'|'DELETE',revision:number|null,body?:unknown,attempt?:MutationAttempt):Promise<Receipt>{
  const key=attempt===undefined?crypto.randomUUID():attempt.key,signal=attempt?.signal;
  if(typeof key!=='string'||key.length<1||key.length>128||/[^A-Za-z0-9_-]/.test(key)||(attempt!==undefined&&(!signal||signal.aborted)))throw Error('UNAVAILABLE');
  const token=csrf();if(!token||signal?.aborted)throw Error('UNAVAILABLE');const headers=new Headers({'X-CSRF-Token':token,'Idempotency-Key':key});if(revision!==null)headers.set('If-Match',`"${revision}"`);if(body!==undefined)headers.set('Content-Type','application/json');
  const {data:receipt,item}=await reply<Receipt>(url,{method,headers,...(signal?{signal}:{}),...(body!==undefined?{body:JSON.stringify(body)}:{})});
  if(signal?.aborted)throw Error('UNAVAILABLE');const stored=storedItem(item,receipt)?item:undefined;if(stored)attempt?.saved?.(stored);if(receipt?.kind==='task')tellSaved({id:receipt.id,item:method==='DELETE'?null:stored});return receipt;
 }
 const reconcile=async(original:ReceiptLookup,signal:AbortSignal):Promise<Receipt>=>{
  const x=structuredClone(original);if(!recoveryCsrf||signal.aborted||!opaque(x.key)||(x.kind!=='task'&&x.kind!=='goal')||!Number.isSafeInteger(x.expectedRevision)||x.expectedRevision<1||(x.method==='POST'?(x.id!==null||x.expectedRevision!==1):((x.method!=='PATCH'&&x.method!=='DELETE')||!opaque(x.id)||x.expectedRevision<2)))throw Error('UNAVAILABLE');
  const token=recoveryCsrf();if(!token||signal.aborted)throw Error('UNAVAILABLE');
  const operation=x.method+':'+x.kind+':'+(x.id??'collection');
  const answer=await call<Receipt|Readonly<{recorded:false;reserved:boolean}>>(controllerPath('reconcileProductivityMutation'),{method:'POST',headers:new Headers({'X-CSRF-Token':token,'Idempotency-Key':x.key,'X-PCC-Productivity-Operation':operation}),signal});
  if(signal.aborted||recoveryCsrf()!==token||!answer)throw Error('UNAVAILABLE');
  if('recorded' in answer)throw answer.recorded===false&&typeof answer.reserved==='boolean'?new NotRecorded(answer.reserved):Error('UNAVAILABLE');
  const receipt=answer;if(Object.keys(receipt).length!==3||!opaque(receipt.id)||receipt.kind!==x.kind||receipt.revision!==x.expectedRevision||(x.id!==null&&receipt.id!==x.id))throw Error('UNAVAILABLE');
  if(receipt.kind==='task')tellSaved({id:receipt.id,item:undefined});return receipt;
 };
 return {...(recoveryCsrf?{reconcile}:{}),get:(kind,id,signal)=>call<Detail>(controllerPath(kind==='task'?'getTask':'getGoal',id),{method:'GET',signal}),list:(kind,cursor,signal)=>call<Page<Detail>>(getCollectionPath(kind)+'?limit=25'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{method:'GET',signal}),create:(kind,form,attempt)=>write(addCollectionPath(kind),'POST',null,form,attempt),change:(item,action,attempt)=>write(itemPath(item,'update'),'PATCH',item.revision,action,attempt),remove:(item,attempt)=>write(itemPath(item,'delete'),'DELETE',item.revision,undefined,attempt)};
}

// Read only after the server refused a save because someone else changed the item first: what
// the planner holds now, null once it is deleted, or undefined when that could not be read.
export async function readNewer(client:ProductivityClient,item:Pick<Detail,'id'|'kind'|'revision'>,signal:AbortSignal):Promise<Detail|null|undefined>{
 if(!client.get)return undefined;
 try{const newer=await client.get(item.kind,item.id,signal);return newer.id===item.id&&newer.kind===item.kind&&newer.revision>item.revision?newer:undefined;}
 catch(error){return error instanceof ReadError&&error.missing?null:undefined;}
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
// A batch row gets one fresh status check, because only that check says an import may still
// run. An ordinary save needs none: the server decides the same admission in the transaction
// that reserves the save. The write transport verifies scope before and after either.
// No caching, automatic retries or reconciliation replay.
export function createProductivityDispatch(options:DispatchOptions,batch=false):typeof fetch{
 return async(input,init)=>{
  if(init?.method==='GET')return options.read(input,init);
  if(typeof input==='string'&&controllerLegacyClientPath(input,init?.method??'')==='/api/v1/productivity/reconcile')return options.write(input,init);
  if(!options.current().enabled||batch&&!options.current().migration)throw Error('UNAVAILABLE');
  const signal=init?.signal??new AbortController().signal;
  if(signal.aborted)throw Error('UNAVAILABLE');
  if(batch){
   const status=await options.check(signal);
   if(signal.aborted||!status?.writable||!options.current().enabled){options.deny();throw Error('UNAVAILABLE');}
   if(!status.migration)options.loseMigration();
   if(!status.migration||!options.current().migration)throw Error('UNAVAILABLE');
  }
  // After a certain refusal nothing is unconfirmed, so another save may follow. The server decides it afresh.
  // A full planner also leaves an import's rollback and deleting open, because those make the room.
  try{return await options.write(input,init);}catch(e){if(!(e instanceof WriteRefused)||batch&&e.reason!=='full')options.deny();throw e;}
 };
}
