const test=require('node:test'),a=require('node:assert/strict');
const {createApplication}=require('../.build/apps/api/src/core/application');
const origin='https://fixture.invalid';
const context=(csrf='a'.repeat(64))=>({principal:{kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'https://fixture-issuer.invalid',subject:'fixture-subject',expiresAtMs:5000,csrf,revoked:false},recipientScope:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:1000,scopeExpiresAtMs:4000});
test('PILOT-RELEASE-01: scope retired during asset retrieval denies body and cancels it',async()=>{
 let binding=context(),cancelled=0;
 const app=createApplication({origin,clock:()=>1000,verify:async()=>binding,preferences:{read:async()=>({theme:'dark',density:'comfortable',revision:1})},features:{},assets:async()=>{
  binding=null;return new Response(new ReadableStream({cancel(){cancelled++;},start(c){c.enqueue(new TextEncoder().encode('synthetic-protected'));}}),{headers:{'Content-Type':'text/javascript'}});
 }});
 const r=await app.fetch(new Request(origin+'/assets/main.js'));a.equal(r.status,503);a.equal((await r.text()).includes('synthetic-protected'),false);a.equal(cancelled,1);
});
test('PILOT-RELEASE-01: preference projection denied after token rotation or revoked scope',async()=>{
 for(const mode of ['rotate','revoke']){
 let binding=context();const app=createApplication({origin,clock:()=>1000,verify:async()=>binding,features:{},assets:async()=>new Response(null),preferences:{async read(){binding=mode==='rotate'?context('b'.repeat(64)):null;return {theme:'dark',density:'comfortable',revision:1};}}});
 const r=await app.fetch(new Request(origin+'/api/v1/preferences'));a.equal(r.status,503);a.equal((await r.text()).includes('comfortable'),false);
 }
});
test('PILOT-RELEASE-01: current unchanged binding preserves protected asset and preference read',async()=>{
 const app=createApplication({origin,clock:()=>1000,verify:async()=>context(),features:{},assets:async()=>new Response('synthetic-asset'),preferences:{read:async()=>({theme:'dark',density:'comfortable',revision:1})}});
 a.equal(await(await app.fetch(new Request(origin+'/assets/main.js'))).text(),'synthetic-asset');const pref=await app.fetch(new Request(origin+'/api/v1/preferences'));a.equal(pref.status,200);a.deepEqual((await pref.json()).data,{theme:'dark',density:'comfortable',revision:1});
});
