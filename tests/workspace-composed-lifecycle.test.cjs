// ASSEMBLY-03 bounded transport/host acceptance, NOT a browser or live server run.
const {test}=require('node:test');const a=require('node:assert/strict');
const {createSessionClient}=require('../.build/apps/web/src/modules/workspace/session-client');
const {createPreferencesClient}=require('../.build/apps/web/src/modules/workspace/preferences-client');
const {instantiateModules}=require('../.build/apps/web/src/modules/workspace/module-factories');
const {createScopedReadTransport}=require('../.build/apps/web/src/core/scoped-read');
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
function fixture(t){
 let now=100000,expiresAtMs=160000,signed=false,capabilities=['productivity'],serial=0;
 const csrf='A'.repeat(43),calls=[],factoriesCalled=[];
 let taskReply=async()=>Response.json({ok:true,data:{items:[{id:'synthetic-task'}],nextCursor:null}});
 const transport=async(path,init)=>{
  calls.push([path,init.method]);a.equal(init.credentials,'same-origin');a.equal(init.cache,'no-store');a.ok(init.redirect==='error'||path==='/api/v1/session/getSessionScope'&&init.redirect==='manual');
  if(path==='/api/v1/auth/session')return signed?Response.json({authenticated:true,csrf,expiresAtMs}):new Response(null,{status:401});
  if(path==='/api/v1/me')return signed?Response.json({ok:true,data:{csrf,expiresAtMs,capabilities}}):new Response(null,{status:401});
  if(path==='/api/v1/auth/logout'){signed=false;return new Response(null,{status:204});}
  if(path==='/api/v1/preferences'&&init.method==='GET')return Response.json({ok:true,data:{theme:'dark',density:'comfortable',revision:1}},{headers:{ETag:'"1"'}});
  if(path==='/api/v1/tasks?limit=25'&&init.method==='GET')return taskReply();
  throw Error('unexpected network request '+path);
 };
 const session=createSessionClient(transport,()=>now,()=> 'instance-'+(++serial));t.after(()=>session.dispose());
 const factories=Object.fromEntries(['productivity','gateway','health','automation','intelligence'].map(id=>[id,key=>{factoriesCalled.push([id,key]);return {id};}]));
 function modules(state=session.getSnapshot()){
  if(state.status!=='ready'||!state.instanceKey)return [];
  return instantiateModules(state.instanceKey,state.capabilities,factories,()=>{const s=session.getSnapshot();return s.status==='ready'&&s.instanceKey===state.instanceKey&&s.capabilities===state.capabilities&&s.expiresAtMs!==null&&s.expiresAtMs>now;});
 }
 function preferences(key){const p=createPreferencesClient(session,key,()=>true,transport);t.after(()=>p.dispose());return p;}
 function read(key,id){return createScopedReadTransport({verify:s=>session.verifyFeature(key,id,s),invalidate:()=>session.invalidate(key)},p=>p==='/api/v1/tasks?limit=25',transport);}
 return {session,calls,factoriesCalled,modules,preferences,read,login:(caps=['productivity'])=>{signed=true;capabilities=caps;},caps:v=>capabilities=v,expire:()=>now=expiresAtMs,reply:v=>taskReply=v};
}
test('connected signed-out to signed-in capability registry, real preferences client and read-only module transport',async t=>{
 const f=fixture(t);await f.session.verify();a.equal(f.session.getSnapshot().status,'anonymous');a.deepEqual(f.modules(),[]);a.deepEqual(f.factoriesCalled,[]);a.deepEqual(f.calls,[['/api/v1/auth/session','GET']]);
 f.login();await f.session.verify();const state=f.session.getSnapshot(),key=state.instanceKey;a.ok(key);a.deepEqual(f.modules(),[{id:'productivity'}]);
 const pref=f.preferences(key);await pref.refresh();a.equal(pref.getSnapshot().preferences.theme,'dark');a.equal(pref.getSnapshot().writeBlocked,true);
 const read=f.read(key,'productivity');a.equal((await (await read('/api/v1/tasks?limit=25',{method:'GET'})).json()).data.items[0].id,'synthetic-task');
 const count=f.calls.length;await a.rejects(f.read(key,'gateway')('/api/v1/tasks?limit=25',{method:'GET'}));await a.rejects(read('/api/v1/tasks?limit=25',{method:'POST'}));await pref.change({theme:'light',density:'compact'},1);a.equal(f.calls.length,count);a.deepEqual(f.factoriesCalled,[['productivity',key]]);
 await f.session.logout();a.deepEqual(f.modules(state),[]);a.equal(pref.getSnapshot().preferences,null);await a.rejects(read('/api/v1/tasks?limit=25',{method:'GET'}));a.equal(f.session.getSnapshot().status,'anonymous');
});
test('capability change during delayed protected response retires joined registry and preferences before body delivery',async t=>{
 const f=fixture(t);f.login(['productivity','gateway']);await f.session.verify();const state=f.session.getSnapshot(),key=state.instanceKey,pref=f.preferences(key);await pref.refresh();a.equal(f.modules().length,2);
 const entered=deferred(),pending=deferred();f.reply(()=>{entered.resolve();return pending.promise;});const read=f.read(key,'productivity'),result=read('/api/v1/tasks?limit=25',{method:'GET'});await entered.promise;
 f.caps(['gateway']);pending.resolve(Response.json({ok:true,data:{items:[{id:'stale-task'}],nextCursor:null}}));await a.rejects(result);a.equal(f.session.getSnapshot().instanceKey,null);a.equal(pref.getSnapshot().preferences,null);a.deepEqual(f.modules(state),[]);
 await f.session.verify();const fresh=f.session.getSnapshot();a.notEqual(fresh.instanceKey,key);a.deepEqual(f.modules(),[{id:'gateway'}]);await a.rejects(read('/api/v1/tasks?limit=25',{method:'GET'}));a.equal(pref.getSnapshot().preferences,null);
});
test('scope deadline reached while protected body streams prevents release and retires cached preferences',async t=>{
 const f=fixture(t);f.login();await f.session.verify();const state=f.session.getSnapshot(),key=state.instanceKey,pref=f.preferences(key);await pref.refresh();
 const entered=deferred(),pending=deferred();f.reply(async()=>new Response(new ReadableStream({async start(c){c.enqueue(new TextEncoder().encode('{"ok":true,'));entered.resolve();await pending.promise;c.enqueue(new TextEncoder().encode('"data":[]}'));c.close();}}),{headers:{'Content-Type':'application/json'}}));
 const read=f.read(key,'productivity'),result=read('/api/v1/tasks?limit=25',{method:'GET'});await entered.promise;f.expire();pending.resolve();await a.rejects(result);a.equal(f.session.getSnapshot().status,'anonymous');a.equal(pref.getSnapshot().preferences,null);a.deepEqual(f.modules(state),[]);const count=f.calls.length;await a.rejects(read('/api/v1/tasks?limit=25',{method:'GET'}));a.equal(f.calls.length,count);
});
