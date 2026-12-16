const test=require('node:test'),a=require('node:assert/strict');
const {createApplication}=require('../.build/apps/api/src/core/application');
const origin='https://fixture.invalid',unavailable={freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null};
function fixture({prepare,legacy,verify,clock=Date.now}={}){
 const now=clock(),ctx={principal:{kind:'owner',ownerId:'owner',sessionId:'session',issuer:'issuer',subject:'subject',revoked:false,csrf:'a'.repeat(64),elevation:null,expiresAtMs:now+60_000},recipientScope:'recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:now+60_000};
 const read=async()=>Response.json({ok:true,data:null});
 const feature={enabled:true,read,prepareHome:prepare,home:async()=>{throw Error('legacy intelligence must not run');}};
 let calls=0;
 const app=createApplication({origin,clock,verify:async r=>verify?verify(++calls,ctx,r):ctx,features:{intelligence:feature,...(legacy?{productivity:{enabled:true,read,home:legacy}}:{})},preferences:{read:async()=>({theme:'dark',density:'comfortable',revision:1})},assets:read});
 return {ctx,home:signal=>app.fetch(new Request(origin+'/api/v1/home',{signal})),calls:()=>calls};
}
const projection=ctx=>({ownerScope:ctx.principal.ownerId,recipientScope:ctx.recipientScope,projection:{freshness:{status:'fresh',observedAt:new Date(ctx.requestNowMs).toISOString()},coverage:'partial',data:{count:1}}});
const entry=async r=>{a.equal(r.status,200);a.equal(r.headers.get('cache-control'),'private, no-store');return (await r.json()).data.features.find(x=>x.id==='intelligence').summary;};
test('prepare receives original request and live signal, finalize runs once after other aggregate awaits, no later auth await',async()=>{
 let complete=false,finish=0,prepared=0;const order=[];
 const f=fixture({legacy:async()=>{await Promise.resolve();complete=true;return null;},verify:async(n,c)=>{order.push('verify');return c;},prepare:async(r,c,s)=>{prepared++;a.equal(new URL(r.url).pathname,'/api/v1/home');a.equal(s.aborted,false);return {async finalize(){finish++;a.ok(complete);a.equal(s.aborted,false);order.push('finalize');return projection(c);}};}});
 a.equal((await entry(await f.home())).data.count,1);a.equal(prepared,1);a.equal(finish,1);a.equal(order.at(-1),'finalize');
});
test('missing or mismatched final projection stays unavailable',async()=>{
 for(const prepare of [async()=>null,async()=>({finalize:async()=>null}),async(_r,c)=>({finalize:async()=>({...projection(c),recipientScope:'foreign'})})]){const f=fixture({prepare});a.deepEqual(await entry(await f.home()),unavailable);}
});
test('scope changes before finalization or after failed proof deny entire home',async()=>{
 let called=0;
 const f=fixture({verify:async(n,c)=>n===1?c:{...c,recoveryEpoch:2},prepare:async()=>({finalize:async()=>{called++;return null;}})});
 const r=await f.home();a.equal(r.status,503);a.equal(Object.hasOwn(await r.json(),'data'),false);a.equal(called,0);
 const g=fixture({verify:async(n,c)=>n<3?c:null,prepare:async()=>({finalize:async()=>null})});a.equal((await g.home()).status,503);
});
test('request abort during finalization fails closed; private count never released',async()=>{
 const ctl=new AbortController();const f=fixture({prepare:async(_r,c)=>({finalize:async()=>{ctl.abort();return projection(c);}})});
 const r=await f.home(ctl.signal);a.equal(r.status,503);a.equal(Object.hasOwn(await r.json(),'data'),false);
});
test('deadline stops hanging finalization; late count is not released',async()=>{
 let signal;const f=fixture({prepare:async(_r,_c,s)=>{signal=s;return {finalize:()=>new Promise(()=>{})};}});
 const r=await f.home();a.equal(r.status,503);a.equal(signal.aborted,true);a.equal(Object.hasOwn(await r.json(),'data'),false);
});
