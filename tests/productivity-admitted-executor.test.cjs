// Actual decoder, pure planner, transition policy, durable admission and atomic
// batch through a local SQLite D1-shaped port. Not a native D1 or route test.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {executeD1Productivity}=require('../.build/apps/api/src/core/productivity-d1');
const {readAdmission,resolveAdmission}=require('../.build/apps/api/src/core/productivity-admission');
const owner='fixture-owner',recipient='fixture-recipient',id='fixture-item',origin='https://fixture.invalid',csrf='synthetic-csrf-012345678901234567890123456789';
const policy={maxAttempts:3,maxContinuations:3,leaseMs:1000,maxBackoffMs:60000},unavailable={ok:false,code:'UNAVAILABLE'};
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());for(const n of ['storage','d1','admission'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/productivity-'+n+'.sql'),'utf8'));
 const now=Date.now(),authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:now-1000,expiresAtMs:now+60000,revoked:false};
 const b={principal:deriveOwnerPrincipal(session,authority,null,now),recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now};a.ok(b.principal);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,JSON.stringify(session),JSON.stringify(authority),7,3,2,0,1,1);
 for(const target of [id,'fixture-other'])db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(JSON.stringify([owner,'task',target]),owner,recipient,3,1);
 const port=(hooks={})=>({prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){await hooks.before?.(stmts);db.exec('BEGIN IMMEDIATE');let out;try{out=stmts.map(({sql,args})=>{a.ok(args.length<=100);const q=db.prepare(sql);return sql.startsWith('SELECT')?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}}});db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}await hooks.after?.(stmts);return out;}});
 const create={title:'Synthetic item',due:new Date(now+3600000).toISOString(),priority:'normal',category:null};
 const request=(key,method='POST',body=create,rev=null,token=csrf)=>new Request(origin+'/api/v1/tasks'+(method==='POST'?'':'/'+id),{method,headers:{Origin:origin,'X-CSRF-Token':token,'Idempotency-Key':key,...(rev===null?{}:{'If-Match':String(rev)===String(Number(rev))?'"'+rev+'"':rev}),...(method==='DELETE'?{}:{'Content-Type':'application/json'})},...(method==='DELETE'?{}:{body:JSON.stringify(body)})});
 const execute=(req,p=port(),target=id)=>executeD1Productivity(p,{...b,requestNowMs:Date.now()},req,target,Date.now,policy);
 const rows=(name)=>db.prepare('SELECT * FROM tx_'+name+' ORDER BY rowid').all();
 const receiptKey=(key,method='POST')=>JSON.stringify([owner,recipient,method+':task:'+(method==='POST'?'collection':id),key]);
 const status=()=>readAdmission(port(),b,Date.now),resolve=(key)=>resolveAdmission(port(),b,key,Date.now);
 return {db,b,create,request,execute,port,rows,receiptKey,status,resolve};
}
test('actual decode once, create, arm and confirmed reissue bind the exact fingerprint to one-use effects',async t=>{
 const f=fixture(t),req=f.request('create');const original=req.body.getReader.bind(req.body);let reads=0;req.body.getReader=(...args)=>{reads++;return original(...args)};
 a.deepEqual(await f.execute(req),{ok:true,data:{id,kind:'task',revision:1}});a.equal(reads,1);const command={...f.create,kind:'task'},digest=createHash('sha256').update(JSON.stringify([null,Object.keys(command).sort().map(k=>[k,command[k]])])).digest('hex');
 const row=f.rows('attempt')[0];a.equal(row.digest,digest);a.equal(row.execution_used,1);a.equal(row.state,'committed');a.equal(f.rows('receipt')[0].digest,digest);a.equal(await f.status(),'clear');
 a.deepEqual(await f.execute(f.request('arm','PATCH',{op:'arm',confirmDuplicateRisk:false},1)),{ok:true,data:{id,kind:'task',revision:2}});
 a.deepEqual(await f.execute(f.request('reissue','PATCH',{op:'arm',confirmDuplicateRisk:true},2)),{ok:true,data:{id,kind:'task',revision:3}});
 a.deepEqual(f.rows('occurrence').map(x=>[x.generation,x.state]),[[0,'cancelled'],[1,'pending']]);a.equal(f.rows('authority')[0].mutation_epoch,3);a.equal(f.rows('receipt').length,3);a.ok(f.rows('attempt').every(x=>x.execution_used===1&&x.state==='committed'));a.equal(f.rows('batch_guard').length,0);
 a.deepEqual(await f.execute(f.request('create')),unavailable);a.equal(f.rows('receipt').length,3);
});
test('concurrent second request cannot cross a reserved owner barrier while first is executing',async t=>{
 const f=fixture(t);let start,release;const reserved=new Promise(r=>start=r),proceed=new Promise(r=>release=r);
 const port=f.port({async before(stmts){if(stmts.some(x=>x.sql.startsWith('INSERT INTO tx_batch_guard'))){start();await proceed;}}});
 const first=f.execute(f.request('first'),port);await reserved;
 try{a.equal(await f.status(),'blocked');a.deepEqual(await f.execute(f.request('second'),f.port(),'fixture-other'),unavailable);a.equal(f.rows('attempt').length,1);a.equal(f.rows('receipt').length,0);}finally{release();}
 a.equal((await first).ok,true);a.equal(f.rows('receipt').length,1);
});
test('lost mutation batch response retains consumed open attempt; explicit read-only reconciliation resolves exactly once',async t=>{
 const f=fixture(t),port=f.port({after(stmts){if(stmts.some(x=>x.sql.startsWith('INSERT INTO tx_batch_guard')))throw Error('lost response');}});
 a.deepEqual(await f.execute(f.request('lost'),port),unavailable);a.equal(f.rows('receipt').length,1);a.equal(f.rows('attempt')[0].execution_used,1);a.equal(f.rows('attempt')[0].state,'open');a.equal(await f.status(),'blocked');
 a.deepEqual(await f.execute(f.request('other'),f.port(),'fixture-other'),unavailable);a.deepEqual(await f.resolve(f.receiptKey('lost')),{status:'committed',receipt:{id,kind:'task',revision:1}});a.equal(await f.status(),'clear');a.equal(f.rows('receipt').length,1);
});
test('lost reservation response never invokes planner batch, malformed authority or command fails closed',async t=>{
 const f=fixture(t);a.deepEqual(await f.execute(f.request('bad','POST',f.create,null,'wrong-csrf')),unavailable);a.equal(f.rows('attempt').length,0);
 let executions=0;const port=f.port({before(stmts){if(stmts.some(x=>x.sql.startsWith('INSERT INTO tx_batch_guard')))executions++;},after(stmts){if(stmts.some(x=>x.sql.startsWith('INSERT INTO tx_attempt')))throw Error('lost reservation');}});
 a.deepEqual(await f.execute(f.request('lost'),port),unavailable);a.equal(executions,0);a.equal(f.rows('attempt')[0].execution_used,0);a.equal(f.rows('source').length,0);a.equal(f.rows('receipt').length,0);a.equal(await f.status(),'blocked');a.deepEqual(await f.resolve(f.receiptKey('lost')),{status:'unresolved'});
});
test('planner rejection after reservation is held, never inferred as terminal no-effect',async t=>{
 const f=fixture(t);a.deepEqual(await f.execute(f.request('invalid','POST',{...f.create,title:''})),unavailable);a.equal(f.rows('attempt')[0].state,'open');a.equal(f.rows('attempt')[0].execution_used,0);a.equal(f.rows('source').length,0);a.equal(f.rows('event').length,0);a.equal(await f.status(),'blocked');a.deepEqual(await f.execute(f.request('valid')),unavailable);
});
