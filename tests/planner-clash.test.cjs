// Two people changing the same planner item, over the owner's real write and read path
// in SQLite. All data is synthetic.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {controllerLegacyClientPath}=require('../.build/packages/shared-core/controller-routes');
const {readNewer,createProductivityClient,createProductivityDispatch}=require('../.build/apps/web/src/modules/productivity/client');
const {createScopedProductivityWrite,WriteRefused}=require('../.build/apps/web/src/core/scoped-write');
const {createHomeProductivityClient}=require('../.build/apps/web/src/modules/productivity/quick-add');
const {createHomeTaskActions}=require('../.build/apps/web/src/modules/productivity/task-actions');
const {prepareImport,executeImport,rollbackImport}=require('../.build/apps/web/src/modules/productivity/migration');
const {lookUpSave,createAddKeys}=require('../.build/apps/web/src/modules/productivity/save-lookup');
const {clashText,rebaseForm}=require('../.build/apps/web/src/modules/productivity/task-moves');
const {quickWaits}=require('./quick-waits.cjs');
const owner='fixture-owner',recipient='fixture-recipient',origin='https://fixture.pages.dev',csrf='synthetic-csrf-012345678901234567890123456789';
const signal=new AbortController().signal,DUE='2027-01-05T18:29:59.999Z';
// With a box, encryption of planner text is on.
async function fixture(t,box=null){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8'));
 if(box)db.exec(fs.readFileSync(path.join(__dirname,'../migrations/optional/0019_task_sealing.sql'),'utf8'));
 const now=Date.now(),expiry=now+600000,authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:expiry-28800000,expiresAtMs:expiry,revoked:false},principal=deriveOwnerPrincipal(session,authority,null,now);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,authority.issuer,authority.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',session.sessionId,owner,authority.issuer,authority.subject,7,session.issuedAtMs,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){await net.before?.(list.map(x=>x.text).join('\n'),list.length);db.exec('BEGIN IMMEDIATE');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const config={mode:'owner-read-only',origin,ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2},policy=parseOwnerPrimaryPolicy(JSON.stringify({...config,mode:'owner-primary-tasks-v1',cursorKeyHex:'12'.repeat(32),migrationRecovery:true}),config);
 // Slightly in the past: the SQLite clock can trail Date.now by a few milliseconds.
 const clock=()=>Date.now()-50-net.behind,context=()=>({principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:clock(),scopeExpiresAtMs:expiry});
 const handler=createOwnerPrimaryProductivity(D1,policy,await ownerPrimaryCursorKey(policy),async()=>net.signedOut?null:context(),clock,box);
 // `before` runs ahead of each database trip, so a test can change something between two of them.
 const net={sent:0,lose:null,before:null,signedOut:false,behind:0};
 const transport=async(url,init)=>{
  const target=controllerLegacyClientPath(url,init.method),reconcile=target==='/api/v1/productivity/reconcile',write=init.method!=='GET'&&!reconcile,headers=new Headers(init.headers);
  if(write)net.sent++;
  if(write&&net.lose==='before')throw Error('network');
  if(init.method!=='GET')headers.set('Origin',origin);
  const reply=await (reconcile?handler.reconcile:write?handler.mutate:handler.read)(new Request(origin+target,{method:init.method,headers,...(init.body?{body:init.body}:{})}),context(),'fixture-correlation');
  if(write&&net.lose==='after')throw Error('network');return reply;
 };
 const feature={verifyFeature:async()=>true,invalidate(){},canAccess:()=>true,csrfFor:()=>csrf,subscribe:()=>()=>{}};
 const other=createHomeProductivityClient(feature,'other',()=>{},transport,()=>true),get=id=>other.get('task',id,signal);
 const task=async title=>get((await other.create('task',{title,due:DUE,priority:'normal',category:null})).id);
 const read=async path=>{const r=await handler.read(new Request(origin+'/api/v1/productivity/'+path),context(),'fixture-correlation');return {status:r.status,data:(await r.json()).data};};
 const lookUp=async(operation,key)=>(await handler.reconcile(new Request(origin+'/api/v1/productivity/reconcile',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key,'X-PCC-Productivity-Operation':operation}}),context(),'fixture-correlation')).status;
 return {db,net,transport,other,get,task,read,lookUp,mine:createHomeTaskActions(feature,'mine',transport)};
}
test('a change someone else got in front of is refused by the server, is named as a clash and can be made again at once',async t=>{
 const {net,other,get,task,mine}=await fixture(t),opened=await task('Sample');
 await other.change(opened,{op:'edit',title:'Changed elsewhere',due:DUE,priority:'high',category:null});
 net.sent=0;
 a.equal(await mine.tick(opened),'changed');a.equal(net.sent,1,'never sent twice');
 const newer=await readNewer(other,opened,signal);a.deepEqual([newer.title,newer.status,newer.revision],['Changed elsewhere','open',2]);
 a.deepEqual([mine.getSnapshot().phase,mine.getSnapshot().changed],['changed',1]);
 a.equal(await mine.tick(await get(opened.id)),'saved');
 const done=await get(opened.id);a.deepEqual([done.title,done.status,done.revision,net.sent],['Changed elsewhere','complete',3,2]);
 // Deleted elsewhere is a clash too, except for putting back what was deleted.
 const gone=await task('Deleted elsewhere');await other.remove(gone);net.sent=0;
 a.equal(await mine.tick(gone),'changed');a.equal(await readNewer(other,gone,signal),null);a.equal(net.sent,1);
 a.equal(await mine.send({...gone,revision:2},{op:'restore'}),'saved');
});
test('a lost answer stays unconfirmed and is only looked up, and a save turned away by an unsettled change is certain to have saved nothing',async t=>{
 const {db,net,other,get,task,mine}=await fixture(t);
 for(const lose of ['before','after']){
  const opened=await task('Lost '+lose);net.sent=0;net.lose=lose;
  a.equal(await mine.tick(opened),'unconfirmed');a.equal(await mine.tick(opened),'refused','blocked until it is checked');
  net.lose=null;a.equal(await mine.check(),lose==='after');a.equal(net.sent,1,'never sent twice');
  a.equal((await get(opened.id)).status,lose==='after'?'complete':'open');
 }
 // A change that contradicts its own receipt blocks every other, and neither a tick nor an add leaves anything behind.
 const opened=await task('Blocked'),rows=()=>['tx_attempt','tx_retention','tx_source','tx_receipt'].map(x=>db.prepare('SELECT COUNT(*) n FROM '+x).get().n);
 db.exec("UPDATE tx_attempt SET state='open',digest='"+'0'.repeat(64)+"' WHERE rowid=(SELECT MAX(rowid) FROM tx_attempt)");const before=rows();
 a.equal(await mine.tick(opened),'refused');await a.rejects(other.create('task',{title:'Blocked add',due:null,priority:'normal',category:null}),{reason:'blocked'});
 a.deepEqual(rows(),before);
});
const uncertain=error=>!(error instanceof WriteRefused);
test('a save overtaken between two of its own steps has saved nothing for certain and leaves nothing open',async t=>{
 const {db,net,other,get,task,mine}=await fixture(t),opened=await task('Overtaken'),count=(table,where='1')=>db.prepare('SELECT COUNT(*) n FROM '+table+' WHERE '+where).get().n;
 // Another device saves the item after the first check and before the reservation.
 net.before=async text=>{if(!text.includes('INSERT INTO tx_attempt'))return;net.before=null;await other.change(opened,{op:'edit',title:'Theirs',due:DUE,priority:'normal',category:null});};
 a.equal(await mine.tick(opened),'changed');a.equal(count('tx_attempt',"state='open'"),0,'a stale save must not block later ones');
 a.equal(await mine.tick(await get(opened.id)),'saved');
 // Another save turns an add away, then settles before the reason is read.
 db.exec("UPDATE tx_attempt SET state='open' WHERE rowid=(SELECT MAX(rowid) FROM tx_attempt)");const items=count('tx_source'),attempts=count('tx_attempt');
 net.before=text=>{if(text.includes('AS revision,'))db.exec("UPDATE tx_attempt SET state='committed'");};
 const add=()=>other.create('task',{title:'Added',due:null,priority:'normal',category:null});
 await a.rejects(add(),{reason:'blocked'});a.deepEqual([count('tx_source'),count('tx_attempt')],[items,attempts]);
 net.before=null;await add();a.equal(count('tx_source'),items+1);
});
test('a save counts only once it is settled and the last check has passed, and a used key never hears that nothing was saved',async t=>{
 const {db,net,other,get,task,mine}=await fixture(t),last=(text,size)=>size===1&&text.startsWith('SELECT 1 AS ok WHERE');
 // The owner's access ends after the save or the refusal, just before the answer is sent.
 for(const [end,restore] of [[()=>db.exec('UPDATE tx_authority SET enabled=0'),()=>db.exec('UPDATE tx_authority SET enabled=1')],[()=>{net.signedOut=true;},()=>{net.signedOut=false;}]]){
  const opened=await task('Ended'),during=async work=>{let ended=false;net.before=(...x)=>{if(last(...x)){ended=true;end();}};await a.rejects(work,uncertain);net.before=null;restore();a.ok(ended);};
  await during(()=>other.change(opened,{op:'complete'}));a.equal((await get(opened.id)).revision,2);
  await during(()=>other.change(opened,{op:'complete'}));
  db.exec("UPDATE tx_attempt SET state='open' WHERE rowid=(SELECT MAX(rowid) FROM tx_attempt)");
  await during(()=>other.create('task',{title:'Blocked',due:null,priority:'normal',category:null}));db.exec("UPDATE tx_attempt SET state='committed'");
 }
 // Stored, but not settled: the receipt does not match when the save is finalised.
 const opened=await task('Unsettled'),{digest}=db.prepare('SELECT digest FROM tx_receipt LIMIT 1').get();
 let kept;net.before=text=>{if(!text.startsWith('UPDATE tx_attempt'))return;net.before=null;kept=db.prepare('SELECT record_key,digest FROM tx_receipt ORDER BY rowid DESC LIMIT 1').get();db.prepare('UPDATE tx_receipt SET digest=? WHERE record_key=?').run(digest,kept.record_key);};
 a.equal(await mine.tick(opened),'unconfirmed');a.notEqual(kept.digest,digest);
 db.prepare('UPDATE tx_receipt SET digest=? WHERE record_key=?').run(kept.digest,kept.record_key);a.equal(await mine.check(),true);
 // The same delivery twice, as an add and as a change.
 const attempt={key:'fixture-repeated',signal},form={title:'Twice',due:null,priority:'normal',category:null},added=await other.create('task',form,attempt);
 await a.rejects(other.create('task',form,attempt),uncertain);
 const item=await get(added.id);await other.change(item,{op:'complete'},attempt);await a.rejects(other.change(item,{op:'complete'},attempt),uncertain);
});
test('only the two exact refusals tell the browser that nothing was saved',async()=>{
 const send=(status,code,scope=[true,true])=>createScopedProductivityWrite({verify:async()=>scope.shift(),csrf:()=>csrf,invalidate(){}},async()=>Response.json({ok:false,error:{code}},{status}))('/api/v1/tasks/x',{method:'DELETE',headers:{'Idempotency-Key':'fixture-key','If-Match':'"1"','X-CSRF-Token':csrf}});
 await a.rejects(send(412,'PRECONDITION_FAILED'),{reason:'changed'});await a.rejects(send(409,'CONFLICT'),{reason:'blocked'});
 for(const [status,code,scope] of [[503,'UNAVAILABLE'],[500,'CONFLICT'],[404,'NOT_FOUND'],[409,'UNAVAILABLE'],[412,'CONFLICT'],[409,'CONFLICT',[true,false]]])await a.rejects(send(status,code,scope),uncertain,status+' '+code);
});
test('typed changes are kept over a newer version, and fields left alone follow it',()=>{
 const opened={id:'x',kind:'task',title:'Sample',due:DUE,priority:'normal',category:null,status:'open',revision:1,milestones:[],repeat:'day/1///5'};
 const form={title:'Typed',due:DUE,priority:'normal',category:null,repeat:'day/1//'};
 a.deepEqual(rebaseForm(form,opened,{...opened,title:'Theirs',due:null,priority:'high',category:'Home',revision:2,repeat:undefined}),{title:'Typed',due:null,priority:'high',category:'Home'});
 a.deepEqual(rebaseForm({...form,repeat:'day/2//'},opened,{...opened,revision:2}),{...form,repeat:'day/2//'});
});
test('a clash says that typed text is still here only while it is, whatever was true when the save was sent',()=>{
 for(const found of ['newer','unread']){const clash={id:'x',kind:'goal',found};a.match(clashText(clash,true),/What you typed is still here/);a.match(clashText(clash,false),/nothing was overwritten.*make it again\.$/);a.doesNotMatch(clashText(clash,false),/still here/);}
 a.doesNotMatch(clashText({id:'x',kind:'task',found:'deleted'},true),/still here/);
});
test('signing out asks about a form only while it holds something typed, and never once the form has let go',t=>{
 const {typedOver,holdTab,signOutQuestion}=require('../.build/apps/web/src/core/unsaved-work');
 const had=globalThis.window,page=globalThis.window=new EventTarget();t.after(()=>{if(had===undefined)delete globalThis.window;else globalThis.window=had;});
 a.deepEqual([['',''],['  ',''],['Typed',''],[{title:'Same ',due:null},{title:'Same',due:null}],[{title:'Same',due:DUE},{title:'Same',due:null}]].map(x=>typedOver(...x)),[false,false,true,false,true]);
 // As the workspace asks when Sign out is pressed.
 const question=()=>signOutQuestion(!page.dispatchEvent(new Event('beforeunload',{cancelable:true})));
 a.equal(question(),null);const first=holdTab(),second=holdTab();a.equal(question(),'Some text is not saved yet. Sign out and lose it?');
 first();a.notEqual(question(),null,'the other form still holds');second();a.equal(question(),null);
});
// A save that broke off, or is still on its way, while another one is made. The pauses of the
// settlement run at once. Every trip of the first save can be stopped, or made to wait for the other.
const isReserve=text=>text.includes('INSERT INTO tx_attempt('),isCommit=text=>text.includes('INSERT INTO tx_receipt('),isConfirm=text=>text.startsWith("UPDATE tx_attempt SET state='committed'"),isClear=text=>text.startsWith('DELETE FROM tx_attempt'),isLook=text=>text.includes(' AS settles,');
const plain=title=>({title,due:null,priority:'normal',category:null});
function ledger(db){
 const all=table=>db.prepare('SELECT * FROM tx_'+table+' ORDER BY rowid').all(),count=table=>all(table).length;
 return {open:()=>all('attempt').filter(x=>x.state==='open').map(x=>x.execution_used),
  // Every stored save has exactly one of each, and nothing is left of any other.
  whole(saves){a.deepEqual(['attempt','receipt','event','outbox'].map(count),[saves,saves,saves,saves]);a.equal(all('authority')[0].mutation_epoch,saves);a.equal(count('batch_guard'),0);a.ok(all('attempt').every(x=>x.state==='committed'&&x.execution_used===1));}};
}
test('a save that broke off before it stored anything holds nothing back: reads stay open and the next save clears it',async t=>{
 const waits=quickWaits(t),{db,net,other,get,task,read,mine}=await fixture(t),opened=await task('Broken'),l=ledger(db);
 net.before=text=>{if(isCommit(text)){net.before=null;throw Error('storage');}};
 a.equal(await mine.tick(opened),'unconfirmed');a.deepEqual(l.open(),[0]);
 // The page may only save if these say so, and that save is what clears the attempt. An import keeps waiting.
 a.deepEqual(await read('write-status'),{status:200,data:{writable:true,migrationRecoveryReady:false}});a.equal((await read('getDailyPriorities')).status,200);
 await other.create('task',plain('Next'));a.deepEqual(waits,[1000,1000]);l.whole(2);
 a.deepEqual((await read('write-status')).data,{writable:true,migrationRecoveryReady:true});
 a.equal(await mine.check(),false);a.equal((await get(opened.id)).revision,1);a.equal(await mine.tick(await get(opened.id)),'saved');l.whole(3);
});
test('a stored save whose confirmation was lost is kept once, holds nothing back and can still be looked up',async t=>{
 const waits=quickWaits(t),{db,net,other,get,task,read,mine}=await fixture(t),opened=await task('Stored'),l=ledger(db);
 net.before=text=>{if(isConfirm(text)){net.before=null;throw Error('storage');}};
 a.equal(await mine.tick(opened),'unconfirmed');a.deepEqual(l.open(),[1]);a.equal((await read('write-status')).data.writable,true);
 await other.create('task',plain('Next'));a.deepEqual(waits,[],'nothing to wait for');l.whole(3);
 a.equal(await mine.check(),true);const done=await get(opened.id);a.deepEqual([done.status,done.revision],['complete',2]);
});
test('a stored save can be looked up while a later one is open, but only on its own receipt and in a current session',async t=>{
 quickWaits(t);const {db,net,other,task,mine,lookUp}=await fixture(t),opened=await task('Stored'),l=ledger(db);
 net.before=text=>{if(isConfirm(text)){net.before=null;throw Error('storage');}};
 a.equal(await mine.tick(opened),'unconfirmed');const saved=db.prepare("SELECT operation,idem_key AS key,digest FROM tx_attempt WHERE state='open'").get(),look=()=>lookUp(saved.operation,saved.key);
 // The next save confirms the first one and then breaks off itself.
 net.before=text=>{if(isCommit(text)){net.before=null;throw Error('storage');}};
 await a.rejects(other.create('task',plain('Next')),uncertain);a.deepEqual(l.open(),[0]);
 a.equal(await look(),200);
 // Each of these changes just before the last statement of the look-up, which must see it.
 const receipt=(from,to)=>db.prepare('UPDATE tx_receipt SET digest=? WHERE digest=?').run(to,from),wrong='0'.repeat(64);
 for(const [spoil,restore] of [[()=>receipt(saved.digest,wrong),()=>receipt(wrong,saved.digest)],[()=>db.exec('UPDATE auth_session SET revoked=1'),()=>db.exec('UPDATE auth_session SET revoked=0')]]){
  let spoiled=false;net.before=text=>{if(text.startsWith('SELECT 1 AS committed')){net.before=null;spoiled=true;spoil();}};
  a.equal(await look(),503);a.ok(spoiled);restore();a.equal(await look(),200);
 }
 a.equal(await mine.check(),true);a.deepEqual(l.open(),[0],'the look-up leaves the later save alone');
});
test('a slow save whose attempt was cleared stores nothing at all when it arrives, and is not called saved',async t=>{
 quickWaits(t);const {db,net,other,get,task,mine}=await fixture(t),l=ledger(db);
 // Its commit arrives right after the attempt was cleared, while the other save holds its own, or after that one.
 for(const step of ['cleared','reserved','settled']){
  const opened=await task('Slow '+step),saves=db.prepare('SELECT COUNT(*) n FROM tx_receipt').get().n;let next,late,cleared=false;
  net.before=async text=>{if(!isCommit(text))return;await new Promise(arrive=>{
   net.before=async text=>{if(isClear(text)){cleared=true;return;}if(step==='settled'||!(step==='cleared'?cleared:isCommit(text)))return;net.before=null;arrive();await late;};
   next=other.create('task',plain('Next'));if(step==='settled')next.then(arrive,arrive);});net.before=null;};
  late=mine.tick(opened);a.equal(await late,'unconfirmed');await next;a.equal(cleared,true);
  l.whole(saves+1);const now=await get(opened.id);a.deepEqual([now.status,now.revision],['open',1]);
  a.equal(await mine.check(),false);a.equal(await mine.tick(now),'saved');l.whole(saves+2);
 }
});
test('two saves at once are both stored once, also when the second confirms the first and then reserves',async t=>{
 quickWaits(t);const {db,net,other,get,task,mine}=await fixture(t),l=ledger(db);
 // The second one meets the first between its reservation and its commit, and waits for it.
 const first=await task('First');let next,looked;const seen=new Promise(done=>{looked=done;});
 net.before=async text=>{if(isLook(text))looked();if(isCommit(text)&&!next){next=other.create('task',plain('Second'));await seen;}};
 a.equal(await mine.tick(first),'saved');await next;net.before=null;l.whole(3);a.equal((await get(first.id)).revision,2);
 // The second one marks the first as committed and holds its own reservation when the first confirms.
 const again=await task('Again');let done;
 net.before=async text=>{if(!isConfirm(text))return;
  const reserved=new Promise(held=>{net.before=async text=>{if(!isCommit(text))return;net.before=null;held();await done;};});
  next=other.create('task',plain('Third'));await reserved;};
 done=mine.tick(again);a.equal(await done,'saved');await next;l.whole(6);
 // The first one is stored after the second has found it unused, and just before the second clears it.
 const tight=await task('Tight'),gate=()=>{let open;const passed=new Promise(go=>{open=go;});return {open,passed};},clearing=gate(),stored=gate();next=null;let confirming=false;
 net.before=async text=>{
  if(isCommit(text)&&!next){next=other.create('task',plain('Fourth'));await clearing.passed;}
  else if(isClear(text)){clearing.open();await stored.passed;}
  else if(isConfirm(text)&&!confirming){confirming=true;stored.open();await next;}
 };
 a.equal(await mine.tick(tight),'saved');a.equal(confirming,true);l.whole(9);a.equal((await get(tight.id)).revision,2);
});
test('a save that stored nothing is called not saved only after it can no longer arrive, and the same add keeps its key',async t=>{
 const waits=quickWaits(t),{db,net,other}=await fixture(t),l=ledger(db),form=plain('Added'),steady=()=>performance.now();
 const add=key=>other.create('task',form,{key,signal}),ref=key=>({key,kind:'task',method:'POST',id:null,expectedRevision:1}),look=(key,lostAt)=>lookUpSave(other,ref(key),lostAt,signal);
 // Broken off between its reservation and its commit. Asked too early, the answer is not final.
 net.before=text=>{if(isCommit(text)){net.before=null;throw Error('storage');}};
 await a.rejects(add('reserved'),uncertain);a.deepEqual(await look('reserved',steady()-20000),{state:'not-saved',reserved:true});
 a.equal(waits.length,1);a.ok(waits[0]>9000&&waits[0]<=10000);a.deepEqual(l.open(),[0],'the look-up changes nothing');
 // Never arrived. It arrives while the page still waits, and is then found.
 net.lose='before';await a.rejects(add('late'),uncertain);net.lose=null;let late;
 a.deepEqual(await lookUpSave({...other,reconcile:async(...x)=>{await late;return other.reconcile(...x);}},ref('late'),steady()-20000,signal,()=>{late=add('late');}),{state:'saved',id:(await late).id});l.whole(1);
 // It arrives after "not saved": the same add made again has the same key, so only one is stored.
 net.lose='before';await a.rejects(add('held'),uncertain);net.lose=null;const none=await look('held',steady()-40000);a.deepEqual(none,{state:'not-saved',reserved:false});
 const keys=createAddKeys(()=>'new');keys.notSaved('held',form,none.reserved);a.equal(keys.keyFor(plain('Other')),'new');
 const {id}=await add('held');await a.rejects(add(keys.keyFor(form)),uncertain);a.deepEqual(await look('held',steady()),{state:'saved',id},'a note typed with it can follow under this id');l.whole(2);
 keys.saved();a.equal(keys.keyFor(form),'new');keys.notSaved('reserved',form,true);a.equal(keys.keyFor(form),'new','a key that was used up is not sent again');
 // A stored save whose receipt is gone, and a failed look-up, stay unknown.
 db.exec("DELETE FROM tx_receipt WHERE record_key LIKE '%held%'");a.deepEqual(await look('held',steady()-40000),{state:'unknown'});
 net.signedOut=true;a.deepEqual(await look('never',steady()-40000),{state:'unknown'});
});
test('a save stores nothing later than 15 seconds after it began',async t=>{
 const {db,net,other}=await fixture(t);net.behind=14000;let late=false;
 net.before=async text=>{if(isCommit(text)){net.before=null;late=true;await new Promise(done=>setTimeout(done,1200));}};
 await a.rejects(other.create('task',plain('Slow')),uncertain);
 a.equal(late,true);a.equal(db.prepare('SELECT COUNT(*) n FROM tx_source').get().n,0);a.deepEqual(ledger(db).open(),[0]);
});
test('the limit of 200 counts what exists: deleted items make room, and nothing goes past it',async t=>{
 const {db,other,get,read}=await fixture(t),stamp=new Date(Date.now()-60000).toISOString();
 for(let i=0;i<260;i++){const id='seed-'+String(i).padStart(3,'0'),key=JSON.stringify([owner,'task',id]);
  db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(key,owner,'task',id,1,null,JSON.stringify({ownerScope:owner,id,kind:'task',title:id,due:null,priority:'normal',category:null,status:'open',deleted:i>=199,revision:1,createdAt:stamp,updatedAt:stamp,generation:null,milestones:[]}));
  db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(key,owner,recipient,3,1);}
 const restore=()=>other.change({id:'seed-230',kind:'task',revision:1},{op:'restore'});
 const last=await get((await other.create('task',plain('Number 200'))).id);
 await a.rejects(other.create('task',plain('Too many')),{reason:'full'});await a.rejects(restore(),{reason:'full'});
 a.equal((await other.change(last,{op:'complete'})).revision,2,'an existing item can still change');a.equal((await read('getDailyPriorities')).status,200);
 await other.remove({...last,revision:2});await restore();await a.rejects(other.create('task',plain('Too many')),{reason:'full'});
 a.equal(db.prepare("SELECT COUNT(*) n FROM tx_source WHERE json_extract(payload,'$.deleted')=0").get().n,200);a.equal((await other.create('goal',plain('Another kind'))).revision,1);
});
for(const sealed of [false,true])test('a planner that fills part-way through an import leaves the rollback open, and every other failure still closes changes'+(sealed?', with encryption on':''),async t=>{
 const {db,transport,other}=await fixture(t,sealed?await createPrivateRecordBox('ab'.repeat(32)):null),stamp=new Date(Date.now()-60000).toISOString(),rows=n=>Array.from({length:n},(_,i)=>({kind:'task',title:'Import '+i,due:null,priority:'normal',category:null}));
 for(let i=0;i<198;i++){const id='seed-'+String(i).padStart(3,'0'),key=JSON.stringify([owner,'task',id]);
  db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(key,owner,'task',id,1,null,JSON.stringify({ownerScope:owner,id,kind:'task',title:id,due:null,priority:'normal',category:null,status:'complete',deleted:false,revision:1,createdAt:stamp,updatedAt:stamp,generation:null,milestones:[]}));
  db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(key,owner,recipient,3,1);}
 const gate={enabled:true,migration:true},real=createScopedProductivityWrite({verify:async()=>true,csrf:()=>csrf,invalidate(){}},transport);let write=real,sent=0;
 const batch=createProductivityClient(()=>gate.enabled?csrf:'',createProductivityDispatch({read:transport,write:(...x)=>write(...x),check:async()=>({writable:true,migration:true}),current:()=>gate,deny:()=>{gate.enabled=gate.migration=false;},loseMigration:()=>{gate.migration=false;}},true));
 // Another device takes the last place between the two records.
 write=async(...x)=>{if(++sent===2)await other.create('task',plain('Theirs'));return real(...x);};
 const result=await executeImport(batch,await prepareImport(batch,rows(2),signal),signal);
 a.deepEqual([result.status,result.confirmed.length,result.attempted,gate],['full',1,2,{enabled:true,migration:true}]);
 a.equal(db.prepare("SELECT COUNT(*) n FROM tx_source WHERE payload LIKE '%Import 0%'").get().n,sealed?0:1);
 // A file that no longer fits is turned away before anything is sent.
 sent=9;await a.rejects(prepareImport(batch,rows(2),signal),{kind:'task',full:true});a.equal(sent,9);
 a.equal((await rollbackImport(batch,result,signal)).status,'complete');
 for(const error of ['changed','blocked','unreached'].map(reason=>new WriteRefused(reason)).concat(Error('lost'))){
  gate.enabled=gate.migration=true;write=async()=>{throw error;};
  await a.rejects(batch.create('task',plain('Refused')),error);a.deepEqual(gate,{enabled:false,migration:false},error.reason??'unknown');
 }
});
