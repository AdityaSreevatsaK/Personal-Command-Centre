// Bills and renewals: one encrypted document with a revision, and its counts for the
// homepage. Mounted with Notes, so an open earlier page sees no new capability. The
// application checks origin and CSRF first, and the store checks the session in SQL.
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import {createPrivateRecordStore} from '../../core/private-record-store';
import {MAX_PRIVATE_RECORD_BYTES} from '../../core/private-records';
import {BILLS_PATH,BILL_COUNTS_PATH,BILL_LIMITS,billCounts,billsDocument,documentBytes,holdsCardNumber} from '../../../../../packages/shared-core/bills';
import {parseIfMatch} from '../../../../../packages/shared-core/contracts';
import {isWriteKey} from '../../../../../packages/shared-core/private-library';
import {istDate} from '../../../../../packages/shared-core/recurrence';
import {answer,BadInput,body,fail,ok,REQUEST_MS,type LibraryPort} from './library-route';
const KIND='bill',ID='bills';
// The bills document and the list of hidden festivals (hidden-festivals-route.ts).
export const BILL_TABLE_RECORDS=2;
export const isBillsPath=(path:string)=>path===BILLS_PATH||path===BILL_COUNTS_PATH;
export function createBillsRoute(port:LibraryPort|null,current:(r:Request,c:ApplicationContext)=>Promise<boolean>,clock:()=>number=Date.now):ModuleHandler{
 const store=port?createPrivateRecordStore(port.db,port.box,{records:BILL_TABLE_RECORDS,page:1},clock,'bill_record'):null;
 return async(r,c,id)=>{
  const url=new URL(r.url),counts=url.pathname===BILL_COUNTS_PATH,deadline=Math.min(c.scopeExpiresAtMs,c.requestNowMs+REQUEST_MS);
  if(!isBillsPath(url.pathname)||!(counts?['GET']:['GET','POST','PATCH']).includes(r.method))return fail('NOT_FOUND',id);
  if(url.search)return fail('INVALID_INPUT',id);
  const reply=async(data:unknown,status=200)=>await current(r,c)?ok(data,status):fail('UNAVAILABLE',id);
  try{
   if(r.method==='GET'){
    // Without the key or the table there is nothing to read, which is not a failure.
    if(!store)return await reply({available:false});
    return await answer(store,c,deadline,async()=>{
     const found=await store.get(c,KIND,ID,deadline),content=found?billsDocument(found.value):null;
     if(!counts)return ok({available:true,revision:found?.revision??null,content});
     // Counts only: no name, date or amount leaves this route for the homepage.
     if(found&&!content)return ok({available:false});
     return ok(content?billCounts(content,istDate(clock())):{week:0,late:0,decide:0});
    });
   }
   if(!store)return fail('UNAVAILABLE',id);
   const key=r.headers.get('Idempotency-Key'),create=r.method==='POST';if(!isWriteKey(key)||create&&r.headers.has('If-Match'))return fail('INVALID_INPUT',id);
   const match=create?null:parseIfMatch(r.headers.get('If-Match'));if(match?.ok===false)return fail(match.code,id);
   if(match&&match.revision>=Number.MAX_SAFE_INTEGER)return fail('INVALID_INPUT',id);
   const value=billsDocument((await body(r,['content'],BILL_LIMITS.requestBytes)).content);
   if(!value||holdsCardNumber(value))return fail('INVALID_INPUT',id);
   if(documentBytes(value)>MAX_PRIVATE_RECORD_BYTES)return fail('CONFLICT',id);
   if(!await current(r,c))return fail('UNAVAILABLE',id);
   const result=await store.write(c,match?{op:'replace',kind:KIND,id:ID,key,expected:match.revision,value}:{op:'create',kind:KIND,id:ID,key,value},deadline);
   if(result.state!=='saved')return fail('PRECONDITION_FAILED',id);
   return await reply({revision:result.stamp.revision},create?201:200);
  }catch(error){return fail(error instanceof BadInput?'INVALID_INPUT':'UNAVAILABLE',id);}
 };
}
