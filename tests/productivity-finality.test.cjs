// Synthetic signer only; independent real-world journal/issuer NOT provisioned.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {captureAndAdmit,readAdmission}=require('../.build/apps/api/src/core/productivity-admission');
const {decodeProductivityMutation}=require('../.build/apps/api/src/core/productivity-command');
const {executeD1Productivity}=require('../.build/apps/api/src/core/productivity-d1');
const {finalityMessage,createFinalityVerifier}=require('../.build/apps/api/src/core/productivity-finality');
const owner='fixture-owner',recipient='fixture-recipient',id='fixture-item',csrf='synthetic-csrf-012345678901234567890123456789',origin='https://fixture.invalid';
const unresolved={status:'unresolved'},terminal={status:'terminal_no_effect'},policy={maxAttempts:3,maxContinuations:3,leaseMs:1000,maxBackoffMs:60000};
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());for(const n of ['storage','d1','admission'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/productivity-'+n+'.sql'),'utf8'));
 const now=Date.now(),authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:now-1000,expiresAtMs:now+120000,revoked:false};
 const b={principal:deriveOwnerPrincipal(session,authority,null,now),recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now};a.ok(b.principal);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,JSON.stringify(session),JSON.stringify(authority),7,3,2,0,1,1);
 db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(JSON.stringify([owner,'task',id]),owner,recipient,3,1);
 const port=(hooks={})=>({prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){await hooks.before?.(stmts);db.exec('BEGIN IMMEDIATE');let out;try{out=stmts.map(({sql,args})=>{a.ok(args.length<=100);const q=db.prepare(sql);return sql.startsWith('SELECT')?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}}});db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}await hooks.after?.(stmts);return out;}});
 const req=key=>new Request(origin+'/api/v1/tasks',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key,'Content-Type':'application/json'},body:JSON.stringify({title:'Synthetic item',due:null,priority:'normal',category:null})});
 const keys=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
 const finalize=createFinalityVerifier('fixture-independent-ledger',keys.publicKey);
 const sign=async c=>new Uint8Array(await crypto.subtle.sign('Ed25519',keys.privateKey,finalityMessage(c)));
 const claim=(attempt,captureBindingDigest,evidenceId='fixture-evidence')=>({ledgerId:'fixture-independent-ledger',evidenceId,attempt,captureBindingDigest,configRevision:b.configRevision,sessionId:b.principal.sessionId,issuedAtMs:Date.now()-100,expiresAtMs:Date.now()+30000});
 const capture=key=>captureAndAdmit(port(),b,req(key),decodeProductivityMutation,Date.now);
 const rows=n=>db.prepare('SELECT * FROM tx_'+n+' ORDER BY rowid').all();
 return {db,b,port,req,sign,claim,capture,rows,finalize:(c,s,p=port(),binding=b)=>finalize(p,binding,c,s,Date.now),status:()=>readAdmission(port(),b,Date.now),execute:(key,p=port())=>executeD1Productivity(p,b,req(key),id,Date.now,policy)};
}
test('absence alone never releases; exact signed independent fence preserves tombstone and prevents key reuse',async t=>{
 const f=await fixture(t),r=await f.capture('first');a.ok(r.ok);const c=f.claim(r.attempt,r.captureBindingDigest),sig=await f.sign(c);a.deepEqual(await f.finalize(c,new Uint8Array(64)),unresolved);a.equal(await f.status(),'blocked');
 a.deepEqual(await f.finalize(c,sig),terminal);a.equal(f.rows('attempt')[0].state,'no_effect');a.equal(f.rows('attempt')[0].execution_used,0);a.equal(f.rows('attempt')[0].finality_id,c.evidenceId);a.equal(f.rows('receipt').length,0);a.equal(await f.status(),'clear');a.deepEqual(await f.capture('first'),{ok:false});a.deepEqual(await f.finalize(c,sig),terminal);
 a.ok((await f.capture('second')).ok);a.deepEqual(await f.finalize(c,sig),unresolved);a.equal(await f.status(),'blocked');
});
test('wrong signature, ledger, fingerprint, session, expiry and recovery cannot release',async t=>{
 const f=await fixture(t),r=await f.capture('first');a.ok(r.ok);const c=f.claim(r.attempt,r.captureBindingDigest),sig=await f.sign(c);
 for(const altered of [{...c,ledgerId:'other-ledger'},{...c,sessionId:'other-session'},{...c,attempt:{...c.attempt,input:{...c.attempt.input,digest:'b'.repeat(64)}}},{...c,issuedAtMs:Date.now()-2000,expiresAtMs:Date.now()-100}])a.deepEqual(await f.finalize(altered,await f.sign(altered)),unresolved);
 a.deepEqual(await f.finalize({...c,evidenceId:'other-evidence'},sig),unresolved);a.deepEqual(await f.finalize(c,sig,f.port(),{...f.b,recoveryEpoch:4}),unresolved);a.equal(await f.status(),'blocked');a.equal(f.rows('attempt')[0].state,'open');
});
test('stale authority and consumed execution or receipt contradict no-effect attestation',async t=>{
 const f=await fixture(t),r=await f.capture('first');a.ok(r.ok);const c=f.claim(r.attempt,r.captureBindingDigest),sig=await f.sign(c);
 const p=f.port({before(stmts){if(stmts[0].sql.startsWith('UPDATE tx_attempt'))f.db.exec('UPDATE tx_authority SET config_revision=3');}});a.deepEqual(await f.finalize(c,sig,p),unresolved);a.equal(f.rows('attempt')[0].state,'open');f.db.exec('UPDATE tx_authority SET config_revision=2; UPDATE tx_attempt SET execution_used=1');a.deepEqual(await f.finalize(c,sig),unresolved);f.db.exec('UPDATE tx_attempt SET execution_used=0');
 const source=JSON.stringify([owner,'task',id]);f.db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(source,owner,'task',id,1,null,'{}');f.db.prepare('INSERT INTO tx_receipt VALUES(?,?,?,?,?,?)').run(r.receiptKey,owner,recipient,source,r.attempt.input.digest,'{}');a.deepEqual(await f.finalize(c,sig),unresolved);a.equal(await f.status(),'blocked');
});
test('permanent fence wins race against already acknowledged execution, preventing all effects',async t=>{
 const f=await fixture(t);let entered,release;const ready=new Promise(r=>entered=r),go=new Promise(r=>release=r);
 const p=f.port({async before(stmts){if(stmts.some(x=>x.sql.startsWith('INSERT INTO tx_batch_guard'))){entered();await go;}}});
 const first=f.execute('race',p);try{await Promise.race([ready,first.then(()=>{throw Error('executor not reached')})]);const row=f.rows('attempt')[0],attempt={input:{ownerScope:owner,kind:'task',id:null,operation:row.operation,key:row.idem_key,digest:row.digest,expectedRevision:null},recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3};const c=f.claim(attempt,row.capture_binding_digest);a.deepEqual(await f.finalize(c,await f.sign(c)),terminal);}finally{release();}
 a.deepEqual(await first,{ok:false,code:'UNAVAILABLE'});a.equal(f.rows('source').length,0);a.equal(f.rows('receipt').length,0);a.equal(f.rows('event').length,0);a.equal(f.rows('attempt')[0].state,'no_effect');a.equal(await f.status(),'clear');
});
test('lost finality response recovered only by exact current signed tombstone, never another attempt',async t=>{
 const f=await fixture(t),r=await f.capture('first');a.ok(r.ok);const c=f.claim(r.attempt,r.captureBindingDigest),sig=await f.sign(c),p=f.port({after(stmts){if(stmts[0].sql.startsWith('UPDATE tx_attempt'))throw Error('lost response');}});
 a.deepEqual(await f.finalize(c,sig,p),unresolved);a.equal(f.rows('attempt')[0].state,'no_effect');a.deepEqual(await f.finalize(c,sig),terminal);a.ok((await f.capture('second')).ok);const next=f.rows('attempt')[1];a.equal(next.state,'open');a.deepEqual(await f.finalize(c,sig),unresolved);a.equal(await f.status(),'blocked');
});
