// The task email over SQLite and a fake mail server. All data is synthetic.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {handleTaskDigest,readTaskEmailConfig,digestSlot,TASK_DIGEST_PATH}=require('../.build/apps/api/src/modules/notifications/task-digest');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records'),{sealTask}=require('../.build/apps/api/src/core/task-content');

const origin='https://fixture.pages.dev',owner='fixture-owner',recipient='fixture-scope';
const settings={PCC_TASK_EMAIL_SCHEDULER_TOKEN:'ab'.repeat(32),PCC_TASK_EMAIL_SENDER:'sender@example.test',PCC_TASK_EMAIL_APP_PASSWORD:'abcd efgh ijkl mnop',PCC_TASK_EMAIL_RECIPIENT:'owner@example.test'};
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8');
// 07:05 IST on 5 January 2027.
const now=Date.parse('2027-01-05T01:35:00.000Z'),hour=3600000;

// A scripted server: one reply per line, and one for the message itself.
function mailServer(replies={}){
 const sent=[],opened=[],messages=[];
 const connect=async(address,options)=>{
  opened.push({address,options});
  let out,data=false;const encoder=new TextEncoder(),decoder=new TextDecoder(),say=x=>out.enqueue(encoder.encode(x+'\r\n'));
  const readable=new ReadableStream({start(c){out=c;say('220 ready');}});
  const writable=new WritableStream({write(chunk){
   const text=decoder.decode(chunk);sent.push(text);
   if(data){data=false;messages.push(text);if(replies.end==='hang up')out.close();else say(replies.end??'250 ok');return;}
   const verb=text.split(/[ \r]/)[0];
   if(verb==='DATA')data=true;
   say(replies[verb]??{EHLO:'250-server\r\n250 AUTH PLAIN',AUTH:'235 ok',DATA:'354 go',QUIT:'221 bye'}[verb]??'250 ok');
  }});
  return {readable,writable,close:async()=>{}};
 };
 return {connect,sent,opened,messages};
}
function fixture(t,{table=true}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','hosted-pilot/0003_mvp_read_storage.sql','hosted-pilot/0004_mvp_write_storage.sql',...(table?['optional/0020_task_email_slot.sql']:[])])db.exec(sql(n));
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,'fixture-issuer','fixture-subject',7,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 let n=0;
 const task=(title,due,{allowed=1,...change}={})=>{
  const id='item-'+ ++n,at='2027-01-01T00:00:00.000Z',row={ownerScope:owner,id,kind:'task',title,due,priority:'high',category:null,status:'open',deleted:false,revision:1,createdAt:at,updatedAt:at,generation:null,milestones:[],...change},key=JSON.stringify([owner,row.kind,id]);
  db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,1,NULL,?)').run(key,owner,row.kind,id,JSON.stringify(row));
  db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(key,owner,recipient,3,allowed);
 };
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){return list.map(({text,args})=>{const q=db.prepare(text);return /^SELECT/.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});}};
 const policy={ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2};
 const call=async(server,{at=now,token=settings.PCC_TASK_EMAIL_SCHEDULER_TOKEN,env=settings,init={},key}={})=>{
  const r=await handleTaskDigest(new Request(origin+TASK_DIGEST_PATH,{method:'POST',headers:{Authorization:'Bearer '+token},...init}),{origin,config:readTaskEmailConfig(env),policy,db:D1,box:()=>createPrivateRecordBox(key),connect:server.connect,clock:()=>at});
  return [r.status,await r.text()];
 };
 const seal=async(id,key)=>{const {payload}=db.prepare('SELECT payload FROM tx_source WHERE id=?').get(id);db.prepare('UPDATE tx_source SET payload=? WHERE id=?').run(await sealTask(JSON.parse(payload),await createPrivateRecordBox(key)),id);};
 return {db,task,seal,call,slots:()=>db.prepare('SELECT slot FROM pcc_task_email_slot ORDER BY slot').all().map(x=>x.slot)};
}
const body=message=>Buffer.from(message.split('\r\n\r\n')[1].replace(/\r\n\.\r\n$/,''),'base64').toString('utf8');

test('only open high priority tasks up to the end of tomorrow in India are sent, over TLS to the configured address',async t=>{
 const f=fixture(t),server=mailServer();
 f.task('Yesterday, no time','2027-01-04T18:29:59.999Z');
 f.task('First minute today','2027-01-04T18:30:00.000Z');
 f.task('Last minute today','2027-01-05T18:29:00.000Z');
 f.task('First minute tomorrow \u0ca8\u0cae','2027-01-05T18:30:00.000Z');
 f.task('Tomorrow, no time','2027-01-06T18:29:59.999Z');
 for(const [due,change] of [['2027-01-06T18:30:00.000Z'],[null],...[{priority:'normal'},{status:'complete'},{deleted:true},{allowed:0},{kind:'goal'}].map(x=>['2027-01-05T12:00:00.000Z',x])])f.task('Unwanted',due,change);
 a.deepEqual(await f.call(server),[204,'']);
 a.deepEqual(server.opened,[{address:{hostname:'smtp.gmail.com',port:465},options:{secureTransport:'on'}}]);
 a.equal(server.sent[1],'AUTH PLAIN '+Buffer.from('\0sender@example.test\0abcdefghijklmnop').toString('base64')+'\r\n');
 a.deepEqual(server.sent.filter(x=>x.startsWith('RCPT')),['RCPT TO:<owner@example.test>\r\n']);
 const headers=server.messages[0].split('\r\n\r\n')[0];
 a.match(headers,/^Subject: High priority tasks$/m);a.doesNotMatch(headers,/minute|time/);
 a.equal(body(server.messages[0]).replace(/,/g,''),['Overdue','- Yesterday no time (due Mon 4 Jan 2027)','- First minute today (due Tue 5 Jan 2027 00:00 IST)','','Due today','- Last minute today (due Tue 5 Jan 2027 23:59 IST)','','Due tomorrow','- First minute tomorrow \u0ca8\u0cae (due Wed 6 Jan 2027 00:00 IST)','- Tomorrow no time (due Wed 6 Jan 2027)'].join('\r\n'));
});
test('sealed tasks are listed like plain ones, only those are opened, and without the right key nothing is sent',async t=>{
 const f=fixture(t),key='ab'.repeat(32);
 f.task('Plain','2027-01-05T10:00:00.000Z');f.task('Sealed','2027-01-05T11:00:00.000Z');f.task('Later','2027-02-05T11:00:00.000Z');
 await f.seal('item-2',key);await f.seal('item-3',key);
 for(const wrong of [undefined,'cd'.repeat(32),'not a key']){const server=mailServer();a.deepEqual(await f.call(server,{key:wrong}),[503,'{"code":"DATA_UNAVAILABLE"}']);a.equal(server.opened.length,0);}
 a.deepEqual(f.slots(),[],'a later call with the right key can still send');
 // Damaged text of a task that is not due does not stop the email, so it was not opened.
 f.db.exec("UPDATE tx_source SET payload=json_set(payload,'$.sealed','damaged') WHERE id='item-3'");
 const server=mailServer();a.deepEqual(await f.call(server,{key}),[204,'']);
 a.deepEqual(body(server.messages[0]).match(/^- \w+/gm),['- Plain','- Sealed']);
});
test('each slot is sent once however often it is called, and never at night',async t=>{
 const f=fixture(t),server=mailServer();
 a.deepEqual(await f.call(server),[204,'']);
 a.deepEqual([server.opened.length,f.slots()],[0,[]],'nothing due, nothing sent or claimed');
 f.task('Due','2027-01-05T12:00:00.000Z');
 for(const replies of [await Promise.all([f.call(server),f.call(server)]),[await f.call(server,{at:now+10*hour})]])for(const r of replies)a.deepEqual(r,[204,'']);
 a.equal(server.messages.length,1);
 await f.call(server,{at:now+11*hour});await f.call(server,{at:now+20*hour});
 a.equal(server.messages.length,2);
 a.deepEqual(f.slots(),['2027-01-05-07','2027-01-05-18']);
 a.deepEqual(['2027-01-05T01:29:59.999Z','2027-01-05T12:29:59.999Z','2027-01-05T18:29:59.999Z','2027-01-05T18:30:00.000Z'].map(x=>digestSlot(Date.parse(x))),[null,'2027-01-05-07','2027-01-05-18',null]);
});
test('a certain failure frees the slot, an uncertain send keeps it, and nothing private is returned or logged',async t=>{
 const f=fixture(t),logged=[];f.task('Private title','2027-01-05T12:00:00.000Z');
 for(const name of ['log','info','warn','error','debug'])t.mock.method(console,name,(...x)=>{logged.push(x);});
 a.deepEqual(await f.call(mailServer({AUTH:'535 secret server text for sender@example.test'})),[503,'{"code":"EMAIL_AUTH"}']);
 a.deepEqual(await f.call(mailServer({end:'451 try later'})),[503,'{"code":"EMAIL_REJECTED"}']);
 a.deepEqual(await f.call({connect:async()=>{throw Error('owner@example.test');}}),[503,'{"code":"EMAIL_CONNECT"}']);
 a.deepEqual(f.slots(),[]);
 // The connection drops after the message left: it may have arrived, so never resend.
 a.deepEqual(await f.call(mailServer({end:'hang up'})),[503,'{"code":"EMAIL_UNCONFIRMED"}']);
 const again=mailServer();a.deepEqual(await f.call(again),[204,'']);
 a.equal(again.opened.length,0);a.deepEqual(logged,[]);
});
test('without its token, any setting, its table or the current owner scope it sends nothing',async t=>{
 const f=fixture(t),server=mailServer();f.task('Due','2027-01-05T12:00:00.000Z');
 a.deepEqual(await f.call(server,{token:'cd'.repeat(32)}),[404,'']);
 a.deepEqual(await f.call(server,{init:{body:'{"to":"x@example.test"}'}}),[404,'']);
 for(const name of Object.keys(settings))a.deepEqual(await f.call(server,{env:{...settings,[name]:undefined}}),[404,''],name);
 for(const bad of ['owner@example.test\r\nRCPT TO:<x@example.test>','owner@example.test,x@example.test','<owner@example.test>'])a.equal(readTaskEmailConfig({...settings,PCC_TASK_EMAIL_RECIPIENT:bad}),null);
 f.db.exec('UPDATE app_owner_scope SET enabled=0');a.deepEqual(await f.call(server),[503,'{"code":"DATA_UNAVAILABLE"}']);
 const bare=fixture(t,{table:false});bare.task('Due','2027-01-05T12:00:00.000Z');
 a.deepEqual(await bare.call(server),[503,'{"code":"DATA_UNAVAILABLE"}']);
 a.equal(server.opened.length,0);
});
