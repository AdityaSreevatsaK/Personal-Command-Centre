// The festivals kept off the homepage: one encrypted record with a revision, beside the bills
// document in the table the owner already has, so this needs no migration. Mounted with Notes,
// like Bills. The application checks origin and CSRF first, and the store the session in SQL.
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import {createPrivateRecordStore} from '../../core/private-record-store';
import {HIDDEN_FESTIVALS_LIMITS,HIDDEN_FESTIVALS_PATH,hiddenFestivals} from '../../../../../packages/shared-core/hidden-festivals';
import {parseIfMatch} from '../../../../../packages/shared-core/contracts';
import {isWriteKey} from '../../../../../packages/shared-core/private-library';
import {BILL_TABLE_RECORDS} from './bills-route';
import {answer,BadInput,body,fail,ok,REQUEST_MS,type LibraryPort} from './library-route';
const KIND='bill',ID='hidden-festivals';
export const isHiddenFestivalsPath=(path:string)=>path===HIDDEN_FESTIVALS_PATH;
export function createHiddenFestivalsRoute(port:LibraryPort|null,current:(r:Request,c:ApplicationContext)=>Promise<boolean>,clock:()=>number=Date.now):ModuleHandler{
 const store=port?createPrivateRecordStore(port.db,port.box,{records:BILL_TABLE_RECORDS,page:1},clock,'bill_record'):null;
 return async(r,c,id)=>{
  const url=new URL(r.url),deadline=Math.min(c.scopeExpiresAtMs,c.requestNowMs+REQUEST_MS);
  if(!isHiddenFestivalsPath(url.pathname)||!['GET','POST','PATCH'].includes(r.method))return fail('NOT_FOUND',id);
  if(url.search)return fail('INVALID_INPUT',id);
  const reply=async(data:unknown,status=200)=>await current(r,c)?ok(data,status):fail('UNAVAILABLE',id);
  try{
   if(r.method==='GET'){
    // Without the key or the table there is nothing to read, which is not a failure.
    if(!store)return await reply({available:false});
    return await answer(store,c,deadline,async()=>{
     const found=await store.get(c,KIND,ID,deadline),content=found?.value as {hidden?:unknown}|null|undefined,hidden=found?hiddenFestivals(content?.hidden):[];
     // A record that does not open is a failure, so that no save replaces it with a shorter list.
     return hidden?ok({available:true,revision:found?.revision??null,hidden}):fail('UNAVAILABLE',id);
    });
   }
   if(!store)return fail('UNAVAILABLE',id);
   const key=r.headers.get('Idempotency-Key'),create=r.method==='POST';if(!isWriteKey(key)||create&&r.headers.has('If-Match'))return fail('INVALID_INPUT',id);
   const match=create?null:parseIfMatch(r.headers.get('If-Match'));if(match?.ok===false)return fail(match.code,id);
   if(match&&match.revision>=Number.MAX_SAFE_INTEGER)return fail('INVALID_INPUT',id);
   const hidden=hiddenFestivals((await body(r,['hidden'],HIDDEN_FESTIVALS_LIMITS.requestBytes)).hidden);if(!hidden)return fail('INVALID_INPUT',id);
   if(!await current(r,c))return fail('UNAVAILABLE',id);
   const value={hidden},result=await store.write(c,match?{op:'replace',kind:KIND,id:ID,key,expected:match.revision,value}:{op:'create',kind:KIND,id:ID,key,value},deadline);
   if(result.state!=='saved')return fail('PRECONDITION_FAILED',id);
   return await reply({revision:result.stamp.revision},create?201:200);
  }catch(error){return fail(error instanceof BadInput?'INVALID_INPUT':'UNAVAILABLE',id);}
 };
}
