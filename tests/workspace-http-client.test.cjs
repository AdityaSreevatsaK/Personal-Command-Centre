const {test}=require('node:test');const a=require('node:assert/strict');
const {createSessionClient}=require('../.build/apps/web/src/modules/workspace/session-client');
const {unsavedWork}=require('../.build/apps/web/src/core/unsaved-work');
const {featureTransport}=require('../.build/apps/web/src/modules/workspace/feature-read');
const {createPreferencesClient}=require('../.build/apps/web/src/modules/workspace/preferences-client');
const csrf='A'.repeat(43),now=100000,expiresAtMs=now+600000;
function harness(){let capabilities=['gateway','health'],token=csrf,deadline=expiresAtMs,meStatus=200,signed=true,serial=0;const calls=[];
 const transport=async(path,init)=>{calls.push({path,init});a.equal(init.credentials,'same-origin');a.equal(init.cache,'no-store');a.ok(init.redirect==='error'||path==='/api/v1/session/getSessionScope'&&init.redirect==='manual');
 if(path==='/api/v1/auth/session')return signed?Response.json({authenticated:true,csrf:token,expiresAtMs:deadline}):new Response(null,{status:401});
 if(path==='/api/v1/session/getSessionScope')return meStatus===200?Response.json({ok:true,data:{capabilities,csrf:token,expiresAtMs:deadline}}):new Response(null,{status:meStatus});
 if(path==='/api/v1/auth/logout'){signed=false;return new Response(null,{status:204});}
 a.equal(path,'/api/v1/preferences/getPreferences');a.equal(init.method,'GET');return Response.json({ok:true,data:{theme:'light',density:'comfortable',revision:1}},{headers:{ETag:'"1"'}});
 };const session=createSessionClient(transport,()=>now,()=> 'instance-'+(++serial));return {session,transport,calls,deny:()=>meStatus=403,cap:v=>capabilities=v,rotate:()=>token='B'.repeat(43),deadline:v=>deadline=v};}
test('raw auth status cannot admit a workspace without /me capability grant',async()=>{const h=harness();try{h.deny();await h.session.verify();a.equal(h.session.getSnapshot().status,'unavailable');a.equal(h.session.getSnapshot().instanceKey,null);a.deepEqual(h.session.getSnapshot().capabilities,[]);}finally{h.session.dispose();}});
test('exact capabilities, current verification and synchronous protected preferences retirement',async()=>{const h=harness(),s=h.session;try{await s.verify();const key=s.getSnapshot().instanceKey;a.deepEqual(s.getSnapshot().capabilities,['gateway','health']);a.equal(s.canAccess(key,'gateway'),true);a.equal(s.canAccess(key,'automation'),false);const p=createPreferencesClient(s,key,()=>true,h.transport);try{await p.refresh();a.equal(p.getSnapshot().preferences.revision,1);h.cap(['health']);a.equal(await s.verifyFeature(key,'gateway',new AbortController().signal),false);a.equal(s.getSnapshot().instanceKey,null);a.deepEqual(s.getSnapshot().capabilities,[]);a.equal(p.getSnapshot().preferences,null);}finally{p.dispose();}}finally{s.dispose();}});
test('APP-03 read-only preferences cannot send PATCH even with legacy policy true',async()=>{const h=harness(),s=h.session;try{await s.verify();const p=createPreferencesClient(s,s.getSnapshot().instanceKey,()=>true,h.transport);try{await p.refresh();await p.change({theme:'dark',density:'compact'},1);a.equal(p.getSnapshot().writeBlocked,true);a.equal(p.getSnapshot().preferences.theme,'light');a.equal(h.calls.filter(c=>c.init.method==='PATCH').length,0);}finally{p.dispose();}}finally{s.dispose();}});
test('stable earlier scope deadline and CSRF cannot silently extend or rotate',async()=>{for(const delta of [h=>h.deadline(expiresAtMs+1000),h=>h.rotate()]){const h=harness(),s=h.session;try{await s.verify();const key=s.getSnapshot().instanceKey;delta(h);a.equal(await s.verifyCurrent(key,new AbortController().signal),false);a.equal(s.getSnapshot().instanceKey,null);}finally{s.dispose();}}});
test('confirmed logout clears registry before network completion',async()=>{const h=harness(),s=h.session;try{await s.verify();const out=s.logout();a.equal(s.getSnapshot().instanceKey,null);a.deepEqual(s.getSnapshot().capabilities,[]);await out;a.equal(s.getSnapshot().status,'anonymous');}finally{s.dispose();}});

test('concurrent bootstrap shares one status/me pair; both requests overlap',async()=>{let starts=0;const csrf='A'.repeat(43),deadline=Date.now()+600000;let release;const barrier=new Promise(resolve=>release=resolve);const s=createSessionClient(async p=>{starts++;if(starts===2)release();await barrier;return p.endsWith('/session')?Response.json({authenticated:true,csrf,expiresAtMs:deadline}):Response.json({ok:true,data:{capabilities:[],csrf,expiresAtMs:deadline}});});try{const p=s.verify(),q=s.verify();a.equal(p,q);await Promise.race([p,new Promise((_,reject)=>setTimeout(()=>reject(Error('serial bootstrap')),1000))]);a.equal(starts,2);a.equal(s.getSnapshot().status,'ready');}finally{s.dispose();}});

test('explicit verified owner preference write uses exact CAS, CSRF and no retry',async()=>{const token='A'.repeat(43),deadline=Date.now()+600000;let revision=1,theme='light',patches=0;const transport=async(path,init)=>{if(path.endsWith('/session'))return Response.json({authenticated:true,csrf:token,expiresAtMs:deadline});if(path.endsWith('/getSessionScope'))return Response.json({ok:true,data:{capabilities:[],csrf:token,expiresAtMs:deadline,preferencesWritable:true}});a.equal(path,init.method==='PATCH'?'/api/v1/preferences/updatePreferences':'/api/v1/preferences/getPreferences');if(init.method==='PATCH'){patches++;a.equal(init.headers['If-Match'],'"1"');a.equal(init.headers['X-CSRF-Token'],token);theme=JSON.parse(init.body).theme;revision++;}return Response.json({ok:true,data:{theme,density:'comfortable',revision}},{headers:{ETag:'"'+revision+'"'}});};const s=createSessionClient(transport);try{await s.verify();const key=s.getSnapshot().instanceKey,p=createPreferencesClient(s,key,()=>true,transport);try{await p.refresh();a.equal(p.getSnapshot().writeBlocked,false);await p.change({theme:'dark',density:'comfortable'},1);a.equal(p.getSnapshot().preferences.theme,'dark');a.equal(p.getSnapshot().preferences.revision,2);a.equal(patches,1);await p.change({theme:'light',density:'comfortable'},1);a.equal(patches,1);}finally{p.dispose();}}finally{s.dispose();}});

test('fresh scope revalidation uses one authoritative me request without TTL reuse',async()=>{const h=harness(),session=h.session;try{await session.verify();const key=session.getSnapshot().instanceKey,start=h.calls.length;a.equal(await session.verifyCurrent(key,new AbortController().signal),true);a.equal(await session.verifyCurrent(key,new AbortController().signal),true);a.deepEqual(h.calls.slice(start).map(call=>call.path),['/api/v1/session/getSessionScope','/api/v1/session/getSessionScope']);h.rotate();a.equal(await session.verifyCurrent(key,new AbortController().signal),false);a.equal(session.getSnapshot().instanceKey,null);}finally{session.dispose();}});

test('presentation is optional, exact and retired with scope; no extra request or persistent browser storage',async()=>{const {decodeScope}=require('../.build/apps/web/src/modules/workspace/application-scope');const base={csrf,expiresAtMs,capabilities:[]},decode=x=>decodeScope({ok:true,data:x},{csrf,expiresAtMs},now);a.equal(decode(base).displayName,undefined);a.equal(decode({...base,displayName:'Sample Owner'}).displayName,'Sample Owner');for(const displayName of ['','<script>',' Sample Owner','a\u0000b',null,42])a.equal(decode({...base,displayName}),null);a.equal(decode({...base,displayName:'Sample Owner',unknown:true}),null);let displayName='Sample Owner',reads=0;const client=createSessionClient(async path=>{reads++;return path.endsWith('/session')?Response.json({authenticated:true,csrf,expiresAtMs}):Response.json({ok:true,data:{...base,displayName}})},()=>now,()=> 'fixture-view');try{await client.verify();a.equal(reads,2);a.equal(client.getSnapshot().displayName,displayName);displayName='New Name';a.equal(await client.verifyCurrent('fixture-view',new AbortController().signal),false);a.equal(client.getSnapshot().displayName,undefined);}finally{client.dispose();}});


test('concurrent fresh scope checks share only their pre-dispatch cohort, never completed or already sent requests',async()=>{
 const h=harness(),s=h.session;try{await s.verify();const key=s.getSnapshot().instanceKey,start=h.calls.length,c=new AbortController();
 const a1=s.verifyCurrent(key,c.signal),a2=s.verifyFeature(key,'gateway',c.signal),a3=s.verifyFeature(key,'health',c.signal);
 a.deepEqual(await Promise.all([a1,a2,a3]),[true,true,true]);a.equal(h.calls.length-start,1);
 await s.verifyCurrent(key,c.signal);a.equal(h.calls.length-start,2);
 const first=s.verifyCurrent(key,c.signal);await Promise.resolve();const later=s.verifyCurrent(key,c.signal);a.deepEqual(await Promise.all([first,later]),[true,true]);a.equal(h.calls.length-start,4);
 }finally{s.dispose();}
});
test('scope cohort cancellation is per subscriber, and revocation denies every outstanding subscriber',async()=>{
 const h=harness(),s=h.session;try{await s.verify();const key=s.getSnapshot().instanceKey,start=h.calls.length,one=new AbortController(),two=new AbortController();
 const p=s.verifyCurrent(key,one.signal),q=s.verifyCurrent(key,two.signal);one.abort();a.deepEqual(await Promise.all([p,q]),[false,true]);a.equal(h.calls.length-start,1);
 const before=h.calls.length,all=new AbortController(),x=s.verifyCurrent(key,all.signal),y=s.verifyCurrent(key,all.signal);all.abort();a.deepEqual(await Promise.all([x,y]),[false,false]);a.equal(h.calls.length,before);
 h.cap(['health']);const v=await Promise.all([s.verifyCurrent(key,two.signal),s.verifyFeature(key,'gateway',two.signal)]);a.deepEqual(v,[false,false]);a.equal(s.getSnapshot().instanceKey,null);
 }finally{s.dispose();}
});

test('a stalled first session check ends retryable and admits nothing',async()=>{
 const stalled=(_path,init)=>new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason)));
 const s=createSessionClient(stalled,()=>now,()=>'instance-1',10),keepAlive=setTimeout(()=>{},1000);
 try{await s.verify();const state=s.getSnapshot();a.equal(state.status,'unavailable');a.equal(state.instanceKey,null);a.deepEqual(state.capabilities,[]);}finally{clearTimeout(keepAlive);s.dispose();}
});
test('only a check without any answer spares a session with unsaved work, and it still fails its caller',async t=>{
 // A browser rejects a redirect like a lost connection unless it is asked to show it. It then has status 0, as Response.error() has.
 const redirects=new Set();t.after(()=>unsavedWork.clear());const lost=()=>{throw TypeError('Failed to fetch');};
 for(const [answer,unsaved,lives] of [[lost,true,true],[lost,false,false],...[401,403,503].map(status=>[()=>new Response(null,{status}),true,false]),[()=>Response.json({ok:true,data:{capabilities:['health'],csrf,expiresAtMs}}),true,false],[()=>Response.json({}),true,false],[()=>Response.error(),true,false]]){
  const h=harness();let broken=false;const s=createSessionClient((path,init)=>broken&&path.endsWith('getSessionScope')?Promise.resolve().then(()=>{redirects.add(init.redirect);return answer();}):h.transport(path,init),()=>now,()=>'k');
  try{
   await s.verify();unsavedWork.clear();if(unsaved)unsavedWork.add('Sets');broken=true;
   let reads=0;const read=featureTransport(s,'k','health',()=>true,async()=>{reads++;return Response.json({});});
   await a.rejects(read('/api/v1/health/x',{method:'GET'}),{reason:lives?'failed':'ended'});a.equal(reads,0);a.equal(s.canAccess('k','health'),lives);
   // The next check asks again, and only a good answer admits a read.
   if(lives){a.equal(await s.verifyFeature('k','health',new AbortController().signal),false);broken=false;a.equal(await s.verifyFeature('k','health',new AbortController().signal),true);}
  }finally{s.dispose();h.session.dispose();}
 }
 a.deepEqual([...redirects],['manual']);
});
