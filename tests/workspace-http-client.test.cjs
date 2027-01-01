const {test}=require('node:test');const a=require('node:assert/strict');
const {createSessionClient,UNANSWERED_LIMIT_MS}=require('../.build/apps/web/src/modules/workspace/session-client');
const {createPreferencesClient}=require('../.build/apps/web/src/modules/workspace/preferences-client');
const {quickWaits}=require('./quick-waits.cjs');
const csrf='A'.repeat(43),now=100000,expiresAtMs=now+600000;
function harness(){let capabilities=['gateway','health'],token=csrf,deadline=expiresAtMs,meStatus=200,signed=true,serial=0;const calls=[];
 const transport=async(path,init)=>{calls.push({path,init});a.equal(init.credentials,'same-origin');a.equal(init.cache,'no-store');// The recheck must see a redirect as the answer it is; everything else refuses one. No request follows it.
 a.equal(init.redirect,path==='/api/v1/session/getSessionScope'&&session.getSnapshot().status==='ready'?'manual':'error');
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

// A session whose rechecks are answered by `reply`, on clocks the test moves.
async function dropping(t,{timeoutMs,online}={}){
 const token='A'.repeat(43),me=(change={})=>Response.json({ok:true,data:{capabilities:['gateway','notes'],csrf:token,expiresAtMs,displayName:'Sample Owner',...change}});
 const f={me,wall:now,run:0,checks:0,signedIn:()=>Response.json({authenticated:true,csrf:token,expiresAtMs}),reply:()=>me(),down:()=>{throw new TypeError('Failed to fetch');}};let views=0;
 f.outs=0;f.session=createSessionClient(async(path,init)=>{if(path.endsWith('/auth/session'))return f.signedIn();if(path.endsWith('/logout')&&f.out){f.outs++;a.equal(init.headers['X-CSRF-Token'],token);return f.out();}if(f.session.getSnapshot().status==='ready')f.checks++;return f.reply(init);},()=>f.wall,()=>'view-'+(++views),timeoutMs,()=>f.run,online);
 t.after(()=>f.session.dispose());await f.session.verify();f.key=f.session.getSnapshot().instanceKey;
 f.check=(signal=new AbortController().signal)=>f.session.verifyFeature(f.key,'notes',signal);f.open=()=>f.session.getSnapshot().instanceKey===f.key;
 f.pass=(wall,run=wall)=>{f.wall+=wall;f.run+=run;};
 return f;
}
const unreached={reason:'unreached'};
const cutShort=()=>new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('{"ok":'));c.error(new TypeError('network error'));}}),{headers:{'Content-Type':'application/json'}});
test('a check without any answer fails its caller, is never taken for approval, and leaves the workspace open',async t=>{
 const f=await dropping(t,{timeoutMs:20}),hang=init=>new Promise((_,no)=>init.signal.addEventListener('abort',()=>no(init.signal.reason)));
 for(const reply of [f.down,hang,cutShort,...[500,503,522].map(status=>()=>new Response(null,{status}))]){
  f.reply=reply;await a.rejects(f.check(),unreached);a.equal(f.open(),true);a.equal(f.session.getSnapshot().closesAtMs,now+UNANSWERED_LIMIT_MS);
  f.reply=()=>f.me();a.equal(await f.check(),true);a.equal(f.session.getSnapshot().closesAtMs,null);
 }
 // A caller whose own time runs out first, or who leaves, does not hide that no answer came.
 f.reply=hang;await a.rejects(f.check(AbortSignal.timeout(5)),unreached);await new Promise(r=>setTimeout(r,40));a.notEqual(f.session.getSnapshot().closesAtMs,null);
 f.reply=()=>f.me();a.equal(await f.check(),true);
 f.reply=hang;const left=new AbortController(),gone=f.check(left.signal);await Promise.resolve();left.abort();a.equal(await gone,false);await new Promise(r=>setTimeout(r,40));a.notEqual(f.session.getSnapshot().closesAtMs,null);
});
test('any real answer but the same session closes the workspace at once, also as the first one after a drop',async t=>{
 const status=code=>()=>new Response(null,{status:code}),answers={401:status(401),403:status(403),404:status(404),redirect:()=>new Response(null,{status:302,headers:{Location:'https://sign-in.invalid/'}}),
  malformed:()=>new Response('{"ok":',{headers:{'Content-Type':'application/json'}}),html:()=>new Response('<html>',{headers:{'Content-Type':'text/html'}}),
  session:f=>f.me({csrf:'B'.repeat(43)}),expiry:f=>f.me({expiresAtMs:expiresAtMs+1000}),person:f=>f.me({displayName:'Another Owner'}),capabilities:f=>f.me({capabilities:['notes']}),extra:f=>f.me({preferencesWritable:true})};
 for(const [name,answer] of Object.entries(answers))for(const after of [false,true]){
  const f=await dropping(t);if(after){f.reply=f.down;await a.rejects(f.check(),unreached);}
  f.reply=()=>answer(f);a.equal(await f.check(),false,name);a.equal(f.open(),false,name);a.equal(f.session.csrfFor(f.key),null,name);a.equal(f.session.canAccess(f.key,'notes'),false,name);
  // The old view stays shut, whatever the server says next.
  f.reply=()=>f.me();await f.session.verify();a.equal(f.session.getSnapshot().status,'ready');a.equal(await f.check(),false,name);
 }
});
test('three minutes without a successful check close the workspace, however often checks fail and whatever the clocks do',async t=>{
 const shut=f=>{a.equal(f.session.current(f.key),false);a.equal(f.session.getSnapshot().status,'unavailable');a.match(f.session.getSnapshot().notice,/3 minutes/);};
 const silent=async()=>{const f=await dropping(t);f.reply=f.down;await a.rejects(f.check(),unreached);return f;};
 const often=await silent();for(let i=0;i<17;i++){often.pass(10000);await a.rejects(often.check(),unreached);}
 often.pass(9999);a.equal(often.session.current(often.key),true);often.pass(1);often.reply=()=>often.me();a.equal(await often.check(),false,'a success after the limit is too late');shut(often);
 // Asleep, only the wall clock moves. Set back, only the steady one tells, and a large step tells nothing.
 const asleep=await silent();asleep.pass(UNANSWERED_LIMIT_MS,0);shut(asleep);
 const nudged=await silent();nudged.pass(UNANSWERED_LIMIT_MS-3000,UNANSWERED_LIMIT_MS);shut(nudged);
 const setBack=await silent();setBack.pass(-3600000,1000);shut(setBack);
 // An answer under way when the limit passes comes too late. A success before it starts the time again.
 const late=await silent();let send;late.reply=()=>new Promise(r=>{send=r;});const waiting=late.check();await Promise.resolve();late.pass(UNANSWERED_LIMIT_MS);send(late.me());a.equal(await waiting,false);shut(late);
 const back=await silent();back.pass(170000);back.reply=()=>back.me();a.equal(await back.check(),true);back.pass(170000);back.reply=back.down;await a.rejects(back.check(),unreached);back.pass(170000);a.equal(back.session.current(back.key),true);
});
test('while the device has no connection the workspace stays open until the session ends, and a refusal still closes it',async t=>{
 const offline=async()=>{const s={online:false},f=await dropping(t,{online:()=>s.online});f.reply=f.down;await a.rejects(f.check(),unreached);f.pass(UNANSWERED_LIMIT_MS+1000);a.equal(f.session.current(f.key),true);a.equal(f.session.getSnapshot().closesAtMs,null);return {f,s};};
 // Back online the limit starts again, so the first check is in time. It decides as always.
 const good=await offline();good.s.online=true;good.f.reply=()=>good.f.me();a.equal(await good.f.check(),true);a.equal(good.f.open(),true);
 const refused=await offline();refused.s.online=true;refused.f.reply=()=>new Response(null,{status:401});a.equal(await refused.f.check(),false);a.equal(refused.f.open(),false);
 const silent=await offline();silent.s.online=true;await a.rejects(silent.f.check(),unreached);a.equal(silent.f.session.getSnapshot().closesAtMs,silent.f.wall+UNANSWERED_LIMIT_MS);
 silent.f.pass(UNANSWERED_LIMIT_MS);a.equal(silent.f.session.current(silent.f.key),false);
 const ended=await offline();ended.f.pass(600000-UNANSWERED_LIMIT_MS-1000);a.equal(ended.f.session.current(ended.f.key),false);a.match(ended.f.session.getSnapshot().notice,/expired/);
});
test('a late answer to an older check does not end the limit while a newer check is unanswered',async t=>{
 const f=await dropping(t);let send;
 f.reply=f.down;await a.rejects(f.check(),unreached);
 f.pass(1000);f.reply=()=>new Promise(r=>{send=r;});const slow=f.check();await Promise.resolve();
 f.pass(1000);f.reply=f.down;await a.rejects(f.check(),unreached);
 send(f.me());a.equal(await slow,true);a.equal(f.session.getSnapshot().closesAtMs,now+2000+UNANSWERED_LIMIT_MS,'the limit runs from the newer check');
 f.pass(UNANSWERED_LIMIT_MS-1);a.equal(f.session.current(f.key),true);f.pass(1);a.equal(f.session.current(f.key),false);a.match(f.session.getSnapshot().notice,/3 minutes/);
});
test('a page left alone asks again by itself, and closes itself at the limit',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=await dropping(t),spend=async ms=>{for(let i=0;i<ms/1000;i++){f.pass(1000);t.mock.timers.tick(1000);await new Promise(r=>setImmediate(r));}};
 f.reply=f.down;await a.rejects(f.check(),unreached);f.reply=()=>f.me();await spend(1000);a.equal(f.session.getSnapshot().closesAtMs,null);
 const before=f.checks;await spend(60000);a.equal(f.checks,before,'nothing is asked while all is well');
 f.reply=f.down;await a.rejects(f.check(),unreached);await spend(179000);a.equal(f.open(),true);a.ok(f.checks-before<=20);await spend(1000);a.equal(f.open(),false);
 const last=f.checks;await spend(30000);a.equal(f.checks,last);
});
test('after the limit only the very same session is told apart as the one that goes on',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const closed=async()=>{const f=await dropping(t);f.reply=f.down;await a.rejects(f.check(),unreached);f.pass(UNANSWERED_LIMIT_MS);a.equal(f.open(),true);a.equal(f.session.current(f.key),false);return f;};
 const waits=f=>{const {status,lapsedKey,instanceKey,capabilities}=f.session.getSnapshot();a.deepEqual([status,lapsedKey,instanceKey,capabilities.length],['unavailable',f.key,null,0]);a.equal(f.session.csrfFor(f.key),null);};
 // No usable answer says nothing about the session.
 const f=await closed();waits(f);for(const reply of [f.down,()=>new Response(null,{status:503}),cutShort]){f.reply=reply;await f.session.verify();waits(f);}
 f.reply=()=>f.me();await f.session.verify();const {status,lapsedKey,instanceKey}=f.session.getSnapshot();a.deepEqual([status,lapsedKey],['ready',f.key]);a.notEqual(instanceKey,f.key);a.equal(f.session.canAccess(f.key,'notes'),false,'the old view stays shut');
 const out=f.session.logout();a.equal(f.session.getSnapshot().lapsedKey,null);await out;
 const other='B'.repeat(43),lost=()=>{throw new TypeError('Failed to fetch');},answers={signedOut:f=>{f.signedIn=()=>new Response(null,{status:401});},forbidden:f=>{f.reply=()=>new Response(null,{status:403});},session:f=>{f.signedIn=()=>Response.json({authenticated:true,csrf:other,expiresAtMs});f.reply=()=>f.me({csrf:other});},person:f=>{f.reply=()=>f.me({displayName:'Another Owner'});},capabilities:f=>{f.reply=()=>f.me({capabilities:['notes']});},
  signedOutAlone:f=>{f.signedIn=()=>new Response(null,{status:401});f.reply=lost;},forbiddenAlone:f=>{f.signedIn=lost;f.reply=()=>new Response(null,{status:403});},sessionAlone:f=>{f.signedIn=()=>Response.json({authenticated:true,csrf:other,expiresAtMs});f.reply=()=>new Response(null,{status:503});}};
 for(const [name,answer] of Object.entries(answers)){const g=await closed();g.reply=()=>g.me();answer(g);await g.session.verify();a.equal(g.session.getSnapshot().lapsedKey,null,name);g.signedIn=()=>Response.json({authenticated:true,csrf:'A'.repeat(43),expiresAtMs});g.reply=()=>g.me();await g.session.verify();a.equal(g.session.getSnapshot().lapsedKey,null,name+', also later');}
 // Its expiry ends it by itself, while nothing answers.
 const over=f=>a.deepEqual([f.session.getSnapshot().status,f.session.getSnapshot().lapsedKey],['anonymous',null]);
 const late=await closed();late.pass(600000);t.mock.timers.tick(600000);over(late);
 // The steady clock ends it too, when the wall clock was set back. Being given back meanwhile adds no time.
 const back=await closed();back.pass(-3600000,1000);back.reply=()=>back.me();await back.session.verify();a.equal(back.session.getSnapshot().lapsedKey,back.key);
 const next=back.session.getSnapshot().instanceKey;back.pass(600000-UNANSWERED_LIMIT_MS-1001);a.equal(back.session.current(next),true);back.pass(1);a.equal(back.session.current(next),false);over(back);
 const held=await closed();held.pass(-3600000,1000);held.pass(600000-UNANSWERED_LIMIT_MS-1000);t.mock.timers.tick(600000);over(held);
 // One answer is enough: what is held goes while the other is still awaited.
 const slow=await closed();let send;slow.signedIn=()=>new Response(null,{status:401});slow.reply=()=>new Promise(r=>{send=r;});const asked=slow.session.verify();await new Promise(r=>setImmediate(r));a.equal(slow.session.getSnapshot().lapsedKey,null);send(slow.me());await asked;over(slow);
 // So does a refusal of a request that the closed view had sent, but not a mere end of that view.
 const sent=await closed();sent.session.invalidate('view-0');waits(sent);sent.session.invalidate(sent.key);a.equal(sent.session.getSnapshot().lapsedKey,null);
});
test('a 5xx until the limit holds the session like silence, and no other answer does',async t=>{
 for(const code of [500,503]){const f=await dropping(t);f.reply=()=>new Response(null,{status:code});await a.rejects(f.check(),unreached);a.equal(f.open(),true);f.pass(UNANSWERED_LIMIT_MS);a.equal(f.session.current(f.key),false);
  for(let i=0;i<2;i++){const {status,lapsedKey,instanceKey}=f.session.getSnapshot();a.deepEqual([status,lapsedKey,instanceKey],['unavailable',f.key,null]);a.equal(f.session.canAccess(f.key,'notes'),false);await f.session.verify();}
  f.reply=()=>f.me();await f.session.verify();a.deepEqual([f.session.getSnapshot().status,f.session.getSnapshot().lapsedKey],['ready',f.key]);}
 for(const reply of [()=>new Response(null,{status:404}),()=>new Response(null,{status:302}),()=>new Response('{',{headers:{'Content-Type':'application/json'}})]){const f=await dropping(t);f.reply=reply;await f.check();a.equal(f.session.getSnapshot().lapsedKey,null);}
});
test('a sign-out confirmed after the limit passed is sent once the server answers, and nothing opens again',async t=>{
 const closing=async()=>{const f=await dropping(t);f.reply=f.down;await a.rejects(f.check(),unreached);f.pass(UNANSWERED_LIMIT_MS);f.states=[];f.session.subscribe(()=>f.states.push(f.session.getSnapshot().status));return f;};
 for(const [answer,ends] of [[204,true],[403,true],[401,true],[503,false]]){
  const f=await closing();f.out=f.down;await f.session.logout();a.deepEqual([f.session.getSnapshot().status,f.session.getSnapshot().lapsedKey,f.outs],['signing-out',null,1]);
  // The session would still be confirmed, and is not even asked for.
  f.reply=()=>f.me();await f.session.verify();a.equal(f.outs,2);f.out=()=>new Response(null,{status:answer});await f.session.verify();
  a.equal(f.session.getSnapshot().status,ends?'anonymous':'signing-out');a.equal(f.outs,3);a.ok(!f.states.includes('ready')&&!f.states.includes('checking'));
  if(!ends){f.pass(600000);await f.session.verify();a.deepEqual([f.session.getSnapshot().status,f.outs],['anonymous',3],'its expiry ends it');}
 }
 const f=await closing();f.out=()=>new Response(null,{status:204});await f.session.logout();a.deepEqual([f.session.getSnapshot().status,f.session.getSnapshot().notice,f.outs],['anonymous','Signed out.',1]);
});
test('a theme save without an answer is looked up, not sent again, and ends as saved, not saved or changed elsewhere',async t=>{
 quickWaits(t);const token='A'.repeat(43),deadline=Date.now()+600000;let stored={theme:'light',density:'comfortable',revision:1},patches=0,patch,down=false;
 const s=createSessionClient(async(path,init)=>{
  if(path.endsWith('/session'))return Response.json({authenticated:true,csrf:token,expiresAtMs:deadline});
  if(path.endsWith('/getSessionScope'))return Response.json({ok:true,data:{capabilities:[],csrf:token,expiresAtMs:deadline,preferencesWritable:true}});throw Error('unexpected');});
 t.after(()=>s.dispose());await s.verify();
 const p=createPreferencesClient(s,s.getSnapshot().instanceKey,()=>true,async(_path,init)=>{if(init.method==='PATCH'){patches++;return patch(JSON.parse(init.body),init.signal);}if(down)return new Response(null,{status:503});return Response.json({ok:true,data:stored});});t.after(()=>p.dispose());await p.refresh();
 const save=async(answer,theme='dark')=>{patch=answer;patches=0;await p.change({theme,density:'comfortable'},p.getSnapshot().preferences.revision);a.equal(patches,1);const x=p.getSnapshot();return [x.preferences?.theme,x.preferences?.revision,x.writeBlocked,x.notice];};
 a.deepEqual(await save(next=>{stored={...next,revision:2};throw new TypeError('Failed to fetch');}),['dark',2,false,'']);
 a.deepEqual(await save(()=>new Response(null,{status:503}),'light'),['dark',2,false,'Your settings were not saved. Try again.']);
 a.match((await save(()=>{stored={...stored,density:'compact',revision:3};return new Response(null,{status:412});},'light'))[3],/changed somewhere else/);a.equal(p.getSnapshot().preferences.revision,3);
 // The request arrived twice, and the refusal of the second one is the answer that came back.
 a.deepEqual(await save(next=>{stored={...next,revision:4};return new Response(null,{status:412});},'light'),['light',4,false,'']);
 // The save is stored, but its answer never comes.
 const limit=t.mock.method(AbortSignal,'timeout',()=>{const end=new AbortController();setTimeout(()=>end.abort(new DOMException('','TimeoutError')));return end.signal;});
 a.deepEqual(await save((next,signal)=>{stored={...next,revision:5};return new Promise((_,no)=>signal.addEventListener('abort',()=>no(signal.reason)));}),['dark',5,false,'']);limit.mock.restore();
 down=true;const [theme,,blocked,notice]=await save(()=>new Response(null,{status:503}),'light');a.deepEqual([theme,blocked],[undefined,true]);a.match(notice,/could not find out/);
});
