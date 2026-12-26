// Encrypted task and goal text over the owner's real write and read path in SQLite:
// before and after the switch, without the right key, converting older rows, and saves
// that meet a conversion.
// All data is synthetic; every private word below contains "zebra".
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
const owner='fixture-owner',recipient='fixture-recipient',origin='https://fixture.pages.dev',csrf='synthetic-csrf-012345678901234567890123456789';
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8');
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])db.exec(sql('hosted-pilot/'+n));
 const now=Date.now(),expiry=now+600000,authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:expiry-28800000,expiresAtMs:expiry,revoked:false},principal=deriveOwnerPrincipal(session,authority,null,now);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,authority.issuer,authority.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',session.sessionId,owner,authority.issuer,authority.subject,7,session.issuedAtMs,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 // `race` runs once, just before the first batch that holds a statement starting with its text.
 const race={text:null,work:null};
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){if(race.text!==null&&list.some(x=>x.text.startsWith(race.text))){race.text=null;await race.work();}db.exec('BEGIN IMMEDIATE');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const config={mode:'owner-read-only',origin,ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2},policy=parseOwnerPrimaryPolicy(JSON.stringify({...config,mode:'owner-primary-tasks-v1',cursorKeyHex:'12'.repeat(32),dueReminders:true}),config),cursor=await ownerPrimaryCursorKey(policy);
 // Slightly in the past: the SQLite clock can trail Date.now by a few milliseconds.
 const clock=()=>Date.now()-50,context=()=>({principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:clock(),scopeExpiresAtMs:expiry});
 const planner=box=>{
  const handler=createOwnerPrimaryProductivity(D1,policy,cursor,async()=>context(),clock,box);
  return async(method,target,{body,match,key,operation}={})=>{
   const route=target==='productivity/reconcile'?handler.reconcile:target.startsWith('notifications')?handler.reminders:method==='GET'?handler.read:handler.mutate;
   const r=await route(new Request(origin+'/api/v1/'+target,{method,headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key??crypto.randomUUID(),...(operation?{'X-PCC-Productivity-Operation':operation}:{}),...(match?{'If-Match':'"'+match+'"'}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),context(),'fixture-correlation');
   const reply=await r.json();return {status:r.status,data:reply.data,item:reply.item};
  };
 };
 // Everything the database holds, in every table.
 const dump=()=>JSON.stringify(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name+'"').all()]));
 // True or false, so that a failing test does not print the whole database.
 const holds=text=>dump().includes(text);
 return {db,planner,dump,holds,race:(text,work)=>Object.assign(race,{text,work}),on:()=>db.exec(sql('optional/0019_task_sealing.sql')),right:await createPrivateRecordBox('ab'.repeat(32)),wrong:await createPrivateRecordBox('cd'.repeat(32))};
}
const due=new Date(Date.now()-3600000).toISOString(),form=title=>({title:'zebra '+title,due,priority:'high',category:'zebra category'});
const titles=async call=>[...(await call('GET','tasks?limit=25')).data.items,...(await call('GET','goals?limit=25')).data.items].map(x=>x.title).sort();
const plainDigests=async bodies=>Promise.all(bodies.map(async([expected,body])=>Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from(JSON.stringify([expected,Object.keys(body).sort().map(k=>[k,body[k]])])))).toString('hex')));
test('after the switch no table holds task text or a testable digest of it, and plain and sealed items work together',async t=>{
 const f=await fixture(t),call=f.planner(f.right),old=(await call('POST','tasks',{body:form('before')})).data;
 a.ok(f.holds('zebra before'),'a key alone changes nothing');
 a.ok(f.holds((await plainDigests([[null,{...form('before'),kind:'task'}]]))[0]));
 f.on();
 const key='fixture-lost-reply',added=await call('POST','tasks',{key,body:{...form('after'),repeat:'day/1//'}}),task=added.data,goal=(await call('POST','goals',{body:form('goal')})).data;
 a.equal(added.item.title,'zebra after');
 a.equal((await call('PATCH','goals/'+goal.id,{match:1,body:{op:'milestone',id:'m1',title:'zebra milestone',done:false}})).item.milestones[0].title,'zebra milestone');
 a.deepEqual(await titles(call),['zebra after','zebra before','zebra goal']);
 // Homepage and reminders read the same mixed list.
 a.equal((await call('GET','productivity/getDailyPriorities')).status,200);
 a.deepEqual((await call('GET','notifications?limit=25')).data.items.map(x=>x.title).sort(),['zebra after','zebra before','zebra goal']);
 // A lost answer is found by its key, and the key cannot save twice.
 a.deepEqual((await call('POST','productivity/reconcile',{key,operation:'POST:task:collection'})).data,{id:task.id,kind:'task',revision:1});
 a.notEqual((await call('POST','tasks',{key,body:{...form('after'),repeat:'day/1//'}})).status,201);
 // A repeating task still moves on when it is ticked, and an older item is sealed when it changes.
 const moved=await call('PATCH','tasks/'+task.id,{match:1,body:{op:'complete'}});a.equal(moved.item.status,'open');a.ok(moved.item.due>due);
 a.equal((await call('PATCH','tasks/'+old.id,{match:1,body:{op:'complete'}})).status,200);
 a.equal((await call('DELETE','goals/'+goal.id,{match:2})).status,200);
 a.ok(!f.holds('zebra')&&!f.holds('day/1'));
 for(const digest of await plainDigests([[null,{...form('after'),repeat:'day/1//',kind:'task'}],[null,{...form('goal'),kind:'goal'}],[1,{op:'complete'}]]))a.ok(!f.holds(digest));
 // What makes an older release refuse a sealed item instead of changing it.
 const {payload}=f.db.prepare('SELECT payload FROM tx_source LIMIT 1').get();a.deepEqual(Object.keys(JSON.parse(payload)),['sealedBy','sealed','deleted','item']);
 // Removing the switch does not bring the text back.
 f.db.exec('DROP TABLE task_sealing');a.equal((await call('PATCH','tasks/'+old.id,{match:2,body:{op:'reopen'}})).status,200);a.ok(!f.holds('zebra'));
});
test('a missing or wrong key refuses a save before anything is reserved and never shows a sealed task as missing',async t=>{
 const f=await fixture(t),right=f.planner(f.right),none=f.planner(null),wrong=f.planner(f.wrong);
 const plain=(await none('POST','tasks',{body:form('plain')})).data;a.ok(plain,'no key is needed before the switch');
 f.on();
 const refused=async(call,...changes)=>{const before=f.dump();for(const [method,target,options] of changes)a.equal((await call(method,target,options)).status,409);a.ok(f.dump()===before);a.equal((await call('GET','productivity/write-status')).data.writable,false);};
 const add=['POST','tasks',{body:form('refused')}],tick=['PATCH','tasks/'+plain.id,{match:1,body:{op:'complete'}}];
 await refused(none,add,tick);a.deepEqual(await titles(none),['zebra plain']);
 const sealed=(await right('POST','tasks',{body:form('sealed')})).data;
 for(const call of [none,wrong]){
  await refused(call,add,tick,['PATCH','tasks/'+sealed.id,{match:1,body:{op:'complete'}}]);
  for(const target of ['tasks?limit=25','tasks/'+sealed.id,'productivity/getDailyPriorities'])a.equal((await call('GET',target)).status,503);
 }
 f.db.exec('DROP TABLE task_sealing');await refused(none,add);
 a.equal((await right(...tick)).status,200);a.deepEqual(await titles(right),['zebra plain','zebra sealed']);
});
test('older rows are converted in resumable steps that never race a save, and can be opened again for a rollback',async t=>{
 const f=await fixture(t),call=f.planner(f.right),made=[],lost='fixture-old-reply';
 for(let i=0;i<17;i++)made.push((await call('POST','tasks',{body:form('old '+i),...(i?{}:{key:lost})})).data);
 await call('DELETE','tasks/'+made[3].id,{match:1});
 const goal=(await call('POST','goals',{body:form('goal')})).data;await call('PATCH','goals/'+goal.id,{match:1,body:{op:'milestone',id:'m1',title:'zebra milestone',done:true}});
 const names=await titles(call),step=async(method,part,after=0,by=call)=>(await by(method,'productivity/sealing?part='+part+'&after='+after)).data;
 a.equal((await step('POST','items')).ready,0,'nothing to do before the switch');
 f.on();const before=f.dump();
 a.deepEqual(await step('GET','items'),{switch:'on',part:'items',ready:15,problems:0,changed:0,next:15});a.equal((await step('GET','items',15)).ready,3);a.ok(f.dump()===before,'a dry run writes nothing');
 // An unsettled save holds every step back; so does a key that cannot open a note.
 f.db.exec("UPDATE tx_attempt SET state='open' WHERE rowid=1");a.equal((await call('POST','productivity/sealing?part=items')).status,503);f.db.exec("UPDATE tx_attempt SET state='committed'");a.ok(f.dump()===before);
 f.db.exec(sql('optional/0011_private_records.sql'));f.db.prepare("INSERT INTO private_record VALUES(?,'note','n1',1,1,1,0,'k',?)").run(owner,await f.right.seal({owner,kind:'note',id:'n1',revision:1},{title:'Sample'}));
 a.equal((await f.planner(f.wrong)('POST','productivity/sealing?part=items')).status,503);a.ok(f.holds('zebra old 0'));
 // Stopped after one page: both forms are readable, and starting again finishes the rest.
 a.equal((await step('POST','items')).changed,15);a.deepEqual(await titles(call),names);
 a.deepEqual([(await step('POST','items')).changed,(await step('POST','items')).ready],[3,0]);a.ok(!f.holds('zebra'));
 const [digest]=await plainDigests([[null,{...form('old 0'),kind:'task'}]]);a.ok(f.holds(digest));
 for(let after=0;after!==null;)({next:after}=await step('POST','digests',after));
 a.ok(!f.holds(digest));a.deepEqual([(await step('GET','digests')).ready,(await step('GET','digests')).problems],[0,0]);
 a.deepEqual((await call('POST','productivity/reconcile',{key:lost,operation:'POST:task:collection'})).data,{id:made[0].id,kind:'task',revision:1},'an old receipt is still found');
 a.equal((await call('PATCH','tasks/'+made[1].id,{match:1,body:{op:'complete'}})).status,200);a.equal((await call('PATCH','tasks/'+made[3].id,{match:2,body:{op:'restore'}})).item.title,'zebra old 3');
 // Switch off, then open everything again: what an older release can read.
 f.db.exec('DROP TABLE task_sealing');a.equal((await step('POST','items')).changed,15);a.equal((await step('POST','items')).changed,3);
 a.ok(!f.holds('sealedBy'));a.deepEqual(await titles(f.planner(null)),[...names,'zebra old 3'].sort());
});
test('a save and a conversion that meet never lose the edit, whichever is first',async t=>{
 const f=await fixture(t),call=f.planner(f.right),tasks=[];
 for(let i=0;i<3;i++)tasks.push((await call('POST','tasks',{body:form('old '+i)})).data);
 f.on();const convert=()=>call('POST','productivity/sealing?part=items'),edit=(i,title)=>call('PATCH','tasks/'+tasks[i].id,{match:1,body:{op:'edit',...form(title)}});
 const met=[];
 // An edit commits after the conversion has read its rows and before it writes them.
 f.race('INSERT INTO tx_batch_guard',async()=>met.push((await edit(0,'edited 0')).status));a.equal((await convert()).status,200);
 a.deepEqual(await titles(call),['zebra edited 0','zebra old 1','zebra old 2']);a.ok(!f.holds('zebra'));
 // The other way round: opened again, then converted just before an edit reserves, and refused once it has.
 f.db.exec('DROP TABLE task_sealing');await convert();a.ok(f.holds('zebra old 1'));f.on();
 f.race('INSERT INTO tx_attempt',async()=>met.push((await convert()).status));a.equal((await edit(1,'edited 1')).status,200);
 f.db.exec('DROP TABLE task_sealing');await convert();f.on();
 f.race('INSERT INTO tx_batch_guard',async()=>met.push((await convert()).status));a.equal((await edit(2,'edited 2')).status,200);
 a.deepEqual(met,[200,200,503]);a.deepEqual(await titles(call),['zebra edited 0','zebra edited 1','zebra edited 2']);
});
test('an item too long to store sealed stays as it is, holds back no other item and never leaves a save open',async t=>{
 const f=await fixture(t),call=f.planner(f.right),long=(await call('POST','goals',{body:form('long')})).data;await call('POST','tasks',{body:form('short')});
 const row=JSON.parse(f.db.prepare("SELECT payload FROM tx_source WHERE kind='goal'").get().payload);
 // Each lone surrogate takes six bytes as JSON: this fits as plain text and not once sealed.
 row.milestones=Array.from({length:46},(_,i)=>({id:'m'+i,title:'\ud800'.repeat(200),done:false}));f.db.prepare("UPDATE tx_source SET payload=? WHERE kind='goal'").run(JSON.stringify(row));
 f.on();const {data}=await call('POST','productivity/sealing?part=items');a.deepEqual([data.changed,data.problems],[1,1]);a.ok(!f.holds('zebra short')&&f.holds('zebra long'));
 a.equal((await call('PATCH','goals/'+long.id,{match:1,body:{op:'complete'}})).status,409);
 a.deepEqual((await call('GET','productivity/write-status')).data,{writable:true});a.deepEqual(await titles(call),['zebra long','zebra short']);
});
