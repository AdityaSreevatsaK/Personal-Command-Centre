// Focused local regressions for readiness and D1 readback orchestration. No actual Wrangler.
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {createServer}=require('node:http');const {execFile}=require('node:child_process');const {promisify}=require('node:util');
const exec=promisify(execFile);
const fakeCli=String.raw`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const a=process.argv.slice(2),arg=n=>a[a.indexOf(n)+1],config=arg('--config'),state=path.dirname(config),persist=arg('--persist-to'),mode=fs.readFileSync('mode','utf8'),events='events';
const record=s=>fs.appendFileSync(events,s+'\n');
const vars=Object.fromEntries(fs.readFileSync(path.join(state,'.dev.vars'),'utf8').trim().split('\n').map(line=>line.split('=')));
assert.equal(fs.statSync(config).mode&511,384);assert.equal(fs.statSync(path.join(state,'.dev.vars')).mode&511,384);assert.ok(a.includes('--local'));assert.equal(persist,path.join(state,'d1'));for(const v of Object.values(vars)){assert.ok(!a.some(x=>x.includes(v)));assert.ok(!Object.values(process.env).some(x=>x.includes(v)))}
assert.ok(vars.FIXTURE_RUN_MARKER!==vars.FIXTURE_TOKEN);assert.ok(vars.FIXTURE_RUN_MARKER!==vars.FIXTURE_CSRF);fs.writeFileSync('state-path',state);
const dataFile=path.join(state,'mock-rows.json');
const rows=rev=>[{owner_id:'fixture-owner',theme:rev===1?'dark':'light',density:rev===1?'comfortable':'compact',revision:rev,epoch:rev},{owner_id:'other-fixture',theme:'light',density:'compact',revision:1,epoch:1}];
if(a[0]==='d1'){
 if(a.includes('--file')){fs.writeFileSync(dataFile,JSON.stringify(rows(1)));record('seed');process.exit(0)}
 assert.ok(a.includes('--json'));assert.equal(arg('--command'),'SELECT owner_id, theme, density, revision, epoch FROM fixture_owner_state ORDER BY owner_id LIMIT 3');
 const r=JSON.parse(fs.readFileSync(dataFile));record('read-'+r[0].revision);if(r[0].revision===2){assert.ok(fs.existsSync(path.join(state,'stopped')));if(mode==='bad-epoch')r[0].epoch=3;if(mode==='foreign-change')r[1].revision=2}process.stdout.write(JSON.stringify([{success:true,results:r}]));process.exit(0);
}
assert.equal(a[0],'dev');assert.equal(arg('--ip'),'127.0.0.1');const port=Number(arg('--port'));assert.ok(port>0);record('dev');if(mode==='child-failure')process.exit(9);
const server=http.createServer((req,res)=>{
 const auth=!!req.headers.authorization;record(auth?'auth':'anon');
 const finish=(status,headers={},body='')=>{res.writeHead(status,headers);res.end(body)};
 if(req.url==='/__fixture_ready'){assert.ok(!auth);if(mode==='wrong-marker')return finish(204,{'X-Fixture-Run':'wrong'});if(mode==='unrelated-401')return finish(401);return finish(204,{'X-Fixture-Run':vars.FIXTURE_RUN_MARKER})}
 if(!auth)return finish(401);assert.equal(req.headers.authorization,'Bearer '+vars.FIXTURE_TOKEN);
 if(req.url==='/'||req.url==='/assets/fixture.js')return finish(200,{'Cache-Control':'private, no-store'},req.url==='/'?'<script src="/assets/fixture.js"></script>':'');
 if(req.url.endsWith('unregistered'))return finish(404);
 const r=JSON.parse(fs.readFileSync(dataFile)),row=r[0];
 if(req.url==='/api/v1/home')return finish(200,{'Content-Type':'application/json'},JSON.stringify({data:{preferences:{revision:row.revision},briefing:{data:null}}}));
 if(req.method==='GET')return finish(200,{'Content-Type':'application/json'},JSON.stringify({data:{theme:row.theme}}));
 if(req.headers.origin!=='http://127.0.0.1:'+port){record('wrong-origin');return finish(403)}if(req.headers['x-csrf-token']!==vars.FIXTURE_CSRF){record('wrong-csrf');return finish(403)}
 if(!req.headers['if-match']){record('missing-revision');return finish(428)}if(req.headers['if-match']!=='"'+row.revision+'"'){record('stale-revision');return finish(412)}
 let body='';req.on('data',c=>body+=c);req.on('end',()=>{const p=JSON.parse(body);if(row.theme!==p.theme||row.density!==p.density){row.theme=p.theme;row.density=p.density;row.revision++;row.epoch++;fs.writeFileSync(dataFile,JSON.stringify(r));record('update')}else record('no-op');finish(200,{'ETag':'"'+row.revision+'"'})});
});server.listen(port,'127.0.0.1');process.on('SIGTERM',()=>{fs.writeFileSync(path.join(state,'stopped'),'yes');server.close(()=>process.exit(0));server.closeAllConnections()});
`;
async function runFake(mode){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-smoke-regression-'));
 try{
  fs.mkdirSync(path.join(dir,'node_modules','.bin'),{recursive:true});fs.writeFileSync(path.join(dir,'node_modules','.bin','wrangler'),fakeCli,{mode:0o700});fs.writeFileSync(path.join(dir,'mode'),mode);
  fs.copyFileSync('wrangler.fixture.jsonc',path.join(dir,'wrangler.fixture.jsonc'));
  const script=path.resolve('scripts/synthetic-runtime.mjs');let ok=true;try{await exec(process.execPath,[script],{cwd:dir,timeout:20000,maxBuffer:65536})}catch(e){assert.ok(!e.killed,'fake CLI regression timed out');ok=false}
  const events=fs.readFileSync(path.join(dir,'events'),'utf8').trim().split('\n');const state=fs.readFileSync(path.join(dir,'state-path'),'utf8');assert.ok(!fs.existsSync(state),'temporary secrets/state not cleaned');return {ok,events};
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
test('S02-IR-01 occupied loopback port rejects before any HTTP request',async()=>{const {freeLoopbackPort}=await import('../scripts/fixture-smoke-support.mjs');let requests=0;const s=createServer((q,r)=>{requests++;r.end()});await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));try{await assert.rejects(freeLoopbackPort(s.address().port),{code:'EADDRINUSE'});assert.equal(requests,0)}finally{await new Promise(resolve=>s.close(resolve))}});
for(const mode of ['wrong-marker','unrelated-401','child-failure'])test('S02-IR-01 '+mode+' sends zero authenticated requests',async()=>{const r=await runFake(mode);assert.equal(r.ok,false);assert.ok(r.events.includes('dev'));assert.ok(!r.events.includes('auth'));assert.deepEqual(r.events.filter(x=>x.startsWith('read-')),['read-1'])});
test('S08-IR-02 valid marker permits smoke with initial/final persisted readback',async()=>{const r=await runFake('valid');assert.equal(r.ok,true);assert.ok(r.events.includes('auth'));assert.deepEqual(r.events.filter(x=>x.startsWith('read-')),['read-1','read-2']);assert.equal(r.events.at(-1),'read-2');assert.deepEqual(r.events.filter(x=>['missing-revision','wrong-origin','wrong-csrf','update','stale-revision','no-op'].includes(x)),['missing-revision','wrong-origin','wrong-csrf','update','stale-revision','no-op'])});
for(const mode of ['bad-epoch','foreign-change'])test('S08-IR-02 rejects '+mode+' on final readback',async()=>{const r=await runFake(mode);assert.equal(r.ok,false);assert.deepEqual(r.events.filter(x=>x.startsWith('read-')),['read-1','read-2'])});
test('S02-IR-01 readiness response exists only on exact fixture entry',async()=>{const marker='a'.repeat(64);const fixture=require('../.build/packages/testing/fixture-worker.js').default;const locked=require('../.build/apps/api/src/worker.js').default;const env={FIXTURE_RUN_MARKER:marker};const q=new Request('http://127.0.0.1:12345/__fixture_ready');const ok=await fixture.fetch(q,env);assert.equal(ok.status,204);assert.equal(ok.headers.get('X-Fixture-Run'),marker);for(const url of ['http://invalid.example/__fixture_ready','http://127.0.0.1:12345/__fixture_ready?x=1'])assert.equal((await fixture.fetch(new Request(url),env)).status,401);assert.equal((await fixture.fetch(q,{})).status,401);assert.equal((await locked.fetch(q,env)).status,401)});
test('S02-IR-01 independent unrelated listener fails run-bound readiness',async()=>{const {waitForFixture,stopFixture}=await import('../scripts/fixture-smoke-support.mjs');let authenticated=0,requests=0;const s=createServer((q,r)=>{requests++;if(q.headers.authorization)authenticated++;r.writeHead(401);r.end()});await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));const child=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});try{await assert.rejects(waitForFixture(child,'http://127.0.0.1:'+s.address().port,'a'.repeat(64)),/unexpected readiness responder/);assert.equal(requests,1);assert.equal(authenticated,0)}finally{await stopFixture(child);s.closeAllConnections();await new Promise(resolve=>s.close(resolve))}});
