// Outings: one encrypted record each, served with Notes, so an open earlier page sees no new
// capability. The application checks origin and CSRF first, and the store checks the session in SQL.
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import {emptyBody} from '../../core/empty-body';
import {createPrivateRecordStore,type RecordStamp,type RecordWrite} from '../../core/private-record-store';
import {OUTINGS_PATH,OUTING_LIMITS,outingContent} from '../../../../../packages/shared-core/outings';
import {parseIfMatch,type ErrorCode} from '../../../../../packages/shared-core/contracts';
import {isLibraryId,isWriteKey} from '../../../../../packages/shared-core/private-library';
import {BadInput,body,fail,ok,REQUEST_MS,type LibraryPort} from './library-route';
const kind='outing';
export const isOutingsPath=(path:string)=>path===OUTINGS_PATH||path.startsWith(OUTINGS_PATH+'/');
const stamped=({id,revision}:RecordStamp)=>({id,revision});
async function command(r:Request,target:string|undefined):Promise<RecordWrite|ErrorCode>{
 const key=r.headers.get('Idempotency-Key');if(!isWriteKey(key))return 'INVALID_INPUT';
 if(target===undefined){
  if(r.headers.has('If-Match'))return 'INVALID_INPUT';
  const {id,content}=await body(r,['id','content'],OUTING_LIMITS.requestBytes),value=outingContent(content);
  return isLibraryId(id)&&value?{op:'create',kind,id,key,value}:'INVALID_INPUT';
 }
 const match=parseIfMatch(r.headers.get('If-Match'));if(!match.ok)return match.code;
 const expected=match.revision;if(expected>=Number.MAX_SAFE_INTEGER)return 'INVALID_INPUT';
 if(r.method==='DELETE')return await emptyBody(r)?{op:'delete',kind,id:target,key,expected}:'INVALID_INPUT';
 const value=outingContent((await body(r,['content'],OUTING_LIMITS.requestBytes)).content);
 return value?{op:'replace',kind,id:target,key,expected,value}:'INVALID_INPUT';
}
// Null for anything but the start and end of one part of the list.
function range({searchParams}:URL):Readonly<{after:string|null;until:string|null}>|null{
 const names:string[]=[],after=searchParams.get('cursor'),until=searchParams.get('until');searchParams.forEach((_value,name)=>{names.push(name);});
 if(new Set(names).size!==names.length||names.some(name=>name!=='cursor'&&name!=='until')||after!==null&&!isLibraryId(after)||until!==null&&!isLibraryId(until))return null;
 return {after,until};
}
export function createOutingsRoute(port:LibraryPort|null,current:(r:Request,c:ApplicationContext)=>Promise<boolean>,clock:()=>number=Date.now):ModuleHandler{
 const store=port?createPrivateRecordStore(port.db,port.box,OUTING_LIMITS,clock,'page_record'):null;
 return async(r,c,id)=>{
  const url=new URL(r.url),target=url.pathname===OUTINGS_PATH?undefined:url.pathname.slice(OUTINGS_PATH.length+1),reconcile=target==='reconcile',deadline=Math.min(c.scopeExpiresAtMs,c.requestNowMs+REQUEST_MS);
  if(!isOutingsPath(url.pathname)||target!==undefined&&!reconcile&&!isLibraryId(target))return fail('NOT_FOUND',id);
  if(!(target===undefined?['GET','POST']:reconcile?['POST']:['PATCH','DELETE']).includes(r.method))return fail('NOT_FOUND',id);
  const reply=async(data:unknown,status=200)=>await current(r,c)?ok(data,status):fail('UNAVAILABLE',id);
  try{
   if(r.method==='GET'){
    const part=range(url);if(!part)return fail('INVALID_INPUT',id);
    const {after,until}=part;
    // Without the key or the table there is nothing to read, which is not a failure. A later
    // page follows one that was read, so it does not look for the table again.
    if(!store||after===null&&!await store.ready())return await reply({available:false});
    const page=await store.list(c,kind,after,deadline,until);
    // A record that opens but is not an outing this release knows is reported, not guessed at.
    const items=page.items.map(({id,revision,value})=>({id,revision,content:value===null?null:outingContent(value)}));
    return await reply({available:true,items,nextCursor:page.nextCursor,marks:after===null&&page.nextCursor!==null?await store.marks(c,kind,deadline):[]});
   }
   if(url.search)return fail('INVALID_INPUT',id);
   if(!store)return fail('UNAVAILABLE',id);
   if(reconcile){
    const key=r.headers.get('Idempotency-Key'),{id:record}=await body(r,['id'],OUTING_LIMITS.requestBytes);
    if(!isWriteKey(key)||!isLibraryId(record)||r.headers.has('If-Match'))return fail('INVALID_INPUT',id);
    const saved=await store.find(c,kind,record,key,deadline);
    return await reply({saved:saved&&stamped(saved)});
   }
   const write=await command(r,target);if(typeof write==='string')return fail(write,id);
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
