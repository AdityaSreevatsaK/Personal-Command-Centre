import { HTTP_STATUS, parseIfMatch, parsePageSize, revisionHeader, type ErrorCode, type Page } from '../../../../../packages/shared-core/contracts';
import { authorize, type Principal } from '../../auth/context';
import { MAX_STORED_BYTES } from '../../core/task-content';
import { create, mutate, newChecklist, type Context, type Item, type Kind, type Occurrence, type Plan, type Result } from './domain';
export type Detail = Pick<Item,'id'|'kind'|'title'|'due'|'priority'|'category'|'status'|'revision'|'milestones'|'repeat'>;
export type Receipt = Pick<Item,'id'|'kind'|'revision'>;
export type Scope = Readonly<{ownerScope:string;kind:Kind}>;
export type CommitInput = Readonly<Scope&{id:string|null;operation:string;key:string;digest:string;expectedRevision:number|null}>;
// S01 implements this port: atomic idempotency lookup/reservation, source and occurrence CAS,
// event/receipt/epoch/outbox effects. A matching replay must return the prior receipt before
// evaluating stale preconditions. A mismatched digest is CONFLICT. No partial writes.
export interface ProductivityPort {
 read(scope:Scope,id:string):Promise<Item|null>;
 list(scope:Scope,limit:number,cursor:string|null):Promise<Result<Page<Item>>>;
 commit(input:CommitInput,plan:(source:Item|null,occurrence:Occurrence|null,allocatedId:string)=>Result<Plan>):Promise<Result<Receipt>>;
}
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const cursorOk=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=2048&&!/[^A-Za-z0-9_.-]/.test(v);
function detail(r:Item):Detail{return {id:r.id,kind:r.kind,title:r.title,due:r.due,priority:r.priority,category:r.category,status:r.status,revision:r.revision,milestones:r.milestones.map(m=>({id:m.id,title:m.title,done:m.done})),...(r.repeat?{repeat:r.repeat}:{})}}
function owned(r:Item,scope:Scope){return r.ownerScope===scope.ownerScope&&r.kind===scope.kind&&!r.deleted}
function response(body:unknown,status:number,revision?:number){const headers=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});if(revision!==undefined)headers.set('ETag',revisionHeader(revision));return Response.json(body,{status,headers})}
const fail=(code:ErrorCode,correlationId:string)=>response({ok:false,error:{code,correlationId}},HTTP_STATUS[code]);
// A new item may bring its checklist, so it may be as long as a stored item. Other commands stay short.
async function json(request:Request):Promise<Record<string,unknown>>{
 if(request.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json')throw Error('type');
 const creates=request.method==='POST',limit=creates?MAX_STORED_BYTES:4096,reader=request.body?.getReader();if(!reader)throw Error('body');const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('size')}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
 const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('shape');
 const {milestones,...result}=value as Record<string,unknown>,checklist=milestones===undefined?[]:creates?newChecklist(milestones):null;
 // Commands use strings, booleans or null only. Reject numbers before hashing: an overflowing
 // JSON exponent becomes Infinity and JSON.stringify would otherwise collapse it to null.
 if(!checklist||Object.keys(result).length>8||Object.values(result).some(v=>v!==null&&!['string','boolean'].includes(typeof v)))throw Error('shape');
 return milestones===undefined?result:{...result,milestones:checklist};
}
async function digest(x:Record<string,unknown>,expected:number|null):Promise<string>{const canonical=JSON.stringify([expected,Object.keys(x).sort().map(k=>[k,x[k]])]);const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')}
// Isolated adapter, not registered or invoked by the production Worker. The caller supplies
// verified principal, trusted recipient and correlation ID; core wraps final response policies.
export async function handleProductivity(request:Request,principal:Principal|null,recipientScope:string,nowMs:number,correlationId:string,port:ProductivityPort):Promise<Response>{
 try{
  const auth=authorize(principal,{kind:'owner'},{ownerId:principal?.ownerId??''},nowMs);if(auth!=='allow')return fail(auth,correlationId);
  if(principal?.kind!=='owner'||!opaque(principal.ownerId)||!opaque(recipientScope))return fail('FORBIDDEN',correlationId);
  const url=new URL(request.url),match=/^\/api\/v1\/(tasks|goals)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(url.pathname);if(!match)return fail('NOT_FOUND',correlationId);
  const kind:Kind=match[1]==='tasks'?'task':'goal',id=match[2]??null,scope={ownerScope:principal.ownerId,kind};
  if(request.method==='GET'){
   if(id){if(url.search)return fail('INVALID_INPUT',correlationId);const r=await port.read(scope,id);return r&&owned(r,scope)&&r.id===id?response({ok:true,data:detail(r)},200,r.revision):fail('NOT_FOUND',correlationId)}
   let unknownQuery=false;url.searchParams.forEach((_v,k)=>{if(k!=='limit'&&k!=='cursor')unknownQuery=true});
   if(unknownQuery||url.searchParams.getAll('limit').length>1||url.searchParams.getAll('cursor').length>1)return fail('INVALID_INPUT',correlationId);
   const limit=parsePageSize(url.searchParams.get('limit')??undefined),cursor=url.searchParams.get('cursor');if(limit===null||(cursor!==null&&!cursorOk(cursor)))return fail('INVALID_INPUT',correlationId);
   const page=await port.list(scope,limit,cursor);if(!page.ok)return fail(page.code,correlationId);
   if(page.data.items.length>limit||page.data.items.some(r=>!owned(r,scope))||(page.data.nextCursor!==null&&!cursorOk(page.data.nextCursor)))return fail('UNAVAILABLE',correlationId);
   return response({ok:true,data:{items:page.data.items.map(detail),nextCursor:page.data.nextCursor}},200);
  }
  if(!(id?['PATCH','DELETE']:['POST']).includes(request.method))return new Response(null,{status:405,headers:{Allow:id?'GET, PATCH, DELETE':'GET, POST','Cache-Control':'private, no-store'}});
  if(url.search)return fail('INVALID_INPUT',correlationId);
  if(request.headers.get('Origin')!==url.origin||!principal.csrf||request.headers.get('X-CSRF-Token')!==principal.csrf)return fail('FORBIDDEN',correlationId);
  let expected:number|null=null;if(id){const p=parseIfMatch(request.headers.get('If-Match'));if(!p.ok)return fail(p.code,correlationId);expected=p.revision}
  const key=request.headers.get('Idempotency-Key');if(!opaque(key))return fail('INVALID_INPUT',correlationId);
  let command:Record<string,unknown>;
  if(request.method==='DELETE'){if(request.body!==null)return fail('INVALID_INPUT',correlationId);command={op:'delete'}}else{try{command=await json(request)}catch{return fail('INVALID_INPUT',correlationId)}}
  if(!id){if(Object.hasOwn(command,'kind'))return fail('INVALID_INPUT',correlationId);command={...command,kind}}
  const ctx:Context={ownerScope:scope.ownerScope,recipientScope,now:new Date(nowMs).toISOString()};
  const input:CommitInput={...scope,id,operation:request.method+':'+kind+':'+(id??'collection'),key,digest:await digest(command,expected),expectedRevision:expected};
  const result=await port.commit(input,(source,occ,allocatedId)=>{
   if(id){if(!source||source.id!==id||source.kind!==kind||source.ownerScope!==scope.ownerScope)return {ok:false,code:'NOT_FOUND'};return mutate(ctx,source,expected,command,occ)}
   if(source||occ)return {ok:false,code:'CONFLICT'};return create(ctx,allocatedId,command);
  });
  if(!result.ok)return fail(result.code,correlationId);
  const receipt=result.data;if(!opaque(receipt.id)||receipt.kind!==kind||(id!==null&&receipt.id!==id)||!Number.isSafeInteger(receipt.revision)||receipt.revision<1)return fail('UNAVAILABLE',correlationId);
  return response({ok:true,data:{id:receipt.id,kind:receipt.kind,revision:receipt.revision}},id?200:201,receipt.revision);
 }catch{return fail('INTERNAL',correlationId)}
}
