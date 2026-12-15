const test=require('node:test'),a=require('node:assert/strict');
const {createScopedReadTransport}=require('../.build/apps/web/src/core/scoped-read');
function fixture({verify=async()=>true,response=()=>Response.json({ok:true,data:[1]})}={}){
 let calls=0,checks=0,invalidated=0;
 const read=createScopedReadTransport({verify:async s=>{checks++;return verify(s,checks)},invalidate:()=>invalidated++},p=>p==='/api/v1/tasks',async(p,i)=>{calls++;a.equal(p,'/api/v1/tasks');a.equal(i.method,'GET');a.equal(i.credentials,'same-origin');a.equal(i.cache,'no-store');a.equal(i.redirect,'error');return response()});
 return {read,calls:()=>calls,checks:()=>checks,invalidated:()=>invalidated};
}
test('verified same-origin read checks authority before and after bounded JSON',async()=>{const f=fixture();a.deepEqual(await (await f.read('/api/v1/tasks',{method:'GET'})).json(),{ok:true,data:[1]});a.equal(f.checks(),2);a.equal(f.calls(),1);});
test('write, foreign URL, denied feature and cancelled read cannot fetch',async()=>{const f=fixture();for(const [p,i] of [['/api/v1/tasks',{method:'POST'}],['https://foreign.invalid/api/v1/tasks',{method:'GET'}],['/api/v1/goals',{method:'GET'}],['/api/v1/tasks',{method:'GET',signal:AbortSignal.abort()}]])await a.rejects(f.read(p,i));a.equal(f.calls(),0);const g=fixture({verify:async()=>false});await a.rejects(g.read('/api/v1/tasks',{method:'GET'}));a.equal(g.calls(),0);});
test('revoked session or oversized body is never delivered',async()=>{const f=fixture({verify:async(_s,n)=>n===1});await a.rejects(f.read('/api/v1/tasks',{method:'GET'}));a.equal(f.calls(),1);const g=fixture({response:()=>Response.json('x'.repeat(2*1024*1024))});await a.rejects(g.read('/api/v1/tasks',{method:'GET'}));a.equal(g.checks(),1);});
test('server denial invalidates the protected view',async()=>{for(const status of [401,403]){const f=fixture({response:()=>new Response(null,{status})});await a.rejects(f.read('/api/v1/tasks',{method:'GET'}));a.equal(f.invalidated(),1);}});
