// Actual built React workspace + local HTTPS Worker/D1. Synthetic fixture only.
// Uses an already installed, separately approved Chromium executable; no install,
// global TLS relaxation, browser sandbox bypass, remote service or new dependency.
import test from 'node:test';
import a from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {startAssembledWorker} from './assembled-worker-fixture.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f,ms=30000){
 const end=Date.now()+ms;
 while(Date.now()<end){try{const x=await f();if(x)return x;}catch(e){if(e.message!=='CDP command failed'&&e.message!=='browser evaluation failed')throw e;}await sleep(100);}
 throw Error('browser acceptance deadline');
}
async function connect(port,origin){
 const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(3000)})).json();
 const target=targets.find(x=>x.type==='page'),url=new URL(target.webSocketDebuggerUrl);
 a.equal(url.hostname,'127.0.0.1');a.equal(url.port,String(port));a.equal(url.protocol,'ws:');
 const ws=new WebSocket(url.href);
 await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
 let id=0,puts=0;const pending=new Map(),trace=[];
 const label=raw=>{try{const u=new URL(raw);if(u.origin!==origin)return null;const p=u.pathname;return ({'/':'root','/api/v1/auth/start':'start','/__fixture_authorize':'authorize','/api/v1/auth/callback':'callback','/api/v1/auth/session':'session','/api/v1/me':'scope','/api/v1/preferences':'preferences'})[p]??(/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(p)?'asset':null);}catch{return null;}};
 const note=r=>{const route=label(r.url);if(route&&trace.length<64&&Number.isInteger(r.status))trace.push({route,status:r.status});};
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);
  if(m.id){const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.no(Error('CDP command failed'));else p.ok(m.result);}
  if(m.method==='Network.responseReceived')note(m.params.response);
  if(m.method==='Network.requestWillBeSent'&&m.params.redirectResponse)note(m.params.redirectResponse);
  if(m.method==='Network.requestWillBeSent'&&m.params.request.method==='PUT'&&/\/api\/v1\/health\/[^/]+\/manual\//.test(new URL(m.params.request.url).pathname))puts++;
 });
 const call=(method,params={},timeout=10000)=>new Promise((ok,no)=>{const k=++id,timer=setTimeout(()=>{pending.delete(k);no(Error('CDP timeout'));},timeout);pending.set(k,{ok,no,timer});ws.send(JSON.stringify({id:k,method,params}));});
 const run=async expression=>{const x=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(x.exceptionDetails)throw Error('browser evaluation failed');return x.result.value;};
 const close=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.no(Error('CDP closed'));}pending.clear();ws.close();};
 return {call,run,close,puts:()=>puts,trace:()=>trace.slice()};
}
test('actual browser records, recovers a lost receipt, reloads durable health and signs out',{timeout:240000},async t=>{
 const chrome=process.env.PCC_REVIEWED_CHROMIUM;
 a.ok(chrome&&isAbsolute(chrome),'approved installed Chromium executable required');
 const f=await startAssembledWorker({scenario:'health-write-journey'});
 let stopBrowser=async()=>{};
 t.after(async()=>{try{await stopBrowser();}finally{await f.close();}});
 const dir=mkdtempSync(join(tmpdir(),'pcc-health-browser-'));
 stopBrowser=async()=>rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 const child=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,'--ignore-certificate-errors-spki-list='+f.spkiSha256,'about:blank'],{stdio:'ignore',env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir}});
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
 b=await connect(port,f.origin);
 await b.call('Network.enable');await b.call('Page.enable');
 await b.call('Page.navigate',{url:f.origin+'/'});
 const button=(text,selector='button')=>'[...document.querySelectorAll('+JSON.stringify(selector)+')].find(x=>x.textContent.trim()==='+JSON.stringify(text)+'&&!x.disabled)';
 const click=async(text,selector='button')=>{const expr=button(text,selector);await until(()=>b.run('!!('+expr+')'));await b.run('('+expr+').click(); true');};
 const health='.ha-feature',field=health+' input[aria-label="Daily value in kg"]';
 const waitText=text=>until(()=>b.run('document.querySelector('+JSON.stringify(health)+')?.innerText.includes('+JSON.stringify(text)+')===true'));
 await click('Sign in');
 try{await click('Health and analytics','nav button');}
 catch(e){
  const state=await b.run('({root:!!document.getElementById("root"),navigation:!!document.querySelector("nav"),signIn:!!document.querySelector("form[action=\\\"/api/v1/auth/start\\\"]"),status:!!document.querySelector("[role=status]")})').catch(()=>null);
  console.log(JSON.stringify({phase:'health-navigation',trace:b.trace(),state}));
  throw e;
 }
 await waitText('Write admission ready');
 const ready=()=>until(()=>b.run('!!document.querySelector('+JSON.stringify(field)+')&&!document.querySelector('+JSON.stringify(field)+').disabled'));
 async function save(value,key){
  await ready();
  // Existing fixture deliberately approves exact keys and values independently.
  // Override one UUID call in this synthetic page only, restore immediately.
  // Production sources and network requests are untouched.
  await b.run('(()=>{Object.defineProperty(crypto,"randomUUID",{configurable:true,value:()=>{delete crypto.randomUUID;return '+JSON.stringify(key)+'}});const input=document.querySelector('+JSON.stringify(field)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,'+JSON.stringify(value)+');input.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await click('Save',health+' button');
 }
 await save('81','health-create');await waitText('Record saved.');await waitText('81 kg');await ready();
 a.equal(b.puts(),1);console.log(JSON.stringify({phase:'health-create',passed:true,puts:1}));
 await save('80.5','health-lost');await waitText('Save not confirmed.');await waitText('80.5 kg');
 await until(()=>b.run('document.querySelector('+JSON.stringify(field)+')?.disabled===true'));
 a.equal(b.puts(),2);console.log(JSON.stringify({phase:'health-held',passed:true,puts:2}));
 await click('Check write status',health+' button');await waitText('Write admission ready');await ready();a.equal(b.puts(),2);console.log(JSON.stringify({phase:'health-reconciled',passed:true,puts:2}));
 await save('80','health-final');await waitText('Record saved.');await waitText('80 kg');await ready();a.equal(b.puts(),3);console.log(JSON.stringify({phase:'health-final',passed:true,puts:3}));
 // Reload same authenticated session; no second login or forged authority mirror.
 await b.run('window.__syntheticBeforeReload=true');await b.call('Page.reload');await until(()=>b.run('window.__syntheticBeforeReload!==true&&document.readyState!=="loading"'));await click('Health and analytics','nav button');await waitText('80 kg');await waitText('Write admission ready');a.equal(b.puts(),3);console.log(JSON.stringify({phase:'health-reload',passed:true,puts:3}));
 await click('Sign out');await until(()=>b.run('!document.querySelector(".ha-feature")'));
 // DOM retirement is synchronous; wait for actual logout acknowledgement before probing old access.
 await until(()=>b.run('document.querySelector("main [role=status]")?.textContent.trim()==="Signed out."'));
 a.equal(await b.run('(async()=>{const r=await fetch("/api/v1/health/synthetic-profile/summary?days=7",{credentials:"same-origin",cache:"no-store",redirect:"error"});return r.status})()'),401);a.equal(b.puts(),3);
 bodyComplete=true;console.log(JSON.stringify({phase:'health-body-complete',passed:true,puts:3,logoutDenied:true}));
});
