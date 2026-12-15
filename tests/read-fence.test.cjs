const test=require('node:test'),a=require('node:assert/strict');
const {fenceRead}=require('../.build/apps/api/src/core/read-fence');
function fixture(targets=[{sourceKey:'synthetic-target',revision:1}]){
 let now=1000,current=true,reads=0,proofs=0;const initial={items:targets};
 const o={initial,targets,bindingKey:'synthetic-binding',deadline:2000,signal:new AbortController().signal,clock:()=>now,current:async()=>current,reread:async()=>{reads++;return structuredClone(initial)},verify:async t=>{proofs++;return {bindingKey:'synthetic-binding',targets:t,allowed:true,observedAtMs:now,validUntilMs:1500}}};
 return {o,clock:x=>now=x,deny:()=>current=false,reads:()=>reads,proofs:()=>proofs};
}
test('exact proof and reread admit a populated and empty snapshot',async()=>{for(const targets of [undefined,[]]){const f=fixture(targets);a.deepEqual(await fenceRead(f.o),f.o.initial);a.equal(f.reads(),1);a.equal(f.proofs(),1);}});
test('missing, mismatched, expired and extended proof fail before reread',async()=>{for(const change of [null,{bindingKey:'other'},{targets:[]},{observedAtMs:999},{validUntilMs:1000},{validUntilMs:2001},{allowed:false}]){const f=fixture(),verify=f.o.verify;f.o.verify=async t=>change===null?null:{...await verify(t),...change};a.equal(await fenceRead(f.o),null);a.equal(f.reads(),0);}});
test('scope revocation, changed row and expiry during reread fail closed',async()=>{for(const mode of ['revoked','changed','expired']){const f=fixture(),read=f.o.reread;f.o.reread=async()=>{const result=await read();if(mode==='revoked')f.deny();if(mode==='expired')f.clock(1500);if(mode==='changed')return {items:[]};return result;};a.equal(await fenceRead(f.o),null);a.equal(f.reads(),1);}});
test('duplicate targets and cancelled request do not consult proof',async()=>{const f=fixture([{sourceKey:'x',revision:1},{sourceKey:'x',revision:2}]);a.equal(await fenceRead(f.o),null);a.equal(f.proofs(),0);const g=fixture();g.o.signal=AbortSignal.abort();a.equal(await fenceRead(g.o),null);a.equal(g.proofs(),0);});
