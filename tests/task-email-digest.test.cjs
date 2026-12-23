// The task email over SQLite and a fake mail server. All data is synthetic.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {handleTaskDigest,readTaskEmailConfig,digestSlot,TASK_DIGEST_PATH}=require('../.build/apps/api/src/modules/notifications/task-digest');

const origin='https://fixture.pages.dev',owner='fixture-owner',recipient='fixture-scope';
const settings={PCC_TASK_EMAIL_SCHEDULER_TOKEN:'ab'.repeat(32),PCC_TASK_EMAIL_SENDER:'sender@example.test',PCC_TASK_EMAIL_APP_PASSWORD:'abcd efgh ijkl mnop',PCC_TASK_EMAIL_RECIPIENT:'owner@example.test'};
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8');
// 07:05 IST on 5 January 2027.
const now=Date.parse('2027-01-05T01:35:00.000Z');

// A scripted server: one reply per line, and one for the message itself.
function mailServer(replies={}){
 const sent=[],opened=[];let message='';
 const connect=async(address,options)=>{
  opened.push({address,options});
  let out,data=false;const encoder=new TextEncoder(),decoder=new TextDecoder(),say=x=>{if(x!==null)out.enqueue(encoder.encode(x+'\r\n'));};
  const readable=new ReadableStream({start(c){out=c;say('220 ready');}});
  const writable=new WritableStream({write(chunk){
   const text=decoder.decode(chunk);sent.push(text);
   if(data){data=false;message=text;say('end' in replies?replies.end:'250 ok');return;}
   const verb=text.split(/[ \r]/)[0];
   if(verb==='DATA')data=true;
   say(replies[verb]??{EHLO:'250-server\r\n250 AUTH PLAIN',AUTH:'235 ok',DATA:'354 go',QUIT:'221 bye'}[verb]??'250 ok');
  }});
  return {readable,writable,close:async()=>{}};
 };
 return {connect,sent,opened,get message(){return message;}};
}
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','hosted-pilot/0003_mvp_read_storage.sql','hosted-pilot/0004_mvp_write_storage.sql','optional/0014_task_email_slot.sql'])db.exec(sql(n));
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,'fixture-issuer','fixture-subject',7,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 const task=(id,title,due,change={})=>{
  const row={kind:'task',title,due,priority:'high',status:'open',deleted:false,...change},key=JSON.stringify([owner,row.kind,id]);
  db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,1,NULL,?)').run(key,owner,row.kind,id,JSON.stringify(row));
  db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(key,owner,recipient,3,change.allowed??1);
 };
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){return list.map(({text,args})=>{const q=db.prepare(text);return /^SELECT/.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});}};
 const policy={ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2};
 const call=async(server,{at=now,token=settings.PCC_TASK_EMAIL_SCHEDULER_TOKEN,env=settings}={})=>{
  const r=await handleTaskDigest(new Request(origin+TASK_DIGEST_PATH,{method:'POST',headers:{Authorization:'Bearer '+token}}),{origin,config:readTaskEmailConfig(env),policy,db:D1,connect:server.connect,clock:()=>at});
  return [r.status,await r.text()];
 };
 return {db,task,call,slots:()=>db.prepare('SELECT slot FROM pcc_task_email_slot ORDER BY slot').all().map(x=>x.slot)};
}
const body=message=>Buffer.from(message.split('\r\n\r\n')[1].replace(/\r\n\.\r\n$/,''),'base64').toString('utf8');

test('only due high priority tasks are sent, once per slot, to the configured address over TLS',async t=>{
 const f=fixture(t),server=mailServer();
 f.task('a','Overdue item','2027-01-04T18:29:59.999Z');
 f.task('b','Today item\r\nBcc: other@example.test\r\n.\r\n','2027-01-05T12:00:00.000Z');
 f.task('c','Tomorrow item','2027-01-06T18:29:59.999Z');
 f.task('d','Too far','2027-01-06T18:30:00.000Z');
 f.task('e','Normal','2027-01-05T12:00:00.000Z',{priority:'normal'});
 f.task('f','Done','2027-01-05T12:00:00.000Z',{status:'complete'});
 f.task('g','Deleted','2027-01-05T12:00:00.000Z',{deleted:true});
 f.task('h','Not retained','2027-01-05T12:00:00.000Z',{allowed:0});
 f.task('i','Goal','2027-01-05T12:00:00.000Z',{kind:'goal'});
 a.deepEqual(await f.call(server),[204,'']);
 a.deepEqual(server.opened,[{address:{hostname:'smtp.gmail.com',port:465},options:{secureTransport:'on'}}]);
 a.equal(server.sent[1],'AUTH PLAIN '+Buffer.from('\0sender@example.test\0abcdefghijklmnop').toString('base64')+'\r\n');
 a.deepEqual(server.sent.filter(x=>x.startsWith('RCPT')),['RCPT TO:<owner@example.test>\r\n']);
 const headers=server.message.split('\r\n\r\n')[0];
 a.match(headers,/^Subject: High priority tasks$/m);
 a.doesNotMatch(headers,/Bcc|item/);
 const text=body(server.message);
 a.match(text,/^Overdue\r\n- Overdue item \(due Mon,? 4 Jan 2027\)\r\n\r\nDue today\r\n/);
 a.match(text,/Due tomorrow\r\n- Tomorrow item/);
 a.doesNotMatch(text,/Too far|Normal|Done|Deleted|Not retained|Goal/);
 // The same slot again, even hours late: nothing. The evening slot sends again.
 a.deepEqual(await f.call(server,{at:now+8*3600000}),[204,'']);
 a.equal(server.opened.length,1);
 await f.call(server,{at:now+11*3600000});
 a.deepEqual(f.slots(),['2027-01-05-07','2027-01-05-18']);
 a.equal(digestSlot(Date.parse('2027-01-05T01:29:59.999Z')),'2027-01-04-18');
});
test('a certain failure frees the slot for a re-run, an unconfirmed send does not, and no reply leaks',async t=>{
 const f=fixture(t);f.task('a','Private title','2027-01-05T12:00:00.000Z');
 a.deepEqual(await f.call(mailServer({AUTH:'535 secret server text for sender@example.test'})),[503,'{"code":"EMAIL_AUTH"}']);
 a.deepEqual(await f.call(mailServer({end:'451 try later'})),[503,'{"code":"EMAIL_REJECTED"}']);
 a.deepEqual(f.slots(),[]);
 // The connection drops after the message left: it may have arrived, so never resend.
 const lost=mailServer({end:'garbage '.repeat(2000)});
 a.deepEqual(await f.call(lost),[503,'{"code":"EMAIL_UNCONFIRMED"}']);
 const again=mailServer();a.deepEqual(await f.call(again),[204,'']);
 a.equal(again.opened.length,0);
});
test('the route is inert without the token and every valid setting, and silent when nothing is due',async t=>{
 const f=fixture(t),server=mailServer();
 a.deepEqual(await f.call(server),[204,'']);
 a.deepEqual(f.slots(),[]);
 f.task('a','Due','2027-01-05T12:00:00.000Z');
 a.deepEqual(await f.call(server,{token:'cd'.repeat(32)}),[404,'']);
 for(const name of Object.keys(settings))a.deepEqual(await f.call(server,{env:{...settings,[name]:undefined}}),[404,''],name);
 for(const bad of ['owner@example.test\r\nRCPT TO:<x@example.test>','owner@example.test,x@example.test','<owner@example.test>'])a.equal(readTaskEmailConfig({...settings,PCC_TASK_EMAIL_RECIPIENT:bad}),null);
 a.equal(server.opened.length,0);
});
