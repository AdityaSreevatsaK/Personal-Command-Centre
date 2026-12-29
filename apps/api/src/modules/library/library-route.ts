// Owner-only Notes, Prompts and per-task notes. Origin and CSRF are checked by the application
// before any write arrives here; the store repeats the session check in SQL.
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import {emptyBody} from '../../core/empty-body';
import {createPrivateRecordStore,type PrivateRecordStore,type RecordWrite} from '../../core/private-record-store';
import type {AdmissionDatabase} from '../../core/productivity-admission';
import type {PrivateRecordBox} from '../../core/private-records';
import {HTTP_STATUS,parseIfMatch,type ErrorCode} from '../../../../../packages/shared-core/contracts';
import {isLibraryId,isWriteKey,libraryContent,taskNoteContent,LIBRARY_LIMITS,TASK_NOTE_LIMITS} from '../../../../../packages/shared-core/private-library';
export const REQUEST_MS=8000;
const collections={notes:{kind:'note',content:libraryContent},prompts:{kind:'prompt',content:libraryContent},'task-notes':{kind:'task-note',content:taskNoteContent}} as const;
type Collection=typeof collections[keyof typeof collections];
export const fail=(code:ErrorCode,id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]});
export const ok=(data:unknown,status=200)=>Response.json({ok:true,data},{status});
export class BadInput extends Error{}
export async function body(r:Request,keys:readonly string[],limit:number=LIBRARY_LIMITS.requestBytes):Promise<Record<string,unknown>>{
 if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw new BadInput();
 const signal=AbortSignal.any([r.signal,AbortSignal.timeout(REQUEST_MS)]),reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 const stop=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',stop,{once:true});
 try{for(;;){const x=await reader.read();if(signal.aborted)throw new BadInput();if(x.done)break;size+=x.value.byteLength;if(size>limit){stop();throw new BadInput();}chunks.push(x.value);}}finally{signal.removeEventListener('abort',stop);reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
 let v:unknown;try{v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new BadInput();}
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v as object,k)))throw new BadInput();
 return v as Record<string,unknown>;
}
// `read` answers from one statement that also proved the session and scope, so its reply needs no
// closing check. Only when it fails is the database asked whether the table is there yet: a missing
// table is not a failure, and that answer carries the same proof.
export async function answer(store:PrivateRecordStore,c:ApplicationContext,deadline:number,read:()=>Promise<Response>):Promise<Response>{
 try{return await read();}catch(error){if(await store.ready(c,deadline))throw error;return ok({available:false});}
}
export type LibraryPort=Readonly<{db:AdmissionDatabase;box:PrivateRecordBox}>;
// Without a key the route still answers, so the pages can say they are unavailable.
export function createLibraryRoute(port:LibraryPort|null,current:(r:Request,c:ApplicationContext)=>Promise<boolean>,clock:()=>number=Date.now):ModuleHandler{
 const store=port?createPrivateRecordStore(port.db,port.box,LIBRARY_LIMITS,clock):null;
 const taskNotes=port?createPrivateRecordStore(port.db,port.box,TASK_NOTE_LIMITS,clock):null;
 async function command(r:Request,{kind,content:check}:Collection,target:string|undefined):Promise<RecordWrite|ErrorCode>{
  const key=r.headers.get('Idempotency-Key');if(!isWriteKey(key))return 'INVALID_INPUT';
  if(target===undefined){
   if(r.headers.has('If-Match'))return 'INVALID_INPUT';
   const {id,content}=await body(r,['id','content']),value=check(content);
   return isLibraryId(id)&&value?{op:'create',kind,id,key,value}:'INVALID_INPUT';
  }
  const match=parseIfMatch(r.headers.get('If-Match'));if(!match.ok)return match.code;
  const expected=match.revision;if(expected>=Number.MAX_SAFE_INTEGER)return 'INVALID_INPUT';
  if(r.method==='DELETE')return await emptyBody(r)?{op:'delete',kind,id:target,key,expected}:'INVALID_INPUT';
  const value=check((await body(r,['content'])).content);
  return value?{op:'replace',kind,id:target,key,expected,value}:'INVALID_INPUT';
 }
 return async(r,c,id)=>{
  const url=new URL(r.url),m=/^\/api\/v1\/library\/(notes|prompts|task-notes)(?:\/([A-Za-z0-9_-]+))?$/.exec(url.pathname);if(!m)return fail('NOT_FOUND',id);
  const collection=collections[m[1] as keyof typeof collections],{kind}=collection,target=m[2],records=kind==='task-note'?taskNotes:store,reconcile=target==='reconcile',deadline=Math.min(c.scopeExpiresAtMs,c.requestNowMs+REQUEST_MS);
  if(target!==undefined&&!reconcile&&!isLibraryId(target))return fail('NOT_FOUND',id);
  // A task note is read one at a time and never deleted. Without an id, only the ids of tasks that have one are listed.
  const one=kind==='task-note'&&target!==undefined&&!reconcile;
  if(!(target===undefined?['GET','POST']:reconcile?['POST']:one?['GET','PATCH']:['PATCH','DELETE']).includes(r.method))return fail('NOT_FOUND',id);
  try{
   if(r.method==='GET'){
    let unknown=false;url.searchParams.forEach((_v,k)=>{if(k!=='cursor')unknown=true;});const after=url.searchParams.get('cursor');
    if(unknown||url.searchParams.getAll('cursor').length>1||after!==null&&!isLibraryId(after))return fail('INVALID_INPUT',id);
    if(kind==='task-note'&&url.search)return fail('INVALID_INPUT',id);
    if(!records)return await current(r,c)?ok({available:false}):fail('UNAVAILABLE',id);
    return await answer(records,c,deadline,async()=>{
     if(one){
      const found=await records.get(c,kind,target!,deadline);
      const note=found&&{id:found.id,revision:found.revision,createdAt:found.createdAt,updatedAt:found.updatedAt,content:found.value===null?null:taskNoteContent(found.value)};
      return ok({available:true,note});
     }
     if(kind==='task-note'){
      // Sealing hides the text, not its length, so a cleared note is told apart without opening any.
      const cleared=(await port!.box.seal({owner:c.principal.ownerId,kind,id:'cleared',revision:1},{body:''})).length;
      return ok({available:true,noted:await records.longer(c,kind,cleared,deadline)});
     }
     const page=await records.list(c,kind,after,deadline);
     // A record that opens but breaks the content rules is reported, not guessed at.
     const items=page.items.map(({value,...stamp})=>({...stamp,content:value===null?null:libraryContent(value)}));
     return ok({available:true,items,nextCursor:page.nextCursor});
    });
   }
   if(url.search)return fail('INVALID_INPUT',id);
   if(!records)return fail('UNAVAILABLE',id);
   if(reconcile){
    const key=r.headers.get('Idempotency-Key'),{id:record}=await body(r,['id']);
    if(!isWriteKey(key)||!isLibraryId(record)||r.headers.has('If-Match'))return fail('INVALID_INPUT',id);
    const saved=await records.find(c,kind,record,key,deadline);
    return await current(r,c)?ok({saved}):fail('UNAVAILABLE',id);
   }
   const write=await command(r,collection,target);if(typeof write==='string')return fail(write,id);
   if(!await current(r,c))return fail('UNAVAILABLE',id);
   const result=await records.write(c,write,deadline);
   if(result.state!=='saved')return fail(result.state==='changed'?'PRECONDITION_FAILED':'CONFLICT',id);
   return await current(r,c)?ok(result.stamp,write.op==='create'?201:200):fail('UNAVAILABLE',id);
  }catch(error){return fail(error instanceof BadInput?'INVALID_INPUT':'UNAVAILABLE',id);}
 };
}
