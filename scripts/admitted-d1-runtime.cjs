// Explicit local Workerd/D1 acceptance harness, never a deployed Worker or remote D1.
// Run after reviewed locked install and check:local: node --test scripts/admitted-d1-runtime.cjs
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const lock=fs.readFileSync(path.join(root,'package-lock.json'));
a.equal(fs.readFileSync(path.join(root,'reviewed-lock.sha256'),'utf8').trim(),`${createHash('sha256').update(lock).digest('hex')}  package-lock.json`,'reviewed lock required');
const fromWrangler=createRequire(path.join(root,'node_modules/wrangler/package.json'));
const {Miniflare,convertV4MiniflareOptions}=fromWrangler('miniflare');
a.equal(typeof convertV4MiniflareOptions,'function','pinned Miniflare v5 adapter required');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {executeD1Productivity}=require('../.build/apps/api/src/core/productivity-d1');
const {readAdmission,resolveAdmission}=require('../.build/apps/api/src/core/productivity-admission');
const owner='fixture-owner',recipient='fixture-recipient',id='fixture-item',origin='https://fixture.invalid',csrf='synthetic-csrf-012345678901234567890123456789';
const policy={maxAttempts:3,maxContinuations:3,leaseMs:1000,maxBackoffMs:60000},unavailable={ok:false,code:'UNAVAILABLE'};
async function fixture(t){
 // Local-only runtime, no external CF metadata, credential forwarding, remote binding or persistence.
 const options=convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',host:'127.0.0.1',port:0,cf:false,d1Databases:{DB:'synthetic-admission-db'}});
 // V5 persistence is opt-in; disable cross-process discovery explicitly.
 a.equal(options.resourcePersistencePath,undefined,'ephemeral D1 required');
 const mf=new Miniflare({...options,enableDevRegistry:false});
 t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
 for(const n of ['storage','d1','admission']){
  const sql=fs.readFileSync(path.join(root,'packages/testing/fixtures/productivity-'+n+'.sql'),'utf8').replace(/^\s*--[^\n]*$/gm,'');
  const results=await db.batch(sql.split(';').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));a.ok(results.every(r=>r.success));
 }
 const now=Date.now(),authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:now-1000,expiresAtMs:now+120000,revoked:false};
 const binding={principal:deriveOwnerPrincipal(session,authority,null,now),recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now};a.ok(binding.principal);
 await db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').bind(owner,recipient,JSON.stringify(session),JSON.stringify(authority),7,3,2,0,1,1).run();
 for(const target of [id,'fixture-other'])await db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').bind(JSON.stringify([owner,'task',target]),owner,recipient,3,1).run();
 // Transparent instrumentation only; all SQL, results, transaction and meta.changes come from Workerd/D1.
 const port=(hooks={})=>({prepare(sql){return {bind(...args){a.ok(args.length<=100);return {sql,statement:db.prepare(sql).bind(...args)}}}},async batch(stmts){await hooks.before?.(stmts);const results=await db.batch(stmts.map(x=>x.statement));await hooks.after?.(stmts);return results;}});
 const create={title:'Synthetic item',due:new Date(now+3600000).toISOString(),priority:'normal',category:null};
 const req=(key,method='POST',body=create,rev=null)=>new Request(origin+'/api/v1/tasks'+(method==='POST'?'':'/'+id),{method,headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key,'Content-Type':'application/json',...(rev===null?{}:{'If-Match':'"'+rev+'"'})},body:JSON.stringify(body)});
 const execute=(request,p=port(),target=id)=>executeD1Productivity(p,{...binding,requestNowMs:Date.now()},request,target,Date.now,policy);
 const rows=async n=>(await db.prepare('SELECT * FROM tx_'+n+' ORDER BY rowid').all()).results;
 const snapshot=async()=>JSON.stringify(await Promise.all(['authority','retention','source','occurrence','receipt','event','outbox','batch_guard','attempt'].map(rows)));
 const key=k=>JSON.stringify([owner,recipient,'POST:task:collection',k]);
 return {db,binding,port,req,execute,rows,snapshot,key,status:()=>readAdmission(port(),binding,Date.now),resolve:k=>resolveAdmission(port(),binding,key(k),Date.now)};
}
const mutation=stmts=>stmts.some(x=>x.sql.startsWith('INSERT INTO tx_batch_guard'));
test('local D1 actual mutation and confirmed reissue, persisted receipt, primary read and parameter bounds',{timeout:60000},async t=>{
 const f=await fixture(t);a.deepEqual(await f.execute(f.req('create')),{ok:true,data:{id,kind:'task',revision:1}});
 a.deepEqual(await f.execute(f.req('arm','PATCH',{op:'arm',confirmDuplicateRisk:false},1)),{ok:true,data:{id,kind:'task',revision:2}});
 a.deepEqual(await f.execute(f.req('reissue','PATCH',{op:'arm',confirmDuplicateRisk:true},2)),{ok:true,data:{id,kind:'task',revision:3}});
 a.deepEqual((await f.rows('occurrence')).map(x=>[x.generation,x.state]),[[0,'cancelled'],[1,'pending']]);
 a.equal((await f.rows('authority'))[0].mutation_epoch,3);a.equal((await f.rows('receipt')).length,3);a.ok((await f.rows('attempt')).every(x=>x.state==='committed'&&x.execution_used===1));a.equal((await f.rows('batch_guard')).length,0);
 a.equal(await f.status(),'clear');a.deepEqual(await f.execute(f.req('create')),unavailable);
});
test('local D1 atomic rollback of late statement failure and zero-row effect',{timeout:60000},async t=>{
 for(const action of ['ABORT,\'synthetic\'','IGNORE']){
  const f=await fixture(t);await f.db.prepare(`CREATE TRIGGER synthetic_fail BEFORE INSERT ON tx_outbox BEGIN SELECT RAISE(${action}); END`).run();
  let reserved;const p=f.port({async before(stmts){if(mutation(stmts))reserved=await f.snapshot();}});
  a.deepEqual(await f.execute(f.req('rollback'),p),unavailable);a.ok(reserved);a.equal(await f.snapshot(),reserved);a.equal((await f.rows('attempt'))[0].execution_used,0);a.equal(await f.status(),'blocked');a.deepEqual(await f.resolve('rollback'),{status:'unresolved'});
 }
});
test('local D1 concurrent reservation and lost batch response, no repeat execution',{timeout:60000},async t=>{
 const f=await fixture(t);let entered,release;const ready=new Promise(r=>entered=r),go=new Promise(r=>release=r);
 const p=f.port({async before(stmts){if(mutation(stmts)){entered();await go;}},after(stmts){if(mutation(stmts))throw Error('synthetic lost response');}});
 const first=f.execute(f.req('first'),p);try{await Promise.race([ready,first.then(()=>{throw Error('first did not reach mutation batch')})]);a.equal(await f.status(),'blocked');a.deepEqual(await f.execute(f.req('second'),f.port(),'fixture-other'),unavailable);}finally{release();}
 a.deepEqual(await first,unavailable);a.equal((await f.rows('receipt')).length,1);a.equal((await f.rows('attempt'))[0].execution_used,1);a.equal(await f.status(),'blocked');
 a.deepEqual(await f.resolve('first'),{status:'committed',receipt:{id,kind:'task',revision:1}});a.equal(await f.status(),'clear');a.equal((await f.rows('receipt')).length,1);
});
test('local D1 stale authority and expired DB clock prevent any mutation effects',{timeout:60000},async t=>{
 const f=await fixture(t);const p=f.port({async before(stmts){if(mutation(stmts))await f.db.prepare('UPDATE tx_authority SET config_revision=3 WHERE owner=?').bind(owner).run();}});
 a.deepEqual(await f.execute(f.req('stale'),p),unavailable);a.equal((await f.rows('receipt')).length,0);a.equal((await f.rows('attempt'))[0].execution_used,0);a.equal((await f.rows('authority'))[0].mutation_epoch,0);
 // Separate short-lived binding; DB time advances while mutation is queued.
 const g=await fixture(t),now=Date.now(),expiry=now+2500;
 const row=(await g.rows('authority'))[0],session={...JSON.parse(row.session),expiresAtMs:expiry};
 await g.db.prepare('UPDATE tx_authority SET session=? WHERE owner=?').bind(JSON.stringify(session),owner).run();
 const b={...g.binding,principal:deriveOwnerPrincipal(session,JSON.parse(row.authority),null,now),requestNowMs:now};a.ok(b.principal);
 let reached=false;const q=g.port({async before(stmts){if(mutation(stmts)){reached=true;await new Promise(r=>setTimeout(r,Math.max(0,expiry-Date.now()+100)));}}});
 a.deepEqual(await executeD1Productivity(q,b,g.req('expired'),id,Date.now,policy),unavailable);a.ok(reached,'must reach actual DB clock guard');a.equal((await g.rows('receipt')).length,0);a.equal((await g.rows('attempt'))[0].execution_used,0);
});

// Focused additions for admitted marker consistency, reserve loss and signed terminal fence.
const {captureAndAdmit}=require('../.build/apps/api/src/core/productivity-admission');
const {decodeProductivityMutation}=require('../.build/apps/api/src/core/productivity-command');
const {finalityMessage,createFinalityVerifier}=require('../.build/apps/api/src/core/productivity-finality');
test('local D1 lost reservation response never reaches mutation batch',{timeout:60000},async t=>{
 const f=await fixture(t);let attempts=0,executions=0;
 const p=f.port({before(stmts){if(mutation(stmts))executions++;},after(stmts){if(stmts.some(x=>x.sql.startsWith('INSERT INTO tx_attempt'))){attempts++;throw Error('synthetic reserve response loss');}}});
 a.deepEqual(await f.execute(f.req('lost-reserve'),p),unavailable);a.equal(attempts,1);a.equal(executions,0);
 const rows=await f.rows('attempt');a.equal(rows.length,1);a.equal(rows[0].execution_used,0);a.equal(rows[0].state,'open');
 a.equal((await f.rows('receipt')).length,0);a.equal((await f.rows('source')).length,0);a.equal(await f.status(),'blocked');
 a.deepEqual(await f.resolve('lost-reserve'),{status:'unresolved'});a.deepEqual(await f.execute(f.req('new')),unavailable);
});
test('local D1 skipped consumption or guard marker rolls back all effects',{timeout:60000},async t=>{
 for(const trigger of ["CREATE TRIGGER skip_used BEFORE UPDATE OF execution_used ON tx_attempt BEGIN SELECT RAISE(IGNORE); END","CREATE TRIGGER skip_marker BEFORE INSERT ON tx_batch_guard WHEN NEW.id=3 BEGIN SELECT RAISE(IGNORE); END"]){
  const f=await fixture(t);await f.db.prepare(trigger).run();let before;
  const p=f.port({async before(stmts){if(mutation(stmts))before=await f.snapshot();}});
  a.deepEqual(await f.execute(f.req('skip'),p),unavailable);a.ok(before);a.equal(await f.snapshot(),before);a.equal((await f.rows('attempt'))[0].execution_used,0);a.equal(await f.status(),'blocked');
 }
});
test('local D1 inconsistent unused matching receipt cannot clear owner barrier',{timeout:60000},async t=>{
 const f=await fixture(t);const p=f.port({after(stmts){if(mutation(stmts))throw Error('synthetic lost response');}});
 a.deepEqual(await f.execute(f.req('inconsistent'),p),unavailable);
 const row=(await f.rows('attempt'))[0];a.equal(row.state,'open');a.equal(row.execution_used,1);a.equal((await f.rows('receipt')).length,1);
 // Deliberately inject inconsistent restored evidence in this ephemeral fixture.
 await f.db.prepare('UPDATE tx_attempt SET execution_used=0 WHERE receipt_key=?').bind(row.receipt_key).run();
 a.deepEqual(await f.resolve('inconsistent'),{status:'unresolved'});a.equal(await f.status(),'blocked');a.deepEqual(await f.execute(f.req('new')),unavailable);
 a.equal((await f.rows('attempt')).length,1);a.equal((await f.rows('receipt')).length,1);
});
test('local D1 signed unused fence, NUL CHECKs and contradictory tombstone barrier',{timeout:60000},async t=>{
 const f=await fixture(t),keys=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
 const finish=createFinalityVerifier('fixture-independent-ledger',keys.publicKey),reserve=await captureAndAdmit(f.port(),f.binding,f.req('terminal'),decodeProductivityMutation,Date.now);
 a.ok(reserve.ok);const claim={ledgerId:'fixture-independent-ledger',evidenceId:'fixture-evidence',attempt:reserve.attempt,captureBindingDigest:reserve.captureBindingDigest,configRevision:f.binding.configRevision,sessionId:f.binding.principal.sessionId,issuedAtMs:Date.now()-100,expiresAtMs:Date.now()+30000};
 const sig=new Uint8Array(await crypto.subtle.sign('Ed25519',keys.privateKey,finalityMessage(claim)));
 a.deepEqual(await finish(f.port(),f.binding,claim,new Uint8Array(64),Date.now),{status:'unresolved'});a.equal(await f.status(),'blocked');
 a.deepEqual(await finish(f.port(),f.binding,claim,sig,Date.now),{status:'terminal_no_effect'});a.equal(await f.status(),'clear');
 const row=(await f.rows('attempt'))[0];a.equal(row.state,'no_effect');a.equal(row.execution_used,0);
 for(const field of ['capture_binding_digest','finality_id','finality_digest']){
  await a.rejects(async()=>{const result=await f.db.prepare(`UPDATE tx_attempt SET ${field}=? WHERE receipt_key=?`).bind(row[field]+'\0bad',row.receipt_key).run();if(!result.success)throw Error('D1 CHECK failure');},/CHECK|constraint/i);
  const actual=(await f.rows('attempt'))[0];a.equal(actual[field],row[field]);a.equal(await f.status(),'clear');
 }
 a.deepEqual(await f.execute(f.req('terminal')),unavailable);
 // Inject a contradictory retained receipt with this exact terminal key.
 const source=JSON.stringify([owner,'task',id]);await f.db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').bind(source,owner,'task',id,1,null,'{}').run();
 await f.db.prepare('INSERT INTO tx_receipt VALUES(?,?,?,?,?,?)').bind(row.receipt_key,owner,recipient,source,row.digest,'{}').run();
 a.equal(await f.status(),'blocked');a.deepEqual(await f.execute(f.req('new'),f.port(),'fixture-other'),unavailable);a.deepEqual(await finish(f.port(),f.binding,claim,sig,Date.now),{status:'unresolved'});
 a.equal((await f.rows('attempt')).length,1);
});
