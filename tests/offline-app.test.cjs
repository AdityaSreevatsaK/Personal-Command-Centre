const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createHash}=require('node:crypto');
const {startOfflineWorker}=require('../.build/apps/web/src/offline/worker-core');
const {OFFLINE_REMOVAL,OFFLINE_HEADER,OFFLINE_WITH_COPY,OFFLINE_WORKER_PATH,DEVICE_COPY}=require('../.build/packages/shared-core/offline-app');
const {createOutingsCopy,KEEP_MS}=require('../.build/apps/web/src/offline/outings-copy'),{browserStore}=require('../.build/apps/web/src/offline/copy-store');
const {expensesPort}=require('../.build/apps/web/src/offline/expenses-copy'),{added,without}=require('../.build/apps/web/src/offline/expenses-waiting');
const {createApplicationEntry}=require('../.build/apps/api/src/core/application-entry');
const origin='https://app.invalid',sha=x=>createHash('sha256').update(x).digest('hex'),script='console.log(1)',page='<html data-offline>';
const release={version:'new',page,files:{'/assets/index-AAAAAAAA.js':sha(script)}};
// A browser's worker scope in memory. `server` answers like the network, or throws without one.
function browser(server,names=[]){
 const stores=new Map(names.map(name=>[name,new Map()])),on={},f={stores,on,unregistered:0,asked:[],server,told:[]};
 f.copy={judge:async(refused=false)=>{f.told.push(refused?'refused':'judge');},destroy:async()=>{f.told.push('destroy');}};
 f.scope={location:{origin},navigator:{onLine:true},skipWaiting:async()=>{},addEventListener:(type,fn)=>{on[type]=fn;},
  registration:{unregister:async()=>{f.unregistered++;return true;},navigationPreload:{enable:async()=>{}}},
  caches:{keys:async()=>[...stores.keys()],delete:async name=>stores.delete(name),open:async name=>{if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);return {put:async(key,value)=>{store.set(key,value);},match:async key=>store.get(key)?.clone()};}},
  fetch:async input=>{const url=typeof input==='string'?input:new URL(input.url).pathname;f.asked.push(url);return f.server(url);}};
 f.run=async(type,event={})=>{const work=[];let answer;on[type]({...event,waitUntil:p=>work.push(p),respondWith:p=>{answer=p;}});const result=answer&&await answer;await Promise.all(work);return result;};
 // Node has no navigation requests, so only the parts that the worker reads are given.
 f.visit=(to,preload,method='GET')=>f.run('fetch',{request:{method,mode:'navigate',url:origin+to},preloadResponse:preload});
 f.get=(to,method='GET')=>f.run('fetch',{request:{method,mode:'cors',url:origin+to}});
 return f;
}
const down=()=>{throw new TypeError('Failed to fetch');},gone=()=>Promise.reject(new TypeError('Failed to fetch')),signIn=()=>new Response('<html>Sign in',{headers:{'Content-Type':'text/html'}});
test('only the listed files with the right bytes are ever stored, never an answer of the server',async()=>{
 // A sign-in page or another release's file under a listed name stops the installation and leaves the old files.
 for(const answer of [signIn,()=>new Response('console.log(2)'),()=>new Response(script,{status:401}),down]){
  const f=browser(answer,['taiyou-offline-old']);startOfflineWorker(f.scope,release,f.copy);await a.rejects(f.run('install'));a.deepEqual([...f.stores.keys()],['taiyou-offline-old']);
 }
 const f=browser(()=>new Response(script,{headers:{'Set-Cookie':'secret=1','X-Private':'1'}}),['taiyou-offline-old','something-else']);
 startOfflineWorker(f.scope,release,f.copy);await f.run('install');await f.run('activate');
 a.deepEqual([...f.stores.keys()],['something-else','taiyou-offline-new']);
 const kept=f.stores.get('taiyou-offline-new'),held=()=>[...kept.keys()];a.deepEqual(held(),['/assets/index-AAAAAAAA.js']);
 a.equal(kept.get('/assets/index-AAAAAAAA.js').headers.get('X-Private'),null);
 // Private answers and pages pass by. Requests to the API are not even touched.
 f.server=()=>Response.json({private:true});a.equal(await f.get('/api/v1/me'),undefined);a.equal(await f.get('/assets/index-AAAAAAAA.js?x=1'),undefined);a.equal(await f.get('/assets/index-AAAAAAAA.js','POST'),undefined);
 a.equal(await f.visit('/api/v1/auth/start',undefined,'POST'),undefined);
 a.match(await (await f.visit('/planner',Promise.resolve(signIn()))).text(),/Sign in/);a.deepEqual(held(),['/assets/index-AAAAAAAA.js']);
 f.server=down;a.equal(await (await f.get('/assets/index-AAAAAAAA.js')).text(),script);
 const offline=await f.visit('/outings',gone());a.equal(await offline.text(),page);a.match(offline.headers.get('Content-Security-Policy'),/script-src 'self'/);
 a.equal((await f.visit('/api/v1/auth/callback?code=x',gone())).type,'error');
});
test('a visit is sent once, by the browser itself',async()=>{
 const f=browser(down);startOfflineWorker(f.scope,release,f.copy);
 const app=new Response('app',{headers:{[OFFLINE_HEADER]:OFFLINE_WITH_COPY}}),back=new Response(null,{status:303,headers:{Location:'/'}});
 a.equal(await f.visit('/',Promise.resolve(app)),app);a.equal(await f.visit('/api/v1/auth/callback?code=x',Promise.resolve(back)),back);a.deepEqual(f.asked,[]);
});
test('a release without the worker removes it, a sign-in page or a lost connection does not',async()=>{
 for(const [server,left] of [[()=>new Response(null,{status:404}),0],[()=>new Response(null,{status:401}),1],[()=>new Response(null,{status:503}),1],[down,1]]){
  const f=browser(server,['taiyou-offline-new']);startOfflineWorker(f.scope,release,f.copy);await f.visit('/',Promise.resolve(signIn()));
  a.deepEqual(f.asked,[OFFLINE_WORKER_PATH]);a.equal(f.stores.size,left);a.equal(f.unregistered,1-left);a.deepEqual(f.told,[left?'judge':'destroy']);
 }
});
test('the worker has the copy of the outings looked at after a refusal, and removed by a release that would not clear it',async()=>{
 const told=async(to,answer)=>{const f=browser(()=>new Response(null,{status:401}));startOfflineWorker(f.scope,release,f.copy);await f.visit(to,Promise.resolve(answer));return f.told;};
 const page=(status,says)=>new Response('',{status,headers:says?{[OFFLINE_HEADER]:says}:{}});
 a.deepEqual(await told('/outings',page(200,OFFLINE_WITH_COPY)),[]);a.deepEqual(await told('/',page(200,'on')),['destroy']);
 a.deepEqual(await told('/',page(503)),['judge']);a.deepEqual(await told('/',Response.error()),[]);
 a.deepEqual(await told('/api/v1/auth/callback?code=x&state=y',page(403)),['refused']);a.deepEqual(await told('/api/v1/auth/callback?error=access_denied&state=y',page(403)),[]);
});
// The browser's database in memory: one record about the copy, and the outings.
function device({server=()=>{throw Error('offline');}}={}){
 const f={state:undefined,outings:[],waiting:new Map(),now:1e12,broken:false,full:false,destroyed:0,server};
 const change=async decide=>{if(f.broken)throw Error('storage');const step=decide(structuredClone(f.state),structuredClone([...f.waiting.values()]),structuredClone(f.expenses));if(f.full&&step.state)throw new DOMException('full','QuotaExceededError');const {result,wipe,state,expenses,outings,put=[],drop=[]}=step;for(const [,id] of drop)f.waiting.delete(id);for(const [,x] of put)f.waiting.set(x.id,structuredClone(x));if(wipe){f.state=f.expenses=undefined;f.outings=[];}if(expenses!==undefined)f.expenses=structuredClone(expenses);if(outings)f.outings=structuredClone(outings);if(state!==undefined)f.state=structuredClone(state);return result;};
 f.copy=createOutingsCopy({change,must:change,bare:async()=>{if(f.broken)throw Error('storage');f.state=undefined;f.outings=[];},read:async decide=>({result:await change(decide),outings:structuredClone(f.outings)}),destroy:async()=>{f.destroyed++;f.broken=false;f.state=undefined;f.outings=[];f.waiting.clear();}},()=>f.now,async()=>f.server());
 return f;
}
const DAY=86400000,HOURS=3600000,uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const outing=(n,title='Synthetic '+n)=>({id:uuid(n),revision:1,content:{v:3,title,kind:'day',date:'2026-12-0'+n,end:null,who:'',again:null,note:'',places:[],details:[],money:[{date:null,item:'Tea',quantity:2,unit:'cup',paise:4000,note:''}]}});
const one={profile:'a'.repeat(64),endsAtMs:1e12+8*HOURS},two={profile:'b'.repeat(64),endsAtMs:1e12+9*HOURS};
const held=async f=>(await f.copy.read())?.items.map(x=>x.content?.title??null)??null;
async function filled(options){const f=device(options);await f.copy.begin(one);await f.copy.save(one,[outing(1)]);a.deepEqual(await held(f),['Synthetic 1']);return f;}
test('the copy belongs to one profile, and nothing brings it back after a sign-out',async()=>{
 const f=await filled();await f.copy.begin(two);a.equal(await held(f),null);a.deepEqual(f.outings,[]);
 // A tab of the first person that is still reading must not write into the copy of the second.
 await f.copy.save(one,[outing(1)]);a.equal(await held(f),null);await f.copy.save(two,[outing(2)]);a.deepEqual(await held(f),['Synthetic 2']);
 await f.copy.clear(two.endsAtMs);a.deepEqual(f.outings,[]);a.doesNotMatch(JSON.stringify(f.state),/profile/);
 await f.copy.begin(two);await f.copy.save(two,[outing(2)]);a.equal(await held(f),null);
 // The next sign-in may keep one again.
 const later={...two,endsAtMs:two.endsAtMs+1};await f.copy.begin(later);await f.copy.save(later,[outing(3)]);a.deepEqual(await held(f),['Synthetic 3']);
});
test('the copy ends 30 days after the last sign-in without a connection, also when the clock is set back',async()=>{
 const f=await filled();f.now+=4*HOURS;await f.copy.begin(one);f.now=1e12+KEEP_MS;a.deepEqual(await held(f),['Synthetic 1']);f.now++;a.equal(await held(f),null);a.deepEqual(f.outings,[]);
 const again=await filled();again.now+=20*DAY;a.deepEqual(await held(again),['Synthetic 1']);again.now-=14*HOURS;a.deepEqual(await held(again),['Synthetic 1']);
 again.now-=11*HOURS;a.equal(await held(again),null);a.deepEqual(again.outings,[]);
 // Signing in again starts the 30 days again and keeps what is there until the server has answered.
 const next=await filled();next.now+=29*DAY;await next.copy.begin({...one,endsAtMs:next.now+8*HOURS});next.now+=29*DAY;a.deepEqual(await held(next),['Synthetic 1']);
});
test('a session that the server ended early clears the copy, one that ran out or an unreachable server does not',async()=>{
 const says=(status,at)=>()=>new Response(null,{status,headers:at===undefined?{}:{Date:new Date(at).toUTCString()}}),end=one.endsAtMs;
 // The device's clock is an hour slow in the third case, and the server's own decides.
 for(const [server,refused,left] of [[says(401,end-HOURS),false,false],[says(401,end+1000),false,true],[says(401,end+HOURS),true,false],[says(403,end+HOURS),false,false],[says(200,end-HOURS),true,true],[says(503,end-HOURS),true,true],[undefined,true,true]]){
  const f=await filled(server?{server}:{});await f.copy.judge(refused);a.equal((await held(f))!==null,left,JSON.stringify([server?.().status,refused]));
 }
 // The server's clock decides, whatever the one of the device shows.
 const wrong=await filled({server:says(401,end-HOURS)});wrong.now=end+HOURS;await wrong.copy.judge();a.equal(await held(wrong),null);
 // Somebody signed in while the question was on its way: that copy stays.
 const f=await filled();f.server=async()=>{await f.copy.begin({...one,endsAtMs:end+HOURS});return says(401,end-HOURS)();};await f.copy.judge();a.deepEqual(await held(f),['Synthetic 1']);
});
test('changes that wait are hidden, not lost, when the copy is cleared, and only their own profile gets them back or signs them away',async()=>{
 const says=status=>()=>new Response(null,{status,headers:{Date:new Date(1e12).toUTCString()}}),change=n=>({id:uuid(n),key:'k'+n,base:null,content:outing(n).content,over:null}),mine=async(f,who)=>(await f.copy.waiting(who.profile)).map(w=>w.key);
 const waits=async options=>{const f=await filled(options);a.deepEqual(await f.copy.hold(one.profile,change(5)),{state:'held',first:true});return f;};
 // Another profile neither sees nor adds to them, and its sign-out leaves them.
 const f=await waits();await f.copy.begin(two);a.deepEqual(await mine(f,two),[]);a.equal((await f.copy.glance()).waiting,0);a.equal((await f.copy.hold(one.profile,change(6))).state,'closed');a.equal((await f.copy.hold(two.profile,{...change(5),key:'x'})).state,'changed');
 await f.copy.hold(two.profile,change(7));await f.copy.clear(two.endsAtMs,two.profile);a.deepEqual([...f.waiting.values()].map(w=>w.key),['k5']);
 const back={...one,endsAtMs:two.endsAtMs+HOURS};await f.copy.begin(back);a.deepEqual(await mine(f,one),['k5']);
 await f.copy.clear(back.endsAtMs,one.profile);a.equal(f.waiting.size,0);a.equal((await f.copy.hold(one.profile,change(8))).state,'closed','nothing waits after a sign-out');
 // 30 days, and a session that was revoked: the copy goes and they can't be read, until a sign-in.
 for(const end of [async g=>{g.now+=KEEP_MS+1;},async g=>{await g.copy.judge();}]){const g=await waits({server:says(401)});await end(g);a.equal(await held(g),null);a.deepEqual(await g.copy.glance(),{savedAtMs:null,waiting:1,spentAtMs:null,spending:0});a.equal((await g.copy.hold(one.profile,change(6))).state,'closed');await g.copy.begin({...one,endsAtMs:g.now+9*HOURS});a.deepEqual(await mine(g,one),['k5']);}
});
test('expenses lie beside the outings: each counts and sends only its own, and both end with the sign-out, the 30 days and another profile',async()=>{
 const spend=(id,paise)=>({id,date:'2001-09-09',time:'',paise,place:'',category:'gro',type:'need',method:'upi',note:''}),queued=(key,now)=>({key,id:now.id,was:null,now,tried:null}),january=[{id:'20010900-0000-4000-8000-000000000000',revision:3,atMs:1e12,content:{v:1,month:'2001-09',entries:[]}}];
 const fill=async()=>{const f=await filled(),port=expensesPort(f.copy,one.profile,one.endsAtMs);await f.copy.hold(one.profile,{id:uuid(5),key:'k5',base:null,content:outing(5).content,over:null});a.deepEqual((await port.change(added([queued('e1',spend('tea',100)),queued('e2',spend('bus',200))]),january)).map(c=>c.key),['e1','e2']);return {...f,f,port};};
 const {f,port}=await fill(),outings=async()=>(await f.copy.waiting(one.profile)).map(w=>w.key),glance=()=>f.copy.glance();
 a.deepEqual(await glance(),{savedAtMs:1e12,waiting:1,spentAtMs:1e12,spending:2});a.deepEqual(await outings(),['k5']);
 // Saving either copy leaves the other and everything that waits. An old session's tab writes no copy.
 await f.copy.save(one,[outing(2)]);a.equal((await port.copy()).items[0].revision,3);await expensesPort(f.copy,one.profile,1).change(q=>q,[{...january[0],revision:9}]);a.equal((await port.copy()).items[0].revision,3);
 // One that is sent goes alone. A damaged one is neither shown nor lost.
 f.waiting.set('odd',{v:1,kind:'expense',id:'odd',profile:one.profile,n:0,change:{id:'x',was:null,now:{...spend('x',1),date:'2001-02-31'}},tried:null});a.deepEqual((await port.change(without(new Set(['e1'])),null)).map(c=>c.key),['e2']);a.equal(f.waiting.size,3);a.deepEqual(await held(f),['Synthetic 2']);
 // Somebody else sees nothing of it. The same person gets it back.
 await f.copy.begin(two);const theirs=expensesPort(f.copy,two.profile,two.endsAtMs);a.equal(await theirs.copy(),null);a.deepEqual(await theirs.change(q=>q,null),[]);a.equal((await glance()).spending,0);a.equal(await port.change(added([queued('e3',spend('cab',1))]),null),null,'nothing new is kept for the one before');
 const back={...one,endsAtMs:two.endsAtMs+HOURS};await f.copy.begin(back);a.deepEqual((await port.change(q=>q,null)).map(c=>c.key),['e2']);a.deepEqual(await outings(),['k5']);a.equal(await port.copy(),null);
 await f.copy.clear(back.endsAtMs,one.profile);a.equal(f.waiting.size,0);a.equal(f.expenses,undefined);a.equal(await port.change(added([queued('e4',spend('cab',1))]),null),null);
 const late=await fill();late.f.now+=KEEP_MS+1;a.equal(await late.port.copy(),null);a.deepEqual(await late.f.copy.glance(),{savedAtMs:null,waiting:1,spentAtMs:null,spending:2});await late.f.copy.begin({...one,endsAtMs:late.f.now+HOURS});a.equal((await late.port.change(q=>q,null)).length,2);
});
test('damaged or newer records are counted and the others open; storage that fails means no copy',async()=>{
 const f=await filled();f.outings=[outing(1),{...outing(2),content:{v:99}},{...outing(3),revision:'x'},{id:7},null];
 const {items}=await f.copy.read();a.deepEqual(items.map(x=>x.content?.title??null),['Synthetic 1',null,null,null,null]);a.equal(new Set(items.map(x=>x.id)).size,5);
 f.state={v:2,anything:true};a.equal(await held(f),null);await f.copy.begin(one);a.deepEqual(f.outings,[]);
 await f.copy.save(one,[outing(1)]);await f.copy.save(one,Array.from({length:9},(_,i)=>outing(i+1,'x'.repeat(3e6))));a.deepEqual(await held(f),['Synthetic 1']);
 f.broken=true;a.equal(await held(f),null);await f.copy.save(one,[]);await f.copy.clear();
 // It is not deleted. Once the storage works again, the next look at the session clears it.
 a.equal(f.destroyed,0);f.broken=false;f.server=()=>new Response(null,{status:403});await f.copy.judge();a.deepEqual(f.outings,[]);
});
test('no failure of the storage at a sign-in deletes changes that wait, and the copy of somebody else still goes',async()=>{
 const change={id:uuid(5),key:'k5',base:null,content:outing(5).content,over:null},again={...one,endsAtMs:one.endsAtMs+HOURS};
 for(const how of ['full','broken'])for(const who of [again,two]){
  const f=await filled();await f.copy.hold(one.profile,change);f[how]=true;await f.copy.begin(who);
  a.equal(f.destroyed,0);a.equal(f.waiting.size,1);if(who===again)a.equal(f.outings.length,1);else if(how==='full')a.deepEqual(f.outings,[]);
  f[how]=false;await f.copy.begin({...again,endsAtMs:two.endsAtMs+HOURS});a.deepEqual((await f.copy.waiting(one.profile)).map(w=>w.key),['k5']);
 }
});
test('a database that does not open holds up nobody: every call ends, one request is made, and a late answer is used for clearing and closed',async t=>{
 const asked=[];let closed=0,cleared=0,written=0;const before=globalThis.indexedDB;t.after(()=>{globalThis.indexedDB=before;});
 globalThis.indexedDB={open:()=>{const request={};asked.push(request);return request;}};
 const place={get:()=>({}),clear:()=>{cleared++;},put:()=>{written++;},getAll:()=>{const request={result:[]};setImmediate(()=>request.onsuccess());return request;}};
 const db={objectStoreNames:['state','outings','waiting'],close:()=>{closed++;},transaction:()=>{const work={objectStore:()=>place};setTimeout(()=>work.oncomplete(),20);return work;}};
 const store=browserStore(20,200),write=()=>({result:undefined,put:[['waiting',{id:'x'}]]});
 for(let i=0;i<2;i++){await a.rejects(store.change(write),/COPY_LATE/);await a.rejects(store.read(write),/COPY_LATE/);}
 await store.must(()=>({result:undefined,wipe:true}));a.equal(asked.length,1);
 asked[0].result=db;asked[0].onsuccess();await new Promise(done=>setTimeout(done,60));
 a.equal(cleared,2,'the copy, not the changes');a.equal(written,0,'what was reported as not kept is not kept later');a.equal(closed,1);
 void store.change(write).catch(()=>{});a.equal(asked.length,2);
});
test('switched off, the worker address answers anyone with a script that removes everything; switched on, it needs a session',async()=>{
 const entry=offlineApp=>createApplicationEntry({origin,allowSignIn:true,offlineApp,auth:async()=>null,resolve:async()=>null,app:async()=>new Response(null,{status:401}),clock:Date.now});
 a.equal((await entry('on').fetch(new Request(origin+OFFLINE_WORKER_PATH))).status,401);
 const off=await entry('off').fetch(new Request(origin+OFFLINE_WORKER_PATH));a.equal(off.status,200);a.match(off.headers.get('Content-Type'),/^text\/javascript/);a.match(off.headers.get('Cache-Control'),/no-store/);
 const code=await off.text();a.equal(code,OFFLINE_REMOVAL);
 const f=browser(down,['taiyou-offline-old','taiyou-offline-new','something-else']);const gone=[];vm.runInNewContext(code,{self:f.scope,caches:f.scope.caches,indexedDB:{deleteDatabase:name=>{const asked={};gone.push(name);setImmediate(()=>asked.onsuccess());return asked;}}});
 await f.run('install');await f.run('activate');a.deepEqual([...f.stores.keys()],['something-else']);a.equal(f.unregistered,1);a.equal(f.on.fetch,undefined);a.deepEqual(gone,[DEVICE_COPY]);
});
const dist=path.join(__dirname,'../dist/web'),built=path.join(dist,'assets/offline-worker.js');
test('the built worker keeps every script and style of its own build and opens the same page',{skip:!fs.existsSync(built)&&'needs npm run build:web'},async()=>{
 const f=browser(url=>new Response(fs.readFileSync(path.join(dist,url))));vm.runInNewContext(fs.readFileSync(built,'utf8'),{self:f.scope,Response,URL,crypto,Uint8Array,Error});
 await f.run('install');const [files]=f.stores.values(),kept=[...files.keys()];
 a.deepEqual(fs.readdirSync(path.join(dist,'assets')).filter(name=>/\.(js|css)$/.test(name)&&name!=='offline-worker.js').filter(name=>!kept.includes('/assets/'+name)),[]);
 a.ok(kept.every(name=>/^\/assets\/[A-Za-z0-9_-]+\.(js|css|svg|webp|webmanifest)$/.test(name)));
 a.equal((await (await f.visit('/',gone())).text()).replace(' data-offline',''),fs.readFileSync(path.join(dist,'index.html'),'utf8'));
});
test('a pressed notification about a due to-do brings the open app to the front, or opens it',async()=>{
 const f=browser(down),did=[];let tabs=[{focus:async()=>{did.push('front');}},{focus:async()=>{did.push('other');}}];
 f.scope.clients={matchAll:async()=>tabs,openWindow:async to=>{did.push(to);}};startOfflineWorker(f.scope,release,f.copy);
 const press=()=>f.run('notificationclick',{notification:{close:()=>did.push('closed')}});
 await press();tabs=[];await press();a.deepEqual(did,['closed','front','closed','/']);
});
