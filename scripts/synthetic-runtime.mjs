// Executes only a local ephemeral Worker/D1; no deploy, no provider credentials.
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {randomBytes} from 'node:crypto';import assert from 'node:assert/strict';
import {freeLoopbackPort,live,waitForFixture,stopFixture,verifyPersistedState} from './fixture-smoke-support.mjs';
const state=mkdtempSync(join(tmpdir(),'synthetic-foundation-'));
const cli='./node_modules/.bin/wrangler',config=join(state,'wrangler.fixture.jsonc'),persist=join(state,'d1');
const token=randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex'),marker=randomBytes(32).toString('hex');const auth={Authorization:`Bearer ${token}`};let child,origin,ready=false;
const env={PATH:process.env.PATH,HOME:state,TMPDIR:process.env.TMPDIR??tmpdir(),CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',CLOUDFLARE_INCLUDE_PROCESS_ENV:'false'};
const request=(path,headers={},init={})=>{assert.ok(ready&&live(child),'fixture is not ready');return fetch(origin+path,{...init,headers,redirect:'manual',signal:AbortSignal.timeout(5000)})};
const d1=['d1','execute','DB','--local','--config',config,'--persist-to',persist];
function readState(revision){
 const result=spawnSync(cli,[...d1,'--json','--command','SELECT owner_id, theme, density, revision, epoch FROM fixture_owner_state ORDER BY owner_id LIMIT 3'],{env,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:30000,maxBuffer:65536});
 assert.equal(result.status,0,'local fixture readback failed');
 verifyPersistedState(result.stdout,revision);
}
try{
 const fixtureConfig=JSON.parse(readFileSync('wrangler.fixture.jsonc','utf8'));
 fixtureConfig.main=resolve(fixtureConfig.main);fixtureConfig.assets.directory=resolve(fixtureConfig.assets.directory);
 writeFileSync(config,JSON.stringify(fixtureConfig),{mode:0o600,flag:'wx'});
 writeFileSync(join(state,'.dev.vars'),`FIXTURE_TOKEN=${token}\nFIXTURE_CSRF=${csrf}\nFIXTURE_RUN_MARKER=${marker}\n`,{mode:0o600,flag:'wx'});
 const init=spawnSync(cli,[...d1,'--file',resolve('packages/testing/fixtures/schema.sql')],{env,stdio:'ignore',timeout:120000});assert.equal(init.status,0,'local fixture seed failed');
 readState(1);
 const port=await freeLoopbackPort();origin=`http://127.0.0.1:${port}`;
 // Recheck just before spawning. A bind race remains possible; readiness proof rejects the wrong responder.
 await freeLoopbackPort(port);
 child=spawn(cli,['dev','--local','--config',config,'--ip','127.0.0.1','--port',String(port),'--persist-to',persist],{env,stdio:'ignore'});
 child.on('error',()=>{});
 await waitForFixture(child,origin,marker);ready=true;
 for(const path of ['/','/api/v1/home','/assets/fake.js','/unregistered'])assert.equal((await request(path)).status,401);
 const root=await request('/',auth);assert.equal(root.status,200);assert.equal(root.headers.get('cache-control'),'private, no-store');const html=await root.text();const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+\.(?:js|css))"/g)].map(m=>m[1]);assert.ok(assets.length>=1,'built assets absent');for(const p of assets){assert.equal((await request(p)).status,401);const a=await request(p,auth);assert.equal(a.status,200);assert.equal(a.headers.get('cache-control'),'private, no-store')}
 assert.equal((await request('/api/v1/unregistered',auth)).status,404);assert.equal((await request('/unregistered',auth)).status,404);
 const home=await request('/api/v1/home',auth);assert.equal(home.status,200);const result=await home.json();assert.equal(result.data.preferences.revision,1);assert.equal(result.data.briefing.data,null);
 const patch=(rev,body,originHeader=origin,csrfHeader=csrf)=>request('/api/v1/preferences',{...auth,'Content-Type':'application/json','Origin':originHeader,'X-CSRF-Token':csrfHeader,...(rev?{'If-Match':rev}:{})},{method:'PATCH',body:JSON.stringify(body)});
 const p={theme:'light',density:'compact'};assert.equal((await patch(null,p)).status,428);assert.equal((await patch('"1"',p,'https://invalid.example')).status,403);assert.equal((await patch('"1"',p,origin,'wrong-csrf')).status,403);
 const updated=await patch('"1"',p);assert.equal(updated.status,200);assert.equal(updated.headers.get('etag'),'"2"');assert.equal((await patch('"1"',{theme:'dark',density:'comfortable'})).status,412);const noOp=await patch('"2"',p);assert.equal(noOp.status,200);assert.equal(noOp.headers.get('etag'),'"2"');assert.equal((await (await request('/api/v1/preferences',auth)).json()).data.theme,'light');
 assert.ok(live(child),'fixture child exited before shutdown');ready=false;await stopFixture(child);child=undefined;
 readState(2);
 console.log('Local Worker/D1 synthetic smoke passed (assets, scope, revisions, CSRF, projection, persisted epoch and other owner).');
}finally{try{ready=false;await stopFixture(child)}finally{rmSync(state,{recursive:true,force:true})}}
