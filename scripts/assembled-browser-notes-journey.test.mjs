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
 let id=0,commands=0,plain=false,deleteTrace=false;const pending=new Map(),trace=[],noteRequests=new Map();
 const label=raw=>{try{const u=new URL(raw);if(u.origin!==origin)return null;const p=u.pathname;return (/^\/api\/v1\/notes(?:\/|$)/.test(p)?'notes':null)??({'/':'root','/api/v1/auth/start':'start','/__fixture_authorize':'authorize','/api/v1/auth/callback':'callback','/api/v1/auth/session':'session','/api/v1/me':'scope','/api/v1/preferences':'preferences'})[p]??(/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(p)?'asset':null);}catch{return null;}};
 // Collect only the affected notes requests after the deletion checkpoint.
 const phaseValues=new Set(['none','accepted','denied','error']);
 function safeDelete(headers){
  const raw=Object.entries(headers??{}).find(([k])=>k.toLowerCase()==='x-fixture-notes-delete')?.[1];
  if(typeof raw!=='string'||raw.length>1024)return null;
  try{
   const x=JSON.parse(raw),keys=['body','expectedKey','expectedRevision','originMatches','reserve','execute','receipt','pending','durable','source','epoch'];
   if(!x||Object.keys(x).length!==keys.length||!keys.every(k=>Object.hasOwn(x,k))||!['null','present'].includes(x.body)||!['expectedKey','expectedRevision','originMatches'].every(k=>typeof x[k]==='boolean')||!['reserve','execute','receipt','pending'].every(k=>phaseValues.has(x[k]))||!['unknown','absent','unused-hold','used-hold','committed','other'].includes(x.durable)||!['unknown','absent','revision2-live','revision3-deleted','other'].includes(x.source)||!['unknown','two','three','other'].includes(x.epoch))return null;
   return Object.fromEntries(keys.map(k=>[k,x[k]]));
  }catch{return null;}
 }
 const note=(r,requestId)=>{if(!deleteTrace||trace.length>=64||!Number.isInteger(r.status))return;const q=noteRequests.get(requestId);if(!q)return;noteRequests.delete(requestId);trace.push({...q,status:r.status,...(q.method==='DELETE'?{diagnosis:safeDelete(r.headers)}:{})});};
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);
  if(m.id){const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.no(Error('CDP command failed'));else p.ok(m.result);}
  if(m.method==='Network.responseReceived')note(m.params.response,m.params.requestId);
  if(m.method==='Network.requestWillBeSent'&&m.params.redirectResponse)note(m.params.redirectResponse,m.params.requestId);
  if(m.method==='Network.loadingFailed'&&deleteTrace&&noteRequests.has(m.params.requestId)){const q=noteRequests.get(m.params.requestId);noteRequests.delete(m.params.requestId);if(trace.length<64)trace.push({...q,status:null});}
  if(m.method==='Network.requestWillBeSent'){const req=m.params.request,path=new URL(req.url).pathname;
   if(deleteTrace&&noteRequests.size<64&&label(req.url)==='notes'&&['GET','POST','PATCH','DELETE'].includes(req.method)){
    const route=path==='/api/v1/notes'?'collection':path==='/api/v1/notes/write-status'?'status':path==='/api/v1/notes/reconcile'?'reconcile':path==='/api/v1/notes/create-target'?'allocate':'item';
    noteRequests.set(m.params.requestId,{route,method:req.method});
   }
   if((req.method==='POST'&&path==='/api/v1/notes'||['PATCH','DELETE'].includes(req.method)&&/^\/api\/v1\/notes\/[A-Za-z0-9_-]+$/.test(path))){commands++;if((req.postData??'').includes('Synthetic secret text')||(req.postData??'').includes('Synthetic note title'))plain=true;}}
 });
 const call=(method,params={},timeout=10000)=>new Promise((ok,no)=>{const k=++id,timer=setTimeout(()=>{pending.delete(k);no(Error('CDP timeout'));},timeout);pending.set(k,{ok,no,timer});ws.send(JSON.stringify({id:k,method,params}));});
 const run=async expression=>{const x=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(x.exceptionDetails)throw Error('browser evaluation failed');return x.result.value;};
 const close=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.no(Error('CDP closed'));}pending.clear();ws.close();};
 return {call,run,close,commands:()=>commands,plain:()=>plain,trace:()=>trace.slice(),beginDeleteTrace:()=>{trace.length=0;noteRequests.clear();deleteTrace=true;}};
}
test('actual browser encrypted notes create, held edit, reconcile, reload, delete and device retirement',{timeout:240000},async t=>{
 const chrome=process.env.PCC_REVIEWED_CHROMIUM;
 a.ok(chrome&&isAbsolute(chrome),'approved installed Chromium executable required');
 const f=await startAssembledWorker({scenario:'notes-write-journey'});
 let stopBrowser=async()=>{};
 t.after(async()=>{try{await stopBrowser();}finally{await f.close();}});
 const dir=mkdtempSync(join(tmpdir(),'pcc-notes-browser-'));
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
 const area='section[aria-label="Encrypted notes and journal"]';
 const waitText=txt=>until(()=>b.run('document.querySelector('+JSON.stringify(area)+')?.innerText.includes('+JSON.stringify(txt)+')===true'));
 const ready=()=>until(()=>b.run('document.querySelector('+JSON.stringify(area+' fieldset')+')?.disabled===false'));
 const key=async value=>b.run('(()=>{Object.defineProperty(crypto,"randomUUID",{configurable:true,value:()=>{delete crypto.randomUUID;return '+JSON.stringify(value)+'}});return true})()');
 async function fill(title,body){
  await b.run('(()=>{const a=document.querySelector('+JSON.stringify(area+' input')+'),b=document.querySelector('+JSON.stringify(area+' textarea')+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(a,'+JSON.stringify(title)+');a.dispatchEvent(new Event("input",{bubbles:true}));Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(b,'+JSON.stringify(body)+');b.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
 }
 let milestone='sign-in';b.beginDeleteTrace();
 try{await click('Sign in');milestone='navigation';await click('Tasks and goals','nav button');milestone='readback';await waitText('Encrypted records read back.');milestone='ready';await ready();}
 catch(e){const observed=await b.run('(()=>{const s=document.querySelector('+JSON.stringify(area)+');const p=s?.querySelector("[role=status]")?.textContent??"";return {notesPresent:!!s,readback:p.includes("Encrypted records read back"),unavailable:p.includes("unavailable"),blocked:p.includes("blocked"),fieldsetDisabled:s?.querySelector("fieldset")?.disabled??null,navPresent:!!document.querySelector("nav")}})()').catch(()=>null);console.log(JSON.stringify({phase:'initial-notes-readiness',milestone,observed,trace:b.trace()}));throw e;}
 console.log(JSON.stringify({phase:'initial-notes-ready',trace:b.trace()}));
 a.equal(await b.run('(async()=>{const r=await fetch("/api/v1/notes",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});return r.status})()'),401);
 const baseline=b.commands();a.equal(baseline,1);
 await fill('Synthetic note title','Synthetic secret text');await click('Save encrypted note',area+' button');await waitText('Committed and read back.');await waitText('Synthetic note title');await ready();a.equal(b.commands(),baseline+1);
 await click('Edit note',area+' button');await fill('Synthetic note title revised','Synthetic secret text revised');await key('notes-edit');await click('Save encrypted note',area+' button');await waitText('Notes unavailable or operation unresolved.');a.equal(b.commands(),baseline+2);
 await click('Check previous note operation',area+' button');await waitText('Previous receipt confirmed and read back.');await waitText('Synthetic note title revised');await ready();a.equal(b.commands(),baseline+2);
 await b.run('window.__syntheticBeforeReload=true');await b.call('Page.reload');await until(()=>b.run('window.__syntheticBeforeReload!==true&&document.readyState!=="loading"'));await click('Tasks and goals','nav button');await waitText('Synthetic note title revised');await ready();
 b.beginDeleteTrace();
 await key('notes-delete');await b.run('window.confirm=()=>true');await click('Delete note',area+' button');
 const ui=()=>b.run('(()=>{const s=document.querySelector('+JSON.stringify(area)+');const p=s?.querySelector("[role=status]")?.textContent??"";return {present:!!s,unresolved:p.includes("operation unresolved"),blocked:p.includes("Writes blocked"),deletion:p.includes("Deletion committed"),items:s?.querySelectorAll("article").length??0}})()');
 try{
  const outcome=await until(async()=>{const u=await ui();return u.deletion||u.unresolved||!u.present?u:false;});
  a.equal(outcome.deletion,true,'delete receipt or readback denied');
 }catch(e){console.log(JSON.stringify({phase:'delete-failure',commands:b.commands(),trace:b.trace(),ui:await ui()}));throw e;}
 const actual=b.trace().filter(x=>x.method==='DELETE');
 a.equal(actual.length,1,'exactly one native deletion response observed');
 a.equal(actual[0].status,200);
 a.equal(actual[0].diagnosis?.durable,'committed');
 a.equal(actual[0].diagnosis?.source,'revision3-deleted');
 a.equal(actual[0].diagnosis?.epoch,'three');
 console.log(JSON.stringify({phase:'delete-acceptance',trace:actual}));
 a.equal(b.commands(),baseline+3);a.equal(b.plain(),false);
 await click('Lock synthetic notes device');await until(()=>b.run('!document.querySelector('+JSON.stringify(area)+')'));
 await click('Sign out');await until(()=>b.run('document.querySelector("main [role=status]")?.textContent.trim()==="Signed out."'));
 a.equal(await b.run('(async()=>{const r=await fetch("/api/v1/notes?limit=10",{credentials:"same-origin",cache:"no-store",redirect:"error"});return r.status})()'),401);
 bodyComplete=true;console.log(JSON.stringify({phase:'notes-body-complete',committedCommands:3,noReplay:true,plaintextTransport:false,deviceRetired:true,logoutDenied:true}));
});
