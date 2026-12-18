// Launch one actual assembled Worker through locked Wrangler, local HTTPS and ephemeral D1.
// No global TLS bypass, remote bindings, production credentials, or deploy command.
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash,X509Certificate} from 'node:crypto';
import {request as httpsRequest} from 'node:https';
import assert from 'node:assert/strict';
import {freeLoopbackPort,live,stopFixture} from './fixture-smoke-support.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),cli=join(root,'node_modules/.bin/wrangler');
const scenarios=new Set(['all','restricted','unavailable','expiry','write-journey','intelligence-v2','intelligence-v2-mismatch','health-write-journey','health-write-dual','health-write-revoke','health-write-proof-deny','health-write-retire','health-write-expire','finance-write-journey','gateway-write-journey','notes-write-journey']);
const schemas=['security-auth','application-preferences','productivity-storage','gateway-directory','assembled-health','intelligence-snapshot','inbox-read-invariant'];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function request(origin,certificate,path,{method='GET',headers={},body}={}){
 const u=new URL(path,origin);assert.equal(u.origin,origin);assert.ok(!u.username&&!u.password&&!u.hash);
 return new Promise((ok,no)=>{
  const req=httpsRequest(u,{method,headers,ca:certificate,rejectUnauthorized:true,agent:false,timeout:5000},res=>{
   const chunks=[];let size=0;
   res.on('data',chunk=>{size+=chunk.length;if(size>8*1024*1024){req.destroy(Error('response bound'));return;}chunks.push(chunk);});
   res.on('error',no);res.on('end',()=>ok({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString('utf8')}));
  });
  req.on('timeout',()=>req.destroy(Error('request timeout')));req.on('error',no);req.end(body);
 });
}
export async function startAssembledWorker({scenario='all'}={}){
 assert.ok(scenarios.has(scenario),'unknown fixture scenario');
 const lock=readFileSync(join(root,'package-lock.json'));
 assert.equal(readFileSync(join(root,'reviewed-lock.sha256'),'utf8').trim(),createHash('sha256').update(lock).digest('hex')+'  package-lock.json');
 const state=mkdtempSync(join(tmpdir(),'pcc-assembled-worker-')),config=join(state,'wrangler.json'),persist=join(state,'d1'),certificatePath=join(state,'loopback.crt'),keyPath=join(state,'loopback.key'),seed=join(state,'schema.sql');
 let child,closed=false;
 const close=async()=>{if(closed)return;closed=true;try{await stopFixture(child);}finally{rmSync(state,{recursive:true,force:true});}};
 try{
  const env={PATH:process.env.PATH,HOME:state,TMPDIR:state,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false'};
  const cert=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',keyPath,'-out',certificatePath],{env,stdio:'ignore',timeout:30000});assert.equal(cert.status,0,'ephemeral TLS generation failed');chmodSync(keyPath,0o600);
  const certificate=readFileSync(certificatePath),spkiSha256=createHash('sha256').update(new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'})).digest('base64');
  const port=await freeLoopbackPort(),origin='https://127.0.0.1:'+port,marker=randomBytes(32).toString('hex');
  const cfg=JSON.parse(readFileSync(join(root,'wrangler.assembled-fixture.jsonc'),'utf8'));cfg.main=resolve(root,cfg.main);cfg.assets.directory=resolve(root,cfg.assets.directory);
  writeFileSync(config,JSON.stringify(cfg),{mode:0o600,flag:'wx'});
  writeFileSync(join(state,'.dev.vars'),['FIXTURE_ORIGIN='+origin,'FIXTURE_RUN_MARKER='+marker,'FIXTURE_SCENARIO='+scenario].join('\n')+'\n',{mode:0o600,flag:'wx'});
  writeFileSync(seed,((scenario==='write-journey'||scenario.startsWith('health-write')||scenario==='finance-write-journey'||scenario==='gateway-write-journey'||scenario==='notes-write-journey')?[...schemas,'productivity-admission','productivity-d1',...(scenario==='gateway-write-journey'?['gateway-shortcut-preferences']:[]),...(scenario==='notes-write-journey'?['notes-storage']:[]),...(scenario==='health-write-dual'?['health-dual-selection']:[])]:scenario.startsWith('intelligence-v2')?[...schemas,'intelligence-v2-snapshot']:schemas).map(n=>readFileSync(join(root,'packages/testing/fixtures',n+'.sql'),'utf8')).join('\n'),{mode:0o600,flag:'wx'});
  const init=spawnSync(cli,['d1','execute','DB','--local','--config',config,'--persist-to',persist,'--file',seed],{cwd:root,env,stdio:'ignore',timeout:120000});assert.equal(init.status,0,'ephemeral schema seed failed');
  await freeLoopbackPort(port);
  child=spawn(cli,['dev','--local','--config',config,'--ip','127.0.0.1','--port',String(port),'--local-protocol','https','--https-key-path',keyPath,'--https-cert-path',certificatePath,'--persist-to',persist],{cwd:root,env,stdio:'ignore'});
  child.on('error',()=>{});
  const deadline=Date.now()+45000;let ready=false;
  while(Date.now()<deadline){
   assert.ok(live(child),'local Worker exited');
   let response;try{response=await request(origin,certificate,'/__fixture_ready');}catch(e){if(!['ECONNREFUSED','ECONNRESET','EPIPE'].includes(e.code))throw e;await pause(200);continue;}
   assert.equal(response.status,204,'unexpected readiness response');assert.equal(response.headers['x-fixture-run'],marker,'fixture identity mismatch');if(scenario==='write-journey'||scenario.startsWith('health-write')||scenario==='finance-write-journey'||scenario==='gateway-write-journey'||scenario==='notes-write-journey')assert.equal(response.headers['x-fixture-guard'],'clear','synthetic D1 owner guard probe');ready=true;break;
  }
  assert.ok(ready&&live(child),'fixture readiness deadline');
  return {origin,certificatePath,spkiSha256,scenario,scopeTtlMs:scenario==='expiry'?30000:null,request:(p,opts)=>{assert.ok(!closed&&live(child));return request(origin,certificate,p,opts);},close};
 }catch(e){await close();throw e;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const scenario=process.argv[2]??'all';assert.ok(process.argv.length<=3);
 const f=await startAssembledWorker({scenario});
 // Single machine-readable handshake; no secret, token, or private key emitted.
 console.log(JSON.stringify({origin:f.origin,certificatePath:f.certificatePath,spkiSha256:f.spkiSha256,scenario:f.scenario,scopeTtlMs:f.scopeTtlMs}));
 try{await new Promise(done=>{process.once('SIGTERM',done);process.once('SIGINT',done);process.stdin.once('end',done);process.stdin.resume();});}finally{await f.close();}
}
