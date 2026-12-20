const test=require('node:test'),assert=require('node:assert/strict');
const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');
const form={title:'Fixture',due:null,priority:'normal',category:null},item={id:'fixture-id',kind:'task',revision:1};
test('migration preserves caller-captured exact attempt and cancellation on create and rollback',async()=>{
 const calls=[],s=new AbortController(),c=createProductivityClient(()=> 'fixture-csrf',async(url,init)=>{calls.push({url,init});return Response.json({ok:true,data:{id:item.id,kind:item.kind,revision:init.method==='DELETE'?2:1}})});
 await c.create('task',form,{key:'create-fixture',signal:s.signal});await c.remove(item,{key:'rollback-fixture',signal:s.signal});
 assert.equal(calls.length,2);assert.equal(calls[0].init.headers.get('Idempotency-Key'),'create-fixture');assert.equal(calls[1].init.headers.get('Idempotency-Key'),'rollback-fixture');assert.equal(calls[1].init.headers.get('If-Match'),'"1"');assert.equal(calls[0].init.signal,s.signal);assert.equal(calls[1].init.signal,s.signal);assert.equal(calls[1].init.body,undefined);
});
test('invalid or retired attempts deny before transport; aborted acknowledgement remains unknown',async()=>{
 let calls=0;const s=new AbortController(),c=createProductivityClient(()=> 'fixture-csrf',async()=>{calls++;s.abort();return Response.json({ok:true,data:{id:item.id,kind:item.kind,revision:1}})});
 await assert.rejects(c.create('task',form,{key:'invalid key',signal:s.signal}));assert.equal(calls,0);
 await assert.rejects(c.create('task',form,{key:'valid-key',signal:s.signal}));assert.equal(calls,1);
 await assert.rejects(c.remove(item,{key:'rollback-key',signal:s.signal}));assert.equal(calls,1);
});

test('explicit original receipt lookup through scoped transport never resends a command',async()=>{
 const {createScopedProductivityWrite}=require('../.build/apps/web/src/core/scoped-write');
 const calls=[],token='fixture-csrf',s=new AbortController();let verify=true,wrong=false,invalidations=0;
 const transport=createScopedProductivityWrite({verify:async()=>verify,csrf:()=>token,invalidate:()=>invalidations++},async(url,init)=>{calls.push({url,init});return Response.json({ok:true,data:{id:wrong?'wrong-id':item.id,kind:item.kind,revision:2}})});
 const c=createProductivityClient(()=>'',transport,()=>token),original={key:'original-key',kind:'task',method:'DELETE',id:item.id,expectedRevision:2};
 assert.deepEqual(await c.reconcile(original,s.signal),{id:item.id,kind:item.kind,revision:2});assert.equal(calls.length,1);
 const {url,init}=calls[0];assert.equal(url,'/api/v1/productivity/reconcile');assert.equal(init.method,'POST');assert.equal(init.body,undefined);assert.equal(init.headers.get('Idempotency-Key'),'original-key');assert.equal(init.headers.get('X-PCC-Productivity-Operation'),'DELETE:task:fixture-id');assert.equal(init.headers.has('If-Match'),false);assert.equal(init.headers.has('Content-Type'),false);
 await assert.rejects(c.create('task',form));assert.equal(calls.length,1);
 await assert.rejects(c.reconcile({...original,key:'invalid key'},s.signal));assert.equal(calls.length,1);
 wrong=true;await assert.rejects(c.reconcile(original,s.signal));assert.equal(calls.length,2);
 verify=false;await assert.rejects(c.reconcile(original,s.signal));assert.equal(calls.length,2);
 assert.equal(invalidations,0);assert.equal(createProductivityClient(()=>token,transport).reconcile,undefined);
});
