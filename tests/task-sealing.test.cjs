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
  return async(method,target,{body,stream,headers,match,key,operation,ticks}={})=>{
   const route=target==='productivity/reconcile'?handler.reconcile:target.startsWith('notifications')?handler.reminders:method==='GET'?handler.read:handler.mutate;
   const r=await route(new Request(origin+'/api/v1/'+target,{method,headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key??crypto.randomUUID(),...(operation?{'X-PCC-Productivity-Operation':operation}:{}),...(ticks?{'X-PCC-Daily-Priorities':ticks}:{}),...(match?{'If-Match':'"'+match+'"'}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:stream?{body:stream,duplex:'half'}:{})}),context(),'fixture-correlation');
   const reply=await r.json();return {status:r.status,data:reply.data,item:reply.item};
  };
 };
 // Everything the database holds, in every table.
 const dump=()=>JSON.stringify(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name+'"').all()]));
 // True or false, so that a failing test does not print the whole database.
 const holds=text=>dump().includes(text);
 // A note sealed with this key, which the conversion wants as proof.
 const note=async box=>{db.exec(sql('optional/0011_private_records.sql'));db.prepare("INSERT INTO private_record VALUES(?,'note','n1',1,1,1,0,'k',?)").run(owner,await box.seal({owner,kind:'note',id:'n1',revision:1},{title:'Sample'}));};
 return {db,planner,dump,holds,note,race:(text,work)=>Object.assign(race,{text,work}),on:()=>db.exec(sql('optional/0019_task_sealing.sql')),right:await createPrivateRecordBox('ab'.repeat(32)),wrong:await createPrivateRecordBox('cd'.repeat(32))};
}
// Changes one character of the ciphertext.
const damage=payload=>{const x=JSON.parse(payload),at=x.sealed.length-9;x.sealed=x.sealed.slice(0,at)+(x.sealed[at]==='A'?'B':'A')+x.sealed.slice(at+1);return JSON.stringify(x);};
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
test('a task with the longest checklist is stored, read, ticked and moved to its next date, plain and sealed',async t=>{
 const f=await fixture(t),call=f.planner(f.right);
 const milestones=Array.from({length:50},(_,i)=>({id:String(i).padStart(128,'m'),title:'zebra'+'\u20ac'.repeat(195),done:false})),body={...form('steps'),repeat:'day/1//',milestones};
 for(const sealed of [false,true]){
  if(sealed){for(const {id} of (await call('GET','tasks?limit=25')).data.items)f.db.prepare("UPDATE tx_source SET payload=json_set(payload,'$.title','Sample','$.category',NULL,'$.milestones',json('[]')) WHERE id=?").run(id);f.on();}
  const made=await call('POST','tasks',{body}),target='tasks/'+made.data.id;
  a.equal(made.status,201);a.equal(made.item,undefined,'longer than the page reads in the reply to a save');
  a.deepEqual((await call('GET',target)).data.milestones,milestones);a.equal(f.holds('zebra'),!sealed);
  a.equal((await call('PATCH',target,{match:1,body:{op:'milestone',...milestones[1],done:true}})).status,200);
  a.deepEqual((await call('GET','tasks?limit=25')).data.items.find(x=>x.id===made.data.id).milestones.filter(m=>m.done).map(m=>m.id),[milestones[1].id]);
  a.equal((await call('PATCH',target,{match:2,body:{op:'complete'}})).status,200);
  const {data}=await call('GET',target);a.ok(data.status==='open'&&data.due>due);a.deepEqual(data.milestones,milestones);
  a.equal((await call('PATCH',target,{match:3,body:{op:'milestone-remove',id:milestones[0].id}})).status,200);
 }
});
// Workerd hands over the empty body of a browser DELETE as a stream that is not null.
test('a task and a goal are deleted with an empty body stream, before and after the switch, and a real body is refused',async t=>{
 const f=await fixture(t),call=f.planner(f.right),stream=text=>new ReadableStream({start(c){if(text)c.enqueue(new TextEncoder().encode(text));c.close();}});
 for(const sealed of [false,true]){
  if(sealed)f.on();
  for(const kind of ['tasks','goals'])for(const headers of [{'Content-Length':'0'},{'Transfer-Encoding':'chunked'}]){
   const target=kind+'/'+(await call('POST',kind,{body:form('delete')})).data.id,before=f.dump();
   a.equal((await call('DELETE',target,{match:1,headers,stream:stream('{}')})).status,503);a.ok(f.dump()===before,'a refused delete reserves nothing');
   a.equal((await call('DELETE',target,{match:1,headers,stream:stream()})).status,200);a.equal((await call('GET',target)).status,404);
  }
 }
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
// The release branch does not hold this guide, so this runs on master only.
const GUIDE=path.join(__dirname,'../docs/operations/BACKUP-WAY-BACK.md');
test('the command of the guide for a lost key frees the planner and keeps the dates',{skip:!fs.existsSync(GUIDE)&&'the guide is not on this branch'},async t=>{
 const f=await fixture(t),right=f.planner(f.right),wrong=f.planner(f.wrong);
 const plain=(await right('POST','tasks',{body:form('plain')})).data;a.equal((await right('PATCH','tasks/'+plain.id,{match:1,body:{op:'complete'}})).status,200);
 f.on();const sealed=(await right('POST','tasks',{body:form('sealed')})).data;a.equal((await wrong('GET','tasks?limit=25')).status,503);
 const [,lost]=/--command "(UPDATE tx_source [^"]+)"/.exec(fs.readFileSync(GUIDE,'utf8'));f.db.exec(lost);
 a.deepEqual((await wrong('GET','tasks?limit=25')).data.items.map(x=>[x.title,x.due,x.status]).sort(),[['Text lost',due,'open'],['zebra plain',due,'complete']]);
 a.equal((await wrong('POST','tasks',{body:form('new')})).status,201);a.equal((await wrong('PATCH','tasks/'+sealed.id,{match:1,body:{op:'complete'}})).status,200);
});
test('older rows are converted in resumable steps that never race a save, and can be opened again for a rollback',async t=>{
 const f=await fixture(t),call=f.planner(f.right),made=[],lost='fixture-old-reply',found={problems:0,changed:0,problemItems:[]};
 for(let i=0;i<17;i++)made.push((await call('POST','tasks',{body:form('old '+i),...(i?{}:{key:lost})})).data);
 await call('DELETE','tasks/'+made[3].id,{match:1});
 const goal=(await call('POST','goals',{body:form('goal')})).data;await call('PATCH','goals/'+goal.id,{match:1,body:{op:'milestone',id:'m1',title:'zebra milestone',done:true}});
 const names=await titles(call),step=async(method,part,after=0,by=call)=>(await by(method,'productivity/sealing?part='+part+'&after='+after)).data;
 a.equal((await step('POST','items')).ready,0,'nothing to do before the switch');
 f.on();let before=f.dump();
 // Nothing proves the key yet, so a dry run says so and nothing is converted.
 const {keyId,...tried}=await step('GET','items');a.deepEqual(tried,{switch:'on',part:'items',ready:15,next:15,done:false,keyProven:false,...found});a.match(keyId,/^[a-f0-9]{32}$/);
 for(const part of ['items','digests'])a.equal((await call('POST','productivity/sealing?part='+part)).status,409);a.ok(f.dump()===before);
 await f.note(f.right);before=f.dump();a.equal((await step('GET','items')).keyProven,true);
a.equal((await step('GET','items',15)).ready,3);a.ok((await step('GET','digests')).ready>0);a.ok(f.dump()===before,'a dry run writes nothing');
 // An unsettled save holds every step back; so does a key that cannot open a note.
 f.db.exec("UPDATE tx_attempt SET state='open' WHERE rowid=1");a.equal((await call('POST','productivity/sealing?part=items')).status,503);f.db.exec("UPDATE tx_attempt SET state='committed'");a.ok(f.dump()===before);
 a.equal((await f.planner(f.wrong)('POST','productivity/sealing?part=items')).status,503);a.ok(f.holds('zebra old 0'));
 // Stopped after one page: both forms are readable, and starting again finishes the rest.
 a.equal((await step('POST','items')).changed,15);a.deepEqual(await titles(call),names);
 a.deepEqual([(await step('POST','items')).changed,(await step('POST','items')).ready],[3,0]);a.ok(!f.holds('zebra'));
 const [digest]=await plainDigests([[null,{...form('old 0'),kind:'task'}]]);a.ok(f.holds(digest));
 a.equal((await step('GET','digests')).done,false);for(let after=0;after!==null;)({next:after}=await step('POST','digests',after));
 a.ok(!f.holds(digest));for(const part of ['items','digests','check'])a.deepEqual(await step('GET',part),{switch:'on',part,ready:0,next:null,done:true,keyId,keyProven:true,...found});
 a.deepEqual((await call('POST','productivity/reconcile',{key:lost,operation:'POST:task:collection'})).data,{id:made[0].id,kind:'task',revision:1},'an old receipt is still found');
 a.equal((await call('PATCH','tasks/'+made[1].id,{match:1,body:{op:'complete'}})).status,200);a.equal((await call('PATCH','tasks/'+made[3].id,{match:2,body:{op:'restore'}})).item.title,'zebra old 3');
 // An earlier save without its receipt, and an item whose text is damaged, are found and named.
 const {receipt_key:gone,digest:kept}=f.db.prepare("SELECT receipt_key,digest FROM tx_attempt WHERE target_id=? AND operation LIKE 'DELETE%'").get(made[3].id),receipt=f.db.prepare('SELECT * FROM tx_receipt WHERE record_key=?').get(gone);
 f.db.prepare('DELETE FROM tx_receipt WHERE record_key=?').run(gone);f.db.prepare('UPDATE tx_attempt SET digest=? WHERE receipt_key=?').run(digest,gone);
 const orphan=await step('GET','digests');a.deepEqual([orphan.done,orphan.problems,orphan.problemItems],[false,1,[{kind:'task',id:made[3].id}]]);
 f.db.prepare('UPDATE tx_attempt SET digest=? WHERE receipt_key=?').run(kept,gone);f.db.prepare('INSERT INTO tx_receipt VALUES(?,?,?,?,?,?)').run(...Object.values(receipt));
 // A receipt without its attempt is in no page of saves, so the last page names it, also after a POST.
 const saved=f.db.prepare('SELECT * FROM tx_attempt WHERE receipt_key=?').get(gone),named=[{kind:'task',id:made[3].id}];f.db.prepare('DELETE FROM tx_attempt WHERE receipt_key=?').run(gone);
 for(const method of ['GET','POST']){const alone=await step(method,'digests');a.deepEqual([alone.done,alone.ready,alone.problemItems],[false,0,named]);}
 f.db.prepare(`INSERT INTO tx_attempt VALUES(${Object.keys(saved).fill('?').join(',')})`).run(...Object.values(saved));a.equal((await step('GET','digests')).done,true);
 const whole=f.db.prepare('SELECT payload FROM tx_source WHERE id=?').get(made[2].id).payload,store=payload=>f.db.prepare('UPDATE tx_source SET payload=? WHERE id=?').run(payload,made[2].id);
 store(damage(whole));const bad=await step('GET','check');a.deepEqual([bad.done,bad.problemItems],[false,[{kind:'task',id:made[2].id}]]);store(whole);
 // Switch off, then open everything again: what an older release can read. No note is needed.
 f.db.exec('DELETE FROM private_record');
 f.db.exec('DROP TABLE task_sealing');a.equal((await step('POST','items')).changed,15);a.equal((await step('POST','items')).changed,3);
 a.ok(!f.holds('sealedBy'));a.deepEqual(await titles(f.planner(null)),[...names,'zebra old 3'].sort());
});
test('a key that does not open the note never seals, says so in a dry run, and can still open its own items again',async t=>{
 const f=await fixture(t),old=f.planner(f.right),call=f.planner(f.wrong);
 await f.note(f.right);await old('POST','tasks',{body:form('plain')});f.on();
 // The key was replaced: the old note stays locked, and a new item is sealed with the new key.
 a.equal((await call('POST','tasks',{body:form('new')})).status,201);const before=f.dump(),keyIds=[];
 for(const part of ['items','digests','check']){const {status,data}=await call('GET','productivity/sealing?part='+part);a.deepEqual([status,data.keyProven],[200,false]);keyIds.push(data.keyId);}
 a.equal(new Set(keyIds).size,1);for(const part of ['items','digests'])a.equal((await call('POST','productivity/sealing?part='+part)).status,503);a.ok(f.dump()===before);
 f.db.exec('DROP TABLE task_sealing');a.equal((await old('POST','productivity/sealing?part=items')).status,503,'another key opens nothing');
 const {data}=await call('POST','productivity/sealing?part=items');a.deepEqual([data.switch,data.changed,data.problems,data.keyProven],['off',1,0,false]);
 a.ok(!f.holds('sealedBy'));a.deepEqual(await titles(f.planner(null)),['zebra new','zebra plain']);
});
test('homepage and reminders open only the sealed items they show, and answer exactly as for plain ones',async t=>{
 const f=await fixture(t),call=f.planner(f.right),at=days=>new Date(Date.now()+days*86400000).toISOString(),stamp=at(-30);
 const add=(id,change)=>{const x={ownerScope:owner,id,kind:'task',title:'zebra '+id,due:null,priority:'normal',category:null,status:'open',deleted:false,revision:2,createdAt:stamp,updatedAt:stamp,generation:null,milestones:[],...change},key=JSON.stringify([owner,x.kind,id]);
  f.db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,2,NULL,?)').run(key,owner,x.kind,id,JSON.stringify(x));f.db.prepare('INSERT INTO tx_retention VALUES(?,?,?,3,1)').run(key,owner,recipient);};
 for(let i=0;i<30;i++)add('late-'+i,{due:at(-1-i%7),priority:['low','normal','high'][i%3],...(i%5?{}:{repeat:'day/1///2026-01-01'})});
 for(let i=0;i<6;i++){add('soon-'+i,{due:at(2+i%3)});add('ticked-'+i,{status:'complete',updatedAt:new Date().toISOString()});}
 add('far',{due:at(40)});add('undated',{});add('old',{status:'complete',due:at(-3)});
 const milestones=done=>[{id:'m1',title:'zebra first',done:true},{id:'m2',title:'zebra second',done}];
 for(let i=0;i<7;i++)add('goal-'+i,{kind:'goal',due:at(i-1.5),milestones:milestones(i%3===0)});add('goal-far',{kind:'goal',due:at(40),milestones:milestones(false)});
 // A checklist of a task, due too late for the short lists of the earlier forms.
 add('steps',{due:at(6.5),milestones:milestones(false)});
 const answers=async()=>{const out=[];for(const [target,ticks] of [['productivity/getDailyPriorities','2'],['productivity/getDailyPriorities','1'],['notifications?limit=25'],['productivity/getDailyPriorities','3']]){const {status,data}=await call('GET',target,{ticks});a.equal(status,200);delete data.observedAt;out.push(data);}return out;};
 const plain=await answers();a.deepEqual([plain[0].overdue.total,plain[0].milestones.total,plain[0].done.total,plain[2].items.length,plain[3].overdue.items.length],[32,5,6,25,32]);
 const store=(id,change)=>{const {payload}=f.db.prepare('SELECT payload FROM tx_source WHERE id=?').get(id);f.db.prepare('UPDATE tx_source SET payload=? WHERE id=?').run(change(payload),id);return ()=>f.db.prepare('UPDATE tx_source SET payload=? WHERE id=?').run(payload,id);};
 f.on();await f.note(f.right);a.equal((await call('POST','productivity/sealing?part=items')).data.changed,15);a.deepEqual(await answers(),plain,'both forms together');
 while((await call('POST','productivity/sealing?part=items')).data.changed);a.ok(!f.holds('zebra'));a.deepEqual(await answers(),plain,'all sealed');
 // Damaged text matters only where the item is shown; the readable fields and the key always do.
 const homepage=async(by=call)=>(await by('GET','productivity/getDailyPriorities')).status,hidden=['far','undated','old','goal-far'];
 const undo=hidden.map(id=>store(id,damage));a.deepEqual(await answers(),plain);a.equal((await call('GET','tasks/far')).status,503);undo.forEach(x=>x());
 const shown=store(plain[0].overdue.items[0].id,damage);a.equal(await homepage(),503);shown();
 for(const change of [x=>{x.item.due='soon';},x=>{x.item.revision=9;},x=>{x.item.extra=1;}]){const back=store('far',payload=>{const x=JSON.parse(payload);change(x);return JSON.stringify(x);});a.equal(await homepage(),503);back();}
 f.db.exec("DELETE FROM tx_source WHERE id<>'far'");a.deepEqual([await homepage(),await homepage(f.planner(f.wrong)),await homepage(f.planner(null))],[200,503,503]);
});
test('a save and a conversion that meet never lose the edit, whichever is first',async t=>{
 const f=await fixture(t),call=f.planner(f.right),tasks=[];
 for(let i=0;i<3;i++)tasks.push((await call('POST','tasks',{body:form('old '+i)})).data);
 f.on();await f.note(f.right);const convert=()=>call('POST','productivity/sealing?part=items'),edit=(i,title)=>call('PATCH','tasks/'+tasks[i].id,{match:1,body:{op:'edit',...form(title)}});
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
test('a save that broke off holds back converting and opening again, unseen in write-status, until a sample task settles it',async t=>{
 const f=await fixture(t),call=f.planner(f.right),convert=async()=>{const {status,data}=await call('POST','productivity/sealing?part=items');return [status,data?.changed];};
 const sample=async()=>{const {status,data}=await call('POST','tasks',{body:form('sample')});a.equal(status,201);a.equal((await call('DELETE','tasks/'+data.id,{match:1})).status,200);};
 const breakOff=async()=>{f.race('INSERT INTO tx_batch_guard',async()=>{throw Error('lost');});a.equal((await call('POST','tasks',{body:form('broken')})).status,503);a.equal((await call('GET','productivity/write-status')).data.writable,true);};
 await call('POST','tasks',{body:form('old')});await f.note(f.right);f.on();
 await breakOff();a.deepEqual(await convert(),[503,undefined]);await sample();a.deepEqual(await convert(),[200,1]);a.ok(!f.holds('zebra old'));
 await breakOff();f.db.exec('DROP TABLE task_sealing');a.deepEqual(await convert(),[503,undefined]);
 await sample();a.equal((await convert())[0],200);a.ok(!f.holds('sealedBy'));a.deepEqual(await titles(f.planner(null)),['zebra old']);
});
test('an item too long to store sealed stays as it is, holds back no other item and never leaves a save open',async t=>{
 const f=await fixture(t),call=f.planner(f.right),long=(await call('POST','goals',{body:form('long')})).data;await call('POST','tasks',{body:form('short')});
 const row=JSON.parse(f.db.prepare("SELECT payload FROM tx_source WHERE kind='goal'").get().payload);
 // Each lone surrogate takes six bytes as JSON: this fits as plain text and not once sealed.
 row.milestones=Array.from({length:46},(_,i)=>({id:'m'+i,title:'\ud800'.repeat(200),done:false}));f.db.prepare("UPDATE tx_source SET payload=? WHERE kind='goal'").run(JSON.stringify(row));
 f.on();await f.note(f.right);const {data}=await call('POST','productivity/sealing?part=items');a.deepEqual([data.changed,data.problems],[1,1]);a.ok(!f.holds('zebra short')&&f.holds('zebra long'));
 a.equal((await call('PATCH','goals/'+long.id,{match:1,body:{op:'complete'}})).status,409);
 a.deepEqual((await call('GET','productivity/write-status')).data,{writable:true});a.deepEqual(await titles(call),['zebra long','zebra short']);
});
