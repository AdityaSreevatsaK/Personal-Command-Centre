import type {ApiResult,Page} from '../../../../../packages/shared-core/contracts';
import type {Detail,Receipt} from '../../../../api/src/modules/productivity/handler';
import type {Kind,Priority} from '../../../../api/src/modules/productivity/domain';
export type FormData = {title:string;due:string|null;priority:Priority;category:string|null};
export type Action = ({op:'edit'}&FormData)|{op:'complete'|'reopen'|'restore'}|{op:'arm';confirmDuplicateRisk:boolean}|{op:'milestone';id:string;title:string;done:boolean};
export interface ProductivityClient {
 list(kind:Kind,cursor:string|null,signal:AbortSignal):Promise<Page<Detail>>;
 create(kind:Kind,form:FormData):Promise<Receipt>;
 change(item:Detail,action:Action):Promise<Receipt>;
 remove(item:Detail):Promise<Receipt>;
}
const path=(kind:Kind)=>'/api/v1/'+(kind==='task'?'tasks':'goals');
function itemPath(item:Detail){if(!/^[A-Za-z0-9_-]{1,128}$/.test(item.id)||/[^A-Za-z0-9_-]/.test(item.id))throw Error('INVALID_INPUT');return path(item.kind)+'/'+item.id}
// No automatic mutation retry. On uncertain response, refresh before any new user action.
export function createProductivityClient(csrf:()=>string,transport:typeof fetch=fetch):ProductivityClient{
 async function call<T>(url:string,init:RequestInit):Promise<T>{const r=await transport(url,{...init,credentials:'same-origin',cache:'no-store',redirect:'error'});const envelope=await r.json() as ApiResult<T>;if(!r.ok||!envelope.ok)throw Error('REQUEST_FAILED');return envelope.data}
 async function write(url:string,method:'POST'|'PATCH'|'DELETE',revision:number|null,body?:unknown):Promise<Receipt>{
  const token=csrf();if(!token)throw Error('UNAVAILABLE');const headers=new Headers({'X-CSRF-Token':token,'Idempotency-Key':crypto.randomUUID()});if(revision!==null)headers.set('If-Match',`"${revision}"`);if(body!==undefined)headers.set('Content-Type','application/json');
  return call<Receipt>(url,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})});
 }
 return {list:(kind,cursor,signal)=>call<Page<Detail>>(path(kind)+'?limit=25'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{method:'GET',signal}),create:(kind,form)=>write(path(kind),'POST',null,form),change:(item,action)=>write(itemPath(item),'PATCH',item.revision,action),remove:item=>write(itemPath(item),'DELETE',item.revision)};
}
