const test=require('node:test'),a=require('node:assert/strict');
const {createSessionClient}=require('../.build/apps/web/src/modules/workspace/session-client.js');
const {createHealthHostLifecycle}=require('../.build/apps/web/src/modules/health/host-lifecycle.js');
const {aggregate}=require('../.build/apps/api/src/modules/health/domain.js');
const profile='synthetic-profile',other='other-synthetic-profile',token='a'.repeat(64);
const response=data=>Response.json({ok:true,data},{headers:{'Cache-Control':'private, no-store'}});
async function setup(t){
 let selected=profile,retired=0,profiles=0,summaries=0;
 const now=Date.now(),expiresAtMs=now+60000;
 const activity={status:'unavailable',refreshCoverage:'unknown',lastSuccessfulAt:null};
 const summary=aggregate({ownerId:'synthetic-owner',profileId:profile},'2026-01-01',7,{heightMm:null,goals:{steps:null,waterMl:null,startWeightG:null,targetWeightG:null},nativeActivity:{steps:activity,distanceMm:activity}},[],now);
 const transport=async(p,o)=>{
  if(o.signal?.aborted)throw Error('ABORT');
  a.equal(o.method,'GET');
  if(p==='/api/v1/auth/session')return Response.json({authenticated:true,csrf:token,expiresAtMs});
  if(p==='/api/v1/me')return response({csrf:token,expiresAtMs,capabilities:['health']});
  if(p==='/api/v1/health/profile'){profiles++;return response({profileId:selected});}
  if(p==='/api/v1/health/'+profile+'/summary?days=7'){summaries++;return response(summary);}
  throw Error('unexpected route');
 };
 const session=createSessionClient(transport,Date.now,()=> 'synthetic-session');await session.verify();
 const host=createHealthHostLifecycle(session,'synthetic-session',()=>retired++,transport);
 t.after(()=>{host.dispose();session.dispose();});
 const bound=await host.open();
 return {session,bound,summary,select:id=>{selected=id;},retired:()=>retired,profiles:()=>profiles,summaries:()=>summaries};
}
function duringDecode(t,fn){
 const original=Response.prototype.json;
 let decoded=0;
 t.after(()=>{Response.prototype.json=original;});
 Response.prototype.json=async function(){
  const value=await original.call(this);
  if(value?.ok===true&&value.data?.window?.days===7){decoded++;await fn();}
  return value;
 };
 return ()=>decoded;
}
test('HEALTH-HOST-03 current decoded summary is published only after a fourth profile check',async t=>{
 const f=await setup(t);const decoded=duringDecode(t,()=>a.equal(f.profiles(),3));
 a.deepEqual(await f.bound.client.read(profile,7,new AbortController().signal),f.summary);
 a.equal(decoded(),1);a.equal(f.profiles(),4);a.equal(f.summaries(),1);a.equal(f.retired(),0);
});
test('HEALTH-HOST-03 changed selected profile during final decode retires even with unchanged token',async t=>{
 const f=await setup(t);const decoded=duringDecode(t,()=>{
  a.equal(f.profiles(),3);a.equal(f.session.csrfFor('synthetic-session'),token);f.select(other);
 });
 await a.rejects(f.bound.client.read(profile,7,new AbortController().signal),/UNAVAILABLE/);
 a.equal(decoded(),1);a.equal(f.profiles(),4);a.equal(f.summaries(),1);a.equal(f.retired(),1);a.equal(f.bound.current(),false);
 a.equal(f.session.getSnapshot().status,'unavailable');
});
test('HEALTH-HOST-03 caller abort during decode blocks publication without retiring valid session',async t=>{
 const f=await setup(t),controller=new AbortController();const decoded=duringDecode(t,()=>controller.abort());
 await a.rejects(f.bound.client.read(profile,7,controller.signal),/UNAVAILABLE/);
 a.equal(decoded(),1);a.equal(f.profiles(),3);a.equal(f.summaries(),1);a.equal(f.retired(),0);a.equal(f.bound.current(),true);
});
