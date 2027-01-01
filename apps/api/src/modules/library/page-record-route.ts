// The pages that keep encrypted records in page_record: Outings, Learning corner and Expenses.
// They are served with Notes, so an open earlier page sees no new capability. The application checks
// origin and CSRF first, and the store checks the session in SQL.
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import {emptyBody} from '../../core/empty-body';
import {createPrivateRecordStore,type RecordStamp,type RecordWrite,type StoredKind} from '../../core/private-record-store';
import {parseIfMatch,type ErrorCode} from '../../../../../packages/shared-core/contracts';
import {isLibraryId,isWriteKey} from '../../../../../packages/shared-core/private-library';
import {answer,BadInput,body,fail,ok,REQUEST_MS,type LibraryPort} from './library-route';
// decode: the content exactly as it is stored and sent, or null when it is not valid.
// accepts: one more rule for what is written, so that a stricter one never hides saved records.
// keeps: a record of this page is never deleted.
export type RecordPages=Readonly<{path:string;kind:StoredKind;limits:Readonly<{records:number;page:number;bytes:number;requestBytes:number}>;decode:(content:unknown)=>unknown|null;accepts?:(id:string,value:unknown)=>boolean;keeps?:true}>;
export const isWithin=(root:string,path:string)=>path===root||path.startsWith(root+'/');
const stamped=({id,revision}:RecordStamp)=>({id,revision});
async function command({kind,limits,decode,accepts=()=>true}:RecordPages,r:Request,target:string|undefined):Promise<RecordWrite|ErrorCode>{
 const key=r.headers.get('Idempotency-Key');if(!isWriteKey(key))return 'INVALID_INPUT';
 if(target===undefined){
  if(r.headers.has('If-Match'))return 'INVALID_INPUT';
  const {id,content}=await body(r,['id','content'],limits.requestBytes),value=decode(content);
  return isLibraryId(id)&&value&&accepts(id,value)?{op:'create',kind,id,key,value}:'INVALID_INPUT';
 }
 const match=parseIfMatch(r.headers.get('If-Match'));if(!match.ok)return match.code;
 const expected=match.revision;if(expected>=Number.MAX_SAFE_INTEGER)return 'INVALID_INPUT';
 if(r.method==='DELETE')return await emptyBody(r)?{op:'delete',kind,id:target,key,expected}:'INVALID_INPUT';
 const value=decode((await body(r,['content'],limits.requestBytes)).content);
 return value&&accepts(target,value)?{op:'replace',kind,id:target,key,expected,value}:'INVALID_INPUT';
}
// Null for anything but the start and end of one part of the list.
function range({searchParams}:URL):Readonly<{after:string|null;until:string|null}>|null{
 const names:string[]=[],after=searchParams.get('cursor'),until=searchParams.get('until');searchParams.forEach((_value,name)=>{names.push(name);});
 if(new Set(names).size!==names.length||names.some(name=>name!=='cursor'&&name!=='until')||after!==null&&!isLibraryId(after)||until!==null&&!isLibraryId(until))return null;
 return {after,until};
}
type Current=(r:Request,c:ApplicationContext)=>Promise<boolean>;
export const pageRecordRoute=(pages:RecordPages)=>(port:LibraryPort|null,current:Current,clock:()=>number=Date.now)=>createRoute(pages,port,current,clock);
function createRoute(pages:RecordPages,port:LibraryPort|null,current:Current,clock:()=>number):ModuleHandler{
 const {path,kind,limits,decode}=pages,store=port?createPrivateRecordStore(port.db,port.box,limits,clock,'page_record'):null;
 return async(r,c,id)=>{
  const url=new URL(r.url),target=url.pathname===path?undefined:url.pathname.slice(path.length+1),reconcile=target==='reconcile',deadline=Math.min(c.scopeExpiresAtMs,c.requestNowMs+REQUEST_MS);
  if(!isWithin(path,url.pathname)||target!==undefined&&!reconcile&&!isLibraryId(target))return fail('NOT_FOUND',id);
  if(!(target===undefined?['GET','POST']:reconcile?['POST']:pages.keeps?['PATCH']:['PATCH','DELETE']).includes(r.method))return fail('NOT_FOUND',id);
  const reply=async(data:unknown,status=200)=>await current(r,c)?ok(data,status):fail('UNAVAILABLE',id);
  try{
   if(r.method==='GET'){
    const part=range(url);if(!part)return fail('INVALID_INPUT',id);
    const {after,until}=part;
    // Without the key or the table there is nothing to read, which is not a failure.
    if(!store)return await reply({available:false});
    return await answer(store,c,deadline,async()=>{
     const page=await store.list(c,kind,after,deadline,until);
     // A record that opens but is not one this release knows is reported, not guessed at.
     const items=page.items.map(({id,revision,value})=>({id,revision,content:value===null?null:decode(value)}));
     return ok({available:true,items,nextCursor:page.nextCursor,marks:after===null&&page.nextCursor!==null?await store.marks(c,kind,deadline):[]});
    });
   }
   if(url.search)return fail('INVALID_INPUT',id);
   if(!store)return fail('UNAVAILABLE',id);
   if(reconcile){
    const key=r.headers.get('Idempotency-Key'),{id:record}=await body(r,['id'],limits.requestBytes);
    if(!isWriteKey(key)||!isLibraryId(record)||r.headers.has('If-Match'))return fail('INVALID_INPUT',id);
    const saved=await store.find(c,kind,record,key,deadline);
    return await reply({saved:saved&&stamped(saved)});
   }
   const write=await command(pages,r,target);if(typeof write==='string')return fail(write,id);
   if(!await current(r,c))return fail('UNAVAILABLE',id);
   const result=await store.write(c,write,deadline);
   // A browser sends a request again by itself when the connection drops, so the copy finds its own change.
   const sent=result.state==='changed'?await store.find(c,kind,write.id,write.key,deadline):null;
   if(sent&&sent.revision===(write.op==='create'?1:write.expected+1))return await reply(stamped(sent));
   if(result.state!=='saved')return fail(result.state==='changed'?'PRECONDITION_FAILED':'CONFLICT',id);
   return await reply(stamped(result.stamp),write.op==='create'?201:200);
  }catch(error){return fail(error instanceof BadInput?'INVALID_INPUT':'UNAVAILABLE',id);}
 };
}
