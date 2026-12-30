const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createHash}=require('node:crypto');
const {startOfflineWorker}=require('../.build/apps/web/src/offline/worker-core');
const {OFFLINE_REMOVAL,OFFLINE_HEADER,OFFLINE_WORKER_PATH}=require('../.build/packages/shared-core/offline-app');
const {createApplicationEntry}=require('../.build/apps/api/src/core/application-entry');
const origin='https://app.invalid',sha=x=>createHash('sha256').update(x).digest('hex'),script='console.log(1)',page='<html data-offline>';
const release={version:'new',page,files:{'/assets/index-AAAAAAAA.js':sha(script)}};
// A browser's worker scope in memory. `server` answers like the network, or throws without one.
function browser(server,names=[]){
 const stores=new Map(names.map(name=>[name,new Map()])),on={},f={stores,on,unregistered:0,asked:[],server};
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
  const f=browser(answer,['taiyou-offline-old']);startOfflineWorker(f.scope,release);await a.rejects(f.run('install'));a.deepEqual([...f.stores.keys()],['taiyou-offline-old']);
 }
 const f=browser(()=>new Response(script,{headers:{'Set-Cookie':'secret=1','X-Private':'1'}}),['taiyou-offline-old','something-else']);
 startOfflineWorker(f.scope,release);await f.run('install');await f.run('activate');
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
 const f=browser(down);startOfflineWorker(f.scope,release);
 const app=new Response('app',{headers:{[OFFLINE_HEADER]:'on'}}),back=new Response(null,{status:303,headers:{Location:'/'}});
 a.equal(await f.visit('/',Promise.resolve(app)),app);a.equal(await f.visit('/api/v1/auth/callback?code=x',Promise.resolve(back)),back);a.deepEqual(f.asked,[]);
});
test('a release without the worker removes it, a sign-in page or a lost connection does not',async()=>{
 for(const [server,left] of [[()=>new Response(null,{status:404}),0],[()=>new Response(null,{status:401}),1],[()=>new Response(null,{status:503}),1],[down,1]]){
  const f=browser(server,['taiyou-offline-new']);startOfflineWorker(f.scope,release);await f.visit('/',Promise.resolve(signIn()));
  a.deepEqual(f.asked,[OFFLINE_WORKER_PATH]);a.equal(f.stores.size,left);a.equal(f.unregistered,1-left);
 }
});
test('switched off, the worker address answers anyone with a script that removes everything; switched on, it needs a session',async()=>{
 const entry=offlineApp=>createApplicationEntry({origin,allowSignIn:true,offlineApp,auth:async()=>null,resolve:async()=>null,app:async()=>new Response(null,{status:401}),clock:Date.now});
 a.equal((await entry('on').fetch(new Request(origin+OFFLINE_WORKER_PATH))).status,401);
 const off=await entry('off').fetch(new Request(origin+OFFLINE_WORKER_PATH));a.equal(off.status,200);a.match(off.headers.get('Content-Type'),/^text\/javascript/);a.match(off.headers.get('Cache-Control'),/no-store/);
 const code=await off.text();a.equal(code,OFFLINE_REMOVAL);
 const f=browser(down,['taiyou-offline-old','taiyou-offline-new','something-else']);vm.runInNewContext(code,{self:f.scope,caches:f.scope.caches});
 await f.run('install');await f.run('activate');a.deepEqual([...f.stores.keys()],['something-else']);a.equal(f.unregistered,1);a.equal(f.on.fetch,undefined);
});
const dist=path.join(__dirname,'../dist/web'),built=path.join(dist,'assets/offline-worker.js');
test('the built worker keeps every script and style of its own build and opens the same page',{skip:!fs.existsSync(built)&&'needs npm run build:web'},async()=>{
 const f=browser(url=>new Response(fs.readFileSync(path.join(dist,url))));vm.runInNewContext(fs.readFileSync(built,'utf8'),{self:f.scope,Response,URL,crypto,Uint8Array,Error});
 await f.run('install');const [files]=f.stores.values(),kept=[...files.keys()];
 a.deepEqual(fs.readdirSync(path.join(dist,'assets')).filter(name=>/\.(js|css)$/.test(name)&&name!=='offline-worker.js').filter(name=>!kept.includes('/assets/'+name)),[]);
 a.ok(kept.every(name=>/^\/assets\/[A-Za-z0-9_-]+\.(js|css|svg|webp|webmanifest)$/.test(name)));
 a.equal((await (await f.visit('/',gone())).text()).replace(' data-offline',''),fs.readFileSync(path.join(dist,'index.html'),'utf8'));
});
