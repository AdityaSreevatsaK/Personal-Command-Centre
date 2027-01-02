const {test}=require('node:test');const a=require('node:assert/strict');
const {decodeDirectoryRequest,DIRECTORY_REQUEST_LIMIT}=require('../.build/apps/api/src/modules/gateway/directory-request');
const origin='https://pilot.invalid',base=origin+'/api/v1/launcher',signal=new AbortController().signal;
const wire=(path,method,body,headers={})=>new Request(base+path,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
const key={'Idempotency-Key':'attempt_fixture'},edit={...key,'If-Match':'"7"'};
const mutation=command=>({ok:true,request:{kind:'mutation',attemptKey:'attempt_fixture',command}});
const category={label:'Engineering',order:3},link={...category,categoryId:'category_fixture',url:'https://example.invalid/'};
test('all six actual client operations decode to exact typed commands',async()=>{
 for(const [path,method,body,headers,command] of [
  ['/categories','POST',category,key,{kind:'createCategory',...category}],['/categories/category_fixture','PATCH',category,edit,{kind:'editCategory',id:'category_fixture',revision:7,...category}],['/categories/category_fixture','DELETE',undefined,edit,{kind:'deleteCategory',id:'category_fixture',revision:7}],
  ['/links','POST',link,key,{kind:'createLink',...link}],['/links/link_fixture','PATCH',link,edit,{kind:'editLink',id:'link_fixture',revision:7,...link}],['/links/link_fixture','DELETE',undefined,edit,{kind:'deleteLink',id:'link_fixture',revision:7}]
 ]){const result=await decodeDirectoryRequest(wire(path,method,body,headers),signal);a.deepEqual(result,mutation(command));a.ok(Object.isFrozen(result.request.command));}
});
test('a delete with an empty body stream decodes, and one with bytes does not',async()=>{
 const wireDelete=text=>new Request(base+'/links/link_fixture',{method:'DELETE',headers:edit,duplex:'half',body:new ReadableStream({start(c){if(text)c.enqueue(new TextEncoder().encode(text));c.close();}})});
 a.deepEqual(await decodeDirectoryRequest(wireDelete(),signal),mutation({kind:'deleteLink',id:'link_fixture',revision:7}));
 a.deepEqual(await decodeDirectoryRequest(wireDelete('{}'),signal),{ok:false,code:'INVALID_INPUT'});
});
test('only exact-key reconciliation is decoded, without replay or unknown-key fallback',async()=>{
 a.deepEqual(await decodeDirectoryRequest(wire('/reconcile','POST',{attemptKey:'attempt_fixture'}),signal),{ok:true,request:{kind:'reconcile',attemptKey:'attempt_fixture'}});
 for(const body of [{attemptKey:null},{attemptKey:'attempt_fixture',owner:'other'},{attemptKey:'a/b'}])a.deepEqual(await decodeDirectoryRequest(wire('/reconcile','POST',body),signal),{ok:false,code:'INVALID_INPUT'});
 a.deepEqual(await decodeDirectoryRequest(wire('/reconcile','POST',{attemptKey:'attempt_fixture'},key),signal),{ok:false,code:'INVALID_INPUT'});
});
test('rejects missing, weak, multiple, unsafe and noncanonical revisions or keys',async()=>{
 a.deepEqual(await decodeDirectoryRequest(wire('/links/link_fixture','PATCH',link,key),signal),{ok:false,code:'PRECONDITION_REQUIRED'});
 for(const revision of ['W/"7"','"7", "8"','"0"','"07"','"9007199254740992"','*'])a.deepEqual(await decodeDirectoryRequest(wire('/links/link_fixture','PATCH',link,{...key,'If-Match':revision}),signal),{ok:false,code:'INVALID_INPUT'});
 for(const headers of [{},{'Idempotency-Key':'a/b'},edit])a.deepEqual(await decodeDirectoryRequest(wire('/links','POST',link,headers),signal),{ok:false,code:'INVALID_INPUT'});
});
test('rejects wrong methods, extra fields, invalid field types, query and delete bodies',async()=>{
 for(const r of [wire('/links','PATCH',link,key),wire('/links/link_fixture','POST',link,edit),wire('/links?owner=x','POST',link,key),wire('/links/link_fixture','DELETE',{},edit),wire('/links','POST',{...link,ownerId:'foreign'},key),wire('/categories','POST',{...category,order:'3'},key),wire('/links','POST',{...link,categoryId:'a/b'},key),wire('/categories','POST',category,{...key,'Content-Type':'text/plain'})])a.deepEqual(await decodeDirectoryRequest(r,signal),{ok:false,code:'INVALID_INPUT'});
});
test('bounded real request stream rejects oversized, invalid UTF8, BOM and false length',async()=>{
 for(const [body,headers] of [[new Uint8Array(DIRECTORY_REQUEST_LIMIT+1),{}],[Uint8Array.from([0xff]),{}],[Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(JSON.stringify(category))]),{}],[JSON.stringify(category),{'Content-Length':'1'}]]){
  const r=new Request(base+'/categories',{method:'POST',body,headers:{...key,'Content-Type':'application/json',...headers}});a.deepEqual(await decodeDirectoryRequest(r,signal),{ok:false,code:'INVALID_INPUT'});
 }
});
test('aborted streamed body is cancelled and cannot decode a command',async()=>{
 const c=new AbortController();let cancelled=false;
 const stream=new ReadableStream({start(){},cancel(){cancelled=true;}});
 const r=new Request(base+'/categories',{method:'POST',body:stream,duplex:'half',headers:{...key,'Content-Type':'application/json'}});
 const pending=decodeDirectoryRequest(r,c.signal);c.abort();a.deepEqual(await pending,{ok:false,code:'UNAVAILABLE'});a.equal(cancelled,true);
});
