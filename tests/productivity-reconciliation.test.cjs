// Exact synthetic schema + actual SQLite SELECT through a D1-shaped read-only shim.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {reconcileProductivityReceipt}=require('../.build/apps/api/src/core/productivity-reconciliation');
const owner='fixture-owner',recipient='fixture-recipient',id='fixture-item',digest='a'.repeat(64),sourceKey=JSON.stringify([owner,'task',id]);
const unknown={status:'unresolved'},receipt={id,kind:'task',revision:1};
const input={ownerScope:owner,kind:'task',id:null,operation:'POST:task:collection',key:'fixture-key',digest,expectedRevision:null};
const attempt={input,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3};
const key=JSON.stringify([owner,recipient,input.operation,input.key]);
function fixture(t){
 const now=Date.now(),db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/productivity-storage.sql'),'utf8'));
 const authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true};
 const session={...authority,sessionId:'fixture-session',csrf:'synthetic-csrf-012345678901234567890123456789',issuedAtMs:now-1000,expiresAtMs:now+60000,revoked:false};
 const binding={principal:deriveOwnerPrincipal(session,authority,null,now),recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now};a.ok(binding.principal);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,JSON.stringify(session),JSON.stringify(authority),7,3,2,5,1,1);
 db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(sourceKey,owner,'task',id,5,null,'{}');
 db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(sourceKey,owner,recipient,3,1);
 db.prepare('INSERT INTO tx_receipt VALUES(?,?,?,?,?,?)').run(key,owner,recipient,sourceKey,digest,JSON.stringify({recordKey:key,digest,data:receipt}));
 let reads=0;const port={prepare(sql){a.match(sql,/^SELECT /);a.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i);a.doesNotMatch(sql,/tx_source|tx_occurrence/);return {bind(...args){return {sql,args}}}},async batch(stmts){a.equal(stmts.length,1);reads++;return stmts.map(({sql,args})=>({success:true,results:db.prepare(sql).all(...args)}))}};
 const snapshot=()=>JSON.stringify(['authority','retention','source','receipt','occurrence','event','outbox'].map(x=>db.prepare('SELECT * FROM tx_'+x+' ORDER BY rowid').all()));
 const call=(captured=attempt,b=binding,clock=Date.now,p=port)=>reconcileProductivityReceipt(p,b,captured,clock);
 return {db,port,binding,authority,session,call,snapshot,reads:()=>reads};
}
test('read-only matching POST receipt resolves actual allocation after source changed',async t=>{
 const f=fixture(t),before=f.snapshot();const result=await f.call();a.deepEqual(result,{status:'committed',receipt});a.ok(Object.isFrozen(result.receipt));a.equal(f.reads(),1);a.equal(f.snapshot(),before);
});
test('missing or digest-conflicting receipt never proves no effect',async t=>{
 const f=fixture(t);let before=f.snapshot();a.deepEqual(await f.call({...attempt,input:{...input,digest:'b'.repeat(64)}}),unknown);a.equal(f.snapshot(),before);
 f.db.exec('DELETE FROM tx_receipt');before=f.snapshot();a.deepEqual(await f.call(),unknown);a.equal(f.snapshot(),before);
});
test('mismatched owner recipient recovery and invalid operation fail before lookup',async t=>{
 const f=fixture(t),before=f.snapshot();for(const x of [{...attempt,input:{...input,ownerScope:'other'}},{...attempt,recipientScope:'other'},{...attempt,recoveryEpoch:2},{...attempt,authorityEpoch:8},{...attempt,input:{...input,operation:'PATCH:task:fixture-item'}},{...attempt,input:{...input,digest:'not-a-digest'}}])a.deepEqual(await f.call(x),unknown);a.equal(f.reads(),0);a.equal(f.snapshot(),before);
});
test('target purge, disabled or unreconciled authority deny otherwise matching receipt',async t=>{
 const f=fixture(t);for(const [deny,restore] of [['UPDATE tx_retention SET allowed=0','UPDATE tx_retention SET allowed=1'],['UPDATE tx_authority SET enabled=0','UPDATE tx_authority SET enabled=1'],['UPDATE tx_authority SET reconciled=0','UPDATE tx_authority SET reconciled=1'],['UPDATE tx_authority SET recovery_epoch=4','UPDATE tx_authority SET recovery_epoch=3'],['UPDATE tx_authority SET config_revision=3','UPDATE tx_authority SET config_revision=2']]){f.db.exec(deny);const before=f.snapshot();a.deepEqual(await f.call(),unknown);a.equal(f.snapshot(),before);f.db.exec(restore);}
});
test('receipt payload scope, revision and canonical target must match exact capture',async t=>{
 const f=fixture(t);for(const data of [{...receipt,revision:2},{...receipt,id:'other'},{...receipt,kind:'goal'},{...receipt,extra:'unapproved'}]){f.db.prepare('UPDATE tx_receipt SET payload=?').run(JSON.stringify({recordKey:key,digest,data}));const before=f.snapshot();a.deepEqual(await f.call(),unknown);a.equal(f.snapshot(),before);}
});
test('new verified same-scope session resolves old attempt but old session cannot',async t=>{
 const f=fixture(t),now=Date.now(),authority={...f.authority,authorityEpoch:8},session={...f.session,authorityEpoch:8,sessionId:'replacement-session'};
 f.db.prepare('UPDATE tx_authority SET session=?,authority=?,authority_epoch=8').run(JSON.stringify(session),JSON.stringify(authority));const before=f.snapshot();a.deepEqual(await f.call(),unknown);
 const b={...f.binding,principal:deriveOwnerPrincipal(session,authority,null,now),authorityEpoch:8,requestNowMs:now};a.ok(b.principal);a.deepEqual(await f.call(attempt,b),{status:'committed',receipt});a.equal(f.snapshot(),before);
});
test('revocation, expiry during read and transport ambiguity remain unresolved',async t=>{
 const f=fixture(t);f.db.prepare('UPDATE tx_authority SET session=?').run(JSON.stringify({...f.session,revoked:true}));let before=f.snapshot();a.deepEqual(await f.call(),unknown);a.equal(f.snapshot(),before);
 f.db.prepare('UPDATE tx_authority SET session=?').run(JSON.stringify(f.session));before=f.snapshot();let n=0;a.deepEqual(await f.call(attempt,f.binding,()=>n++?f.session.expiresAtMs:Date.now()),unknown);a.equal(f.snapshot(),before);
 const bad={prepare:f.port.prepare,async batch(){throw Error('ambiguous')}};a.deepEqual(await f.call(attempt,f.binding,Date.now,bad),unknown);a.equal(f.snapshot(),before);
});
test('PATCH receipt must have exact expected next revision and target',async t=>{
 const f=fixture(t),x={...input,id,operation:'PATCH:task:'+id,expectedRevision:4},k=JSON.stringify([owner,recipient,x.operation,x.key]),d={...receipt,revision:5};
 f.db.prepare('INSERT INTO tx_receipt VALUES(?,?,?,?,?,?)').run(k,owner,recipient,sourceKey,digest,JSON.stringify({recordKey:k,digest,data:d}));const before=f.snapshot();a.deepEqual(await f.call({...attempt,input:x}),{status:'committed',receipt:d});a.equal(f.snapshot(),before);
 a.deepEqual(await f.call({...attempt,input:{...x,expectedRevision:3}}),unknown);a.equal(f.snapshot(),before);
});
