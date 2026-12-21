import type {ApiResult,Page} from '../../../../../packages/shared-core/contracts';
import type {Detail,Receipt} from '../../../../api/src/modules/productivity/handler';
import type {Kind,Priority} from '../../../../api/src/modules/productivity/domain';
export type FormData = {title:string;due:string|null;priority:Priority;category:string|null};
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
 reconcile?(original:ReceiptLookup,signal:AbortSignal):Promise<Receipt>;
}
const path=(kind:Kind)=>'/api/v1/'+(kind==='task'?'tasks':'goals');
function itemPath(item:Detail){if(!/^[A-Za-z0-9_-]{1,128}$/.test(item.id)||/[^A-Za-z0-9_-]/.test(item.id))throw Error('INVALID_INPUT');return path(item.kind)+'/'+item.id}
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
  const receipt=await call<Receipt>('/api/v1/productivity/reconcile',{method:'POST',headers:new Headers({'X-CSRF-Token':token,'Idempotency-Key':x.key,'X-PCC-Productivity-Operation':operation}),signal});
  if(signal.aborted||recoveryCsrf()!==token||!receipt||Object.keys(receipt).length!==3||!opaque(receipt.id)||receipt.kind!==x.kind||receipt.revision!==x.expectedRevision||(x.id!==null&&receipt.id!==x.id))throw Error('UNAVAILABLE');
  return receipt;
 };
 return {...(recoveryCsrf?{reconcile}:{}),list:(kind,cursor,signal)=>call<Page<Detail>>(path(kind)+'?limit=25'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{method:'GET',signal}),create:(kind,form,attempt)=>write(path(kind),'POST',null,form,attempt),change:(item,action,attempt)=>write(itemPath(item),'PATCH',item.revision,action,attempt),remove:(item,attempt)=>write(itemPath(item),'DELETE',item.revision,undefined,attempt)};
}
