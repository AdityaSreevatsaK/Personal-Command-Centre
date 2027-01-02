const test=require('node:test'),a=require('node:assert/strict');
const {createNotesRoute}=require('../.build/apps/api/src/modules/productivity/notes-route');
const origin='https://fixture.invalid',csrf='a'.repeat(64);
test('DELETE accepts EOF only, rejects actual bytes, deceptive lengths and stalled body before opening port',async()=>{
 let opened=0,submitted=0;const now=Date.now(),ctx={principal:{kind:'owner',ownerId:'synthetic-owner',sessionId:'synthetic-session',issuer:'fixture',subject:'fixture',expiresAtMs:now+60000,revoked:false,csrf},recipientScope:'synthetic-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:now+60000};
 const route=createNotesRoute(async()=>{opened++;return {async submit(cmd,key,expected){submitted++;a.deepEqual(cmd,{op:'delete',id:'synthetic-note'});a.equal(key,'synthetic-delete');a.equal(expected,2);return {id:'synthetic-note',revision:3};}};},async()=>({...ctx,requestNowMs:Date.now()}),()=>null,origin,Date.now,1000);
 const request=(body,headers={})=>new Request(origin+'/api/v1/notes/synthetic-note',{method:'DELETE',headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':'synthetic-delete','If-Match':'"2"',...headers},...(body===undefined?{}:{body,duplex:'half'})});
 const run=r=>route.mutate(r,{...ctx,requestNowMs:Date.now()},'synthetic-correlation');
 a.equal((await run(request(undefined))).status,200);
 a.equal((await run(request(new ReadableStream({start(c){c.close();}}),{'Content-Length':'0'}))).status,200);
 a.equal((await run(request(new ReadableStream({start(c){c.enqueue(new Uint8Array(0));c.close();}})))).status,200);
 a.equal((await run(request('x',{'Content-Length':'0'}))).status,400);
 a.equal((await run(request('x'))).status,400);
 a.equal((await run(request(undefined,{'Content-Length':'1'}))).status,400);
 // Workerd adds this header itself when it does not know the length of an empty body.
 a.equal((await run(request(new ReadableStream({start(c){c.close();}}),{'Transfer-Encoding':'chunked'}))).status,200);
 a.equal((await run(request('x',{'Transfer-Encoding':'chunked'}))).status,400);
 a.equal((await run(request(undefined,{'Transfer-Encoding':'gzip, chunked'}))).status,400);
 let cancelled=false;const r=await run(request(new ReadableStream({cancel(){cancelled=true;}})));a.ok([400,503].includes(r.status));a.equal(cancelled,true);
 a.equal(opened,4);a.equal(submitted,4);
});
