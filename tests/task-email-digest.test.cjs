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
// Reads the message as a mail program does, strictly: headers, then a plain part and an HTML part, both in base64.
function parts(message){
 const at=message.indexOf('\r\n\r\n'),head=message.slice(0,at),mark=/^Content-Type: multipart\/alternative; boundary="([\w-]{1,70})"$/m.exec(head)[1];
 const [before,plain,html,end,...extra]=('\r\n'+message.slice(at+4)).split('\r\n--'+mark);
 a.deepEqual([before,end,extra],['','--\r\n.\r\n',[]]);
 const read=(x,type)=>{
  const [,headers,data]=/^\r\n([^]*?)\r\n\r\n([^]*)$/.exec(x);
  a.equal(headers,'Content-Type: text/'+type+'; charset=utf-8\r\nContent-Transfer-Encoding: base64');
  a.match(data,/^(?:[A-Za-z0-9+/]{76}\r\n)*[A-Za-z0-9+/=]{1,76}$/);
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(data,'base64'));
 };
 return {head,plain:read(plain,'plain'),html:read(html,'html')};
}
const today=['Tuesday, 5 January 2027',''],footer=['','Times are in India Standard Time (IST).'];
const body=message=>parts(message).plain;

test('open tasks and goals of every priority are grouped by the day in India, up to seven days ahead, over TLS to the configured address',async t=>{
 const f=fixture(t),server=mailServer();
 // Stored out of order. A tie is settled as on the homepage: high priority first.
 f.task('Last minute of day seven','2027-01-12T18:29:59.999Z',{priority:'low'});
 f.task('First minute of day two','2027-01-06T18:30:00.000Z',{kind:'goal',priority:'normal'});
 f.task('Yesterday, no time','2027-01-04T18:29:59.999Z',{priority:'normal'});
 f.task('First minute today','2027-01-04T18:30:00.000Z',{priority:'low'});
 f.task('Last minute today','2027-01-05T18:29:00.000Z',{kind:'goal',milestones:[{id:'step-1',title:'Unwanted step',done:false}]});
 f.task('First minute tomorrow \u0ca8\u0cae','2027-01-05T18:30:00.000Z');
 f.task('Tomorrow, normal','2027-01-06T18:29:59.999Z',{priority:'normal'});
 f.task('Tomorrow, high','2027-01-06T18:29:59.999Z');
 for(const [due,change] of [['2027-01-12T18:30:00.000Z'],[null],...[{status:'complete'},{deleted:true},{allowed:0},{kind:'goal',status:'complete'}].map(x=>['2027-01-05T12:00:00.000Z',x])])f.task('Unwanted',due,change);
 a.deepEqual(await f.call(server),[204,'']);
 a.deepEqual(server.opened,[{address:{hostname:'smtp.gmail.com',port:465},options:{secureTransport:'on'}}]);
 a.equal(server.sent[1],'AUTH PLAIN '+Buffer.from('\0sender@example.test\0abcdefghijklmnop').toString('base64')+'\r\n');
 a.deepEqual(server.sent.filter(x=>x.startsWith('RCPT')),['RCPT TO:<owner@example.test>\r\n']);
 const headers=server.messages[0].split('\r\n\r\n')[0];
 a.match(headers,/^Subject: What's due$/m);a.doesNotMatch(headers,/minute|tomorrow/i);
 const {plain,html}=parts(server.messages[0]);
 a.equal(plain,[...today,
  'OVERDUE','- Yesterday: Yesterday, no time (1 day overdue)','- Today · 12:00 AM: First minute today','',
  'TODAY','- Today · 11:59 PM: Last minute today (High priority, Goal)','',
  'TOMORROW','- Tomorrow · 12:00 AM: First minute tomorrow \u0ca8\u0cae (High priority)','- Tomorrow: Tomorrow, high (High priority)','- Tomorrow: Tomorrow, normal','',
  'NEXT 7 DAYS','- Thu, 7 Jan · 12:00 AM: First minute of day two (Goal)','- Tue, 12 Jan: Last minute of day seven',...footer].join('\r\n'));
 // The HTML has the same headings, and the same items with the due time before the title.
 a.deepEqual(html.match(/(?<=<h2[^>]*>)[^<]+/g),['Overdue','Today','Tomorrow','Next 7 days']);
 const words=html.replace(/&nbsp;/g,' ').replace(/<[^>]+>/g,'|').replace(/\|+/g,'|');let at=0;
 for(const x of ['|Yesterday|Yesterday, no time|1 day overdue|','|Today · 12:00 AM|First minute today|','|Today · 11:59 PM|Last minute today|High priority   Goal|','|Tomorrow · 12:00 AM|First minute tomorrow \u0ca8\u0cae|High priority|','|Tue, 12 Jan|Last minute of day seven|']){const found=words.indexOf(x,at);a.ok(found>=0,x);at=found;}
 a.equal(words.match(/IST/g).length,1);
});
test('something due only on the last of the seven days is enough for an email, a later day is not',async t=>{
 const f=fixture(t),server=mailServer();f.task('Day eight, first minute','2027-01-12T18:30:00.000Z');
 a.deepEqual(await f.call(server),[204,'']);a.deepEqual([server.opened.length,f.slots()],[0,[]]);
 f.task('Day seven, last minute','2027-01-12T18:29:59.999Z',{kind:'goal',priority:'low'});
 for(let i=0;i<2;i++)a.deepEqual(await f.call(server),[204,'']);
 a.deepEqual([server.messages.length,f.slots()],[1,['2027-01-05-07']]);
 a.equal(body(server.messages[0]),[...today,'NEXT 7 DAYS','- Tue, 12 Jan: Day seven, last minute (Goal)',...footer].join('\r\n'));
});
test('times use the 12-hour clock and the day in India, over noon, midnight and a new year',async t=>{
 const f=fixture(t),server=mailServer();
 // 18:05 IST on 31 December 2026. Each due time is given in IST.
 for(const due of ['2025-12-30T12:00','2026-12-29T00:30','2026-12-30T23:59','2026-12-31T11:59','2026-12-31T12:00','2026-12-31T21:05','2027-01-01T00:00','2027-01-02T13:00'])f.task('x',new Date(due+':00+05:30').toISOString(),{priority:'normal'});
 a.deepEqual(await f.call(server,{at:Date.parse('2026-12-31T18:05:00+05:30')}),[204,'']);
 a.deepEqual(body(server.messages[0]).match(/(?<=^- ).+/gm),['Tue, 30 Dec 2025 · 12:00 PM: x (366 days overdue)','Tue, 29 Dec · 12:30 AM: x (2 days overdue)','Yesterday · 11:59 PM: x (1 day overdue)','Today · 11:59 AM: x','Today · 12:00 PM: x','Today · 9:05 PM: x','Tomorrow · 12:00 AM: x','Sat, 2 Jan 2027 · 1:00 PM: x']);
});
test('a title stays text: within its own line, no HTML, and without its formatting marks',async t=>{
 const f=fixture(t),server=mailServer();
 f.task('**Call** the [desk](https://example.test/x)\u2028Subject: other\u0085.\u2029Bcc: <x@example.test> \u202ereversed <b onclick="x">\'&amp;</b>','2027-01-05T12:00:00.000Z',{priority:'normal'});
 a.deepEqual(await f.call(server),[204,'']);
 const {head,plain,html}=parts(server.messages[0]),clean='Call the desk Subject: other . Bcc: <x@example.test>  reversed <b onclick="x">\'&amp;</b>';
 a.deepEqual(head.match(/^[\w-]+(?=:)/gm),['From','To','Subject','Date','Message-ID','MIME-Version','Content-Type','Auto-Submitted']);
 a.equal(plain,[...today,'TODAY','- Today · 5:30 PM: '+clean,...footer].join('\r\n'));
 a.ok(html.includes('>Call the desk Subject: other . Bcc: &lt;x@example.test&gt;  reversed &lt;b onclick=&#34;x&#34;&gt;&#39;&amp;amp;&lt;/b&gt;<'));
 a.doesNotMatch(html,/<(?:script|img|a|link|b onclick)\b|url\(|https?:/);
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
 a.deepEqual(body(server.messages[0]).match(/(?<=M: )\w+/g),['Plain','Sealed']);
});
test('at most 50 are listed, the rest are only counted, and a sealed one among the rest is not opened',async t=>{
 const f=fixture(t),server=mailServer(),key='ab'.repeat(32);
 for(let i=0;i<52;i++)f.task('Item '+i,new Date(now+(i+1)*60000).toISOString(),{kind:i%2?'goal':'task'});
 await f.seal('item-50',key);await f.seal('item-51',key);
 f.db.exec("UPDATE tx_source SET payload=json_set(payload,'$.sealed','damaged') WHERE id='item-51'");
 a.deepEqual(await f.call(server,{key}),[204,'']);
 const lines=body(server.messages[0]).split('\r\n');
 a.equal(lines.filter(x=>x.startsWith('- ')).length,50);a.ok(lines.includes('TODAY'));a.match(lines.at(-5),/: Item 49 \(.*Goal\)$/);a.equal(lines.at(-3),'And 2 more.');
});
test('the longest possible email stays below the size where Gmail cuts it',async t=>{
 const f=fixture(t),server=mailServer();
 for(let i=0;i<51;i++)f.task('&'.repeat(200),new Date(Date.parse('2025-12-29T18:00:00.000Z')+i*60000).toISOString(),{kind:'goal'});
 a.deepEqual(await f.call(server),[204,'']);
 const {html}=parts(server.messages[0]);
 a.equal(html.split('&amp;'.repeat(200)).length,51);a.ok(Buffer.byteLength(html)<102*1024,String(Buffer.byteLength(html)));t.diagnostic(Buffer.byteLength(html)+' bytes of HTML');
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
