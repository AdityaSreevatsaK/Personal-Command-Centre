// Credential-free real browser regression. The existing hosted fixture issues a
// signed synthetic owner session; the loopback bridge serves actual built assets
// via the same Pages application, not canned API responses. No browser install.
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {spawn,spawnSync} from 'node:child_process';import {createServer} from 'node:https';import {createHash,X509Certificate} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=30000){const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await sleep(100);}throw Error('Browser dashboard deadline');}
async function cdp(port){
 const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(3000)})).json(),u=new URL(pages.find(x=>x.type==='page').webSocketDebuggerUrl);
 assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,String(port));assert.equal(u.protocol,'ws:');
 const ws=new WebSocket(u.href);await new Promise((ok,no)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',no,{once:true});});
 let id=0;const pending=new Map();
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.no(Error('CDP command failed'));else p.ok(m.result);});
 const call=(method,params={})=>new Promise((ok,no)=>{const k=++id,timer=setTimeout(()=>{pending.delete(k);no(Error('CDP timeout'));},10000);pending.set(k,{ok,no,timer});ws.send(JSON.stringify({id:k,method,params}));});
 const run=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('Browser evaluation failed');return r.result.value;};
 return {call,run,close:()=>{for(const p of pending.values()){clearTimeout(p.timer);p.no(Error('CDP closed'));}pending.clear();ws.close();}};
}
export async function browserDashboard(f,cookie){
 const chrome=process.env.PCC_REVIEWED_CHROMIUM;assert.ok(chrome&&path.isAbsolute(chrome),'installed Chromium required');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-dashboard-browser-')),key=path.join(dir,'key.pem'),cert=path.join(dir,'cert.pem'),profile=path.join(dir,'profile');
 let child,server,b,local='',mode='weak',running=false,seen=[],bridgeError=false;
 try{
  const gen=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore',timeout:30000});assert.equal(gen.status,0);
  const certificate=fs.readFileSync(cert),spki=createHash('sha256').update(new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'})).digest('base64');
  const web=path.join(root,'dist/web');f.env.ASSETS={async fetch(r){
   const p=new URL(r.url).pathname,relative=p==='/'?'index.html':p.slice(1);assert.ok(relative==='index.html'||/^assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(relative));
   return new Response(fs.readFileSync(path.join(web,relative)),{headers:{'Content-Type':relative.endsWith('.js')?'application/javascript':relative.endsWith('.css')?'text/css':'text/html; charset=utf-8'}});
  }};
  // Signed synthetic cookie via the existing in-process OIDC fixture; no live OAuth.
  const cb=await f.login(),session=cookie(cb,'__Host-pcc-session');assert.ok(session);
  server=createServer({key:fs.readFileSync(key),cert:certificate},async(req,res)=>{
   try{
    const url=new URL(req.url,local);if(url.origin!==local||req.method!=='GET'){res.writeHead(405).end();return;}
    const headers={...req.headers};delete headers.host;if(headers.origin===local)headers.origin=f.config.origin;
    const result=await f.req(url.pathname+url.search,'GET',headers);
    const out=Object.fromEntries(result.headers);
    if(url.pathname==='/api/v1/preferences'){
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
  const set=await b.call('Network.setCookie',{name:'__Host-pcc-session',value:session.slice(session.indexOf('=')+1),url:local+'/',path:'/',secure:true,httpOnly:true,sameSite:'Lax'});assert.equal(set.success,true);
  await b.call('Page.navigate',{url:local+'/'});
  const verified=()=>b.run('document.querySelector(".pcc-workspace")?.dataset.preferences==="verified"');
  const click=()=>b.run('[...document.querySelectorAll("button")].find(b=>b.textContent==="Refresh preferences"&&!b.disabled)?.click();true');
  const view=()=>b.run('(()=>{const w=document.querySelector(".pcc-workspace");return {theme:w?.dataset.theme,density:w?.dataset.density,display:w?getComputedStyle(w).display:null,cards:document.querySelectorAll(".ws-module-card").length,heading:document.querySelector("h1")?.textContent,nav:[...document.querySelectorAll("nav button")].map(b=>b.textContent),signout:[...document.querySelectorAll("button")].some(b=>b.textContent==="Sign out"),writes:[...document.querySelectorAll(".ws-controls button")].filter(b=>/theme|density/i.test(b.textContent)).every(b=>b.disabled)}})()');
  await until(verified);assert.deepEqual(await view(),{theme:'dark',density:'comfortable',display:'grid',cards:6,heading:'Overview',nav:['Overview'],signout:true,writes:true});assert.ok(seen.includes(200));
  // Actual persisted data changed in the isolated test database, not in a mocked API.
  f.db.prepare("UPDATE app_preferences SET theme='light',density='compact',revision=2").run();mode='missing';await click();await until(()=>b.run('document.querySelector(".pcc-workspace")?.dataset.preferences==="verified"&&document.querySelector(".pcc-workspace")?.dataset.theme==="light"'));assert.equal((await view()).density,'compact');
  f.db.prepare("DELETE FROM app_preferences").run();mode='normal';await click();
  await until(()=>b.run('document.querySelector(".pcc-workspace")?.dataset.preferences==="unavailable"&&document.querySelector(".ws-notice")?.textContent.includes("Preferences unavailable")'));
  assert.ok(seen.includes(503));assert.deepEqual(await view(),{theme:'dark',density:'comfortable',display:'grid',cards:6,heading:'Overview',nav:['Overview'],signout:true,writes:true});
  f.db.prepare("INSERT INTO app_preferences VALUES(?,?,?,?)").run(f.config.ownerId,'light','compact',3);await click();await until(verified);assert.equal((await view()).theme,'light');
  f.db.prepare("UPDATE auth_owner_authority SET active=0").run();await click();await until(()=>b.run('!document.querySelector(".pcc-workspace")&&!!document.querySelector("main[aria-label=\'Workspace access\']")'));
  assert.equal(bridgeError,false);console.log('PCC_BROWSER_DASHBOARD_OK persistent preference read, weak/missing ETag, styled outage, refresh recovery and revocation');
 }finally{
  if(b&&running)await b.call('Browser.close').catch(()=>{});b?.close();
  if(child&&running){child.kill('SIGTERM');for(let i=0;i<30&&running;i++)await sleep(100);if(running){child.kill('SIGKILL');for(let i=0;i<30&&running;i++)await sleep(100);}}
  if(server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
