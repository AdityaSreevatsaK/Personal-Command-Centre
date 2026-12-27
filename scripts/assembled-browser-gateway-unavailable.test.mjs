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
 let id=0,commands=0;const pending=new Map(),trace=[];
 const label=raw=>{try{const u=new URL(raw);if(u.origin!==origin)return null;const p=u.pathname;return ({'/':'root','/api/v1/auth/start':'start','/__fixture_authorize':'authorize','/api/v1/auth/callback':'callback','/api/v1/auth/session':'session','/api/v1/me':'scope','/api/v1/preferences':'preferences'})[p]??(/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(p)?'asset':null);}catch{return null;}};
 const note=r=>{const route=label(r.url);if(route&&trace.length<64&&Number.isInteger(r.status))trace.push({route,status:r.status});};
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);
  if(m.id){const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.no(Error('CDP command failed'));else p.ok(m.result);}
  if(m.method==='Network.responseReceived')note(m.params.response);
  if(m.method==='Network.requestWillBeSent'&&m.params.redirectResponse)note(m.params.redirectResponse);
  if(m.method==='Network.requestWillBeSent'&&m.params.request.method==='PUT'&&new URL(m.params.request.url).pathname==='/api/v1/launcher/shortcuts')commands++;
 });
 const call=(method,params={},timeout=10000)=>new Promise((ok,no)=>{const k=++id,timer=setTimeout(()=>{pending.delete(k);no(Error('CDP timeout'));},timeout);pending.set(k,{ok,no,timer});ws.send(JSON.stringify({id:k,method,params}));});
 const run=async expression=>{const x=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(x.exceptionDetails)throw Error('browser evaluation failed');return x.result.value;};
 const close=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.no(Error('CDP closed'));}pending.clear();ws.close();};
 return {call,run,close,commands:()=>commands,trace:()=>trace.slice()};
}
test('actual mounted gateway unavailable saved shortcuts versus verified empty',{timeout:240000},async t=>{
 const chrome=process.env.PCC_REVIEWED_CHROMIUM;
 a.ok(chrome&&isAbsolute(chrome),'approved installed Chromium executable required');
 const f=await startAssembledWorker({scenario:'gateway-write-journey'});
 let stopBrowser=async()=>{};
 t.after(async()=>{try{await stopBrowser();}finally{await f.close();}});
 const dir=mkdtempSync(join(tmpdir(),'pcc-gateway-browser-'));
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
 const area='section[aria-label="Application directory"]';
 const pin=()=>b.run('document.querySelector('+JSON.stringify(area+' button[aria-label^="Add favourite"]')+')?.disabled===false');
 const pinned=()=>b.run('document.querySelector('+JSON.stringify(area+' button[aria-label^="Remove favourite"]')+')?.getAttribute("aria-pressed")==="true"');
 const unpinned=()=>b.run('document.querySelector('+JSON.stringify(area+' button[aria-label^="Add favourite"]')+')?.getAttribute("aria-pressed")==="false"');
 const key=async value=>b.run('(()=>{Object.defineProperty(crypto,"randomUUID",{configurable:true,value:()=>{delete crypto.randomUUID;return '+JSON.stringify(value)+'}});return true})()');
 await b.call('Network.setBlockedURLs',{urls:[f.origin+'/api/v1/launcher/shortcuts']});
 await click('Sign in');await click('Applications','nav button');
 const inArea=JSON.stringify(area);
 const text=label=>'[...document.querySelectorAll('+inArea+'+" p")].some(x=>x.textContent.trim()==='+JSON.stringify(label)+')';
 await until(()=>b.run('document.querySelector('+JSON.stringify(area+' button[aria-label^="Add favourite"]')+')?.disabled===true'));
 const view=async value=>a.equal(await b.run('(()=>{const x=document.querySelector('+JSON.stringify(area+' select.gw-view')+');if(!x)return false;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(x,'+JSON.stringify(value)+');x.dispatchEvent(new Event("change",{bubbles:true}));return true})()'),true);
 await view('favourites');
 await until(()=>b.run(text('These appear once they can be loaded.')));
 a.equal(await b.run(text('Pin applications to see them here.')),false);
 await view('recent');
 await until(()=>b.run(text('These appear once they can be loaded.')));
 a.equal(await b.run(text('Launch an application to see it here.')),false);
 await view('all');
 const linkSelector=JSON.stringify(area+' li a');
 // The click exercises the mounted handler; prevent only the final navigation
 // at document bubble, after React root handling. Never visit an external site.
 a.equal(await b.run('(()=>{const l=document.querySelector('+linkSelector+');if(!l||new URL(l.href).protocol!=="https:"||l.target!=="_blank"||!l.rel.split(" ").includes("noopener")||!l.rel.split(" ").includes("noreferrer"))return false;const stop=e=>{if(e.target===l)e.preventDefault()};document.addEventListener("click",stop);try{l.click()}finally{document.removeEventListener("click",stop)}return true})()'),true);
 a.equal(await b.run('document.querySelector('+JSON.stringify(area+' button[aria-label^="Add favourite"]')+')?.disabled===true'),true);
 a.equal(b.commands(),0);
 await b.call('Network.setBlockedURLs',{urls:[]});
 await click('Try again');await until(pin);
 await view('favourites');await until(()=>b.run(text('Pin applications to see them here.')));
 a.equal(await b.run(text('These appear once they can be loaded.')),false);
 await view('recent');await until(()=>b.run(text('Launch an application to see it here.')));
 a.equal(await b.run(text('These appear once they can be loaded.')),false);
 a.equal(b.commands(),0);
 bodyComplete=true;console.log(JSON.stringify({phase:'gateway-unavailable-body-complete',unavailableDistinctFromEmpty:true,blockedPin:true,linkRetained:true,commands:0}));
});
