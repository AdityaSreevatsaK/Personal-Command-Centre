// Request sharing on the homepage and the Applications page: synthetic transport, no browser, React or server.
const {test}=require('node:test');const a=require('node:assert/strict');
const {createSessionClient,UNANSWERED_LIMIT_MS}=require('../.build/apps/web/src/modules/workspace/session-client');
const {createGatewayHost,openGatewayViews,shortcutsCover}=require('../.build/apps/web/src/modules/gateway/gateway-host');
const {createGatewayTransport}=require('../.build/apps/web/src/modules/gateway/transport');
const {createLinkIconStore,iconsIn,ICONS_FRESH_MS}=require('../.build/apps/web/src/modules/gateway/link-icons');
const {createHomeShortcuts}=require('../.build/apps/web/src/modules/workspace/home-shortcuts');
const {shareQueued}=require('../.build/apps/web/src/core/share-queued');
const {toastStore}=require('../.build/apps/web/src/core/toast-store');
const {createCalendarClient,calendarView}=require('../.build/apps/web/src/modules/calendar/calendar-client');
const {createWeatherClient,weatherStatus}=require('../.build/apps/web/src/modules/weather/weather-client');
const {quickWaits}=require('./quick-waits.cjs');
const scope={ownerId:'synthetic-owner',viewKey:'synthetic-view',authorityEpoch:1,visibility:'approved'};
const SESSION='/api/v1/session/getSessionScope',ALL='/api/v1/launcher/getApplications',SCOPE='/api/v1/launcher/getApplicationScope',DIRECTORY='/api/v1/launcher/getApplicationDirectory',SHORTCUTS='/api/v1/launcher/shortcuts',ICONS='/api/v1/launcher/icons';
const icon='data:image/png;base64,'+Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.alloc(56)]).toString('base64');
const settle=async done=>{for(let i=0;i<200&&!done();i++)await new Promise(r=>setImmediate(r));a.ok(done(),'timed out');};
async function connect(t,override={}){
 const csrf='A'.repeat(43),expiresAtMs=Date.now()+600000,log=[];
 const base={[SCOPE]:()=>scope,[DIRECTORY]:()=>({scope,projection:{scope,complete:true,categories:[],links:[]},writeAdmission:'clear'}),
  [SHORTCUTS]:()=>({preferences:{revision:1,favourites:[],recent:[]},admission:'clear'}),
  [ICONS]:()=>({scope,available:true,icons:[{linkId:'link-1',icon}]}),
  [SESSION]:()=>({csrf,expiresAtMs,capabilities:['gateway','gateway-shortcuts']})},bodies={...base,...override};
 const transport=async(path,init)=>{
  const entry={path,sent:log.length,answered:null};log.push(entry);
  await new Promise(r=>setImmediate(r));entry.answered=log.length;
  if(!bodies[path]&&path===ALL)return Response.json({ok:false,error:{code:'NOT_FOUND',correlationId:'fixture'}},{status:404});
  if(path==='/api/v1/auth/session')return Response.json({authenticated:true,csrf,expiresAtMs});
  const data=await bodies[path](base[path],init);return data instanceof Response?data:Response.json({ok:true,data});
 };
 const session=createSessionClient(transport);t.after(()=>session.dispose());await session.verify();
 const key=session.getSnapshot().instanceKey;log.length=0;
 return {session,key,transport,log,count:path=>log.filter(x=>x.path===path).length};
}
async function open(t,override={}){
 const {session,key,transport,log,count}=await connect(t,override),host=createGatewayHost(session,key,transport);
 let opening;try{opening=await host.open(new AbortController().signal);}catch{return {session,views:null,log,count};}
 const bound=host.bind(opening.scope);
 const views=openGatewayViews(createGatewayTransport(bound.directory,transport),bound.shortcuts,opening.first,transport);t.after(views.dispose);
 return {session,views,log,count};
}
const answer=()=>({directory:{scope,projection:{scope,complete:true,categories:[],links:[]},writeAdmission:'clear'},shortcuts:{preferences:{revision:1,favourites:[],recent:[]},admission:'clear'}});
test('opening Applications shows both lists from one read, checked before and after',async t=>{
 const f=await open(t,{[ALL]:()=>answer()}),{controller,shortcuts}=f.views;
 a.equal(controller.getSnapshot().status,'ready');a.equal(controller.getSnapshot().writeBlocked,false);a.equal(shortcuts.getSnapshot().preferences.revision,1);
 a.deepEqual(f.log.map(x=>x.path),[SESSION,ALL,SESSION]);
 // Only the first showing uses that answer: the next refresh makes its own checks and read.
 await controller.refresh();a.equal(f.count(DIRECTORY),1);a.ok(f.count(SCOPE)>=2);
});
// How many requests had to finish one after another.
const steps=log=>{const depth=log.map(()=>1);log.forEach((x,i)=>{for(let j=0;j<i;j++)if(log[j].answered<=x.sent)depth[i]=Math.max(depth[i],depth[j]+1);});return Math.max(...depth);};
const LINK='/api/v1/launcher/links/link-1',edit={kind:'editLink',id:'link-1',revision:1,categoryId:'cat-1',label:'Edited',url:'https://example.invalid/',order:0};
// One favourite application on a server that answers a save with its shortcuts, unless it is an older one.
function library({older=false,during=()=>{}}={}){
 let revision=1,aggregate=5,pinned=true;
 const row={ownerId:scope.ownerId,visibility:'approved',order:0},directory=()=>({scope,projection:{scope,complete:true,categories:[{...row,id:'cat-1',label:'Reference',revision:1}],links:[{...row,id:'link-1',label:revision===1?'Example':'Edited',revision,categoryId:'cat-1',url:'https://example.invalid/'}]},writeAdmission:'clear'});
 const shortcuts=()=>({preferences:{revision:aggregate,favourites:pinned?[{id:'link-1',revision}]:[],recent:[]},admission:'clear'});
 return {[ALL]:()=>({directory:directory(),shortcuts:shortcuts()}),[DIRECTORY]:directory,
  [LINK]:(_usual,init)=>{revision++;aggregate++;during();return {attemptKey:new Headers(init.headers).get('Idempotency-Key'),outcome:'committed',snapshot:directory(),...(!older&&new Headers(init.headers).get('X-PCC-Include')==='shortcuts'?{shortcuts:shortcuts()}:{})};},
  [SHORTCUTS]:(_usual,init)=>{if(init.method==='GET')return shortcuts();pinned=!pinned;aggregate++;during();return {attemptKey:new Headers(init.headers).get('Idempotency-Key'),outcome:'committed',snapshot:shortcuts()};}};
}
test('a save and a star take three steps, and the reply brings the shortcuts so nothing is read again',async t=>{
 const f=await open(t,library()),{controller,shortcuts}=f.views,shown=[];
 controller.subscribe(()=>shown.push([controller.getSnapshot().directory?.links[0].revision,shortcuts.getSnapshot().preferences?.favourites[0]?.revision]));
 f.log.length=0;a.deepEqual(await controller.mutate(edit),{ok:true});
 a.deepEqual(f.log.map(x=>x.path).sort(),[LINK,SCOPE,SCOPE,SESSION,SESSION].sort());a.equal(steps(f.log),3);
 // Each check is made anew: one pair finished before the save was sent, the other was sent after its answer.
 const save=f.log.find(x=>x.path===LINK);for(const path of [SESSION,SCOPE]){const [before,after]=f.log.filter(x=>x.path===path);a.ok(before.answered<=save.sent,path);a.ok(after.sent>=save.answered,path);}
 // The page can be used again at once, and the star never went missing in between.
 const state=controller.getSnapshot();a.equal(state.writeBlocked,false);a.equal(state.busy,false);a.equal(state.shortcutsIncluded,true);a.equal(shortcutsCover(null,{},state.directory,state.shortcutsIncluded),true);
 a.ok(shown.length);for(const [link,star] of shown)a.equal(star,link);a.equal(shortcuts.getSnapshot().blocked,false);
 // The next star uses the revision that came with the save.
 f.log.length=0;const pin=shortcuts.submit({kind:'toggle-favourite',link:{id:'link-1',revision:2}});a.equal(shortcuts.getSnapshot().saving,true);await pin;
 a.equal(f.log.length,5);a.equal(steps(f.log),3);a.deepEqual([shortcuts.getSnapshot().saving,shortcuts.getSnapshot().preferences.revision,shortcuts.getSnapshot().preferences.favourites.length],[false,7,0]);
 // A plain directory read brings no shortcuts, so it must not go on claiming the ones from the save.
 await controller.refresh();a.deepEqual([controller.getSnapshot().status,controller.getSnapshot().shortcutsIncluded],['ready',false]);
});
test('a session or scope that changes during a save is caught by the checks after it',async t=>{
 for(const [path,answered] of [[SESSION,()=>Response.json({ok:false},{status:401})],[SCOPE,()=>({...scope,authorityEpoch:2})],[SCOPE,()=>Response.json({ok:false},{status:403})],[SCOPE,()=>Response.json({ok:false},{status:503})]]){
  let changed=false;const f=await open(t,{...library({during:()=>{changed=true;}}),[path]:usual=>changed?answered():usual()}),{controller,shortcuts}=f.views;
  const result=await controller.mutate(edit);a.equal(result.ok,false);a.equal(changed,true);
  a.notEqual(f.session.getSnapshot().status,'ready');a.equal(controller.getSnapshot().directory,null);a.equal(shortcuts.getSnapshot().preferences,null);
 }
});
test('an older server still needs the shortcuts read, which does not lock editing and gives way to a newer reply',async t=>{
 const old=await open(t,library({older:true})),client={},last={client,directory:old.views.controller.getSnapshot().directory};
 a.deepEqual(await old.views.controller.mutate(edit),{ok:true});const state=old.views.controller.getSnapshot();
 a.equal(state.shortcutsIncluded,false);a.equal(shortcutsCover(last,client,state.directory,state.shortcutsIncluded),false);
 // A read that was sent before a save, and is answered after it, does not bring the older shortcuts back.
 const site=library();let release;const late=new Promise(r=>{release=r;}),f=await open(t,{...site,[SHORTCUTS]:(usual,init)=>init.method==='GET'?late:site[SHORTCUTS](usual,init)}),{controller,shortcuts}=f.views;
 const older=shortcuts.getSnapshot().preferences,reading=shortcuts.refresh();await settle(()=>f.count(SHORTCUTS)===1);a.deepEqual([shortcuts.getSnapshot().busy,shortcuts.getSnapshot().saving],[true,false]);
 a.deepEqual(await controller.mutate(edit),{ok:true});release({preferences:older,admission:'clear'});await reading;
 a.deepEqual([shortcuts.getSnapshot().preferences.revision,shortcuts.getSnapshot().preferences.favourites,shortcuts.getSnapshot().blocked],[6,[{id:'link-1',revision:2}],false]);a.equal(f.session.getSnapshot().status,'ready');
 // Unusable shortcuts are not taken, and a shortcut write is never interrupted.
 a.equal(shortcuts.adopt({preferences:null,admission:'clear'}),false);const pin=shortcuts.submit({kind:'toggle-favourite',link:{id:'link-1',revision:2}});
 a.equal(shortcuts.adopt({preferences:{revision:10,favourites:[],recent:[]},admission:'clear'}),false);await pin;a.equal(shortcuts.getSnapshot().blocked,false);a.equal(controller.getSnapshot().status,'ready');
});
test('a save or star whose answer is lost is sent once, is not reported as saved, and is settled only by its receipt',async t=>{
 quickWaits(t);const RECEIPT='/api/v1/launcher/reconcile',site=library();let stored,answers=false;const drop=path=>(usual,init)=>{const reply=site[path](usual,init);if(init.method==='GET')return reply;stored=reply;return Response.json({ok:false},{status:503});};
 const f=await open(t,{...site,[LINK]:drop(LINK),[SHORTCUTS]:drop(SHORTCUTS),[RECEIPT]:(_usual,init)=>answers?{...stored,attemptKey:JSON.parse(init.body).attemptKey}:Response.json({ok:false},{status:503}),[SHORTCUTS+'/reconcile']:()=>answers?stored:Response.json({ok:false},{status:503})}),{controller,shortcuts}=f.views;
 t.after(toastStore.subscribe(()=>{}));const saved=()=>toastStore.getSnapshot().map(x=>x.message),earlier=saved();
 for(let press=0;press<2;press++)a.deepEqual(await controller.mutate(edit),{ok:false,code:'UNAVAILABLE'});
 a.equal(f.count(LINK),1);a.deepEqual([controller.getSnapshot().writeBlocked,controller.getSnapshot().canReconcile,controller.getSnapshot().directory.links[0].label],[true,true,'Example']);
 a.deepEqual(saved(),earlier);answers=true;await controller.reconcile();a.deepEqual([controller.getSnapshot().writeBlocked,controller.getSnapshot().directory.links[0].label,shortcuts.getSnapshot().preferences.favourites],[false,'Edited',[{id:'link-1',revision:2}]]);
 const confirmed=saved();answers=false;for(let press=0;press<2;press++)await shortcuts.submit({kind:'toggle-favourite',link:{id:'link-1',revision:2}});
 a.equal(f.log.filter(x=>x.path===SHORTCUTS).length,1);a.deepEqual([shortcuts.getSnapshot().blocked,shortcuts.getSnapshot().canReconcile,shortcuts.getSnapshot().preferences.favourites.length],[true,true,1]);a.deepEqual(saved(),confirmed);
 answers=true;await shortcuts.reconcile();a.deepEqual([shortcuts.getSnapshot().blocked,shortcuts.getSnapshot().preferences.favourites],[false,[]]);
});
test('an old receipt answer that arrives after a newer star settles the save but leaves the star alone',async t=>{
 quickWaits(t);const RECEIPT='/api/v1/launcher/reconcile',site=library();let stored,release,answers=false;const late=new Promise(r=>{release=r;});
 const f=await open(t,{...site,[LINK]:(usual,init)=>{stored=site[LINK](usual,init);return Response.json({ok:false},{status:503});},[RECEIPT]:async(_usual,init)=>{if(!answers)return Response.json({ok:false},{status:503});await late;return {...stored,attemptKey:JSON.parse(init.body).attemptKey};}}),{controller,shortcuts}=f.views;
 a.equal((await controller.mutate(edit)).ok,false);await shortcuts.refresh();a.equal(shortcuts.getSnapshot().preferences.revision,6);
 answers=true;const before=f.count(RECEIPT),checking=controller.reconcile();await settle(()=>f.count(RECEIPT)===before+1);
 await shortcuts.submit({kind:'toggle-favourite',link:{id:'link-1',revision:2}});const newest=shortcuts.getSnapshot().preferences;a.deepEqual([newest.revision,newest.favourites],[7,[]]);
 release();await checking;a.equal(stored.shortcuts.preferences.revision,6);a.deepEqual(shortcuts.getSnapshot().preferences,newest);
 // The save itself is confirmed, and the page is told to read the shortcuts again.
 const state=controller.getSnapshot();a.deepEqual([state.directory.links[0].label,state.writeBlocked,state.shortcutsIncluded],['Edited',false,false]);
});
test('a session that ends, or a refusal, during the combined read shows nothing and asks no other route',async t=>{
 let ended=false;
 const revoked=await open(t,{[ALL]:()=>{ended=true;return answer();},[SESSION]:usual=>ended?Response.json({ok:false},{status:401}):usual()});
 a.equal(revoked.views,null);a.notEqual(revoked.session.getSnapshot().status,'ready');
 for(const status of [403,503]){
  const f=await open(t,{[ALL]:()=>Response.json({ok:false},{status})});
  a.equal(f.views,null);a.equal(f.count(SCOPE)+f.count(DIRECTORY)+f.count(SHORTCUTS),0);a.equal(f.session.getSnapshot().status==='ready',status===503);
 }
});
test('a directory for another scope is refused, and unusable shortcuts do not hide the directory',async t=>{
 const mixed=answer();mixed.directory.projection.scope={...scope,ownerId:'another-owner'};
 a.equal((await open(t,{[ALL]:()=>mixed})).views,null);
 const f=await open(t,{[ALL]:()=>({...answer(),shortcuts:{preferences:null,admission:'clear'}})});
 a.equal(f.views.controller.getSnapshot().status,'ready');a.equal(f.views.shortcuts.getSnapshot().preferences,null);a.equal(f.views.shortcuts.getSnapshot().blocked,true);
});
test('without the combined route, opening shares the pre-read checks, reads both lists together and rechecks each answer',async t=>{
 const f=await open(t),{controller,shortcuts}=f.views;
 await settle(()=>controller.getSnapshot().status==='ready'&&shortcuts.getSnapshot().preferences);
 a.equal(f.count(DIRECTORY),1);a.equal(f.count(SHORTCUTS),1);
 // Initial lookup, one shared pre-read lookup, then one per answered list (previously five).
 a.ok(f.count(SCOPE)<=4,'scope reads: '+f.count(SCOPE));a.ok(f.log.length<=16,'requests: '+f.log.length); // Two of these are the absent combined read and its check.
 const [directory,saved]=[DIRECTORY,SHORTCUTS].map(path=>f.log.find(x=>x.path===path));
 a.ok(saved.sent<directory.answered&&directory.sent<saved.answered,'the two lists overlap');
 // Sharing never removes a check: each list is bracketed by a session and scope check.
 for(const read of [directory,saved])for(const path of [SESSION,SCOPE]){
  a.ok(f.log.some(x=>x.path===path&&x.answered<=read.sent),path+' before '+read.path);
  a.ok(f.log.some(x=>x.path===path&&x.sent>=read.answered),path+' after '+read.path);
 }
});
test('a scope that changes while the lists are loading releases neither and ends the session',async t=>{
 let changed=false;
 const f=await open(t,{[SCOPE]:()=>changed?{...scope,authorityEpoch:2}:scope,
  [DIRECTORY]:()=>{changed=true;return {scope,projection:{scope,complete:true,categories:[],links:[]},writeAdmission:'clear'};},
  [SHORTCUTS]:()=>{changed=true;return {preferences:{revision:1,favourites:[],recent:[]},admission:'clear'};}});
 await settle(()=>f.session.getSnapshot().status!=='ready');
 a.equal(f.views.controller.getSnapshot().directory,null);a.equal(f.views.shortcuts.getSnapshot().preferences,null);
});
test('a shared read is never joined after dispatch and stops only when every caller has left',async()=>{
 const runs=[],read=shareQueued(signal=>new Promise(resolve=>runs.push({signal,resolve})));
 const one=new AbortController(),two=new AbortController(),first=read(one.signal),second=read(two.signal);
 await Promise.resolve();a.equal(runs.length,1);
 const late=read(new AbortController().signal);await Promise.resolve();a.equal(runs.length,2);
 one.abort();await a.rejects(first);a.equal(runs[0].signal.aborted,false);
 two.abort();await a.rejects(second);a.equal(runs[0].signal.aborted,true);
 runs[1].resolve('new');a.equal(await late,'new');
});
test('the read made on opening covers the first directory only, and a finished calendar read is not repeated on return',async()=>{
 const client={},directory={};
 a.equal(shortcutsCover({client,directory:null},client,directory),true);
 a.equal(shortcutsCover({client,directory:{}},client,directory),false);
 a.equal(shortcutsCover(null,client,directory),false);
 let reads=0;
 const calendar=createCalendarClient(async()=>{reads++;return Response.json({ok:true,data:{connected:false}});});
 calendar.open();await settle(()=>!calendar.getSnapshot().pending);calendar.close();calendar.open();a.equal(reads,1);
});
test('a failed calendar read is stated once it is final or lasts, not while its first retry is due',()=>{
 const data={connected:true,observedAt:'2026-12-24T04:00:00.000Z',events:[],skipped:0,truncated:false},retrying={pending:true,failure:'declined'},final={pending:false,failure:'declined'};
 a.equal(calendarView({data:null,...retrying},false).state,'loading');a.equal(calendarView({data,...retrying},false).state,'ready');
 for(const [reading,troubled] of [[retrying,true],[final,true],[final,false]]){a.equal(calendarView({data:null,...reading},troubled).state,'unavailable');a.equal(calendarView({data,...reading},troubled).state,'stale');}
});
test('the homepage and Applications share one icon read, made after the names, until it is no longer fresh',async t=>{
 let now=1000;
 const f=await connect(t,{[ALL]:()=>answer()}),icons=createLinkIconStore(f.session,f.key,f.transport,()=>now),apps=createHomeShortcuts(f.session,f.key,icons,f.transport);
 apps.load();await settle(()=>!apps.getSnapshot().pending);
 const listed=apps.getSnapshot().data.scope;
 a.deepEqual(f.log.map(x=>x.path),[SESSION,DIRECTORY,SESSION]);a.equal(iconsIn(icons.getSnapshot(),listed),undefined);
 // Both pages may ask while the read is still running.
 await Promise.all([icons.load(listed),icons.load({...scope})]);await settle(()=>icons.getSnapshot());
 a.deepEqual(f.log.slice(3).map(x=>x.path),[SESSION,ICONS,SESSION]);a.equal(iconsIn(icons.getSnapshot(),listed).icons.get('link-1'),icon);
 const opening=await createGatewayHost(f.session,f.key,f.transport).open(new AbortController().signal);
 await icons.load(opening.scope);a.equal(f.count(ICONS),1);a.ok(iconsIn(icons.getSnapshot(),opening.scope));
 now+=ICONS_FRESH_MS;await icons.load(opening.scope);a.equal(f.count(ICONS),2);
 // They are held only for the session that read them.
 f.session.invalidate(f.key);a.equal(icons.getSnapshot(),null);
});
test('icons are dropped when the scope or session changes while they load, and the list stays',async t=>{
 let answered=scope,ended=false;
 const f=await connect(t,{[ICONS]:()=>({scope:answered,available:true,icons:[{linkId:'link-1',icon}]}),[SESSION]:usual=>ended?Response.json({ok:false},{status:401}):usual()});
 const icons=createLinkIconStore(f.session,f.key,f.transport,()=>0),apps=createHomeShortcuts(f.session,f.key,icons,f.transport);
 apps.load();await settle(()=>!apps.getSnapshot().pending);
 // The authority epoch is unchanged, so only the scope in the answer can show this.
 answered={...scope,viewKey:'another-view'};await icons.load(scope);
 a.equal(iconsIn(icons.getSnapshot(),scope).icons.size,0);a.equal(iconsIn(icons.getSnapshot(),scope).failed,true);
 a.ok(apps.getSnapshot().data);a.equal(f.session.getSnapshot().status,'ready');
 // A list read under the new scope gets its own icons, and a view of the old one gets none.
 await icons.load(answered);a.equal(iconsIn(icons.getSnapshot(),answered).icons.size,1);a.equal(iconsIn(icons.getSnapshot(),scope),undefined);
 const late=icons.load(scope);ended=true;await late;
 a.equal(icons.getSnapshot(),null);a.notEqual(f.session.getSnapshot().status,'ready');
});
test('without the icon table or an answer the list keeps its initials, and a save is not undone by an older read',async t=>{
 const f=await connect(t,{[ICONS]:()=>({scope,available:false,icons:[]})}),missing=createLinkIconStore(f.session,f.key,f.transport);
 await missing.load(scope);await missing.load(scope);
 const state=iconsIn(missing.getSnapshot(),scope);a.deepEqual([state.available,state.failed,state.icons.size,f.count(ICONS)],[false,false,0,1]);
 const g=await connect(t,{[ICONS]:()=>Response.json({ok:false},{status:503})}),failing=createLinkIconStore(g.session,g.key,g.transport);
 await failing.load(scope);a.equal(iconsIn(failing.getSnapshot(),scope).failed,true);a.equal(g.session.getSnapshot().status,'ready');
 let now=0;
 const h=await connect(t),icons=createLinkIconStore(h.session,h.key,h.transport,()=>now);await icons.load(scope);
 now=ICONS_FRESH_MS;const older=icons.load(scope);
 a.equal(await icons.save(scope,[{linkId:'link-1',icon:null}],async()=>({available:true,icons:[]})),true);await older;
 a.equal(iconsIn(icons.getSnapshot(),scope).icons.size,0);a.equal(iconsIn(icons.getSnapshot(),scope).busy,false);
});
test('the last forecast shows at once on return, stays quiet while re-checked, and a failure is still stated',async()=>{
 const at='2026-12-24T04:30:00.000Z',weather={label:'Sample',observedAt:at,current:{temperature:24,feelsLike:25,humidity:60,wind:9,code:2,day:true,uv:null},hours:[{at,temperature:24,rain:0,code:2,day:true}],days:[{date:'2026-12-24',high:28,low:17,rain:0,code:2,uv:null}],air:null};
 let declined=false;const transport=async()=>declined?Response.json({ok:false},{status:503}):Response.json({ok:true,data:weather}),client=createWeatherClient(transport);
 const line=(options={},reading=client.getSnapshot())=>weatherStatus(reading,{troubled:false,old:false,asOf:'10:00',...options}),trouble={troubled:true};
 client.open();a.equal(line(),'','a first load says nothing');a.match(line(trouble),/^Still trying to reach/);
 await settle(()=>!client.getSnapshot().pending);a.equal(line(),'Updated 10:00');
 client.close();declined=true;client.open();
 a.deepEqual(client.getSnapshot(),{data:weather,pending:true,failure:null});a.equal(line(),'Updated 10:00');a.equal(line({old:true}),'Older reading · 10:00');
 await settle(()=>client.getSnapshot().failure!==null);a.equal(line(),'Updated 10:00');a.match(line(trouble),/^Showing 10:00 data. Still trying to update/);
 a.match(line(trouble,{data:weather,pending:false,failure:'declined'}),/Couldn’t update: the server declined/);a.match(line(trouble,{data:null,pending:false,failure:'timeout'}),/couldn’t be loaded: the server took too long/);
 client.close();a.equal(createWeatherClient(transport).getSnapshot().data,null,'a new session starts empty');
});
test('Applications keeps its lists, shortcuts and session through a dropped connection, and sends nothing meanwhile',async t=>{
 const lost=()=>{throw new TypeError('Failed to fetch');};let down=false,scopeLost=false;
 const row={ownerId:scope.ownerId,visibility:'approved',order:0},projection={scope,complete:true,categories:[{...row,id:'cat-1',label:'Reference',revision:1}],links:[{...row,id:'link-1',label:'Example',revision:1,categoryId:'cat-1',url:'https://example.invalid/'}]},star={kind:'toggle-favourite',link:{id:'link-1',revision:1}};
 const f=await open(t,{[ALL]:()=>down?lost():{...answer(),directory:{scope,projection,writeAdmission:'clear'}},[SESSION]:body=>down?lost():body(),[SCOPE]:body=>down||scopeLost?lost():body(),[LINK]:lost,[SHORTCUTS]:lost,[DIRECTORY]:lost}),{controller,shortcuts}=f.views;f.log.length=0;
 down=true;a.deepEqual(await controller.mutate(edit),{ok:false,code:'UNREACHED'});await shortcuts.submit(star);
 // Only the second of the two checks is lost.
 down=false;scopeLost=true;a.deepEqual(await controller.mutate(edit),{ok:false,code:'UNREACHED'});await shortcuts.submit(star);
 a.equal(f.count(LINK)+f.count(SHORTCUTS),0);a.equal(f.session.getSnapshot().status,'ready');
 const shown=controller.getSnapshot(),stars=shortcuts.getSnapshot();a.deepEqual([shown.directory.links.length,shown.writeBlocked,shown.canReconcile,stars.blocked,stars.canReconcile],[1,false,false,false,false]);a.match(stars.notice,/could not be reached, so nothing was changed/);
 // A failed refresh leaves the list, and with it the editor and its text, as they are: with no connection, or with only the list lost.
 for(const [gone,said] of [[true,/could not be reached/],[false,/could not be refreshed/]]){
  down=gone;scopeLost=false;await controller.refresh();const kept=controller.getSnapshot();a.deepEqual([kept.status,kept.directory.links.length,kept.writeBlocked,kept.canReconcile],['ready',1,false,false]);a.match(kept.notice,said);
 }
 // Sent, then no answer: unknown, so only its original key may be checked.
 quickWaits(t);scopeLost=false;a.equal((await controller.mutate(edit)).code,'UNAVAILABLE');a.equal(f.count(LINK),1);a.equal(controller.getSnapshot().canReconcile,true);
});
test('another scope closes Applications at once, even when the other check had no answer',async t=>{
 let moved=false;const f=await open(t,{[ALL]:()=>answer(),[SCOPE]:body=>moved?{...scope,authorityEpoch:2}:body(),[SESSION]:body=>{if(moved)throw new TypeError('Failed to fetch');return body();}});
 moved=true;await f.views.controller.refresh();a.equal(f.session.getSnapshot().instanceKey,null);
});
test('a check of Applications after the limit does not end what is held for the same session',async t=>{
 let failing=false,passed=0;const now=Date.now;t.mock.method(Date,'now',()=>now()+passed);const {session,key,transport}=await connect(t,{[SESSION]:body=>failing?new Response(null,{status:503}):body()}),{directory}=createGatewayHost(session,key,transport).bind(scope);
 const check=()=>directory.verifyCurrent(scope,new AbortController().signal);failing=true;await a.rejects(check(),{reason:'unreached'});a.equal(session.getSnapshot().status,'ready');
 passed=UNANSWERED_LIMIT_MS;a.equal(await check(),false);a.deepEqual([session.getSnapshot().status,session.getSnapshot().lapsedKey],['unavailable',key]);
});
