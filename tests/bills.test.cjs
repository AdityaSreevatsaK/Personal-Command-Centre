// Bills and renewals. All names, dates and amounts are invented.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox,MAX_PRIVATE_RECORD_BYTES}=require('../.build/apps/api/src/core/private-records');
const {createBillsRoute}=require('../.build/apps/api/src/modules/library/bills-route');
const {BILL_LIMITS,billCounts,billsDocument,decodeBillCounts,decodeBills,documentBytes,looksLikeCardNumber,nextBillDate}=require('../.build/packages/shared-core/bills');
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8');
const TODAY='2026-12-24',NOW=Date.parse(TODAY+'T09:00:00+05:30');
const bill=(id,due,more={})=>({id,name:'Sample '+id,category:'Home',method:'bank',amount:45000,unit:'month',every:1,lastDay:false,start:due,due,decideDays:null,decidedFor:null,state:'active',note:'',paid:[],...more});
const doc=(...bills)=>({bills,checkup:{on:true,due:'2027-03-24'}});
async function fixture(t,table=true){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql'])db.exec(sql(n));
 const activate=()=>db.exec(sql('optional/0016_bill_records.sql'));if(table)activate();
 const now=Date.now(),expires=now+28799000;
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run('fixture-owner','https://issuer.invalid','fixture-subject',1,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run('fixture-owner','fixture-recipient',1,1,1,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token','fixture-session','fixture-owner','https://issuer.invalid','fixture-subject',1,now-1000,expires,'fixture-csrf',0);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){db.exec('BEGIN');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const c={principal:{kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'https://issuer.invalid',subject:'fixture-subject',csrf:'fixture-csrf',expiresAtMs:expires,revoked:false},recipientScope:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:expires};
 const route=createBillsRoute({db:D1,box:await createPrivateRecordBox('ab'.repeat(32))},async()=>true,()=>NOW);let n=0;
 const call=async(method,suffix='',{match,content,raw}={})=>{const text=raw??(content===undefined?undefined:JSON.stringify({content})),r=await route(new Request('https://fixture.invalid/api/v1/library/bills'+suffix,{method,headers:{...(method==='GET'?{}:{'Idempotency-Key':'k'+n++}),...(match?{'If-Match':'"'+match+'"'}:{}),...(text===undefined?{}:{'Content-Type':'application/json'})},...(text===undefined?{}:{body:text})}),c,'fixture-correlation');return {status:r.status,text:await r.clone().text(),data:(await r.json()).data};};
 return {db,call,activate};
}
test('before its table exists nothing fails: the page and the homepage are told bills are not set up',async t=>{
 const {db,call,activate}=await fixture(t,false);
 for(const path of ['','/summary']){const r=await call('GET',path);a.equal(r.status,200);a.deepEqual(r.data,{available:false});}
 a.equal((await call('POST','',{content:doc()})).status,503);
 activate();
 a.deepEqual((await call('GET')).data,{available:true,revision:null,content:null});a.deepEqual((await call('GET','/summary')).data,{week:0,late:0,decide:0});
 a.throws(()=>db.exec("INSERT INTO bill_record VALUES('fixture-owner','note','x',1,1,1,0,'k','pcc1."+'x'.repeat(60)+"')"),/CHECK/);
});
test('bills are sealed, a stale tab overwrites nothing, and the homepage reply holds three counts only',async t=>{
 const {db,call}=await fixture(t);
 const first=doc(bill('late','2026-12-21'),bill('soon','2026-12-30'),bill('later','2027-01-18',{decideDays:14}),bill('off','2026-12-25',{state:'paused'}));
 a.deepEqual([(await call('POST','',{content:first})).data],[{revision:1}]);
 a.equal((await call('POST','',{content:doc()})).status,412,'a second first save');
 a.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM bill_record').all()),/Sample|45000|2026-12/);
 const counts=await call('GET','/summary');
 a.deepEqual(counts.data,{week:1,late:1,decide:1});a.deepEqual(JSON.parse(counts.text),{ok:true,data:counts.data});
 a.equal(decodeBillCounts({...counts.data,name:'Sample'}),null,'the page refuses a reply with anything more');
 a.deepEqual((await call('PATCH','',{match:1,content:doc(bill('kept','2027-01-01'))})).data,{revision:2});
 a.equal((await call('PATCH','',{match:1,content:doc()})).status,412);a.equal((await call('PATCH','',{content:doc()})).status,428);
 const read=decodeBills((await call('GET')).data);a.equal(read.revision,2);a.deepEqual(read.content,doc(bill('kept','2027-01-01')));
 a.equal((await call('DELETE','',{match:2})).status,404);
});
test('the document stops at the size one record can hold, and card numbers are refused',async t=>{
 const {call}=await fixture(t);a.equal(BILL_LIMITS.documentBytes,MAX_PRIVATE_RECORD_BYTES,'the page and the server share one limit');
 const paid=Array.from({length:24},(_,i)=>['2026-12-24',9999999-i,'2026-12-24']),bills=[];
 while(documentBytes(doc(...bills,bill('b'+bills.length,'2026-12-24',{paid})))<=MAX_PRIVATE_RECORD_BYTES)bills.push(bill('b'+bills.length,'2026-12-24',{paid}));
 a.ok(bills.length>=55,'room for '+bills.length+' bills with full histories');
 const room=MAX_PRIVATE_RECORD_BYTES-documentBytes(doc(...bills)),notes=bills.map((b,i)=>i<Math.ceil(room/300)?{...b,note:'n'.repeat(Math.min(300,room-300*i))}:b);
 a.equal(documentBytes(doc(...notes)),MAX_PRIVATE_RECORD_BYTES);a.equal((await call('POST','',{content:doc(...notes)})).status,201);
 const over=notes.map((b,i)=>i===notes.length-1?{...b,note:'over'}:b);a.equal((await call('PATCH','',{match:1,content:doc(...over)})).status,409);
 for(const [text,refused] of [['4111 1111 1111 1111',true],['4111-1111-1111-1111',true],['3782 822463 10005',true],['Account 123456789',true],['1234 5678 9012',true],['Due 2026-12-24, then 2027-01-24',false],['Helpline 98450 12345',false],['About 1,20,000 a year',false],['Card ending 1234',false]]){
  a.equal(looksLikeCardNumber(text),refused,text);
  if(refused)for(const more of [{name:text},{note:text}])a.equal((await call('PATCH','',{match:1,content:doc(bill('x','2026-12-24',more))})).status,400,text);
 }
});
test('dates keep their month end and leap day, and paying late still moves by one date',()=>{
 const run=(schedule,count)=>{const out=[];let at=schedule.start;for(let i=0;i<count;i++)out.push(at=nextBillDate(schedule,at));return out;};
 const s=(start,unit,every=1,lastDay=false)=>({start,unit,every,lastDay});
 a.deepEqual(run(s('2027-01-31','month'),3),['2027-02-28','2027-03-31','2027-04-30']);
 a.deepEqual(run(s('2027-02-28','month'),2),['2027-03-28','2027-04-28']);
 a.deepEqual(run(s('2027-02-28','month',1,true),3),['2027-03-31','2027-04-30','2027-05-31']);
 a.deepEqual(run(s('2027-04-30','month',3,true),3),['2027-07-31','2027-10-31','2028-01-31']);
 a.deepEqual(run(s('2028-02-29','year'),4),['2029-02-28','2030-02-28','2031-02-28','2032-02-29']);
 a.deepEqual(run(s('2027-02-28','year',1,true),1),['2028-02-29']);
 a.deepEqual(run(s('2026-12-26','week'),2),['2027-01-02','2027-01-09']);a.deepEqual(run(s('2026-12-24','day',28),1),['2027-01-21']);
 a.equal(nextBillDate(s('2026-01-05','month'),'2026-06-05'),'2026-07-05','months late, one date on');
 a.equal(billCounts(doc(bill('today',TODAY),bill('last','2026-12-30'),bill('after','2026-12-31')),TODAY).week,2);
 a.equal(billsDocument(doc(bill('x','2027-02-30'))),null);
});
