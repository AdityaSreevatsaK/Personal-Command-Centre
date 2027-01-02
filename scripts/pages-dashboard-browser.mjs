// Credential-free real browser regression. The existing hosted fixture issues a
// signed synthetic owner session; the loopback bridge serves actual built assets
// via the same Pages application, not canned API responses. No browser install.
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {spawn,spawnSync} from 'node:child_process';import {createServer} from 'node:https';import {createHash,X509Certificate} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {festivalPaths} from './pcc-festival-assets.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),sleep=ms=>new Promise(r=>setTimeout(r,ms));
// The deadline error names what was unmet: the condition's source, or `describe`, which
// must return only fixed state names, never page text or values.
async function until(fn,describe){
 const end=Date.now()+30000;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(100);}
 throw Error('Browser dashboard deadline: '+(describe?await Promise.resolve().then(describe).catch(()=>'state unreadable'):String(fn).slice(0,300)));
}
async function cdp(port,targetId){
 // The DevTools endpoint can refuse or stall while Chromium is still starting, so retry.
 let failure='none';
 const page=await until(async()=>{
  try{const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(3000)})).json();return pages.find(x=>x.type==='page'&&(!targetId||x.id===targetId));}
  catch(error){failure=error.name;return false;}
 },()=>'no DevTools page target, last request error: '+failure);
 const u=new URL(page.webSocketDebuggerUrl);
 assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,String(port));assert.equal(u.protocol,'ws:');
 const ws=new WebSocket(u.href);await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
 let id=0,onDialog=null;const pending=new Map();
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Page.javascriptDialogOpening'){onDialog?.(m.params);return;}const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.no(Error('CDP command failed'));else p.ok(m.result);});
 const call=(method,params={})=>new Promise((ok,no)=>{const k=++id,timer=setTimeout(()=>{pending.delete(k);no(Error('CDP timeout'));},10000);pending.set(k,{ok,no,timer});ws.send(JSON.stringify({id:k,method,params}));});
 const run=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('Browser evaluation failed');return r.result.value;};
 // A native dialog blocks the evaluation that opened it, so it is answered while that call is
 // still pending. Resolves to the dialog's details, or null when the action opened none.
 const answerDialog=async(accept,act)=>{
  const seen=new Promise(ok=>{onDialog=ok;}),acted=act(),dialog=await Promise.race([seen,acted.then(()=>null)]);onDialog=null;
  if(dialog){await call('Page.handleJavaScriptDialog',{accept});await acted;}
  return dialog;
 };
 return {call,run,answerDialog,close:()=>{for(const p of pending.values()){clearTimeout(p.timer);p.no(Error('CDP closed'));}pending.clear();ws.close();}};
}
export async function browserDashboard(f,cookie,{productivity=false,briefing=false,gateway=false,sourceCalls=()=>0}={}){
 const {controllerLegacyClientPath}=require('../.build/packages/shared-core/controller-routes');
 const chrome=process.env.PCC_REVIEWED_CHROMIUM;assert.ok(chrome&&path.isAbsolute(chrome),'installed Chromium required');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-dashboard-browser-')),key=path.join(dir,'key.pem'),cert=path.join(dir,'cert.pem'),profile=path.join(dir,'profile');
 let child,server,b,local='',mode='weak',running=false,seen=[],moduleReads=[],apiReads=[],bridgeError=false,gatewayRequests=[],writes=[],dropGatewayAck=false,failPriorities=0;
 try{
  const gen=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore',timeout:30000});assert.equal(gen.status,0);
  const certificate=fs.readFileSync(cert),spki=createHash('sha256').update(new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'})).digest('base64');
  const web=path.join(root,'dist/web');f.env.ASSETS={async fetch(r){
   const p=new URL(r.url).pathname,relative=p==='/'?'index.html':p.slice(1);assert.ok(relative==='index.html'||/^assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(relative)||["assets/taiyou-sun-dark.webp","assets/taiyou-sun-light.webp","assets/taiyou-favicon-transparent-dark.svg","assets/taiyou-favicon-transparent-light.svg","assets/pcc-scene-dawn-v2.webp","assets/pcc-scene-day.webp","assets/pcc-scene-dusk-v2.webp","assets/pcc-scene-night-v2.webp","assets/pcc-scene-night-phone-v2.webp","assets/pcc-moon.webp","assets/pcc-weather-clouds.webp","assets/pcc-weather-deck.webp","assets/pcc-weather-mist.webp","assets/taiyou.webmanifest",...festivalPaths("assets/")].includes(relative));
   return new Response(fs.readFileSync(path.join(web,relative)),{headers:{'Content-Type':relative.endsWith('.js')?'application/javascript':relative.endsWith('.css')?'text/css':relative.endsWith('.webp')?'image/webp':relative.endsWith('.svg')?'image/svg+xml':relative.endsWith('.webmanifest')?'application/manifest+json':'text/html; charset=utf-8'}});
  }};
  // Signed synthetic cookie via the existing in-process OIDC fixture; no live OAuth.
  const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');assert.ok(session);
  server=createServer({key:fs.readFileSync(key),cert:certificate},async(req,res)=>{
   try{
    const url=new URL(req.url,local),method=req.method??'GET',canonicalPath=controllerLegacyClientPath(url.pathname,method);if(method==='GET'&&url.pathname.startsWith('/api/v1/'))apiReads.push(url.pathname);
    // Recorded on arrival, so a write still awaiting its response or refused here is counted.
    if(method!=='GET')writes.push(method+' '+canonicalPath);
    const taskMutation=productivity&&/^(POST|PATCH|DELETE)$/.test(method)&&/^\/api\/v1\/(tasks|goals)(?:\/[A-Za-z0-9_-]{1,128})?$/.test(canonicalPath)&&!url.search&&req.headers.origin===local;
    const gatewayMutation=gateway&&/^(POST|PATCH|DELETE|PUT)$/.test(method)&&/^\/api\/v1\/launcher\/(?:(?:categories|links)(?:\/[A-Za-z0-9_-]{1,128})?|shortcuts(?:\/reconcile)?|reconcile|import(?:\/rollback)?)$/.test(canonicalPath)&&!url.search&&req.headers.origin===local;
    const newsRefresh=briefing&&method==='POST'&&canonicalPath==='/api/v1/intelligence/v2'&&!url.search&&req.headers.origin===local;
    const preferenceMutation=method==='PATCH'&&canonicalPath==='/api/v1/preferences'&&!url.search&&req.headers.origin===local;
    const billMutation=productivity&&method==='PATCH'&&canonicalPath==='/api/v1/library/bills'&&!url.search&&req.headers.origin===local;
    const mutation=taskMutation||gatewayMutation||newsRefresh||preferenceMutation||billMutation;
    if(url.origin!==local||(method!=='GET'&&!mutation)){res.writeHead(405).end();return;}
    // A server failure at the synthetic boundary, to exercise retries and the last good summary.
    if(failPriorities>0&&url.pathname==='/api/v1/productivity/getDailyPriorities'){failPriorities--;res.writeHead(503).end();return;}
    let body;
    if(mutation){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>(gatewayMutation&&url.pathname==='/api/v1/launcher/import'?131072:4096)){res.writeHead(413).end();return;}chunks.push(chunk);}if(size)body=Buffer.concat(chunks).toString('utf8');else if(newsRefresh)body=new Uint8Array(0);}// The real runtime gives a bodyless POST an empty stream, not null.
    const headers={...req.headers};delete headers.host;if(headers.origin===local)headers.origin=f.config.origin;
    if(method==='GET'&&['/api/v1/notifications','/api/v1/intelligence/v2'].includes(canonicalPath))moduleReads.push(canonicalPath);
    const result=await f.req(url.pathname+url.search,method,headers,f.env,body);
    if(gateway&&(gatewayMutation||method==='GET'&&/^\/api\/v1\/launcher\//.test(url.pathname))){
      gatewayRequests.push({path:url.pathname,method,status:result.status});
     }
     if(gatewayMutation){
      // A single actual committed response is lost at the synthetic browser boundary.
      // No request or response bodies, credentials or keys are logged.
      if(dropGatewayAck&&method==='POST'&&['/api/v1/launcher/categories','/api/v1/launcher/import'].includes(url.pathname)&&result.status===200){
       const reply=await result.clone().json();assert.equal(reply.data.outcome,'committed');dropGatewayAck=false;res.writeHead(503).end();return;
      }
     }
     const out=Object.fromEntries(result.headers);
    if(canonicalPath==='/api/v1/preferences'){
     seen.push(result.status);if(result.status===200&&mode==='weak')out.etag='W/'+out.etag;
     if(result.status===200&&mode==='missing')delete out.etag;
    }
    res.writeHead(result.status,out);res.end(Buffer.from(await result.arrayBuffer()));
   }catch{bridgeError=true;res.writeHead(503).end();}
  });
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});
  local='https://127.0.0.1:'+server.address().port;
  child=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'--ignore-certificate-errors-spki-list='+spki,'about:blank'],{stdio:'ignore',env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir}});running=true;child.once('error',()=>{running=false;});child.once('exit',()=>{running=false;});
  const port=await until(()=>{assert.ok(running,'Chromium exited');try{const p=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);return p>0&&p<=65535?p:false;}catch{return false;}});
  b=await cdp(port);await b.call('Network.enable');await b.call('Page.enable');
  if(!productivity&&!briefing&&!gateway){
   // Real anonymous deep link before a session cookie exists. It is remembered for sign-in.
   await b.call('Page.navigate',{url:local+'/planner'});await until(()=>b.run('!!document.querySelector(".entry")&&!document.querySelector(".pcc-workspace")'));
   assert.equal(apiReads.length,0,'anonymous route exposed app requests');
   assert.ok((await b.call('Network.getCookies',{urls:[local+'/']})).cookies.some(c=>c.name==='__Host-pcc-return'&&c.value==='/planner'&&c.httpOnly),'deep link not remembered');
   // Forgotten again here, so the checks below start on the Overview.
   await b.call('Network.deleteCookies',{name:'__Host-pcc-return',url:local+'/'});
   await b.call('Page.navigate',{url:'about:blank'});await until(()=>b.run('location.href==="about:blank"'));
  }
  const set=await b.call('Network.setCookie',{name:'__Host-pcc-session',value:session.slice(session.indexOf('=')+1),url:local+'/',path:'/',secure:true,httpOnly:true,sameSite:'Lax'});assert.equal(set.success,true);
  await b.call('Page.navigate',{url:local+(productivity?'/planner':'/')});
  const verified=()=>b.run('document.querySelector(".pcc-workspace")?.dataset.preferences==="verified"');
  const click=async()=>{await b.run('if(!document.querySelector(".ws-settings").open)document.querySelector(\'[aria-label="Appearance and settings"]\').click();true');await until(()=>b.run('!![...document.querySelectorAll("button")].find(b=>b.textContent==="Reload saved settings"&&!b.disabled)'));await b.run('[...document.querySelectorAll("button")].find(b=>b.textContent==="Reload saved settings"&&!b.disabled).click();document.querySelector(".ws-settings").close();true');};
  const quiet=async()=>{for(let last=-1;last!==apiReads.length;){last=apiReads.length;await sleep(500);}};
  // The homepage's bills line is read once, after the planner summary, so later counts wait for it to finish.
  const billsLineRead=async()=>{const reads=()=>apiReads.filter(path=>path==='/api/v1/library/bills/summary').length;await until(()=>reads()>0);await quiet();assert.equal(reads(),1);};
  const view=()=>b.run('(()=>{const w=document.querySelector(".pcc-workspace");return {theme:w?.dataset.theme,density:w?.dataset.density,display:w?getComputedStyle(w).display:null,cards:document.querySelectorAll(".home-destination").length,heading:document.querySelector("h1")?.textContent,nav:[...document.querySelectorAll(".ws-navigation nav a")].map(b=>b.textContent),signout:[...document.querySelectorAll("button")].some(b=>b.textContent==="Sign out"),separateApply:!!document.querySelector(".ws-settings .ws-apply")}})()');
  const branded=theme=>b.run('(()=>{const img=document.querySelector(".ws-brand img"),icon=document.getElementById("taiyou-favicon");return document.title==="TH - Home Page"&&document.querySelector(".ws-brand strong")?.textContent==="Taiyou Home"&&document.querySelector(".ws-footer.collection-footer")?.textContent==="© "+new Intl.DateTimeFormat("en-GB",{year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date())+" Taiyou Home · Created by TaiyouCredits"&&img?.complete&&img.naturalWidth>0&&img.getAttribute("src")==='+JSON.stringify('/assets/taiyou-sun-'+theme+'.webp')+'&&icon?.getAttribute("href")==='+JSON.stringify('/assets/taiyou-favicon-transparent-'+theme+'.svg')+'})()');
  if(gateway){
   await until(verified);
   const lit=JSON.stringify,section='document.querySelector(\'section[aria-label="Application directory"]\')';
   const nav='[...document.querySelectorAll(".ws-navigation nav a")].find(x=>x.textContent==="Applications")';
   const clickExpr=async find=>{await until(()=>b.run('!!('+find+')&&!('+find+').matches(":disabled")'));assert.equal(await b.run('(()=>{const x='+find+';if(!x||x.matches(":disabled"))return false;x.click();return true})()'),true);};
   const open=async()=>{await clickExpr('document.querySelector(".ws-menu-toggle")');await clickExpr(nav);await until(()=>b.run('location.pathname==="/applications"&&!document.querySelector(".ws-navigation")?.open'));};
   const button=(name,aria=false)=>clickExpr('[...('+section+'?.querySelectorAll("button")??[])].find(x=>'+(aria?'x.getAttribute("aria-label")':'x.textContent')+'==='+lit(name)+')');
   // Pressed twice at once. The button and the message for screen readers both say so while the one save runs.
   const pressTwice=async find=>{await until(()=>b.run('!!('+find+')&&!('+find+').matches(":disabled")'));assert.deepEqual(await b.run('(async()=>{const x='+find+';x.click();x.click();await new Promise(r=>setTimeout(r));return [x.textContent,x.getAttribute("aria-busy"),x.matches(":disabled"),[...'+section+'.querySelectorAll("header [role=status]")].some(s=>s.textContent==="Saving…")]})()'),['Saving…','true',true,true]);};
   const field=legend=>'[...('+section+'?.querySelectorAll("fieldset:not(:disabled)")??[])].find(x=>x.querySelector("legend")?.textContent==='+lit(legend)+')';
   async function input(legend,selector,value,select=false){
    const find='('+field(legend)+')?.querySelector('+lit(selector)+')';
    await until(()=>b.run('!!('+find+')'));
    await b.run('(()=>{const x='+find+';Object.getOwnPropertyDescriptor('+(select?'HTMLSelectElement':'HTMLInputElement')+'.prototype,"value").set.call(x,'+lit(value)+');x.dispatchEvent(new Event('+(select?'"change"':'"input"')+',{bubbles:true}));return true})()');
   }
   const heading=name=>b.run('[...('+section+'?.querySelectorAll("h3")??[])].some(x=>x.textContent==='+lit(name)+')');
   const link=name=>b.run('[...('+section+'?.querySelectorAll("a")??[])].some(x=>x.textContent.trim().startsWith('+lit(name)+'))');
   // Management controls stay behind Manage until asked for; choosing again is harmless.
   const manage=async()=>{const toggle='('+section+')?.querySelector("button[aria-expanded]")';await until(()=>b.run('!!('+toggle+')'));await b.run('(()=>{const x='+toggle+';if(x.getAttribute("aria-expanded")!=="true")x.click();return true})()');};
   const choose=async(selector,value)=>{const find='('+section+')?.querySelector('+lit(selector)+')';await until(()=>b.run('!!('+find+')'));assert.equal(await b.run('(()=>{const x='+find+';Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(x,'+lit(value)+');x.dispatchEvent(new Event("change",{bubbles:true}));return x.value==='+lit(value)+'})()'),true);};
   await open();
    await until(()=>b.run('!!('+section+')?.querySelector(".gw-header")'));
    // Opening the page takes one read for the whole page, not one for each part.
    // The homepage's own reads, its links and the icons it shares with this page, are left out.
    const icons='/api/v1/launcher/icons',opening=gatewayRequests.filter(x=>x.path!=='/api/v1/launcher/getApplicationDirectory'&&x.path!==icons);
    assert.deepEqual(opening[0],{path:'/api/v1/launcher/getApplications',method:'GET',status:200});assert.equal(opening.some(x=>/\/(shortcuts|getShortcuts)$/.test(x.path)),false);
    await manage();
    assert.equal(await b.run('('+section+')?.querySelectorAll(".gateway-forms form").length'),0);
    await button('Add category');await input('Add category','input:not([type=number])','Fixture Reference');dropGatewayAck=true;
    await button('Save category');
    // The page finds the lost answer itself: one message meanwhile, no button to press, and Manage stays open.
    const checking=()=>b.run('[...document.querySelectorAll(\'section[aria-label="Gateway workspace"] p[role=status]\')].filter(x=>x.textContent&&!x.closest(".gw-utility")).map(x=>x.textContent).join()==="Checking whether your change was saved…"');
    await until(checking);await until(()=>heading('Fixture Reference'));assert.equal(await checking(),false);
    assert.equal(dropGatewayAck,false);assert.equal(gatewayRequests.filter(x=>x.method==='POST'&&x.path==='/api/v1/launcher/categories').length,1);
    assert.deepEqual(gatewayRequests.filter(x=>x.path===icons),[{path:icons,method:'GET',status:200}],'the homepage and this page share one icon read');
    assert.equal(gatewayRequests.filter(x=>x.method==='POST'&&x.path==='/api/v1/launcher/reconcile'&&x.status===200).length,1);
    await button('Edit category');await input('Edit category','input:not([type=number])','Fixture Renamed Category');await button('Save category');await until(()=>heading('Fixture Renamed Category'));
   await button('Add application');const category=await until(()=>b.run('('+field('Add application')+')?.querySelector("select")?.options[1]?.value'));assert.ok(category);
   await input('Add application','select',category,true);await input('Add application','input:not([type])','Fixture Public Link');await input('Add application','input[type=url]','https://example.invalid/');await button('Save application');await until(()=>link('Fixture Public Link'));
   await button('Add favourite Fixture Public Link',true);await until(()=>b.run('!!('+section+')?.querySelector(\'button[aria-label="Remove favourite Fixture Public Link"]\')'));
   // Search, category and shelf navigation must not call the API; real rendered UI.
   const search='('+section+')?.querySelector("input[type=search]")';
   const setSearch=async value=>{assert.equal(await b.run('(()=>{const x='+search+';if(!x)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(x,'+lit(value)+');x.dispatchEvent(new Event("input",{bubbles:true}));return true})()'),true);};
   await until(()=>b.run('!('+section+')?.querySelector(\'button[aria-label="Remove favourite Fixture Public Link"]\')?.disabled'));
   const callsBefore=gatewayRequests.length;
   await setSearch('nonmatching');await until(async()=>!(await link('Fixture Public Link')));await button('Clear search',true);await until(()=>link('Fixture Public Link'));
   await choose('select.gw-view','favourites');await until(()=>link('Fixture Public Link'));await choose('select.gw-view','all');await until(()=>link('Fixture Public Link'));
   const renamed=await b.run('[...('+section+')?.querySelectorAll("select.gw-filter option")??[]].find(x=>x.textContent.startsWith("Fixture Renamed Category"))?.value');assert.ok(renamed);
   await choose('select.gw-filter',renamed);await until(()=>link('Fixture Public Link'));await choose('select.gw-filter','');
   await sleep(200);assert.equal(gatewayRequests.length,callsBefore);
   console.log('PCC_GATEWAY_LOCAL_NAVIGATION_REQUESTS='+String(gatewayRequests.length-callsBefore));
   assert.equal(await b.run('('+section+')?.querySelectorAll(".gw-card").length'),1);
   await b.call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   await until(()=>b.run('innerWidth===390||document.documentElement.clientWidth===390'));
   assert.equal(await b.run('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true);
   await b.call('Emulation.clearDeviceMetricsOverride');
   // The reserved synthetic .invalid destination is DNS-blocked by the browser harness.
   // Native link activation still exercises the actual launch handler and stored recent list.
   const launch='[...('+section+'?.querySelectorAll(".gw-card-link")??[])].find(x=>x.textContent.startsWith("Fixture Public Link"))';
   await clickExpr(launch);await choose('select.gw-view','recent');await until(()=>link('Fixture Public Link'));
   await b.call('Page.reload');await until(verified);await open();await until(()=>link('Fixture Public Link'));await until(()=>b.run('!!('+section+')?.querySelector(\'button[aria-label="Remove favourite Fixture Public Link"]\')'));
   assert.equal(await b.run('('+section+')?.querySelectorAll(".gw-card-actions,.gw-manage").length'),0,'the directory opens without management controls');
   await choose('select.gw-view','recent');await until(()=>link('Fixture Public Link'));await button('Clear recent launches');await until(async()=>!(await link('Fixture Public Link')));
   await choose('select.gw-view','all');await button('Remove favourite Fixture Public Link',true);await until(()=>b.run('!!('+section+')?.querySelector(\'button[aria-label="Add favourite Fixture Public Link"]\')'));
   const beforeStar=writes.length;await pressTwice(section+'?.querySelector(\'button[aria-label="Add favourite Fixture Public Link"]\')');await until(()=>b.run('!!('+section+')?.querySelector(\'button[aria-label="Remove favourite Fixture Public Link"]\')'));assert.deepEqual(writes.slice(beforeStar),['PUT /api/v1/launcher/shortcuts']);
   await manage();await button('Edit Fixture Public Link',true);await input('Edit application','input:not([type])','Fixture Edited Link');const beforeEdit=gatewayRequests.length;await pressTwice('[...('+section+'?.querySelectorAll("button")??[])].find(x=>x.textContent==="Save application")');await until(()=>link('Fixture Edited Link'));
   // The favourite follows the edit, and the reply brings the shortcuts: only the save and its two scope checks are sent.
   await until(()=>b.run('(()=>{const x=('+section+')?.querySelector(\'button[aria-label="Remove favourite Fixture Edited Link"]\');return !!x&&!x.disabled})()'));await sleep(200);
   assert.deepEqual(gatewayRequests.slice(beforeEdit).map(x=>x.method+' '+x.path.replace(/links\/.*/,'links')),['GET /api/v1/launcher/getApplicationScope','PATCH /api/v1/launcher/links','GET /api/v1/launcher/getApplicationScope']);
   const deleteLink=async accept=>{
    const dialog=await b.answerDialog(accept,()=>button('Delete Fixture Edited Link',true));
    assert.deepEqual([dialog?.type,dialog?.message],['confirm','Delete Fixture Edited Link from your applications?']);
   };
   const beforeDelete=gatewayRequests.length,writesBeforeDelete=writes.length;await deleteLink(false);await sleep(200);
   assert.deepEqual(writes.slice(writesBeforeDelete),[],'cancelled delete sent a write');
   assert.equal(gatewayRequests.length,beforeDelete,'cancelled delete sent a request');assert.equal(await link('Fixture Edited Link'),true,'cancelled delete removed the link');
   await deleteLink(true);await until(async()=>!(await link('Fixture Edited Link')));
   assert.match(writes.slice(writesBeforeDelete).join(),/^DELETE \/api\/v1\/launcher\/links\/[A-Za-z0-9_-]+$/,'confirmed delete sends exactly one write');
   await button('Delete empty category');await until(async()=>!(await heading('Fixture Renamed Category')));
    await button('Import / export links');
    const skip='document.querySelector(\'section[aria-label="Gateway migration"] input[aria-label="Skip existing destinations"]\')';
    await clickExpr(skip);
    const fileData=JSON.stringify({version:1,categories:[{label:'Fixture Imported Category',order:1,links:[{label:'Fixture Imported Link',url:'https://public.invalid/',order:1}]},{label:'Fixture Duplicate Group',order:2,links:[{label:'Fixture Alias',url:'https://public.invalid/',order:1}]}]});
    const selectSeed=async()=>{assert.equal(await b.run('(()=>{const x=document.querySelector(\'section[aria-label="Gateway migration"] input[type=file]\');if(!x)return false;const d=new DataTransfer();d.items.add(new File(['+lit(fileData)+'],"fixture.json",{type:"application/json"}));x.files=d.files;x.dispatchEvent(new Event("change",{bubbles:true}));return true})()'),true);};await selectSeed();
    const confirm='document.querySelector(\'section[aria-label="Gateway migration"] input[aria-label="Confirm non-sensitive import"]\')';
    // The links panel closes only once a save is confirmed: not while it is still being looked up.
    const panelOpen=()=>b.run('!!document.querySelector(\'section[aria-label="Gateway migration"]\')');
    const says=text=>until(()=>b.run('[...('+section+'?.querySelectorAll("p[role=status]")??[])].some(x=>x.textContent.startsWith('+lit(text)+')&&x===document.activeElement)'));
    dropGatewayAck=true;await clickExpr(confirm);await button('Import new records');await until(checking);
    assert.equal(dropGatewayAck,false);assert.equal(await panelOpen(),true,'an unconfirmed import closed the panel');assert.equal(await b.run('('+section+').textContent.includes("new category added.")'),false);
    await says('1 link and 1 new category added.');assert.equal(await link('Fixture Imported Link'),true);
    await button('Import / export links');await button('Undo latest unchanged import');await says('Import undone.');assert.equal(await panelOpen(),false);assert.equal(await link('Fixture Imported Link'),false);
    await button('Import / export links');await clickExpr(skip);await selectSeed();await clickExpr(confirm);await button('Import new records');
    await says('1 link and 1 new category added.');assert.equal(await panelOpen(),false);await until(()=>b.run('[...('+section+').querySelectorAll("p[role=status] button")].some(x=>x.textContent==="Undo import"&&!x.disabled)'));
    assert.equal(await link('Fixture Imported Link'),true);assert.equal(await heading('Fixture Duplicate Group'),false);assert.equal(await link('Fixture Alias'),false);
    await b.call('Page.reload');await until(verified);await open();await until(()=>link('Fixture Imported Link'));
    await manage();await button('Import / export links');await clickExpr(skip);
    // A repeated import preview after real reload must not expose a commit action.
    await selectSeed();await until(()=>b.run('document.querySelector(\'section[aria-label="Gateway migration"]\')?.textContent.includes("All destinations already present. Nothing to import.")'));
    assert.equal(await b.run('[...document.querySelectorAll(\'section[aria-label="Gateway migration"] button\')].some(x=>x.textContent==="Import new records")'),false);
    assert.equal(gatewayRequests.filter(x=>x.method==='POST'&&x.path==='/api/v1/launcher/import').length,2);
    await button('Undo latest unchanged import');await until(async()=>!(await link('Fixture Imported Link')));
    assert.equal(gatewayRequests.filter(x=>x.method==='POST'&&x.path==='/api/v1/launcher/import'&&x.status===200).length,2);
    assert.equal(gatewayRequests.filter(x=>x.method==='POST'&&x.path==='/api/v1/launcher/import/rollback'&&x.status===200).length,2);
   await b.call('Page.reload');await until(verified);await open();await until(()=>b.run('('+section+')?.textContent.includes("Add a category to get started.")'));
   assert.equal(bridgeError,false);assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_batch_guard').get().n,0);
   console.log('PCC_BROWSER_GATEWAY_OK actual directory category/link CRUD, original receipt recovery without replay, persistent favourite kept through an edit, import and undo across reload');
   return;
  }
  if(briefing){
   const homeState=()=>b.run('(()=>{const q=s=>document.querySelector(s),lead=q(".home-news .home-lead");return {overview:q(".home-overview")?.dataset.overview??"absent",briefing:q(".home-news[data-briefing]")?.dataset.briefing??"absent",lead:!lead?"absent":lead.textContent.startsWith("Synthetic ")?"synthetic":"other",weather:q(".weather-card")?.dataset.weather??"absent"}})()');
   await until(verified);await until(()=>b.run('!!document.querySelector(".home-news")'));
   await until(async()=>{const s=await homeState();return s.overview==='ready'&&s.briefing==='ready'&&s.lead==='synthetic'&&['ready','unavailable'].includes(s.weather);},async()=>JSON.stringify({...await homeState(),sourceCalls:sourceCalls()}));await billsLineRead();const overviewReads=apiReads.length;assert.ok(overviewReads<=19,'admitted Overview request budget, including one automatic refresh, one forecast, one calendar read, one read of bill counts and one of the hidden festivals');assert.equal(apiReads.includes('/api/v1/github-attention'),false,'the homepage leaves GitHub alone');
   assert.equal(apiReads.filter(path=>path==='/api/v1/google-calendar').length,1);assert.equal(apiReads.filter(path=>path==='/api/v1/weather').length,1);assert.equal(apiReads.filter(path=>path==='/api/v1/productivity/getDailyPriorities').length,1);await sleep(1000);assert.equal(apiReads.length,overviewReads,'admitted Overview idle requests');console.log('PCC_BROWSER_ADMITTED_OVERVIEW_API_READS='+overviewReads);
   assert.equal(sourceCalls(),6,'an empty news cache is filled once from the homepage');assert.deepEqual(moduleReads,['/api/v1/intelligence/v2'],'one cached read supplies news and festivals');
   assert.equal(await b.run('(()=>{const g=document.querySelector(".home-greeting");return g?.dataset.sky==="living"&&["dawn","day","dusk","night"].includes(g.dataset.phase)&&(g.dataset.phase!=="night"||document.querySelector(".sky-body")?.style.left.endsWith("%"))&&document.querySelector(".sky-back img")?.getAttribute("src")==="/assets/pcc-scene-"+g.dataset.phase+(g.dataset.phase==="day"?"":"-v2")+".webp"&&!!document.querySelector(".home-news")&&/\\d:\\d\\d (am|pm)/.test(document.querySelector(".home-clock")?.textContent??"")})()'),true,'living sky renders under the production content policy');
   await until(()=>b.run('(s=>s?.ready==="true"&&s.lost==="false")(document.querySelector(".sky-scene")?.dataset)'));
   // Previewing another time with the keyboard loads the other three pictures; Escape returns to now.
   const previewKey=key=>b.run('(()=>{const h=document.querySelector(".sky-handle");h.focus();h.dispatchEvent(new KeyboardEvent("keydown",{key:'+JSON.stringify(key)+',bubbles:true}));return true})()'),previewing=()=>b.run('document.querySelector(".home-clock").textContent.includes("Preview, not the time now")');
   await previewKey('PageUp');await until(previewing);await previewKey('Escape');await until(async()=>!await previewing());
   if(Date.now()<Date.UTC(2027,11,1))assert.equal(await b.run('(()=>{const card=document.querySelector(".home-festival"),size=s=>parseFloat(getComputedStyle(card.querySelector(s)).fontSize);return /^(in \\d+ days|Tomorrow|Today)$/.test(card?.querySelector(".home-countdown")?.textContent??"")&&/^[A-Z][a-z]+day, \\d{1,2} [A-Z][a-z]+( \\d{4})?$/.test(card.querySelector(".home-festival-date")?.textContent??"")&&size(".home-festival-date")>size(".home-countdown")})()'),true,'festival date leads and the countdown follows');
   await b.run('document.querySelector("a.ws-skip").focus();true');await b.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await b.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});assert.equal(await b.run('document.activeElement?.id==="workspace-main"&&location.hash===""'),true);assert.equal(apiReads.length,overviewReads,'skip link changed route or fetched');
   // The one box opens from the keyboard over what the page has already read, and adds nothing by itself.
   const press=async(key,windowsVirtualKeyCode,modifiers=0)=>{for(const type of ['rawKeyDown','keyUp'])await b.call('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode,modifiers});},boxOpen=()=>b.run('document.querySelector("dialog.find-box").open');
   const sharedReads=()=>apiReads.filter(path=>['/api/v1/google-calendar','/api/v1/productivity/getDailyPriorities'].includes(path)||path.startsWith('/api/v1/intelligence/')).length,beforeBox=sharedReads();
   assert.equal(await boxOpen(),false);await press('k',75,2);await until(()=>b.run('document.querySelector("dialog.find-box").open&&document.activeElement===document.querySelector(".find-box input")'));
   await b.call('Input.insertText',{text:'dentist Friday 5pm'});await until(()=>b.run('/^Remove the date, Fri \\d{1,2} [A-Z][a-z]{2}( \\d{4})?, 5:00 pm$/.test(document.querySelector(".find-box .typed-date")?.getAttribute("aria-label")??"")'));
   await b.run('document.querySelector(".find-box input").select();true');await b.call('Input.insertText',{text:'Weather'});await until(()=>b.run('document.querySelector(".find-box [aria-selected=true] a")?.getAttribute("href")==="/weather"'));
   await press('Escape',27);await until(async()=>!(await boxOpen()));assert.deepEqual(writes.filter(x=>/\/tasks$/.test(x)),[],'the box added a task by itself');assert.equal(sharedReads(),beforeBox,'the box repeated a read');
   assert.equal(await b.run('(()=>{const card=document.querySelector(".home-today"),planner=[...document.querySelectorAll("a.home-destination")].filter(a=>a.getAttribute("href")==="/planner"),bell=[...document.querySelectorAll("a.ws-icon-button")].find(a=>a.getAttribute("href")==="/notifications");return !!card&&document.querySelectorAll(".home-today").length===1&&!!card.querySelector(".home-priority-counts")&&!document.querySelector(".home-attention,.home-insight")&&planner.length===1&&!!bell&&!planner[0].hasAttribute("target")&&planner[0].origin===location.origin&&![...document.querySelectorAll(".home-overview button")].some(x=>["Open planner","Plan my day","View reminders"].includes(x.textContent.trim()))})()'),true);
   const me=(await (await f.req('/api/v1/me','GET',{Cookie:session})).json()).data;
   const h={Cookie:session,Origin:f.config.origin,'X-CSRF-Token':me.csrf,'Content-Type':'application/json'};
   const due=new Date(Date.now()-86400000).toISOString();
   async function task(key){
    const r=await f.req('/api/v1/tasks','POST',{...h,'Idempotency-Key':key},f.env,JSON.stringify({title:key,due,priority:'normal',category:null}));
    assert.equal(r.status,201);return (await r.json()).data;
   }
   async function nav(label){
    const find='[...document.querySelectorAll(".ws-navigation nav a")].find(x=>x.textContent==='+JSON.stringify(label)+')';
    await until(()=>b.run('!!document.querySelector(".ws-menu-toggle")'));await b.run('document.querySelector(".ws-menu-toggle").click();true');await until(()=>b.run('!!('+find+')'));await b.run('('+find+').click();true');await until(()=>b.run('!document.querySelector(".ws-navigation")?.open'));
   }
   const visible=text=>b.run('document.querySelector("main")?.innerText.includes('+JSON.stringify(text)+')');
   const first=await task('fixture-deadline-first');
   await nav('Notifications');await until(()=>visible('fixture-deadline-first'));assert.equal(sourceCalls(),6);
   await nav('Planner');
   const completed=await f.req('/api/v1/tasks/'+first.id,'PATCH',{...h,'Idempotency-Key':'complete-briefing','If-Match':'"1"'},f.env,JSON.stringify({op:'complete'}));assert.equal(completed.status,200);
   await nav('Notifications');await until(()=>visible('No open tasks due today or overdue.'));
   assert.equal(await visible('fixture-deadline-first'),false);
   const second=await task('fixture-deadline-second');assert.ok(second.id);
   await b.run('([...document.querySelectorAll("button")].find(x=>x.textContent==="Refresh reminders"&&!x.disabled))?.click();true');await until(()=>visible('fixture-deadline-second'));const festivalRows=(await (await f.req('/api/v1/intelligence/calendar','GET',{Cookie:session})).json()).data.calendar.data,{festivalMatches,groupFestivalYear}=require('../.build/apps/web/src/modules/intelligence/festival-year-model'),{earlier,upcoming}=groupFestivalYear(festivalRows,'all',Date.now()),listedFestivals=[...earlier,...upcoming].flatMap(month=>month.rows).length;assert.equal(listedFestivals,festivalRows.length-1,'Ugadi and its leave are one row');const beforeFestivalPage=apiReads.length;await nav('Festivals');await until(()=>b.run('document.querySelectorAll(".festival-item").length>0&&document.title==="TH - Festivals"'));
   // The list is on the page before its hidden festivals are read, and that read ends with a session check. Only then do the filters start.
   const opening=()=>apiReads.slice(beforeFestivalPage),hiddenRead=()=>opening().indexOf('/api/v1/library/festivals');await until(()=>hiddenRead()>=0&&opening().indexOf('/api/v1/session/getSessionScope',hiddenRead())>=0,()=>'Festivals opening reads: '+opening().join());await quiet();
   const beforeFestival=apiReads.length;assert.equal(await b.run('(()=>{const links=[...document.querySelectorAll(".festival-year .intel-sources ol a")].map(a=>a.href);return links.length>0&&new Set(links).size===links.length&&document.querySelectorAll(".festival-item a").length===0})()'),true);assert.equal(await b.run('document.querySelector("[aria-label=\\"Festival categories\\"] a[aria-current=true]")?.textContent'),'Hindu festivals','Festivals opens on the Hindu list');await b.run('document.querySelector(".festival-art img").scrollIntoView();true');await until(()=>b.run('(()=>{const img=document.querySelector(".festival-art img");return img.complete&&img.naturalWidth===512&&img.alt.length>0})()'));await b.run('[...document.querySelectorAll(".festival-filters a")].find(x=>x.textContent==="All dates").click();true');await b.run('document.querySelector(".festival-earlier[aria-expanded=false]")?.click();true');await until(()=>b.run('document.querySelectorAll(".festival-item").length==='+listedFestivals));await b.run('[...document.querySelectorAll(".festival-filters a")].find(x=>x.textContent==="Other religious festivals").click();true');await until(()=>b.run('document.querySelectorAll(".festival-item").length==='+festivalRows.filter(e=>festivalMatches(e,'other')).length));assert.equal(await b.run('location.pathname==="/festivals/other"&&document.title==="TH - Festivals"'),true,'filters keep the Festivals page');await quiet();assert.deepEqual(apiReads.slice(beforeFestival),[],'festival filters, pictures and earlier dates are local');assert.equal(sourceCalls(),6);
   // The two are separate pages: Festivals neither shows nor reads the owner's calendar.
   const calendarReads=()=>apiReads.filter(path=>path==='/api/v1/google-calendar').length;
   assert.equal(calendarReads(),1,'Festivals reads no calendar');assert.equal(await b.run('document.querySelector(".calendar-agenda")===null'),true,'Festivals shows no calendar');
   const calendarPage=()=>b.run('location.pathname==="/calendar"&&document.title==="TH - Calendar"&&document.querySelector(".ws-page-title")?.textContent==="Calendar"&&document.querySelector(".calendar-agenda")?.textContent==="Google Calendar is not connected."&&document.querySelector(".festival-year")===null');
   await nav('Calendar');await until(calendarPage);assert.equal(calendarReads(),2);await b.call('Page.reload');await until(verified);await until(calendarPage);
   await nav('News');await until(()=>b.run('document.title==="TH - News"'));
   const reload='[...document.querySelectorAll("button")].find(x=>x.textContent==="Refresh sources"&&!x.disabled)';
   await until(()=>b.run('!!('+reload+')'));assert.equal(sourceCalls(),6);await b.run('('+reload+').click();true');await until(()=>visible('The feeds were checked less than five minutes ago. Showing headlines saved'));
   await until(()=>visible('Synthetic High Court orders river survey'));assert.equal(sourceCalls(),6);assert.equal(await visible('Synthetic government approves semiconductor plan'),true);assert.equal(await b.run('document.querySelector(".intel-lead h3")?.getBoundingClientRect().bottom < innerHeight'),true,'actual headline is above the fold');
   await b.run('document.querySelector(".ws-brand").click();true');await until(()=>b.run('document.querySelector("h1")?.textContent==="Overview"'));await nav('News');await until(()=>visible('Synthetic High Court orders river survey'));await nav('Notifications');await until(()=>visible('fixture-deadline-second'));
   await b.run('history.back();true');await until(()=>b.run('location.pathname==="/news"&&document.title==="TH - News"'));await until(()=>visible('Synthetic High Court orders river survey'));
   await b.run('history.forward();true');await until(()=>b.run('location.pathname==="/notifications"&&document.title==="TH - Notifications"'));await until(()=>visible('fixture-deadline-second'));
   // The arrow leaves the screen in one press, past the tabs chosen on it.
   await nav('Festivals');for(const tab of ['major','other']){const link='document.querySelector(\'a.ws-view[href="/festivals/'+tab+'"]\')';await until(()=>b.run('!!'+link));await b.run(link+'.click();true');await until(()=>b.run('location.pathname==="/festivals/'+tab+'"'));}
   await b.run('document.querySelector("a.ws-back").click();true');await until(()=>b.run('location.pathname==="/notifications"&&document.title==="TH - Notifications"'));
   await b.run('document.querySelector("a.ws-back").click();true');await until(()=>b.run('location.pathname==="/news"&&document.title==="TH - News"'));
   await b.run('document.querySelector(".ws-brand").click();true');await until(()=>b.run('location.pathname==="/"&&document.querySelector(".home-overview")?.dataset.overview==="ready"'));
   // The list waits a moment for the calendar and the hidden festivals, so it can follow the ready summary.
   await until(()=>b.run('(()=>{const card=document.querySelector(".home-today");return card?.innerText.includes("fixture-deadline-second")&&Number(card.querySelector(".home-priority-counts strong")?.textContent)>0})()'));
   await until(()=>b.run('!!document.querySelector(".home-news .home-lead a[rel~=noopener]")&&document.querySelectorAll(".home-news li a[target=_blank]").length===4&&[...document.querySelectorAll(".home-stories a[target=_blank]")].every(x=>x.textContent.startsWith("Synthetic "))'));
   // Three tabs opening on Today, moved through with the arrow keys, and nothing about a calendar that is not connected.
   assert.equal(await b.run('(()=>{const card=document.querySelector(".home-today");return [...card.querySelectorAll("[role=tab]")].map(x=>x.firstChild.textContent+":"+x.ariaSelected).join()+"|"+card.querySelectorAll(".home-event-mark,.calendar-notice").length})()'),'Today:true,Tomorrow:false,Next 7 days:false|0');
   const openTab=()=>b.run('(()=>{const [panel,...others]=document.querySelectorAll(".home-today [role=tabpanel]:not([hidden])"),tab=document.activeElement;return others.length===0&&tab.ariaSelected==="true"&&tab.getAttribute("aria-controls")===panel.id&&panel.getAttribute("aria-labelledby")===tab.id?tab.firstChild.textContent:null})()');
   await b.run('document.querySelector(".home-today [role=tab]").focus();true');await press('ArrowLeft',37);await until(async()=>await openTab()==='Next 7 days');assert.equal(await visible('fixture-deadline-second'),false,'a hidden tab shows nothing');await press('Home',36);await until(async()=>await openTab()==='Today');
   // A homepage row opens its own view, by id only, and that address survives a reload.
   await b.run('[...document.querySelectorAll(".home-today .home-priority-row a")].find(x=>x.textContent==="fixture-deadline-second").click();true');
   const focused=()=>b.run('location.pathname==='+JSON.stringify('/planner/task/'+second.id)+'&&document.querySelector(".pd-strip[data-focus] .pd-strip-title")?.textContent==="fixture-deadline-second"');
   await until(focused);await b.call('Page.reload');await until(verified);await until(focused);
   await b.run('document.querySelector("a.ws-back").click();true');await until(()=>b.run('location.pathname==="/"&&document.querySelector(".home-overview")?.dataset.overview==="ready"'));
   // Three failed reads are the whole automatic budget. The last good summary stays, and says so.
   const priorityReads=()=>apiReads.filter(path=>path==='/api/v1/productivity/getDailyPriorities').length,beforeOutage=priorityReads();
   await nav('Festivals');await until(()=>b.run('document.title==="TH - Festivals"'));failPriorities=3;await b.run('document.querySelector(".ws-brand").click();true');
   await until(()=>visible('data. Still trying to update…'));assert.equal(await visible('fixture-deadline-second'),true);
   await until(()=>b.run('document.querySelector(".home-overview")?.dataset.overview==="stale"'));assert.equal(await visible('data. Couldn’t update: the server declined the request.'),true);assert.equal(await visible('fixture-deadline-second'),true);assert.equal(priorityReads(),beforeOutage+3);
   await b.run('[...document.querySelectorAll(".home-today button")].find(x=>x.textContent==="Try again").click();true');await until(()=>b.run('document.querySelector(".home-overview")?.dataset.overview==="ready"'));assert.equal(priorityReads(),beforeOutage+4);
   await b.call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await until(()=>b.run('innerWidth===390'));assert.equal(await b.run('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true,'homepage overflow at 390px');assert.equal(await b.run('document.querySelector(".home-clock").getClientRects().length>0'),true,'homepage clock hidden at 390px');
   // The phone bar replaces the header's menu button, and the end of the page stays clear of it.
   assert.deepEqual(await b.run('(()=>{const shown=s=>document.querySelector(s).getClientRects().length>0;scrollTo(0,document.documentElement.scrollHeight);const clear=document.querySelector(".ws-footer").getBoundingClientRect().bottom<=document.querySelector(".ws-phone-bar").getBoundingClientRect().top+1;scrollTo(0,0);return [shown(".ws-phone-bar"),shown(".ws-menu-toggle"),clear]})()'),[true,false,true],'phone bar at 390px');
   await b.call('Emulation.clearDeviceMetricsOverride');await until(()=>b.run('innerWidth>700&&document.querySelector(".ws-phone-bar").getClientRects().length===0'));
   assert.equal(sourceCalls(),6);assert.equal(bridgeError,false);
   console.log('PCC_BROWSER_BRIEFING_OK visible-only refresh, persisted deadline removal, daily briefing and bounded source reload');
   return;
  }
  if(productivity){
   await until(verified);await until(()=>b.run('location.pathname==="/planner"&&document.title==="TH - Tasks"&&!!document.querySelector(".pcc-productivity")'));const dueReads=()=>apiReads.filter(path=>path==='/api/v1/productivity/getDailyPriorities').length;await until(()=>dueReads()>0);await quiet();assert.equal(dueReads(),1,'a page opened directly asks once for what is due');assert.equal(await b.run('document.querySelector(".home-overview")===null'),true,'direct planner must not mount Overview');
   const section="document.querySelector('section[aria-label=\"Productivity\"]')";
   const lit=JSON.stringify;
   // An icon button is found by its tooltip, a worded one by its words.
   async function button(label,title=null){
    const scope=title===null?section:'[...'+section+'.querySelectorAll(".pd-strip")].find(x=>x.querySelector(".pd-strip-title")?.textContent==='+lit(title)+')';
    const find='[...('+scope+'?.querySelectorAll("button")??[])].find(x=>(x.title||x.textContent)==='+lit(label)+'&&!x.matches(":disabled"))';
    await until(()=>b.run('!!('+find+')'));assert.equal(await b.run('(()=>{const x='+find+';if(!x)return false;x.click();return true})()'),true);
   }
   async function nav(){
    const find='[...document.querySelectorAll(".ws-navigation nav a")].find(x=>x.textContent==="Planner"&&!x.disabled)';
    await until(()=>b.run('!!document.querySelector(".ws-menu-toggle")'));await b.run('document.querySelector(".ws-menu-toggle").click();true');await until(()=>b.run('!!('+find+')'));await b.run('('+find+').click();true');await until(()=>b.run('location.pathname==="/planner"&&!document.querySelector(".ws-navigation")?.open'));
   }
   async function title(value){
    const find=section+'?.querySelector("fieldset:not(:disabled) input:not(:disabled)")';
    await until(()=>b.run('!!('+find+')'));
    await b.run('(()=>{const x='+find+';Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(x,'+lit(value)+');x.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
   }
   const visible=(name,status)=>b.run('(()=>{const item=[...('+section+'?.querySelectorAll(".pd-strip")??[])].find(x=>x.querySelector(".pd-strip-title")?.textContent==='+lit(name)+');return !!item'+(status?'&&item.dataset.status==='+lit(status):'')+'})()');
   const task='Synthetic browser task',edited='Synthetic browser task edited',listed='Synthetic browser checklist',stored='Synthetic stored goal';
   await nav();await button('Add task');await title(task);await button('Capture task');await until(()=>visible(task,'open'));
   // Local presentation controls must not issue domain or session requests.
   const beforeFilter=apiReads.length,search=section+'?.querySelector(".pd-filters input[type=search]")';
   async function filter(value){await b.run('(()=>{const x='+search+';Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(x,'+lit(value)+');x.dispatchEvent(new Event("input",{bubbles:true}));return true})()');}
   await filter('synthetic-no-match');await until(()=>b.run('('+section+')?.textContent.includes("No tasks match these filters")'));await filter('');await until(()=>visible(task,'open'));
   assert.equal(apiReads.length,beforeFilter,'local search initiated unexpected GET');
   await b.call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
   await until(()=>b.run('window.innerWidth===390'));
   assert.equal(await b.run('(()=>{const x='+section+';return x.scrollWidth<=x.clientWidth+1})()'),true,'planner overflow at 390px');
   await b.call('Emulation.clearDeviceMetricsOverride');
   console.log('PCC_PRODUCTIVITY_LOCAL_FILTER_GETS=0 mobile_width=390');
   const beforeSave=apiReads.length;await button('Edit',task);await title(edited);await button('Save changes');await until(()=>visible(edited,'open'));
   assert.deepEqual(apiReads.slice(beforeSave),Array(2).fill('/api/v1/session/getSessionScope'),'a planner save reads only the scope, before and after');
   await button('Complete',edited);await until(async()=>!(await visible(edited)));
   // The planner opens on open items, so a finished one is found under Complete.
   const finished=async()=>{await until(()=>b.run('('+section+')?.textContent.includes("0 open · 1 complete")'));await b.run('(()=>{const x=document.querySelector(".pd-filters select");x.value="complete";x.dispatchEvent(new Event("change",{bubbles:true}));return true})()');await until(()=>b.run('location.pathname==="/planner/tasks/complete"'));await until(()=>visible(edited,'complete'));};
   await finished();
   // A new task and its steps are one save, and Enter goes on to the next step.
   const typeIn=async(find,value)=>{await until(()=>b.run('!!('+find+')&&!('+find+').matches(":disabled")'));await b.run('(()=>{const x='+find+';Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(x,'+lit(value)+');x.dispatchEvent(new Event("input",{bubbles:true}));return true})()');};
   const typedStep=index=>'document.querySelectorAll(".pd-steps input")['+index+']',says=words=>until(()=>b.run('('+section+')?.textContent.includes('+lit(words)+')'));
   await nav();await button('Add task');await title(listed);const beforeSteps=writes.length;await button('Add checklist');await typeIn(typedStep(0),'First step');
   await b.run(typedStep(0)+'.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));true');await until(()=>b.run('!!'+typedStep(1)+'&&document.activeElement==='+typedStep(1)));await typeIn(typedStep(1),'Second step');
   await button('Capture task');await until(()=>visible(listed,'open'));await says('0 of 2 steps done');assert.deepEqual(writes.slice(beforeSteps),['POST /api/v1/tasks']);await button('Close');
   const checklist="section[aria-label='Checklist']",stepName=section+"?.querySelector("+lit(checklist+" form input")+")",step=section+"?.querySelector("+lit(checklist+" ul li")+")";
   await button('Rename step',listed);await typeIn(stepName,'Renamed step');await button('Save step name',listed);
   await until(()=>b.run('('+step+')?.textContent.includes("Renamed step")'));
   await until(()=>b.run('!!(('+step+')?.querySelector("input:not(:disabled)"))'));await b.run('('+step+').querySelector("input").click();true');
   await says('1 of 2 steps done');
   await b.call('Page.reload');await until(verified);await nav();await until(()=>visible(listed,'open'));
   await until(()=>b.run('('+step+')?.textContent.includes("Renamed step")&&('+step+').querySelector("input")?.checked===true'));
   // Confirmation override is isolated to synthetic browser test only.
   await b.run('window.confirm=()=>true;true');await button('Remove step',listed);await says('0 of 1 step done');await button('Remove step',listed);
   // Without steps the task is plain again, and its one button begins a checklist.
   await until(()=>b.run('!('+section+')?.querySelector('+lit(checklist)+')'));await button('Add checklist',listed);await typeIn(stepName,'Later step');await button('Add step',listed);await says('0 of 1 step done');
   await button('Delete',listed);
   await until(async()=>!(await visible(listed))&&f.db.prepare("SELECT COUNT(*) n FROM tx_source WHERE kind='task' AND json_extract(payload,'$.deleted')=1").get().n===1);
   await b.call('Page.reload');await until(verified);await nav();await finished();
   const migration=await b.run('(()=>{const x='+section+';const d=[...x.querySelectorAll("details")].find(y=>y.querySelector("summary")?.textContent.includes("Import and export"));d.open=true;return d.textContent.includes("Import and rollback are not yet enabled for this workspace.")&&!Array.from(d.querySelectorAll("button")).some(y=>/^Import [0-9]/.test(y.textContent)&&!y.disabled)})()');
   assert.equal(migration,true);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n,10);
   assert.equal(f.db.prepare("SELECT COUNT(*) n FROM tx_source WHERE kind='task' AND json_extract(payload,'$.title')=? AND json_extract(payload,'$.status')='complete' AND revision=3").get(edited).n,1);
   // A separately bootstrapped signed tab must retain the route without Overview fetch.
   const beforeTabOverview=apiReads.filter(path=>path==='/api/v1/productivity/getDailyPriorities').length;
   const target=await b.call('Target.createTarget',{url:local+'/planner/tasks'});let tab;
   try{tab=await cdp(port,target.targetId);await until(()=>tab.run('location.pathname==="/planner/tasks"&&document.title==="TH - Tasks"&&document.querySelector(".pcc-productivity")?.innerText.includes('+lit(edited)+')'));assert.equal(apiReads.filter(path=>path==='/api/v1/productivity/getDailyPriorities').length,beforeTabOverview);}
   finally{tab?.close();await b.call('Target.closeTarget',{targetId:target.targetId}).catch(()=>{});}
   // What is stored as a goal is a task here. Each change still names the kind it is stored with, and the old addresses open.
   const owner={Cookie:session},ownerCsrf=(await (await f.req('/api/v1/me','GET',owner)).json()).data.csrf,made=await f.req('/api/v1/goals','POST',{...owner,Origin:f.config.origin,'X-CSRF-Token':ownerCsrf,'Content-Type':'application/json','Idempotency-Key':'synthetic-goal'},f.env,JSON.stringify({title:stored,due:null,priority:'normal',category:null}));
   assert.equal(made.status,201);const goalId=(await made.json()).data.id,beforeGoal=writes.length;
   await b.call('Page.navigate',{url:local+'/planner/goals/open'});await until(verified);await until(()=>b.run('location.pathname==="/planner/tasks/open"'));await until(()=>visible(stored,'open'));
   await button('Edit',stored);await until(()=>b.run('('+section+')?.querySelector("legend")?.textContent==="Edit task"'));assert.equal(await b.run('[...'+section+'.querySelectorAll(".pd-capture label")].some(x=>x.textContent.startsWith("Repeat"))'),false,'a stored goal cannot repeat');await button('Cancel edit');
   await b.call('Page.navigate',{url:local+'/planner/goal/'+goalId});await until(verified);await until(()=>visible(stored,'open'));assert.equal(await b.run('/\\bgoals?\\b/i.test('+section+'.querySelector(".pd-strip [data-focus],.pd-strip[data-focus]").innerText.replace('+lit(stored)+',""))'),false,'called a goal');
   await button('Complete',stored);await until(()=>visible(stored,'complete'));await b.run('window.confirm=()=>true;true');await button('Delete',stored);await until(async()=>!(await visible(stored)));
   assert.deepEqual(writes.slice(beforeGoal),['PATCH /api/v1/goals/'+goalId,'DELETE /api/v1/goals/'+goalId]);
   // Presses a button, and what stands in its place as soon as the page has changed. The second press must do nothing.
   const pressTwice=async(find,changed)=>{await until(()=>b.run('!!'+find));return b.run('(async()=>{const first='+find+';first.scrollIntoView({block:"center"});const {left,top,width,height}=first.getBoundingClientRect();first.click();for(let i=0;i<500&&!('+changed+');i++)await new Promise(r=>setTimeout(r,10));const next=document.elementFromPoint(left+width/2,top+height/2)?.closest("button");next?.click();await new Promise(r=>setTimeout(r,300));return next?.getAttribute("aria-label")??null})()');};
   const strips='[...document.querySelectorAll(".pd-strip-title")].map(x=>x.textContent)';
   await nav();await button('Add task');for(const name of ['Synthetic press one','Synthetic press two']){await title(name);await button('Capture task');await until(()=>visible(name,'open'));}await button('Close');
   const [pressed,other]=await b.run(strips),beforePress=writes.length;
   assert.equal(await pressTwice('document.querySelector(".pd-strip button[title=Complete]:not(:disabled)")','!'+strips+'.includes('+lit(pressed)+')'),'Complete: '+other,'the next task is not under the pointer');
   assert.deepEqual([writes.length-beforePress,await visible(other,'open')],[1,true],'the second press completed another task');
   // One payment only, although the same button stands there again.
   const signed={Cookie:session},{csrf}=(await (await f.req('/api/v1/me','GET',signed)).json()).data,billsPath='/api/v1/library/bills',inDays=n=>new Date(Date.now()+19800000+n*86400000).toISOString().slice(0,10),due=inDays(2),bill={id:'synthetic-bill',name:'Synthetic bill',category:'Home',method:'bank',amount:45000,unit:'week',every:1,lastDay:false,start:due,due,decideDays:null,decidedFor:null,state:'active',note:'',paid:[]};
   assert.equal((await f.req(billsPath,'POST',{...signed,Origin:f.config.origin,'X-CSRF-Token':csrf,'Content-Type':'application/json','Idempotency-Key':'synthetic-bill'},f.env,JSON.stringify({content:{bills:[bill],checkup:{on:false,due:inDays(90)}}}))).status,201);
   const billDate='document.querySelector(".bill-row small")?.textContent';
   await b.run('document.querySelector(".ws-navigation a[href=\'/bills\']").click();true');await until(()=>b.run('!!document.querySelector("#paid-synthetic-bill:not(:disabled)")'));
   assert.equal(await pressTwice('document.querySelector("#paid-synthetic-bill")',billDate+'!=='+lit(await b.run(billDate))),'Paid: Synthetic bill');
   const kept=(await (await f.req(billsPath,'GET',signed)).json()).data;assert.deepEqual([kept.revision,kept.content.bills[0].paid.length,kept.content.bills[0].due],[2,1,inDays(9)],'a double press recorded two payments');
   await until(()=>b.run('!!document.querySelector("#paid-synthetic-bill:not(:disabled)")'));
   // A focused planner view that is no longer shown reads nothing after a homepage change, and catches up once it is opened again.
   const listReads=()=>apiReads.filter(path=>/\/(getTasks|getGoals|tasks|goals)$/.test(path)).length,later='Synthetic later task';
   const home=async()=>{await b.run('document.querySelector(".ws-brand").click();true');await until(()=>b.run('location.pathname==="/"&&document.querySelector(".home-overview")?.dataset.overview==="ready"'));await quiet();};
   const today=async()=>{await b.run('document.querySelector(".home-today .home-card-heading a").click();true');await until(()=>b.run('location.pathname==="/planner/today"'));await quiet();};
   await home();await today();await home();const hidden=listReads();assert.ok(hidden>0);
   await b.run('(()=>{const x=document.querySelector(".home-quick input[aria-label=\'New task\']");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(x,'+lit(later)+');x.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
   await b.run('(()=>{const x=[...document.querySelectorAll(".home-quick-due button")].find(x=>x.textContent==="Today");if(x.ariaPressed!=="true")x.click();return true})()');await until(()=>b.run('!!document.querySelector(".home-quick-add:not(:disabled)")'));await b.run('document.querySelector(".home-quick-add").click();true');
   await until(()=>b.run('document.querySelector(".home-today")?.textContent.includes('+lit(later)+')'));await quiet();assert.equal(listReads(),hidden,'a hidden planner read its lists again');
   await today();assert.deepEqual([await visible(later,'open'),listReads()>hidden],[true,true]);
   assert.equal(bridgeError,false);console.log('PCC_BROWSER_PRODUCTIVITY_OK task CRUD, checklist with a new task and on a saved one, stored goal shown as a task, reload, migration gated');
   return;
  }
  await until(verified);await until(()=>b.run('document.querySelector(".home-overview")?.dataset.overview!=="loading"'));await billsLineRead();console.log('PCC_BROWSER_BOOTSTRAP_API_READS='+apiReads.length);assert.ok(apiReads.length<=13,'bounded bootstrap request count: session, preferences, bill counts, festivals and hidden festivals, weather, calendar and their shared session checks');const initialRequestCount=apiReads.length;await sleep(1000);assert.equal(apiReads.length,initialRequestCount,'idle Overview requests');assert.ok(apiReads.every(route=>['/api/v1/auth/session','/api/v1/session/getSessionScope','/api/v1/preferences/getPreferences','/api/v1/productivity/getDailyPriorities','/api/v1/library/bills/summary','/api/v1/intelligence/getNews','/api/v1/library/festivals','/api/v1/weather','/api/v1/google-calendar'].includes(route)),'hidden domain fetch');assert.deepEqual(await view(),{theme:'midnight',density:'comfortable',display:'block',cards:9,heading:'Overview',nav:['Overview','Bills','Calendar','Entertainment','Expenses','Festivals','GitHub','Learning corner','News','Notes','Outings','Prompt Library','Wellness'],signout:true,separateApply:false});assert.ok(seen.includes(200));assert.equal(await b.run('(()=>{const d=document.querySelector(".ws-navigation"),m=document.querySelector(".ws-main");return !d.open&&getComputedStyle(d).display==="none"&&m.getBoundingClientRect().left===0&&Math.abs(m.getBoundingClientRect().width-document.documentElement.clientWidth)<=1})()'),true);await b.run('document.querySelector(".ws-menu-toggle").click();true');await until(()=>b.run('document.querySelector(".ws-navigation")?.open'));assert.equal(await b.run('Math.abs(document.querySelector(".ws-navigation").getBoundingClientRect().right-document.documentElement.clientWidth)<=1'),true);await b.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await b.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await until(()=>b.run('!document.querySelector(".ws-navigation")?.open'));
  await until(()=>branded('dark'));const deniedReads=apiReads.length;await b.run('location.hash="#/planner";true');await until(()=>b.run('location.pathname==="/"&&location.hash===""&&document.title==="TH - Home Page"&&!document.querySelector(".pcc-productivity")'));assert.equal(apiReads.length,deniedReads,'denied route must not initiate a domain or duplicate Overview GET');
  assert.equal(await b.run('(()=>{const link=[...document.querySelectorAll(".ws-navigation nav a")].find(x=>x.textContent==="Entertainment");return link?.href==="https://taiyous-shared-core.pages.dev/"&&!link.hasAttribute("target")&&link.relList.contains("noreferrer")&&link.referrerPolicy==="no-referrer"})()'),true);
  assert.equal(await b.run('document.querySelector(".home-greeting h2")?.textContent.endsWith(", Sample Owner.")'),true);
  // The first opening asks once whether a second computer can be set up. Its table is absent here, so nothing is shown.
  await b.run('document.querySelector(\'[aria-label="Appearance and settings"]\').click();true');await until(()=>apiReads.includes('/api/v1/access'));for(let last=-1;last!==apiReads.length;){last=apiReads.length;await sleep(500);}assert.equal(await b.run('document.querySelector(".ws-access")===null'),true);
  const beforePreview=apiReads.length,priorRevision=f.db.prepare('SELECT revision FROM app_preferences').get().revision;
  // The close event arrives after close(). Settings is opened again before it, as on a busy page, and keeps its preview and focus.
  await b.run('(async()=>{const q=s=>document.querySelector(s),late=new Promise(ok=>q(".ws-settings").addEventListener("close",()=>setTimeout(ok),{once:true}));q(\'[aria-label="Close settings"]\').click();q(\'[aria-label="Appearance and settings"]\').click();q(\'[aria-label="Choose sepia"]\').focus();await late;return true})()');
  await until(()=>b.run('document.querySelector(".pcc-workspace")?.dataset.theme==="sepia"'));
  assert.deepEqual(await b.run('[document.querySelector(".ws-settings").open,document.querySelector(\'[aria-label="Appearance and settings"]\').ariaExpanded,document.activeElement?.getAttribute("aria-label")]'),[true,'true','Choose sepia']);
  await b.run('document.querySelector(\'[aria-label="Close settings"]\').click();true');await until(()=>b.run('document.querySelector(".pcc-workspace")?.dataset.theme==="midnight"'));assert.equal(apiReads.length,beforePreview,'preview and dismiss must not fetch');assert.equal(f.db.prepare('SELECT revision FROM app_preferences').get().revision,priorRevision);
  await b.run('document.querySelector(\'[aria-label="Appearance and settings"]\').click();true');await until(()=>b.run('document.querySelector(".ws-settings")?.open'));
  for(const [label,value] of [['Calm','calm'],['Still','living'],['Living sky','living']]){await b.run('[...document.querySelectorAll(".ws-settings button")].find(x=>x.textContent==='+JSON.stringify(label)+').click();true');await until(()=>b.run('document.querySelector(".home-greeting")?.dataset.sky==='+JSON.stringify(value)+'&&document.querySelector(".sky-scene")?.dataset.still==='+(value==='calm'?'undefined':JSON.stringify(String(label==='Still')))));}assert.equal(apiReads.length,beforePreview,'banner choice is local');
  // Snow is a December and January decoration (IST) that a device can switch off. Out of season it has no choice and draws nothing.
  const snowing=()=>b.run('document.querySelectorAll(".pcc-snow canvas").length>0');
  if([11,0].includes(new Date(Date.now()+19800000).getUTCMonth())){
   await until(snowing);
   for(const [label,on] of [['Snow off',false],['Snow on',true]]){await b.run('[...document.querySelectorAll(".ws-settings button")].find(x=>x.textContent==='+JSON.stringify(label)+').click();true');await until(async()=>await snowing()===on);}
   assert.equal(apiReads.length,beforePreview,'snow choice is local');
  }else assert.equal(await snowing(),false);
  await b.run('document.querySelector(\'[aria-label="Choose light"]\').click();true');await until(()=>f.db.prepare('SELECT theme FROM app_preferences').get().theme==='light');await until(()=>b.run('document.querySelector(".pcc-workspace")?.dataset.preferences==="verified"&&document.querySelector(".pcc-workspace")?.dataset.theme==="light"'));assert.equal(f.db.prepare('SELECT revision FROM app_preferences').get().revision,priorRevision+1);
  await b.call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});await until(()=>b.run('innerWidth===390'));assert.equal(await b.run('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),true);await b.call('Emulation.clearDeviceMetricsOverride');
  // Actual persisted data changed in the isolated test database, not in a mocked API.
  f.db.prepare("UPDATE app_preferences SET theme='light',density='compact',revision=3").run();mode='missing';await click();await until(()=>b.run('document.querySelector(".pcc-workspace")?.dataset.preferences==="verified"&&document.querySelector(".pcc-workspace")?.dataset.theme==="light"'));assert.equal((await view()).density,'compact');await until(()=>branded('light'));
  f.db.prepare("ALTER TABLE app_preferences RENAME TO app_preferences_outage").run();mode='normal';await click();
  await until(()=>b.run('document.querySelector(".pcc-workspace")?.dataset.preferences==="unavailable"&&document.querySelector(".ws-notice")?.textContent.includes("Preferences unavailable")'));
  assert.ok(seen.includes(503));assert.equal(await b.run('document.querySelector(\'[aria-label="Choose sepia"]\').matches(":disabled")'),false,'theme stays selectable without saved preferences');assert.deepEqual(await view(),{theme:'light',density:'compact',display:'block',cards:9,heading:'Overview',nav:['Overview','Bills','Calendar','Entertainment','Expenses','Festivals','GitHub','Learning corner','News','Notes','Outings','Prompt Library','Wellness'],signout:true,separateApply:false});
  f.db.prepare("ALTER TABLE app_preferences_outage RENAME TO app_preferences").run();f.db.prepare("UPDATE app_preferences SET theme='light',density='compact',revision=4").run();await click();await until(verified);assert.equal((await view()).theme,'light');
  // An owner with nothing saved gets the defaults, not an outage.
  f.db.prepare("DELETE FROM app_preferences").run();await click();await until(()=>b.run('document.querySelector(".pcc-workspace")?.dataset.preferences==="verified"&&document.querySelector(".pcc-workspace")?.dataset.theme==="midnight"'));assert.equal((await view()).density,'comfortable');
  f.db.prepare("UPDATE auth_owner_authority SET active=0").run();await click();await until(()=>b.run('!document.querySelector(".pcc-workspace")&&!!document.querySelector("main[aria-label=\'Workspace access\']")'));
  assert.equal(bridgeError,false);console.log('PCC_BROWSER_DASHBOARD_OK persistent preference read, weak/missing ETag, styled outage, refresh recovery and revocation');
 }finally{
  if(b&&running)await b.call('Browser.close').catch(()=>{});b?.close();
  if(child&&running){child.kill('SIGTERM');for(let i=0;i<30&&running;i++)await sleep(100);if(running){child.kill('SIGKILL');for(let i=0;i<30&&running;i++)await sleep(100);}}
  if(server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  // Chromium helper processes can outlive the main process and write late into the profile. Unlike rmSync, the async rm retries the whole tree on ENOTEMPTY.
  await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});
 }
}
