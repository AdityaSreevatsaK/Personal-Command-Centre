// New canonical-only path, using exact hosted migration DDL and existing executor.
// Local SQLite D1-shaped port; not native/remote proof or actual owner authority.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {executeD1Productivity}=require('../.build/apps/api/src/core/productivity-d1');
const {readAdmission,resolveAdmission}=require('../.build/apps/api/src/core/productivity-admission');
const {captureBindingDigest,captureCanonicalBindingDigest}=require('../.build/apps/api/src/core/productivity-attempt-integrity');
const owner='fixture-owner',recipient='fixture-recipient',target='fixture-task',origin='https://fixture.invalid',csrf='synthetic-csrf-012345678901234567890123456789';
const policy={maxAttempts:3,maxContinuations:3,leaseMs:1000,maxBackoffMs:60000},denied={ok:false,code:'UNAVAILABLE'};
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const file of ['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',file),'utf8'));
 const now=Date.now(),expiry=now+60000,authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:expiry-28800000,expiresAtMs:expiry,revoked:false};
 const b={principal:deriveOwnerPrincipal(session,authority,null,now),recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now};a.ok(b.principal);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,authority.issuer,authority.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',session.sessionId,owner,authority.issuer,authority.subject,7,session.issuedAtMs,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(JSON.stringify([owner,'task',target]),owner,recipient,3,1);
 const port=(hooks={})=>({prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){await hooks.before?.(stmts);db.exec('BEGIN IMMEDIATE');let out;try{out=stmts.map(({sql,args})=>{a.ok(args.length<=100);const q=db.prepare(sql);return sql.startsWith('SELECT')?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}}});db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}await hooks.after?.(stmts);return out;}});
 const request=(key)=>new Request(origin+'/api/v1/tasks',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key,'Content-Type':'application/json'},body:JSON.stringify({title:'Synthetic task',due:null,priority:'normal',category:null})});
 const current=()=>({...b,requestNowMs:Date.now()}),exec=(key,p=port())=>executeD1Productivity(p,current(),request(key),target,Date.now,policy,expiry,'canonical-only');
 const receiptKey=(key)=>JSON.stringify([owner,recipient,'POST:task:collection',key]);
 const rows=(table)=>db.prepare('SELECT * FROM tx_'+table+' ORDER BY rowid').all();
 const status=()=>readAdmission(port(),current(),Date.now,expiry,'canonical-only');
 const reconcile=(key)=>resolveAdmission(port(),current(),receiptKey(key),Date.now,expiry,'canonical-only');
 return {db,b,session,expiry,port,exec,rows,status,reconcile,current};
}
test('canonical-only persisted create and exact lost-ACK reconciliation without credential mirror',async t=>{
 const f=fixture(t);a.equal(await f.status(),'clear');
 a.throws(()=>f.db.prepare('UPDATE tx_authority SET session=? WHERE owner=?').run(JSON.stringify(f.session),owner));
 let lost=false;const p=f.port({after(stmts){if(!lost&&stmts.some(s=>s.sql.startsWith('INSERT INTO tx_receipt('))){lost=true;throw Error('lost fixture response')}}});
 a.deepEqual(await f.exec('stable-key',p),denied);a.equal(lost,true);a.equal(f.rows('source').length,1);a.equal(f.rows('attempt')[0].state,'open');a.equal(await f.status(),'blocked');
 a.deepEqual(await f.exec('different-key'),denied);a.equal(f.rows('attempt').length,1);
 a.deepEqual(await f.reconcile('wrong-key'),{status:'unresolved'});
 const row=f.rows('attempt')[0],capture={input:{ownerScope:row.owner,kind:row.kind,id:row.target_id,operation:row.operation,key:row.idem_key,digest:row.digest,expectedRevision:row.expected_revision},recipientScope:row.recipient,authorityEpoch:row.authority_epoch,recoveryEpoch:row.recovery_epoch};
 a.equal(row.capture_binding_digest,await captureCanonicalBindingDigest(capture,f.b,f.session.issuedAtMs));a.equal(row.capture_binding_digest,await captureBindingDigest(capture,f.b,JSON.stringify(f.session)));
 a.deepEqual(await f.reconcile('stable-key'),{status:'committed',receipt:{id:target,kind:'task',revision:1}});
 a.equal(await f.status(),'clear');a.equal(f.rows('receipt').length,1);a.equal(f.rows('event').length,1);a.equal(f.rows('outbox').length,1);a.equal(f.rows('authority')[0].mutation_epoch,1);a.equal(f.rows('authority')[0].session,null);a.equal(f.rows('authority')[0].authority,null);
 f.db.prepare('UPDATE tx_retention SET allowed=0').run();a.deepEqual(await f.reconcile('stable-key'),{status:'unresolved'});
});
test('canonical-only revocation blocks admission and receipt before mutation',async t=>{
 const f=fixture(t);f.db.prepare('UPDATE auth_session SET revoked=1').run();a.equal(await f.status(),'blocked');a.deepEqual(await f.exec('denied-key'),denied);a.equal(f.rows('attempt').length,0);a.equal(f.rows('source').length,0);a.deepEqual(await f.reconcile('denied-key'),{status:'unresolved'});
});

test('canonical route resolves only exact original retained receipt, never replays a lost ACK',async t=>{
 const f=fixture(t),{createProductivityWriteRoute}=require('../.build/apps/api/src/core/productivity-write-route'),{createApplication}=require('../.build/apps/api/src/core/application'),{createHash}=require('node:crypto');
 const original='route-original',operation='POST:task:collection';
 const digest=createHash('sha256').update(JSON.stringify([null,[['category',null],['due',null],['kind','task'],['priority','normal'],['title','Synthetic task']]])).digest('hex');
 let lost=false;const db=f.port({after(stmts){if(!lost&&stmts.some(s=>s.sql.startsWith('INSERT INTO tx_receipt('))){lost=true;throw Error('lost response')}}});
 a.deepEqual(await f.exec(original,db),denied);a.equal(lost,true);a.equal(f.rows('attempt')[0].state,'open');
 let allowed=false,exact=false,proofCalls=0;
 const current=async()=>({...f.current(),scopeExpiresAtMs:f.expiry});
 const route=createProductivityWriteRoute({db,policy,canonicalOnly:true,available:async()=>false,authorize:async()=>{throw Error('recovery must never allocate')},receiptAuthority:async(c,x)=>{
  proofCalls++;if(!allowed||x.key!==original||x.operation!==operation)return null;
  return {owner,recipient,sessionId:c.principal.sessionId,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,operation,key:original,targetId:target,revision:1,digest:exact?digest:'0'.repeat(64),proofId:'independent-fixture-proof',deadlineMs:f.expiry};
 }},current);
 const app=createApplication({origin,verify:current,preferences:{read:async()=>null},assets:async()=>new Response(null),features:{productivity:{enabled:true,read:route.status,mutate:route.mutate,reconcile:route.reconcile}}});
 const req=(key=original,token=csrf)=>app.fetch(new Request(origin+'/api/v1/productivity/reconcile',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':token,'Idempotency-Key':key,'X-PCC-Productivity-Operation':operation}}));
 a.equal((await req(original,'wrong')).status,403);a.equal(proofCalls,0);
 a.equal((await req()).status,503);a.equal(f.rows('attempt')[0].state,'open');
 allowed=true;a.equal((await req('wrong-key')).status,503);a.equal((await req()).status,503);a.equal(f.rows('attempt')[0].state,'open');
 exact=true;const res=await req();a.equal(res.status,200);a.deepEqual(await res.json(),{ok:true,data:{id:target,kind:'task',revision:1}});
 a.equal(f.rows('attempt')[0].state,'committed');a.equal(f.rows('receipt').length,1);a.equal(f.rows('source').length,1);a.equal(f.rows('event').length,1);a.equal(f.rows('outbox').length,1);a.equal(f.rows('authority')[0].mutation_epoch,1);
 allowed=false;a.equal((await req()).status,503);a.equal(f.rows('source').length,1);
});

test('canonical write issuer receives exact decoded command fingerprint before durable admission',async t=>{
 const f=fixture(t),{createProductivityWriteRoute}=require('../.build/apps/api/src/core/productivity-write-route'),{createHash}=require('node:crypto');
 const current=async()=>({...f.current(),scopeExpiresAtMs:f.expiry});
 let calls=0,wrong=true;
 const digest=createHash('sha256').update(JSON.stringify([null,[['category',null],['due',null],['kind','task'],['priority','normal'],['title','Synthetic task']]])).digest('hex');
 const port={db:f.port(),policy,canonicalOnly:true,available:async()=>true,authorize:async()=>{throw Error('legacy issuer must not be used')},authorizeCaptured:async(c,x,input)=>{
  calls++;a.deepEqual(x,{kind:'task',id:null,method:'POST'});a.equal(input.digest,digest);a.equal(input.operation,'POST:task:collection');a.equal(input.expectedRevision,null);a.equal(input.ownerScope,owner);a.equal(Object.keys(input).length,7);a.equal(Object.isFrozen(input),true);a.equal(f.rows('attempt').length,0);
  return {owner,recipient,sessionId:c.principal.sessionId,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,kind:x.kind,method:x.method,id:target,proofId:'fixture-captured-proof',deadlineMs:f.expiry,operation:input.operation,key:wrong?'other-key':input.key,digest:input.digest,expectedRevision:input.expectedRevision};
 }};
 const route=createProductivityWriteRoute(port,current);
 const request=key=>new Request(origin+'/api/v1/tasks',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key,'Content-Type':'application/json'},body:JSON.stringify({title:'Synthetic task',due:null,priority:'normal',category:null})});
 a.equal((await route.mutate(request('original'),await current(),'fixture')).status,503);a.equal(calls,1);a.equal(f.rows('attempt').length,0);
 wrong=false;const response=await route.mutate(request('original'),await current(),'fixture');a.equal(response.status,201);a.deepEqual(await response.json(),{ok:true,data:{id:target,kind:'task',revision:1}});a.equal(calls,2);
 a.equal(f.rows('attempt')[0].idem_key,'original');a.equal(f.rows('attempt')[0].digest,digest);a.equal(f.rows('receipt').length,1);
});

test('explicit ordinary primary policy mounts actual canonical task CRUD and receipt across route recreation',async t=>{
 const f=fixture(t),{createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
 const c=()=>({...f.current(),scopeExpiresAtMs:f.expiry});
 const config={mode:'owner-read-only',origin:'https://fixture-pcc.pages.dev',ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2};
 const raw=JSON.stringify({...config,mode:'owner-primary-tasks-v1',cursorKeyHex:'ab'.repeat(32)});
 const p=parseOwnerPrimaryPolicy(raw,config);a.ok(p);a.equal(parseOwnerPrimaryPolicy(raw,{...config,recoveryEpoch:4}),null);a.equal(parseOwnerPrimaryPolicy(raw,{...config,mode:'synthetic-read-only'}),null);
 const cursor=await ownerPrimaryCursorKey(p),mount=(db=f.port())=>createOwnerPrimaryProductivity(db,p,cursor,async()=>c(),Date.now);
 const headers=(key,rev)=>({Origin:config.origin,'X-CSRF-Token':csrf,'Idempotency-Key':key,'Content-Type':'application/json',...(rev?{'If-Match':'"'+rev+'"'}:{})});
 const create=(key)=>new Request(config.origin+'/api/v1/tasks',{method:'POST',headers:headers(key),body:JSON.stringify({title:'Ordinary task',due:null,priority:'normal',category:null})});
 const list=()=>new Request(config.origin+'/api/v1/tasks?limit=25');
 let route=mount();a.deepEqual(await (await route.read(list(),c(),'x')).json(),{ok:true,data:{items:[],nextCursor:null}});
 const malformed=new Request(config.origin+'/api/v1/tasks',{method:'POST',headers:headers('malformed'),body:JSON.stringify({title:'',due:null,priority:'normal',category:null})});
 a.equal((await route.mutate(malformed,c(),'x')).status,503);a.equal(f.rows('attempt').length,0);a.equal(f.rows('retention').length,1);
 const res=await route.mutate(create('owner-create'),c(),'x');a.equal(res.status,201);const item=(await res.json()).data;
 route=mount();const found=(await (await route.read(list(),c(),'x')).json()).data.items;a.equal(found.length,1);a.equal(found[0].id,item.id);
 const patch=new Request(config.origin+'/api/v1/tasks/'+item.id,{method:'PATCH',headers:headers('owner-complete',1),body:JSON.stringify({op:'complete'})});a.equal((await route.mutate(patch,c(),'x')).status,200);
 const duplicate=new Request(config.origin+'/api/v1/tasks/'+item.id,{method:'PATCH',headers:headers('owner-noop',2),body:JSON.stringify({op:'complete'})});a.equal((await route.mutate(duplicate,c(),'x')).status,503);a.equal(f.rows('attempt').length,2);
 const receipt=()=>new Request(config.origin+'/api/v1/productivity/reconcile',{method:'POST',headers:{Origin:config.origin,'X-CSRF-Token':csrf,'Idempotency-Key':'owner-complete','X-PCC-Productivity-Operation':'PATCH:task:'+item.id}});
 a.deepEqual(await (await mount().reconcile(receipt(),c(),'x')).json(),{ok:true,data:{id:item.id,kind:'task',revision:2}});
 const del=new Request(config.origin+'/api/v1/tasks/'+item.id,{method:'DELETE',headers:headers('owner-delete',2)});a.equal((await route.mutate(del,c(),'x')).status,200);a.equal((await (await mount().read(list(),c(),'x')).json()).data.items.length,0);
 a.equal(f.rows('receipt').length,3);a.equal(f.rows('authority')[0].mutation_epoch,3);
 f.db.prepare('UPDATE tx_authority SET enabled=0').run();a.equal((await route.read(list(),c(),'x')).status,503);a.equal((await route.mutate(create('blocked'),c(),'x')).status,503);
});

test('primary due reminders reflect committed ordinary tasks and goals, not delivered receipts',async t=>{
 const f=fixture(t),{createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
 const c=()=>({...f.current(),scopeExpiresAtMs:f.expiry}),config={mode:'owner-read-only',origin:'https://fixture-pcc.pages.dev',ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2},base={...config,mode:'owner-primary-tasks-v1',cursorKeyHex:'ab'.repeat(32)};
 const absent=parseOwnerPrimaryPolicy(JSON.stringify(base),config),p=parseOwnerPrimaryPolicy(JSON.stringify({...base,dueReminders:true}),config);a.ok(absent&&p);a.equal(parseOwnerPrimaryPolicy(JSON.stringify({...base,dueReminders:false}),config),null);
 const cursor=await ownerPrimaryCursorKey(p),mount=(policy=p,db=f.port())=>createOwnerPrimaryProductivity(db,policy,cursor,async()=>c(),Date.now),req=()=>new Request(config.origin+'/api/v1/notifications?limit=25');
 a.equal(mount(absent).reminders,undefined);
 const due=new Date(Date.now()-86400000).toISOString(),future=new Date(Date.now()+3*86400000).toISOString();
 const headers=(key,rev)=>({Origin:config.origin,'X-CSRF-Token':csrf,'Idempotency-Key':key,'Content-Type':'application/json',...(rev?{'If-Match':'"'+rev+'"'}:{})});
 async function add(kind,key,date){const res=await mount().mutate(new Request(config.origin+'/api/v1/'+kind+'s',{method:'POST',headers:headers(key),body:JSON.stringify({title:key,due:date,priority:'normal',category:null})}),c(),'x');a.equal(res.status,201);return (await res.json()).data;}
 const task=await add('task','due-task',due),goal=await add('goal','due-goal',due);await add('task','future-task',future);
 const before=f.rows('authority')[0].mutation_epoch,receiptCount=f.rows('receipt').length,read=async(route=mount())=>{const r=await route.reminders(req(),c(),'x');a.equal(r.status,200);return (await r.json()).data;};
 const daily=async(route=mount())=>{const response=await route.reminders(new Request(config.origin+'/api/v1/automation/getDailyOverview'),c(),'x');a.equal(response.status,200);return (await response.json()).data;};
 const summary=await daily();a.equal(summary.mode,'daily-overview-v1');a.equal(summary.overdue,2);a.equal(summary.dueToday,0);a.equal(summary.upcomingCount,1);a.equal(summary.highPriorityCount,0);a.equal(summary.priorities.length,2);a.equal(summary.upcoming[0].title,'future-task');
 a.equal((await mount().reminders(new Request(config.origin+'/api/v1/automation/getDailyOverview?unexpected=true'),c(),'x')).status,404);
 let view=await read();a.equal(view.mode,'derived-due-v1');a.equal(view.total,2);a.deepEqual(view.items.map(x=>[x.category,x.id,x.state]),[['goal',goal.id,'overdue'],['task',task.id,'overdue']]);a.ok(view.items.every(x=>!Object.hasOwn(x,'readAt')));
 a.equal(f.rows('authority')[0].mutation_epoch,before);a.equal(f.rows('receipt').length,receiptCount);
 const complete=new Request(config.origin+'/api/v1/tasks/'+task.id,{method:'PATCH',headers:headers('complete-due-task',1),body:JSON.stringify({op:'complete'})});a.equal((await mount().mutate(complete,c(),'x')).status,200);
 view=await read();a.equal(view.total,1);a.equal(view.items[0].id,goal.id);a.equal((await daily()).overdue,1);
 let changed=false;const racing=f.port({after(stmts){if(!changed&&stmts.some(s=>s.sql.includes('LEFT JOIN tx_source s'))){changed=true;f.db.prepare('UPDATE tx_authority SET mutation_epoch=mutation_epoch+1').run();}}});
 a.equal((await mount(p,racing).reminders(req(),c(),'x')).status,503);a.equal(changed,true);
 f.db.prepare('UPDATE auth_session SET revoked=1').run();a.equal((await mount().reminders(req(),c(),'x')).status,503);
});
