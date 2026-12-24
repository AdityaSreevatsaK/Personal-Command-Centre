// Actual built React workspace + local HTTPS Worker/D1. Synthetic fixture only.
// Uses an already installed, separately approved Chromium executable; no install,
// global TLS relaxation, browser sandbox bypass, remote service or new dependency.
import test from 'node:test';
import a from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {startCrossOriginFixture} from './hosted-oauth-cross-origin-fixture.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f,ms=30000){
 const end=Date.now()+ms;
 while(Date.now()<end){try{const x=await f();if(x)return x;}catch(e){if(e.message!=='CDP command failed'&&e.message!=='browser evaluation failed')throw e;}await sleep(100);}
 throw Error('browser acceptance deadline');
}
async function connect(port,origin,issuer){
 const targets=await until(async()=>{try{const response=await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(3000)});if(!response.ok)return false;const list=await response.json();return list.some(x=>x.type==='page')?list:false;}catch{return false;}},15000);
 const target=targets.find(x=>x.type==='page'),url=new URL(target.webSocketDebuggerUrl);
 a.equal(url.hostname,'127.0.0.1');a.equal(url.port,String(port));a.equal(url.protocol,'ws:');
 const ws=new WebSocket(url.href);
 await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
 let id=0,puts=0,csp=0;const pending=new Map(),trace=[];
 const label=raw=>{try{const u=new URL(raw);if(u.origin===issuer&&u.pathname==='/oauth/authorize')return 'provider';if(u.origin!==origin)return null;const p=u.pathname;return ({'/':'root','/api/v1/auth/start':'start','/__fixture_authorize':'authorize','/api/v1/auth/callback':'callback','/api/v1/auth/session':'session','/api/v1/me':'scope','/api/v1/preferences':'preferences'})[p]??(/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(p)?'asset':null);}catch{return null;}};
 const note=r=>{const route=label(r.url);if(route&&trace.length<64&&Number.isInteger(r.status))trace.push({route,status:r.status});};
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);
  if(m.id){const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.no(Error('CDP command failed'));else p.ok(m.result);}
  if(m.method==='Log.entryAdded'&&m.params.entry.source==='security'&&m.params.entry.text.includes('form-action'))csp++;
  if(m.method==='Network.loadingFailed'&&m.params.blockedReason==='csp')csp++;
  if(m.method==='Network.responseReceived')note(m.params.response);
  if(m.method==='Network.requestWillBeSent'&&m.params.redirectResponse)note(m.params.redirectResponse);
  if(m.method==='Network.requestWillBeSent'&&m.params.request.method==='PUT'&&/\/api\/v1\/health\/[^/]+\/manual\//.test(new URL(m.params.request.url).pathname))puts++;
 });
 const call=(method,params={},timeout=10000)=>new Promise((ok,no)=>{const k=++id,timer=setTimeout(()=>{pending.delete(k);no(Error('CDP timeout'));},timeout);pending.set(k,{ok,no,timer});ws.send(JSON.stringify({id:k,method,params}));});
 const run=async expression=>{const x=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(x.exceptionDetails)throw Error('browser evaluation failed');return x.result.value;};
 const close=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.no(Error('CDP closed'));}pending.clear();ws.close();};
 return {call,run,close,puts:()=>puts,trace:()=>trace.slice(),csp:()=>csp};
}
test('actual cross-site HTTPS OAuth native form and signed callback',{timeout:240000},async t=>{
 const chrome=process.env.PCC_REVIEWED_CHROMIUM;
 a.ok(chrome&&isAbsolute(chrome),'approved installed Chromium executable required');
 const f=await startCrossOriginFixture();
 let stopBrowser=async()=>{};
 t.after(async()=>{try{await stopBrowser();}finally{await f.close();}});
 const dir=mkdtempSync(join(tmpdir(),'pcc-oauth-browser-'));
 stopBrowser=async()=>rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 const child=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--no-proxy-server','--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,'--ignore-certificate-errors-spki-list='+f.spkiSha256,'about:blank'],{stdio:'ignore',env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir}});
 let browserError=false,b=null;
 let bodyComplete=false;
 // Register exit before navigation; a signalled child has null exitCode.
 const ended=new Promise(resolve=>{child.once('exit',resolve);child.once('error',()=>{browserError=true;resolve();});});
 const running=()=>!browserError&&child.exitCode===null&&child.signalCode===null;
 const waitExit=async ms=>{
  if(!running())return true;
  let timer;try{return await Promise.race([ended.then(()=>!running()),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),ms);})]);}finally{clearTimeout(timer);}
 };
 stopBrowser=async()=>{
  // Graceful scoped Browser.close first; then close the page CDP connection.
  // Do not kill other Chrome processes or remove a live profile.
  if(b&&running()){await b.call('Browser.close',{},2000).catch(()=>{});}
  b?.close();
  if(!await waitExit(3000)){child.kill('SIGTERM');if(!await waitExit(3000)){child.kill('SIGKILL');a.equal(await waitExit(3000),true,'scoped browser exit deadline');}}
  a.equal(running(),false,'browser must exit before profile removal');
  // Chrome descendants can finish writing after parent exit. Retry only the
  // owned synthetic profile, bounded; a persistent cleanup failure is fatal.
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  console.log(JSON.stringify({phase:'browser-teardown',bodyComplete,profileRemoved:true}));
 };
 const port=await until(()=>{a.equal(running(),true,'browser exited before CDP ready');try{const p=Number(readFileSync(join(dir,'DevToolsActivePort'),'utf8').split('\n')[0]);return Number.isInteger(p)&&p>0&&p<=65535?p:false;}catch{return false;}});
 b=await connect(port,f.origin,f.issuer);
 await b.call('Network.enable');await b.call('Log.enable');await b.call('Page.enable');
 await b.call('Page.navigate',{url:f.origin+'/'});
 const button=(text,selector='button')=>'[...document.querySelectorAll('+JSON.stringify(selector)+')].find(x=>x.textContent.trim()==='+JSON.stringify(text)+'&&!x.disabled)';
 const click=async(text,selector='button')=>{const expr=button(text,selector);await until(()=>b.run('!!('+expr+')'));await b.run('('+expr+').click(); true');};
 const blocked=process.env.PCC_EXPECT_CSP_BLOCK==='1';
 const go=async()=>{await b.call('Page.navigate',{url:f.origin+'/'});await until(()=>b.run('!!document.querySelector("form[action=\\\"/api/v1/auth/start\\\"]")'));};
 const session=()=>b.run('(async()=>{const r=await fetch("/api/v1/auth/session",{cache:"no-store"});return r.status})()');
 await go();a.equal(await f.probe('/api/v1/auth/session'),401);a.equal(await f.probe('/assets/unauthorised.js'),401);a.equal(f.counters().assets,0);
 await click('Sign in');
 if(blocked){
  await until(()=>b.csp()>0,10000);a.equal(f.counters().authorize,0);a.equal(await f.sessions(),0);
  console.log(JSON.stringify({phase:'observed-baseline-form-action-block',csp:true,start:f.counters().start,start303:f.counters().start303,provider:f.counters().authorize,sessions:0,trace:b.trace()}));bodyComplete=true;return;
 }
 await until(async()=>await f.sessions()===1&&await b.run('location.origin==='+JSON.stringify(f.origin)+'&& (!!document.querySelector("nav")||!!document.querySelector("form[action]"))'));
 if(await b.run('!!document.querySelector("form[action]")'))await b.run('location.assign("/");true');
 await until(()=>b.run('location.origin==='+JSON.stringify(f.origin)+'&&!!document.querySelector("nav")'));
 a.equal(await session(),200);a.equal(await f.sessions(),1);
 a.deepEqual(Object.fromEntries(['start','start303','authorize','token','jwks','callback'].map(k=>[k,f.counters()[k]])),{start:1,start303:1,authorize:1,token:1,jwks:1,callback:1});
 a.equal(f.counters().nativeStart,1);a.equal(f.counters().crossSiteAuthorize,1);a.equal(f.counters().crossSiteCallback,1);
 console.log(JSON.stringify({phase:'cross-site-signed-login',passed:true,trace:b.trace(),nativeD1:true,distinctSites:true}));
 await click('Sign out');await until(()=>b.run('document.querySelector("main [role=status]")?.textContent.trim()==="Signed out."'));a.equal(await f.probe('/api/v1/auth/session'),401);a.equal(await f.sessions(),0);
 await go();f.foreignSubject(true);await click('Sign in');await until(()=>b.run('location.pathname==="/api/v1/auth/callback"&&document.body.innerText.includes("Sign-in did not work")'));
 a.equal(await f.sessions(),0);a.equal(f.counters().token,2);a.equal(f.counters().jwks,2);f.foreignSubject(false);
 console.log(JSON.stringify({phase:'signed-foreign-subject-denied',passed:true}));
 await go();const before=b.csp();await b.run('(()=>{const form=document.querySelector("form");form.action='+JSON.stringify(f.foreign+'/untrusted')+';form.requestSubmit();return true})()');
 await until(()=>b.csp()>before,10000);a.equal(f.counters().foreign,0);a.equal(await f.sessions(),0);
 console.log(JSON.stringify({phase:'foreign-form-destination-denied',passed:true}));
 await go();const redirectBefore=b.csp();f.redirectForeign(true);await click('Sign in');await until(()=>b.csp()>redirectBefore,10000);a.equal(f.counters().foreign,0);a.equal(await f.sessions(),0);f.redirectForeign(false);
 console.log(JSON.stringify({phase:'foreign-provider-redirect-denied',passed:true}));
 a.equal(await f.probe('/api/v1/auth/start',{method:'POST',headers:{Origin:f.origin,'Sec-Fetch-Site':'same-origin'},body:'nonempty'}),403);
 a.equal(await f.probe('/api/v1/auth/start',{method:'POST',headers:{Origin:f.issuer,'Sec-Fetch-Site':'cross-site'}}),403);
 a.equal(await f.probe('/api/v1/auth/start'),405);
 a.equal(await f.probe('/api/v1/auth/session'),401);a.equal(await f.sessions(),0);bodyComplete=true;
 console.log(JSON.stringify({phase:'oauth-body-complete',passed:true,logoutDenied:true,foreignDestinationDenied:true,nonemptyBodyDenied:true}));
});
