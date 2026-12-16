const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {readCompletionHistory}=require('../.build/apps/api/src/modules/productivity/history');
const owner='fixture-owner',recipient='fixture-recipient',day=86400000;
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-history-')),file=path.join(dir,'db.sqlite');let db=new DatabaseSync(file);t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})});
 for(const n of ['security-auth','application-preferences','productivity-storage'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/'+n+'.sql'),'utf8'));
 const now=Date.now(),principal={kind:'owner',ownerId:owner,sessionId:'fixture-session',issuer:'fixture-issuer',subject:'fixture-subject',expiresAtMs:now+3600000,revoked:false,csrf:'synthetic-never-forward'};
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,principal.issuer,principal.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',principal.sessionId,owner,principal.issuer,principal.subject,7,principal.expiresAtMs-28800000,principal.expiresAtMs,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 const b={principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now,scopeExpiresAtMs:now+60000};
 const w={startUtc:new Date(now-8*day).toISOString(),endUtc:new Date(now-day).toISOString()};
 const source=(id,kind='task')=>{const key=JSON.stringify([owner,kind,id]);db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(key,owner,kind,id,300,null,JSON.stringify({title:'synthetic private text'}));db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(key,owner,recipient,3,1);return key;};
 const event=(epoch,id,type='complete',date=w.startUtc,kind='task',revision=epoch)=>db.prepare('INSERT INTO tx_event VALUES(?,?,?,?)').run(owner,epoch,JSON.stringify([owner,kind,id]),JSON.stringify({type,sourceId:id,sourceRevision:revision,occurredAtUtc:date,safeLabel:'Productivity item updated'}));
 const port={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){a.equal(stmts.length,1);const {sql,args}=stmts[0];a.doesNotMatch(sql,/token_hash|sealed_csrf|tx_authority/);return [{success:true,results:db.prepare(sql).all(...args)}];}};
 const expected=(epoch,id,date=w.startUtc,revision=epoch)=>({eventId:'completion-'+epoch,taskId:id,completedAtUtc:date,sourceRevision:revision});
 const run=(events,alter=p=>p,window=w,binding=b,signal=new AbortController().signal)=>readCompletionHistory(port,{async readExpected(bound,win,key){a.equal('csrf' in bound.principal,false);a.doesNotMatch(key,/synthetic-never-forward/);a.deepEqual(win,window);return alter({bindingKey:key,events,observedAtMs:Date.now(),validUntilMs:b.scopeExpiresAtMs});}},binding,window,signal,Date.now);
 return {get db(){return db},source,event,expected,run,b,w,reopen(){db.close();db=new DatabaseSync(file)}};
}
test('closed window reads actual retained task completion events, including repeat completions and excluding goal/other/boundary events',async t=>{
 const f=fixture(t);f.source('task-a');f.source('task-b');f.source('goal-a','goal');f.event(1,'task-a');f.event(2,'task-a','reopen');f.event(3,'task-a');f.event(4,'task-b');f.event(5,'goal-a','complete',f.w.startUtc,'goal');f.event(6,'task-b','complete',f.w.endUtc);f.reopen();
 const expected=[f.expected(1,'task-a'),f.expected(3,'task-a'),f.expected(4,'task-b')],result=await f.run(expected);a.ok(result);a.deepEqual(result.coverage,{...f.w,complete:true});a.deepEqual(result.completions.map(e=>e.eventId),['completion-1','completion-3','completion-4']);a.equal(new Set(result.completions.map(e=>e.taskId)).size,2);a.doesNotMatch(JSON.stringify(result),/synthetic private text|safeLabel|csrf|sourceRevision/);
 console.log('Observed historical completion inventory: '+result.completions.length+' events, '+new Set(result.completions.map(e=>e.taskId)).size+' distinct tasks.');
});
test('missing retained event, denied retention and mutation during proof all fail closed',async t=>{
 const f=fixture(t);const key=f.source('task-a');f.event(1,'task-a');const expected=[f.expected(1,'task-a')];a.ok(await f.run(expected));f.db.prepare('UPDATE tx_retention SET allowed=0 WHERE source_key=?').run(key);a.equal(await f.run(expected),null);f.db.prepare('UPDATE tx_retention SET allowed=1 WHERE source_key=?').run(key);a.equal(await f.run(expected,p=>{f.db.exec('DELETE FROM tx_event');return p}),null);a.equal(await f.run(expected),null);
});
test('empty period requires independent exact proof; replay, revoked scope, cancellation and missing authority deny',async t=>{
 const f=fixture(t);let saved;const empty=await f.run([],p=>{saved=p;return p});a.deepEqual(empty.completions,[]);const changed={startUtc:new Date(Date.parse(f.w.startUtc)+1).toISOString(),endUtc:f.w.endUtc};a.equal(await f.run([],()=>saved,changed),null);a.equal(await f.run([],()=>null),null);const controller=new AbortController();controller.abort();a.equal(await f.run([],p=>p,f.w,f.b,controller.signal),null);f.db.exec('UPDATE auth_session SET revoked=1');a.equal(await f.run([]),null);
});
test('over-capacity completion history does not masquerade as a partial report',async t=>{const f=fixture(t);f.source('task-a');for(let i=1;i<=201;i++)f.event(i,'task-a');a.equal(await f.run([]),null);});
