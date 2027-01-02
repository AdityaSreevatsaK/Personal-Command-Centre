// The to-do for a day without steps, over the real planner, Wellness and email paths in SQLite.
// All data is synthetic.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
const {createWellnessRecords}=require('../.build/apps/api/src/core/wellness-records');
const {stepsArrived}=require('../.build/apps/api/src/modules/notifications/steps-reminder');
const {handleTaskDigest,readTaskEmailConfig,TASK_DIGEST_PATH}=require('../.build/apps/api/src/modules/notifications/task-digest');
const {projectDailyPriorities}=require('../.build/packages/shared-core/daily-overview');
const {dueTasks,nextDueMoment}=require('../.build/apps/web/src/modules/productivity/due-notices');
const owner='fixture-owner',recipient='fixture-recipient',origin='https://fixture.pages.dev',csrf='synthetic-csrf-012345678901234567890123456789',token='ab'.repeat(32);
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8'),DAY=86400000;
const dayOf=ms=>new Date(ms+330*60000).toISOString().slice(0,10),at=(day,time)=>Date.parse(day+'T'+time+':00+05:30');
// Two days ago in India, and the email of the morning after it. Both are safely in the past.
const day=dayOf(Date.now()-2*DAY),morning=at(dayOf(Date.now()-DAY),'07:05');
const label=x=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}).format(Date.parse(x));
function mailServer(){
 const messages=[];
 return {messages,connect:async()=>{
  let out,data=false;const say=x=>out.enqueue(new TextEncoder().encode(x+'\r\n'));
  return {readable:new ReadableStream({start(c){out=c;say('220 ready');}}),close:async()=>{},writable:new WritableStream({write(chunk){
   const text=new TextDecoder().decode(chunk);if(data){data=false;messages.push(text);say('250 ok');return;}
   const verb=text.split(/[ \r]/)[0];if(verb==='DATA')data=true;
   say({EHLO:'250-server\r\n250 AUTH PLAIN',AUTH:'235 ok',DATA:'354 go',QUIT:'221 bye'}[verb]??'250 ok');
  }})};
 }};
}
const plain=message=>Buffer.from(/text\/plain[^]*?\r\n\r\n([^]*?)\r\n--/.exec(message)[1],'base64').toString();
async function fixture(t,{sealing=false,wellness=true}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','hosted-pilot/0003_mvp_read_storage.sql','hosted-pilot/0004_mvp_write_storage.sql','optional/0020_task_email_slot.sql',...(wellness?['optional/0012_wellness_records.sql']:[]),...(sealing?['optional/0019_task_sealing.sql']:[])])db.exec(sql(n));
 const now=Date.now(),expiry=now+600000,authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:expiry-28800000,expiresAtMs:expiry,revoked:false},principal=deriveOwnerPrincipal(session,authority,null,now);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,authority.issuer,authority.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',session.sessionId,owner,authority.issuer,authority.subject,7,session.issuedAtMs,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 const reads=[],D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){reads.push(...list.map(x=>x.text));db.exec('BEGIN IMMEDIATE');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const config={mode:'owner-read-only',origin,ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2},policy=parseOwnerPrimaryPolicy(JSON.stringify({...config,mode:'owner-primary-tasks-v1',cursorKeyHex:'12'.repeat(32)}),config);
 const box=await createPrivateRecordBox('ab'.repeat(32)),clock=()=>Date.now()-50,context=()=>({principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:clock(),scopeExpiresAtMs:expiry});
 const planner=createOwnerPrimaryProductivity(D1,policy,await ownerPrimaryCursorKey(policy),async()=>context(),clock,box),records=createWellnessRecords(D1,box,clock,dates=>stepsArrived({db:D1,policy,box},dates,clock()));
 const send=async(handler,method,target,body,match)=>{const r=await handler(new Request(origin+'/api/v1/'+target,{method,headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':crypto.randomUUID(),'Content-Type':'application/json',...(match?{'If-Match':'"'+match+'"'}:{})},...(body?{body:JSON.stringify(body)}:{})}),context(),'fixture-correlation');return [r.status,(await r.json()).data];};
 const email=async(server,when=morning)=>{
  const env={PCC_TASK_EMAIL_SCHEDULER_TOKEN:token,PCC_TASK_EMAIL_SENDER:'sender@example.test',PCC_TASK_EMAIL_APP_PASSWORD:'abcdefghijklmnop',PCC_TASK_EMAIL_RECIPIENT:'owner@example.test'};
  const r=await handleTaskDigest(new Request(origin+TASK_DIGEST_PATH,{method:'POST',headers:{Authorization:'Bearer '+token}}),{origin,config:readTaskEmailConfig(env),policy,db:D1,box:async()=>box,connect:server.connect,clock:()=>when});
  return [r.status,await r.text()];
 };
 const profiles=[];
 if(wellness)for(const [i,name] of ['Asha','Ravi'].entries()){const id='p'+(i+1);profiles.push(id);db.prepare('INSERT INTO wellness_profile VALUES(?,?,?,1,?)').run(owner,id,i+1,await box.seal({owner,kind:'health-profile',id,revision:1},{name}));}
 const revision=(id,date)=>db.prepare('SELECT revision FROM wellness_record WHERE profile=? AND id=?').get(id,date.slice(0,7))?.revision??0;
 return {db,reads,email,tasks:async()=>(await send(planner.read,'GET','tasks?limit=25'))[1].items,
  change:(method,id,match,body)=>send(planner.mutate,method,'tasks/'+id,body,match),add:form=>send(planner.mutate,'POST','tasks',form),
  steps:(id,date,steps)=>send(records.mutate,'PUT','health/wellness',{command:'save-day',profileId:id,day:{date,weightG:steps===null?70000:null,steps},expected:revision(id,date)})};
}
for(const sealing of [false,true])test('a day without steps becomes one to-do in the same email and ticks itself off when they are saved'+(sealing?', with planner encryption on':''),async t=>{
 const f=await fixture(t,{sealing}),server=mailServer(),title='Enter steps for '+label(day)+': Asha and Ravi';
 // A weight alone is not steps.
 a.equal((await f.steps('p1',day,null))[0],200);
 for(let i=0;i<3;i++)a.deepEqual(await f.email(server),[204,'']);
 a.equal(server.messages.length,1);a.ok(plain(server.messages[0]).includes('TODAY\r\n- Today: '+title+'\r\n'));
 const [item,...others]=await f.tasks();
 a.deepEqual([item.title,item.due,item.priority,item.status,others.length],[title,new Date(at(dayOf(morning),'23:59')+59999).toISOString(),'normal','open',0]);
 // It has no time, so no message says that it is due, up to the last millisecond of its day.
 const {today}=projectDailyPriorities([item],morning,3);a.deepEqual([today.items.map(x=>x.id),dueTasks(today.items,{},Date.parse(item.due),'shown'),nextDueMoment(today.items,{},morning)],[[item.id],[],Infinity]);
 a.equal(JSON.stringify(f.db.prepare('SELECT * FROM tx_source').all()).includes('Asha'),!sealing);
 a.equal((await f.steps('p1',day,8200))[0],200);a.equal((await f.tasks())[0].status,'open','one profile is still missing');
 a.equal((await f.steps('p2',day,0))[0],200);
 const [done]=await f.tasks();a.deepEqual([done.status,done.revision],['complete',2]);
 // The owner's own changes still work on it.
 a.equal((await f.change('PATCH',done.id,2,{op:'reopen'}))[0],200);
});
test('only the profile without steps is named, and a to-do that the owner deleted or ticked does not come back',async t=>{
 for(const [method,body] of [['DELETE'],['PATCH',{op:'complete'}]]){
  const f=await fixture(t),server=mailServer();await f.steps('p1',day,9000);
  await f.email(server);const [item]=await f.tasks();a.equal(item.title,'Enter steps for '+label(day)+': Ravi');
  a.equal((await f.change(method,item.id,1,body))[0],200);
  await f.email(server);await f.email(server,morning+11*3600000);
  a.equal(f.db.prepare('SELECT COUNT(*) AS n FROM tx_source').get().n,1);a.equal((await f.tasks()).filter(x=>x.status==='open').length,0);
 }
 const f=await fixture(t),server=mailServer();await f.steps('p1',day,9000);await f.steps('p2',day,7000);
 await f.email(server);a.deepEqual([(await f.tasks()).length,server.messages.length],[0,0]);
});
for(const sealing of [false,true])test('a to-do that the owner edited, reopened or made repeating is left alone at every later call and save'+(sealing?', with planner encryption on':''),async t=>{
 const edit=(item,change)=>({op:'edit',title:item.title,due:item.due,priority:item.priority,category:null,...change});
 for(const changes of [item=>[edit(item,{title:'Ask about the steps'})],()=>[{op:'complete'},{op:'reopen'}],item=>[edit(item,{repeat:'day/1//'})]]){
  const f=await fixture(t,{sealing}),server=mailServer(),row=()=>({...f.db.prepare('SELECT revision,payload FROM tx_source ORDER BY rowid').get()});
  await f.email(server);const [item]=await f.tasks();let revision=1;
  for(const body of changes(item))a.equal((await f.change('PATCH',item.id,revision++,body))[0],200);
  const kept=row();a.equal(kept.revision,revision);
  for(const id of ['p1','p2'])a.equal((await f.steps(id,day,8000))[0],200);
  for(const hours of [0,11,24,35])await f.email(server,morning+hours*3600000);
  // The later days' own reminders are other rows.
  a.deepEqual(row(),kept);
 }
});
test('a claimed slot checks nothing more, and the next slot ticks off what was settled in between',async t=>{
 const f=await fixture(t),server=mailServer(),first=()=>f.db.prepare('SELECT revision,payload FROM tx_source ORDER BY rowid').get();
 await f.email(server);
 // Steps that no Wellness save announces, as when they are stored while the to-do is being added.
 f.db.exec('CREATE TABLE kept AS SELECT * FROM tx_source');
 for(const id of ['p1','p2'])await f.steps(id,day,8000);
 f.db.exec('UPDATE tx_source SET revision=(SELECT revision FROM kept),payload=(SELECT payload FROM kept)');
 f.reads.length=0;await f.email(server,morning+2*3600000);
 a.deepEqual([first().revision,f.reads.filter(x=>/wellness|tx_source/.test(x)).length,server.messages.length],[1,0,1]);
 await f.email(server,morning+11*3600000);
 a.deepEqual([first().revision,JSON.parse(first().payload).status],[2,'complete']);
});
test('the missed day is the day before in India, and nothing is added before 7 AM',async t=>{
 const f=await fixture(t),titles=()=>f.db.prepare("SELECT json_extract(payload,'$.title') AS x FROM tx_source ORDER BY rowid").all().map(({x})=>x);
 // 06:59 and 07:00 IST on 1 January, then 23:59 IST that day and 07:00 on the next: the UTC day differs from the one in India.
 await f.email(mailServer(),at('2026-01-01','06:59'));a.deepEqual(titles(),[]);
 await f.email(mailServer(),at('2026-01-01','07:00'));await f.email(mailServer(),at('2026-01-01','23:59'));a.deepEqual(titles(),['Enter steps for 31 Dec: Asha and Ravi']);
 await f.email(mailServer(),at('2026-01-02','07:00'));a.deepEqual(titles().slice(1),['Enter steps for 1 Jan: Asha and Ravi']);
});
test('a fault in the check adds nothing and never stops the email or a Wellness save',async t=>{
 const due={title:'Ordinary task',due:new Date(morning+3600000).toISOString(),priority:'normal',category:null};
 const broken=async(options,breakIt)=>{
  const f=await fixture(t,options),server=mailServer();a.equal((await f.add(due))[0],201);await breakIt(f);
  a.deepEqual(await f.email(server),[204,'']);a.equal(server.messages.length,1);a.ok(plain(server.messages[0]).includes('Ordinary task'));a.ok(!plain(server.messages[0]).includes('Enter steps'));return f;
 };
 await broken({wellness:false},()=>{});
 // A record that cannot be opened is not a missing one.
 await broken({},async f=>{await f.steps('p1',day,9000);f.db.exec("UPDATE wellness_record SET sealed=substr(sealed,1,length(sealed)-4)||'AAAA'");});
 // A save of the owner that is under way is left alone.
 const f=await broken({},f=>f.db.exec("UPDATE tx_attempt SET state='open'"));
 a.equal((await f.steps('p1',day,9000))[0],200);
});
