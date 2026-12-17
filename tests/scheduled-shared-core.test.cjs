// Actual staged shared core + pair adapter on synthetic SQLite; no production authority or D1 claim.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {observeDatabase}=require('./sql-accounting.mjs');
const {createScheduledPairStorage}=require('../.build/apps/api/src/jobs/scheduled-storage');
const {createScheduledAdmission}=require('../.build/apps/api/src/core/scheduled-admission');
const {reconcileScheduledReceipt}=require('../.build/apps/api/src/core/scheduled-reconciliation');
const reserve={queries:4,reads:30,writes:6,calls:0},total={queries:10,reads:100,writes:20,calls:0};
function fixture(t,options={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-ratified-')),db=new DatabaseSync(path.join(dir,'primary.db'));t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})});
 const start=Date.now(),expiry=start+60000,due=start-10000,owner='owner',recipient='recipient',sourceKey=JSON.stringify([owner,'task','task1']);let appNow=start,sqlNow=start,lose=false,late=null;
 db.function('strftime',{varargs:true},fmt=>fmt==='%s'?String(Math.floor(sqlNow/1000)):fmt==='%f'?new Date(sqlNow).toISOString().slice(17,23):null);
 const grant={ownerScope:owner,recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,expiresAtMs:expiry,policyRevision:5,quotaRevision:7,proofId:'grant1'},policy={maxAttempts:2,maxContinuations:0,leaseMs:10000,maxBackoffMs:1000};
 const quota={freeCapacityVerified:true,observedAtMs:start-100,validUntilMs:expiry,remaining:{...total,...options.remaining},schedulerDailyRemaining:{...total,...options.daily}};
 const identity={ownerScope:owner,recipientScope:recipient,domain:'productivity',type:'task',sourceId:'task1',ruleId:'task.due',logicalOccurrenceId:'due',generation:0,channel:'in_app'},occKey=JSON.stringify(Object.values(identity)),jobKey=JSON.stringify([owner,recipient,'reminder.in_app','occ1']);
 const receiptId=crypto.createHash('sha256').update(JSON.stringify(['pcc-reminder-availability-v1',jobKey,occKey])).digest('hex');
 const scope={ownerScope:owner,recipientScope:recipient,sourceRevision:1,configRevision:3,authorityEpoch:1};
 const j={...scope,jobKey:'reminder.in_app',logicalOccurrenceId:'occ1',handlerVersion:'1',recordKey:jobKey,scheduledForUtc:new Date(due).toISOString(),revision:1,fence:0,lease:null,intent:false,state:'pending',attempt:1,continuations:0,eligible:true,safeCode:null,notBeforeUtc:null,cursor:null};
 const n={...scope,identity,recordKey:occKey,scheduledForUtc:j.scheduledForUtc,revision:1,fence:0,lease:null,intent:false,state:'pending',dispatch:{eligible:true,safeCode:null,notBeforeUtc:null,attempts:0,maxAttempts:2},receiptId:null,readAt:null};
 const s={ownerScope:owner,kind:'task',id:'task1',revision:1,generation:0,deleted:false,status:'open',due:j.scheduledForUtc,priority:'high'};
 const fixtureSql=name=>fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures',name),'utf8');
 for(const name of ['productivity-storage.sql','productivity-admission.sql','productivity-d1.sql','scheduled-admission.sql'])db.exec(fixtureSql(name));
 db.exec("CREATE TABLE auth_owner_authority(owner,epoch,active,reconciled); CREATE TABLE app_owner_scope(owner,authority_epoch,recipient,recovery_epoch,config_revision,enabled,reconciled); INSERT INTO auth_owner_authority VALUES('owner',1,1,1); INSERT INTO app_owner_scope VALUES('owner',1,'recipient',2,3,1,1);");
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,'{}','{}',1,2,3,9,1,1);
 db.prepare('INSERT INTO pcc_scheduler_quota VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,5,7,quota.observedAtMs,expiry,...Object.values(quota.remaining),...Object.values(quota.schedulerDailyRemaining));
 db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(sourceKey,owner,'task','task1',1,0,JSON.stringify(s));db.prepare('INSERT INTO tx_occurrence VALUES(?,?,?,?,?,?,?,?)').run(occKey,sourceKey,owner,recipient,0,1,'pending',JSON.stringify(n));db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(sourceKey,owner,recipient,2,1);db.prepare('INSERT INTO pcc_automation_job VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(jobKey,sourceKey,occKey,owner,recipient,1,'pending',0,null,due,expiry-1000,5,JSON.stringify(j));
 const emitted=[];const rawAdapter={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){emitted.push(stmts.map(x=>({sql:x.sql,binds:x.args.length})));a.ok(stmts.every(x=>x.args.length<=100));db.exec('BEGIN IMMEDIATE');let results;try{results=stmts.map(x=>{const q=db.prepare(x.sql);return /^\s*(SELECT|WITH)\b/i.test(x.sql)?{success:true,results:q.all(...x.args),meta:{changes:0}}:{success:true,results:[],meta:{changes:Number(q.run(...x.args).changes)}}});db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}if(stmts.length>1){if(late!==null){appNow=late;late=null}if(lose){lose=false;throw Error('lost acknowledgement')}}return results}};
 const accounting=observeDatabase(rawAdapter),adapter=accounting.database;

 const retained={owner,recipient,sourceKey,recoveryEpoch:2,proofId:'retention1',deadlineMs:start+9000};
 let originalCapture,heldCapture,finishProposal,fresh,validatedAt,directCore;
 const port={async begin(){return {ticket:'ticket1',quota:{...quota,remaining:{...quota.remaining,...options.proofRemaining},schedulerDailyRemaining:{...quota.schedulerDailyRemaining,...options.proofDaily}},grant,policy}},async retain(){return {...retained,...options.retention}},async refresh(h,now){heldCapture=h;validatedAt=now;fresh={grant:{...grant,proofId:'freshgrant'},retention:{...retained,proofId:'freshretention',deadlineMs:start+8000},quotaProof:{ticket:'ticket1',grantProofId:'grant1',proofId:'fresh1',policyRevision:5,quotaRevision:7,quota:{...quota,observedAtMs:now,remaining:{queries:0,reads:0,writes:0,calls:0},schedulerDailyRemaining:{queries:0,reads:0,writes:0,calls:0}}}};return {...fresh,...options.refresh}}};
 const make=(override={})=>{const core=createScheduledAdmission(adapter,{...port,...override},()=>appNow);directCore=core;return createScheduledPairStorage(adapter,{...core,async prepareClaim(p,g){originalCapture={claim:p,grant:g,quota,mutationEpoch:9,retentionProofId:retained.proofId,retentionDeadlineMs:retained.deadlineMs};return core.prepareClaim(p,g)},async prepareFinish(p,g){finishProposal=p;return core.prepareFinish(p,g)}},()=>appNow)};
 const scan=store=>store.beginTick(appNow,30,reserve);
 function claim(sc){const w=sc.rows[0],x=w.job,y=w.notification,lease={fence:1,untilMs:appNow+policy.leaseMs};return {ticket:sc.ticket,expected:w,selection:{kind:'selected',recordKey:x.recordKey,scheduledForUtc:x.scheduledForUtc,revision:x.revision,fence:x.fence,stamp:{sourceRevision:1,configRevision:3,authorityEpoch:1,recoveryEpoch:2},handlerVersion:'1',attempt:1,continuations:0,unit:'final',reservation:total,canCheckpoint:false},job:{...x,revision:2,state:'claimed',fence:1,lease,eligible:false},notification:{...y,revision:2,state:'claimed',fence:1,lease,dispatch:{...y.dispatch,eligible:false,attempts:1}},nowMs:appNow}}
 function finish(c){const w=c.work,x=w.job,y=w.notification;return {ticket:'ticket1',expected:w,job:{...x,revision:3,state:'completed',lease:null,eligible:false,safeCode:'AVAILABLE',notBeforeUtc:null},notification:{...y,revision:3,state:'delivered',lease:null,dispatch:{...y.dispatch,eligible:false,safeCode:'AVAILABLE',notBeforeUtc:null},receiptId:c.receiptId},receiptId:c.receiptId,nowMs:appNow,result:'AVAILABLE'}}

 const one=sql=>db.prepare(sql).get(),state=()=>({job:one('SELECT state,revision FROM pcc_automation_job'),occ:one('SELECT state,revision FROM tx_occurrence'),ticket:one('SELECT state FROM pcc_scheduler_tick'),attempt:one('SELECT state,execution_used,scheduled_capture,scheduled_settlement FROM tx_attempt'),epoch:one('SELECT mutation_epoch FROM tx_authority').mutation_epoch,quota:one('SELECT remaining_queries,remaining_reads,remaining_writes,remaining_calls FROM pcc_scheduler_quota'),runs:one('SELECT count(*) AS n FROM pcc_automation_run').n,receipts:one('SELECT count(*) AS n FROM tx_receipt').n,events:one('SELECT count(*) AS n FROM tx_event').n,outbox:one('SELECT count(*) AS n FROM tx_outbox').n,markers:one('SELECT count(*) AS n FROM tx_batch_guard').n});
 const witness=()=>({original:originalCapture,capture:heldCapture,settlement:finishProposal,quotaProof:fresh.quotaProof,refresh:{grant:fresh.grant,retentionProofId:fresh.retention.proofId,retentionDeadlineMs:fresh.retention.deadlineMs},validatedAtMs:validatedAt});
 const recover=(w=witness(),over={})=>reconcileScheduledReceipt(adapter,{async verify(b){return {...b,authorityEpoch:1,recoveryEpoch:2,configRevision:3,restoreWitnessId:'restore1',retentionProofId:'recover1',deadlineMs:start+7000,...over}}},w,()=>appNow);
 return {db,make,scan,claim,finish,state,receiptId,start,witness,recover,emitted,accounting,grant,clock:()=>appNow,core:()=>directCore,lose:()=>{lose=true},late:x=>{late=x},setSql:x=>{sqlNow=x},setApp:x=>{appNow=x}};
}
async function claimHeld(f,s){const sc=await f.scan(s);a.ok(sc);const c=await s.claim(f.claim(sc));a.ok(c);return c}
function assertHeld(f){const x=f.state();a.equal(x.ticket.state,'held');a.equal(x.attempt.state,'open');a.equal(x.attempt.execution_used,1);a.equal(x.job.state,'claimed');a.equal(x.occ.state,'claimed');a.equal(x.epoch,9);a.deepEqual(Object.values(x.quota),[0,0,0,0]);a.equal(x.receipts,0);a.equal(x.markers,0)}
function assertScanned(f){const x=f.state();a.equal(x.ticket.state,'scanned');a.equal(x.attempt,undefined);a.equal(x.job.state,'pending');a.equal(x.occ.state,'pending');a.deepEqual(Object.values(x.quota),[6,70,14,0]);a.equal(x.epoch,9);a.equal(x.markers,0)}
test('actual shared core and adapter: one scan/handler debit, terminal receipt, epoch, event/outbox and typed recovery',async t=>{
 const f=fixture(t),s=f.make(),c=await claimHeld(f,s);assertHeld(f);
 a.equal(c.receiptId,f.receiptId);a.equal(await s.finish(f.finish(c)),true);
 const x=f.state();a.equal(x.ticket.state,'settled');a.equal(x.attempt.state,'committed');a.equal(x.epoch,10);a.deepEqual(Object.values(x.quota),[0,0,0,0]);a.deepEqual([x.receipts,x.events,x.outbox,x.runs,x.markers],[1,1,1,1,0]);a.equal(x.job.state,'completed');a.equal(x.occ.state,'delivered');
 a.equal(await s.finish(f.finish(c)),false);a.deepEqual(f.emitted.map(batch=>batch.length),[5,1,1,10,14]);a.ok(f.emitted.flat().every(stmt=>stmt.binds<=100));const metrics=f.accounting.snapshot();a.deepEqual([metrics.batchCalls,metrics.statementsAttempted,metrics.statementsAcknowledged,metrics.rowsReturned,metrics.logicalChanges,metrics.missingChangeMetadata,metrics.unconfirmedBatches],[5,31,31,2,36,0,0]);a.ok(metrics.maxBindParameters<=100&&metrics.maxStatementBytes<=100000);console.log('scheduler synthetic accounting',JSON.stringify(metrics));a.equal((await f.recover()).status,'committed');
 for(const change of [{recoveryEpoch:1},{captureDigest:'a'.repeat(64)},{retentionProofId:'bad!'},{deadlineMs:f.start}])a.equal((await f.recover(f.witness(),change)).status,'unresolved');
 f.db.exec('UPDATE tx_retention SET allowed=0');a.equal((await f.recover()).status,'unresolved');
});
test('owner-wide interactive open attempt blocks even a different recipient before scan debit',async t=>{
 const f=fixture(t),key=JSON.stringify(['owner','other','POST:task:collection','idem']);
 f.db.prepare("INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,operation,idem_key,digest,capture_binding_digest,execution_used,state) VALUES(?,?,?,?,?,'task','POST:task:collection','idem',?,?,0,'open')").run(key,'owner','other',1,2,'a'.repeat(64),'b'.repeat(64));
 a.equal(await f.scan(f.make()),null);a.equal(f.state().ticket,undefined);a.deepEqual(Object.values(f.state().quota),[10,100,20,0]);
});
test('actual core rollback: suppressed claim debit or pair CAS never admits',async t=>{
 for(const [name,sql] of [['debit','CREATE TRIGGER no_debit BEFORE UPDATE ON pcc_scheduler_quota BEGIN SELECT RAISE(IGNORE); END'],['pair','CREATE TRIGGER no_job BEFORE UPDATE ON pcc_automation_job BEGIN SELECT RAISE(IGNORE); END']])await t.test(name,async sub=>{const f=fixture(sub),s=f.make(),sc=await f.scan(s);a.ok(sc);f.db.exec(sql);a.equal(await s.claim(f.claim(sc)),null);assertScanned(f)});
});
test('actual core rollback: zero-row epoch CAS or missing terminal outbox keeps held barrier',async t=>{
 for(const [name,sql] of [['epoch','CREATE TRIGGER no_epoch BEFORE UPDATE ON tx_authority BEGIN SELECT RAISE(IGNORE); END'],['outbox','CREATE TRIGGER no_outbox BEFORE INSERT ON tx_outbox BEGIN SELECT RAISE(IGNORE); END']])await t.test(name,async sub=>{const f=fixture(sub),s=f.make(),c=await claimHeld(f,s);f.db.exec(sql);a.equal(await s.finish(f.finish(c)),false);assertHeld(f);a.equal((await f.recover()).status,'unresolved')});
});
test('lost settlement acknowledgement leaves committed evidence, no second debit or retry',async t=>{
 const f=fixture(t),s=f.make(),c=await claimHeld(f,s);f.lose();a.equal(await s.finish(f.finish(c)),false);a.equal(f.state().attempt.state,'committed');a.equal(f.state().epoch,10);a.equal(await s.finish(f.finish(c)),false);a.equal((await f.recover()).status,'committed');
});
test('independent retention target mismatch rejects claim without handler debit',async t=>{
 const f=fixture(t,{retention:{recipient:'foreign'}}),s=f.make(),sc=await f.scan(s);a.ok(sc);a.equal(await s.claim(f.claim(sc)),null);assertScanned(f);
});
test('shared core refuses insufficient quota before scan and malformed ticket reuse',async t=>{
 for(const kind of ['remaining','daily'])for(const [k,v] of [['queries',9],['reads',99],['writes',19],['calls',-1]])await t.test(kind+' '+k,async sub=>{const f=fixture(sub,{[k==='calls'?(kind==='remaining'?'proofRemaining':'proofDaily'):kind]:{[k]:v}});const before=f.state().quota;a.equal(await f.scan(f.make()),null);a.equal(f.state().ticket,undefined);a.deepEqual(f.state().quota,before)});
});

test('restore requires independently witnessed current recovery and retained exact receipt; purge is not absence proof',async t=>{
 const f=fixture(t),s=f.make(),c=await claimHeld(f,s);a.equal(await s.finish(f.finish(c)),true);
 f.db.exec('UPDATE tx_authority SET recovery_epoch=3; UPDATE app_owner_scope SET recovery_epoch=3; UPDATE tx_retention SET recovery_epoch=3;');
 a.equal((await f.recover()).status,'unresolved');
 a.equal((await f.recover(f.witness(),{recoveryEpoch:3,restoreWitnessId:'restored3'})).status,'committed');
 f.db.exec('DELETE FROM tx_receipt');
 a.equal((await f.recover(f.witness(),{recoveryEpoch:3,restoreWitnessId:'restored3'})).status,'unresolved');
 a.equal(f.state().attempt.state,'committed');
});
test('lost claim acknowledgement preserves owner-wide barrier and never retries the debit',async t=>{
 const f=fixture(t),s=f.make(),sc=await f.scan(s);a.ok(sc);const p=f.claim(sc);
 f.lose();a.equal(await s.claim(p),null);assertHeld(f);
 a.equal(await s.claim(p),null);a.equal(await f.scan(f.make()),null);assertHeld(f);
});

test('shared owner barrier blocks missing or inconsistent terminal run history, including other recipients',async t=>{
 const {noBlockingAttempts}=require('../.build/apps/api/src/core/productivity-attempt-integrity');
 for(const mode of ['missing','wrong-completion'])await t.test(mode,async sub=>{
  const f=fixture(sub),s=f.make(),c=await claimHeld(f,s);a.equal(await s.finish(f.finish(c)),true);
  const clear=()=>f.db.prepare('SELECT CASE WHEN '+noBlockingAttempts()+' THEN 1 ELSE 0 END AS clear').get('owner').clear;
  a.equal(clear(),1);
  if(mode==='missing')f.db.exec('DELETE FROM pcc_automation_run');else f.db.exec('UPDATE pcc_automation_run SET completed_ms=completed_ms+1');
  a.equal(clear(),0);a.equal((await f.recover()).status,'unresolved');
 });
});

test('direct shared core rejects all four untrusted policy variations before debit',async t=>{
 for(const field of ['maxAttempts','maxContinuations','leaseMs','maxBackoffMs'])await t.test(field,async sub=>{
  const f=fixture(sub),s=f.make(),sc=await f.scan(s);a.ok(sc);const p=f.claim(sc);
  p.expected.policy[field]++;
  if(field==='leaseMs'){p.job.lease.untilMs++;p.notification.lease.untilMs++;}
  if(field==='maxAttempts'){p.expected.notification.dispatch.maxAttempts++;p.notification.dispatch.maxAttempts++;}
  a.equal(await f.core().prepareClaim(p,f.grant),null);assertScanned(f);
 });
});

test('actual dispatcher plus pinned selector through shared scheduler, committed receipt and user-facing inbox projection',async t=>{
 const {dispatchReminderTick}=require('../.build/apps/api/src/jobs/dispatcher');
 const {selectTick}=require('../.build/apps/api/src/jobs/upstream/scheduler');
 const {createInboxService}=require('../.build/apps/api/src/jobs/inbox');
 const f=fixture(t),store=f.make();
 const result=await dispatchReminderTick(store,selectTick,f.clock);
 a.deepEqual(result,{status:'completed',code:'AVAILABLE'});
 const x=f.state();a.equal(x.job.state,'completed');a.equal(x.occ.state,'delivered');a.equal(x.attempt.state,'committed');a.equal(x.epoch,10);a.deepEqual([x.receipts,x.runs,x.events,x.outbox,x.markers],[1,1,1,1,0]);
 // Same durable row, actual inbox DTO validation/projection. This fixture supplies
 // a scoped synthetic store, not the authenticated page-proof storage/HTTP route.
 const inbox=createInboxService({async list(b){const rows=f.db.prepare("SELECT payload FROM tx_occurrence WHERE owner=? AND recipient=? AND state='delivered'").all(b.ownerScope,b.recipientScope);return {items:rows.map(r=>JSON.parse(r.payload)),nextCursor:null}},async markRead(){throw Error('disabled')},async reconcile(){return null}},f.clock);
 const view=await inbox.list({ownerScope:f.grant.ownerScope,recipientScope:f.grant.recipientScope,sessionId:'synthetic-session',authorityEpoch:1,recoveryEpoch:2,expiresAtMs:f.grant.expiresAtMs});
 a.equal(view.ok,true);a.equal(view.data.items.length,1);a.deepEqual(view.data.items[0],{id:f.receiptId,revision:3,category:'task',scheduledForUtc:new Date(f.start-10000).toISOString(),readAt:null,safeTitle:'Task reminder'});
 const metrics=f.accounting.snapshot();
 a.deepEqual(f.emitted.map(batch=>batch.length),[5,1,1,10,14]);a.deepEqual([metrics.batchCalls,metrics.statementsAttempted,metrics.statementsAcknowledged,metrics.rowsReturned,metrics.logicalChanges,metrics.missingChangeMetadata,metrics.unconfirmedBatches],[5,31,31,2,36,0,0]);
 a.ok(metrics.maxBindParameters<=100&&metrics.maxStatementBytes<=100000);
 console.log('dispatcher synthetic accounting',JSON.stringify(metrics));
});
