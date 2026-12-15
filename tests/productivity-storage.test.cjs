// Actual file-backed SQLite synthetic integration, not a D1 or production test.
const test=require('node:test'),a=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {decodeProductivityMutation}=require('../.build/apps/api/src/core/productivity-command');
const {handleProductivity}=require('../.build/apps/api/src/modules/productivity/handler');
const {executeMutation,sourceKey}=require('../packages/testing/productivity-storage.cjs');
const {create,mutate}=require('../.build/apps/api/src/modules/productivity/domain');
const {prepareProductivityCommit}=require('../.build/apps/api/src/core/productivity-transaction');
const now=Date.parse('2026-01-01T00:00:00.000Z'),due='2026-01-02T00:00:00.000Z',owner='fixture-owner',recipient='fixture-recipient',id='fixture-item';
const authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true};
const session={...authority,sessionId:'fixture-session',csrf:'synthetic-csrf-012345678901234567890',issuedAtMs:now-1000,expiresAtMs:now+3600000,revoked:false};
const principal=deriveOwnerPrincipal(session,authority,null,now);a.ok(principal);
const binding={principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now};
const policy={maxAttempts:3,maxContinuations:2,leaseMs:30000,maxBackoffMs:60000};
const body={title:'Synthetic item',due,priority:'normal',category:null};
const sk=sourceKey(owner,'task',id);
const fixtureSchema=fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/productivity-storage.sql'),'utf8');
const req=(method,resource,body,key,revision,b=binding)=>new Request('https://fixture.invalid/api/v1/'+resource,{method,headers:{Origin:'https://fixture.invalid','X-CSRF-Token':b.principal.csrf,'Idempotency-Key':key,...(body===undefined?{}:{'Content-Type':'application/json'}),...(revision===undefined?{}:{'If-Match':`"${revision}"`})},...(body===undefined?{}:{body:JSON.stringify(body)})});
const success=r=>{a.equal(r.ok,true,JSON.stringify(r));return r.data};
const fail=(r,code)=>a.deepEqual(r,{ok:false,code});
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-storage-fixture-')),file=path.join(dir,'fixture.db');let db=new DatabaseSync(file);db.exec(fixtureSchema);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,JSON.stringify(session),JSON.stringify(authority),7,3,2,0,1,1);
 db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(sk,owner,recipient,3,1);
 const call=(method,resource,body,key,revision,allocated=id,b=binding,clock=()=>now)=>executeMutation(db,b,req(method,resource,body,key,revision,b),allocated,clock,policy);
 const count=table=>db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
 const snapshot=()=>JSON.stringify(['tx_authority','tx_retention','tx_source','tx_occurrence','tx_receipt','tx_event','tx_outbox'].map(table=>db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()));
 const close=()=>{db.close();db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON');};
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 return {get db(){return db},file,call,count,snapshot,close};
}
test('storage bridge uses the real handler digest, immutable command and confirmation bit',async()=>{
 let observed;const fakePort={async commit(input){observed=input;return {ok:false,code:'CONFLICT'}}};
 const command={op:'arm',confirmDuplicateRisk:false};
 await handleProductivity(req('PATCH','tasks/'+id,command,'arm',1),principal,recipient,now,'fixture-correlation',fakePort);
 const d=success(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{confirmDuplicateRisk:false,op:'arm'},'arm',1)));
 a.deepEqual(d.input,observed);a.equal(d.arm.digest,observed.digest);a.equal(d.arm.confirmDuplicateRisk,false);a.equal(Object.isFrozen(d.arm),true);
 const yes=success(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'arm',1)));
 a.notEqual(yes.input.digest,d.input.digest);a.equal(yes.arm.confirmDuplicateRisk,true);
 const edit=success(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{op:'complete'},'edit',1)));a.equal(edit.arm,null);
 fail(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:'true'},'arm',1)),'INVALID_INPUT');
 fail(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true,ownerScope:'foreign'},'arm',1)),'INVALID_INPUT');
});
test('storage bridge rejects fabricated arm evidence from a non-arm command and scope mismatches',async()=>{
 const item=success(create({ownerScope:owner,recipientScope:recipient,now:new Date(now).toISOString()},id,{...body,kind:'task'})).item;
 const d=success(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{op:'complete'},'edit',1)));
 const s={session,authority,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,mutationEpoch:0,enabled:true,reconciled:true,retentionAllowed:true,source:item,occurrence:null,receipt:null,allocatedId:id};
 const fabricated=(source,occ)=>mutate({ownerScope:owner,recipientScope:recipient,now:new Date(now).toISOString()},source,1,{op:'arm',confirmDuplicateRisk:false},occ);
 fail(prepareProductivityCommit(binding,s,d.input,now,policy,fabricated,d.arm),'FORBIDDEN');
 const arm=success(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'arm',1)));
 for(const change of [{ownerScope:'other'},{recipientScope:'other'},{sessionId:'other'},{operation:'PATCH:goal:other'},{key:'other'},{digest:'f'.repeat(64)},{expectedRevision:2}])fail(prepareProductivityCommit(binding,s,arm.input,now,policy,arm.plan,{...arm.arm,...change}),'FORBIDDEN');
});
test('storage file-backed commit survives reopen, replay precedes stale CAS and uses receipt target retention',async t=>{
 const f=fixture(t);const initial=success(await f.call('POST','tasks',body,'create'));a.deepEqual(initial,{id,kind:'task',revision:1});
 success(await f.call('PATCH','tasks/'+id,{op:'edit',...body,title:'Updated item'},'edit',1));
 f.close();const before=f.snapshot();a.deepEqual(success(await f.call('POST','tasks',body,'create',undefined,'unretained-allocation')),initial);a.equal(f.snapshot(),before);
 fail(await f.call('PATCH','tasks/'+id,{op:'complete'},'stale',1),'PRECONDITION_FAILED');a.equal(f.snapshot(),before);
 fail(await f.call('POST','tasks',{...body,title:'Changed'},'create',undefined,'unretained-allocation'),'CONFLICT');a.equal(f.snapshot(),before);
 f.db.prepare('UPDATE tx_retention SET allowed=0 WHERE source_key=?').run(sk);const denied=f.snapshot();
 fail(await f.call('POST','tasks',body,'create',undefined,'other-id'),'UNAVAILABLE');a.equal(f.snapshot(),denied);
 a.equal(f.count('tx_receipt'),2);a.equal(f.count('tx_event'),2);a.equal(f.count('tx_outbox'),2);
});
test('storage pending reissue atomically closes old generation once, preserves history and rejects changed confirmation replay',async t=>{
 const f=fixture(t);success(await f.call('POST','tasks',body,'create'));
 success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'arm',1));
 const result=success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'reissue',2));a.equal(result.revision,3);
 const rows=f.db.prepare('SELECT * FROM tx_occurrence ORDER BY generation').all();a.deepEqual(rows.map(x=>[x.generation,x.revision,x.state]),[[0,2,'cancelled'],[1,1,'pending']]);
 a.equal(JSON.parse(rows[0].payload).scheduledForUtc,due);const before=f.snapshot();
 a.deepEqual(success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'reissue',2)),result);a.equal(f.snapshot(),before);
 fail(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'reissue',2),'CONFLICT');a.equal(f.snapshot(),before);
 a.equal(f.db.prepare('SELECT mutation_epoch FROM tx_authority').get().mutation_epoch,3);
});
test('storage SQL failure after source/notification/receipt/event writes rolls back all effects and epoch',async t=>{
 const f=fixture(t);success(await f.call('POST','tasks',body,'create'));success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'arm',1));
 const before=f.snapshot();f.db.exec("CREATE TRIGGER fixture_fail_outbox BEFORE INSERT ON tx_outbox BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
 fail(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'reissue',2),'UNAVAILABLE');a.equal(f.snapshot(),before);f.close();a.equal(f.snapshot(),before);
 f.db.exec('DROP TRIGGER fixture_fail_outbox');success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'reissue',2));a.equal(f.count('tx_occurrence'),2);
});
test('storage concurrent writer lock and stale authority/session/retention reject without effects',async t=>{
 const f=fixture(t);success(await f.call('POST','tasks',body,'create'));const before=f.snapshot();
 const other=new DatabaseSync(f.file);try{other.exec('BEGIN IMMEDIATE');fail(await f.call('PATCH','tasks/'+id,{op:'complete'},'locked',1),'UNAVAILABLE');other.exec('ROLLBACK')}finally{other.close()}
 a.equal(f.snapshot(),before);
 f.db.prepare('UPDATE tx_authority SET recovery_epoch=4 WHERE owner=?').run(owner);const stale=f.snapshot();
 fail(await f.call('PATCH','tasks/'+id,{op:'complete'},'edit',1),'UNAVAILABLE');a.equal(f.snapshot(),stale);
 f.db.prepare('UPDATE tx_authority SET recovery_epoch=3,session=? WHERE owner=?').run(JSON.stringify({...session,revoked:true}),owner);const revoked=f.snapshot();
 fail(await f.call('POST','tasks',body,'create'),'UNAUTHENTICATED');a.equal(f.snapshot(),revoked);
});
test('storage expiry at final guarded write rolls back and elapsed due rejects without retry',async t=>{
 const f=fixture(t);const before=f.snapshot();let ticks=0;
 fail(await f.call('POST','tasks',body,'create',undefined,id,binding,()=>ticks++?session.expiresAtMs:now),'UNAVAILABLE');a.equal(f.snapshot(),before);
 const short={...body,due:new Date(now+1).toISOString()};success(await f.call('POST','tasks',short,'create'));
 const initial=f.snapshot();fail(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'arm',1,id,binding,()=>now+2),'UNAVAILABLE');a.equal(f.snapshot(),initial);
});
test('storage isolates identical source IDs and idempotency keys across verified owners',async t=>{
 const f=fixture(t);const otherOwner='other-fixture',otherRecipient='other-recipient',otherAuthority={...authority,ownerId:otherOwner,subject:'other-subject'},otherSession={...session,...otherAuthority,sessionId:'other-session'};
 const otherPrincipal=deriveOwnerPrincipal(otherSession,otherAuthority,null,now);a.ok(otherPrincipal);const b={...binding,principal:otherPrincipal,recipientScope:otherRecipient};
 f.db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(otherOwner,otherRecipient,JSON.stringify(otherSession),JSON.stringify(otherAuthority),7,3,2,0,1,1);
 f.db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(sourceKey(otherOwner,'task',id),otherOwner,otherRecipient,3,1);
 success(await f.call('POST','tasks',body,'create'));success(await f.call('POST','tasks',{...body,title:'Other synthetic item'},'create',undefined,id,b));
 success(await f.call('PATCH','tasks/'+id,{op:'complete'},'complete',1,id,b));
 const rows=f.db.prepare('SELECT owner,revision,payload FROM tx_source ORDER BY owner').all();
 a.deepEqual(rows.map(r=>[r.owner,r.revision,JSON.parse(r.payload).status]),[[owner,1,'open'],[otherOwner,2,'complete']]);
 const before=f.snapshot();fail(await f.call('POST','tasks',body,'create',undefined,id,b),'CONFLICT');a.equal(f.snapshot(),before);
});

// Build valid history through the real transaction first, then simulate a restored stale pointer.
async function settledHistory(f){
 success(await f.call('POST','tasks',body,'create'));
 success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'arm0',1));
 success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'arm1',2));
 success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'arm2',3));
 success(await f.call('PATCH','tasks/'+id,{op:'edit',...body,due:null},'clear-due',4));
 success(await f.call('PATCH','tasks/'+id,{op:'edit',...body},'restore-due',5));
 a.deepEqual(f.db.prepare('SELECT generation,state FROM tx_occurrence ORDER BY generation').all().map(r=>[r.generation,r.state]),[[0,'cancelled'],[1,'cancelled'],[2,'cancelled']]);
}
test('storage latest-generation guard rejects stale settled pointer with gap, preserves matching replay',async t=>{
 const f=fixture(t);await settledHistory(f);
 f.db.prepare('DELETE FROM tx_occurrence WHERE source_key=? AND generation=1').run(sk);
 const row=f.db.prepare('SELECT payload FROM tx_source WHERE source_key=?').get(sk);
 f.db.prepare('UPDATE tx_source SET generation=0,payload=? WHERE source_key=?').run(JSON.stringify({...JSON.parse(row.payload),generation:0}),sk);
 const before=f.snapshot();
 fail(await f.call('PATCH','tasks/'+id,{op:'edit',...body,title:'Stale edit'},'stale-edit',6),'UNAVAILABLE');a.equal(f.snapshot(),before);
 fail(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'stale-reissue',6),'UNAVAILABLE');a.equal(f.snapshot(),before);
 a.deepEqual(success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'arm2',3)),{id,kind:'task',revision:4});a.equal(f.snapshot(),before);
});
test('storage latest-generation guard rejects null pointer with settled history and wrong latest owner',async t=>{
 const f=fixture(t);await settledHistory(f);
 const row=f.db.prepare('SELECT payload FROM tx_source WHERE source_key=?').get(sk);
 f.db.prepare('UPDATE tx_source SET generation=NULL,payload=? WHERE source_key=?').run(JSON.stringify({...JSON.parse(row.payload),generation:null}),sk);
 const before=f.snapshot();
 fail(await f.call('PATCH','tasks/'+id,{op:'edit',...body,title:'Null pointer edit'},'null-edit',6),'UNAVAILABLE');a.equal(f.snapshot(),before);
 fail(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'null-arm',6),'UNAVAILABLE');a.equal(f.snapshot(),before);
 f.db.prepare('UPDATE tx_source SET generation=2,payload=? WHERE source_key=?').run(row.payload,sk);
 f.db.prepare('UPDATE tx_occurrence SET owner=? WHERE source_key=? AND generation=2').run('foreign-fixture',sk);
 const foreign=f.snapshot();
 fail(await f.call('PATCH','tasks/'+id,{op:'edit',...body,title:'Foreign latest edit'},'foreign-edit',6),'UNAVAILABLE');a.equal(f.snapshot(),foreign);
 fail(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'foreign-arm',6),'UNAVAILABLE');a.equal(f.snapshot(),foreign);
});
test('storage latest-generation guard permits confirmed reissue of actual latest terminal generation',async t=>{
 const f=fixture(t);await settledHistory(f);const before=f.snapshot();
 fail(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'unconfirmed',6),'CONFLICT');a.equal(f.snapshot(),before);
 a.equal(success(await f.call('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:true},'confirmed',6)).revision,7);
 a.deepEqual(f.db.prepare('SELECT generation,state FROM tx_occurrence ORDER BY generation').all().map(r=>[r.generation,r.state]),[[0,'cancelled'],[1,'cancelled'],[2,'cancelled'],[3,'pending']]);
 a.equal(f.db.prepare('SELECT mutation_epoch FROM tx_authority').get().mutation_epoch,7);
});
test('storage scalar guard rejects raw numeric JSON before digest or matching replay',async t=>{
 const f=fixture(t);success(await f.call('POST','tasks',body,'create'));
 const raw=text=>new Request('https://fixture.invalid/api/v1/tasks/'+id,{method:'PATCH',headers:{Origin:'https://fixture.invalid','X-CSRF-Token':principal.csrf,'Idempotency-Key':'nullable-edit','If-Match':'"1"','Content-Type':'application/json'},body:text});
 const valid='{"op":"edit","title":"Synthetic item","due":null,"priority":"normal","category":null}';
 const reordered='{"category":null,"priority":"normal","due":null,"title":"Synthetic item","op":"edit"}';
 const stored=success(await executeMutation(f.db,binding,raw(valid),id,()=>now,policy));
 const before=f.snapshot();let calls=0,observed;
 const port={async commit(input){calls++;observed=input;return {ok:true,data:stored}}};
 const throughHandler=text=>handleProductivity(raw(text),principal,recipient,now,'fixture-correlation',port);
 const initial=await throughHandler(valid);a.equal(initial.status,200);a.deepEqual((await initial.json()).data,stored);
 const originalDigest=observed.digest;const decoded=success(await decodeProductivityMutation(binding,raw(reordered)));
 a.equal(decoded.input.digest,originalDigest);
 for(const numeric of ['1e400','-1e400','1']){
  const invalid=valid.replace('"due":null','"due":'+numeric);
  const response=await throughHandler(invalid);a.equal(response.status,400);a.equal((await response.json()).error.code,'INVALID_INPUT');a.equal(calls,1);
  fail(await decodeProductivityMutation(binding,raw(invalid)),'INVALID_INPUT');
  let clocks=0;fail(await executeMutation(f.db,binding,raw(invalid),id,()=>{clocks++;return now},policy),'INVALID_INPUT');a.equal(clocks,0);a.equal(f.snapshot(),before);
 }
 const replay=await throughHandler(reordered);a.equal(replay.status,200);a.deepEqual((await replay.json()).data,stored);a.equal(observed.digest,originalDigest);a.equal(calls,2);
 a.deepEqual(success(await executeMutation(f.db,binding,raw(reordered),id,()=>now,policy)),stored);a.equal(f.snapshot(),before);
 const no=success(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{op:'arm',confirmDuplicateRisk:false},'arm',2)));
 const yes=success(await decodeProductivityMutation(binding,req('PATCH','tasks/'+id,{confirmDuplicateRisk:true,op:'arm'},'arm',2)));
 a.equal(no.arm.confirmDuplicateRisk,false);a.equal(yes.arm.confirmDuplicateRisk,true);a.notEqual(no.input.digest,yes.input.digest);
});
