// Bills and renewals. All names, dates and amounts are invented.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox,MAX_PRIVATE_RECORD_BYTES}=require('../.build/apps/api/src/core/private-records');
const {createBillsRoute}=require('../.build/apps/api/src/modules/library/bills-route');
const model=require('../.build/apps/web/src/modules/bills/bills-model'),{createBills,withoutOldFinance}=require('../.build/apps/web/src/modules/bills/bills-client'),{SETTLED_MS}=require('../.build/apps/web/src/core/settle-write');
const {BILL_LIMITS,BILLS_PATH,billCounts,billsDocument,decodeBillCounts,decodeBills,documentBytes,looksLikeCardNumber,nextBillDate}=require('../.build/packages/shared-core/bills');
const {ReadError}=require('../.build/apps/web/src/core/scoped-read'),{toastStore}=require('../.build/apps/web/src/core/toast-store');
const {createHiddenFestivalsRoute}=require('../.build/apps/api/src/modules/library/hidden-festivals-route'),{createLibraryRoute}=require('../.build/apps/api/src/modules/library/library-route');
const {createHiddenFestivals}=require('../.build/apps/web/src/modules/intelligence/hidden-festivals');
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
 const port={db:D1,box:await createPrivateRecordBox('ab'.repeat(32))},route=createBillsRoute(port,async()=>true,()=>NOW);let n=0;
 const call=async(method,suffix='',{match,content,raw}={})=>{const text=raw??(content===undefined?undefined:JSON.stringify({content})),r=await route(new Request('https://fixture.invalid/api/v1/library/bills'+suffix,{method,headers:{...(method==='GET'?{}:{'Idempotency-Key':'k'+n++}),...(match?{'If-Match':'"'+match+'"'}:{}),...(text===undefined?{}:{'Content-Type':'application/json'})},...(text===undefined?{}:{body:text})}),c,'fixture-correlation');return {status:r.status,text:await r.clone().text(),data:(await r.json()).data};};
 return {db,call,activate,port,c};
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
// Two tabs of the page, each with its own copy, over the real route.
function tab(t,call,lose=()=>false,clock=()=>NOW,cut={}){
 const transport=async(url,init={})=>{const body=init.body?JSON.parse(init.body).content:undefined,match=init.headers?.['If-Match']?.replaceAll('"',''),r=await call(init.method??'GET',url.slice(BILLS_PATH.length),{match,content:body});if(lose(init.method??'GET'))throw new TypeError('no answer');return new Response(r.text,{status:r.status,headers:{'Content-Type':'application/json'}});};
 const session={verifyFeature:async()=>{if(cut.now)throw new ReadError('unreached');return true;},invalidate(){},canAccess:()=>true,csrfFor:()=>'c'.repeat(43),subscribe:()=>()=>{}},bills=createBills(session,'tab',transport,clock);
 t.after(()=>{bills.reading.cancel();bills.counts.cancel();});
 return {bills,async load(){bills.reading.load();for(let i=0;i<200&&bills.reading.getSnapshot().pending;i++)await new Promise(r=>setTimeout(r,5));},doc:()=>bills.reading.getSnapshot().data.content,phase:()=>bills.notice.getSnapshot().phase};
}
const say=()=>'Done.';
test('Paid moves on by one date, and Undo puts the bill back exactly',async t=>{
 const {call}=await fixture(t),{bills,load,doc:now,phase}=tab(t,call);await load();
 a.equal(await bills.change(d=>model.put(d,bill('rent','2026-11-30',{lastDay:true})),say),true);const before=now();
 a.equal(await bills.change(d=>model.pay(d,'rent',45000,TODAY),d=>'Next: '+d.bills[0].due),true);
 a.equal(now().bills[0].due,'2026-12-31');a.deepEqual(now().bills[0].paid,[['2026-11-30',45000,TODAY]]);a.equal(bills.notice.getSnapshot().text,'Next: 2026-12-31');
 a.equal(await bills.undo(),true);a.deepEqual(now(),before);a.deepEqual((await call('GET')).data.content,before);
 a.equal(bills.notice.getSnapshot().undo,false,'an undo is not undone');a.equal(phase(),'saved');
});
test('the toast undoes the change it names, and goes once another change makes that impossible',async t=>{
 toastStore.subscribe(()=>{})();t.after(toastStore.subscribe(()=>{}));const toasts=()=>toastStore.getSnapshot(),undo=()=>toasts().find(x=>x.action),until=async done=>{for(let i=0;i<200&&!done();i++)await new Promise(r=>setTimeout(r,5));a.ok(done());};
 const {call}=await fixture(t),{bills,load,doc:now}=tab(t,call),other=tab(t,call),add=id=>bills.change(d=>model.put(d,bill(id,'2026-12-31')),()=>'Added '+id+'.'),names=()=>now().bills.map(b=>b.id);await load();
 await add('rent');const second=add('water');a.equal(undo(),undefined,'not while the next change is being saved');await second;
 a.deepEqual(toasts().filter(x=>x.action).map(x=>x.message),['Added water.']);
 undo().action.run();await until(()=>toasts().some(x=>x.message==='Undone.'));a.deepEqual(names(),['rent']);a.equal(undo(),undefined,'an undo is not undone');
 await add('power');await other.load();a.equal(await other.bills.change(d=>model.remove(d,'rent'),()=>'Deleted elsewhere.'),true);
 const mine=toasts().find(x=>x.message==='Added power.');a.ok(mine);await load();a.equal(toasts().includes(mine),false,'changed elsewhere');a.deepEqual(names(),['power']);
});
test('an Undo that fails is offered again, and it applies once however often it is sent',async t=>{
 const {call}=await fixture(t);await call('POST','',{content:doc(bill('rent','2026-12-31'))});
 let status=0,late=null,now=0;t.mock.method(performance,'now',()=>now);const serve=async(method,...rest)=>{if(method==='GET'||!status)return call(method,...rest);if(status===504){now+=SETTLED_MS;late=()=>call(method,...rest);}return {status,text:'{}'};},revision=async()=>(await call('GET')).data.revision;
 const {bills,load,doc:shown,phase}=tab(t,serve),offered=()=>bills.notice.getSnapshot().undo;await load();const before=shown();
 a.equal(await bills.change(d=>model.remove(d,'rent'),say),true);
 status=400;a.equal(await bills.undo(),false);a.deepEqual([phase(),offered(),shown().bills.length],['refused',true,0]);
 // No answer, and nothing stored after the wait, which begins when the answer is given up and not when it was
 // sent. It arrives after all, before the second try.
 status=504;const second=bills.undo();for(let i=0;i<200&&phase()!=='unconfirmed';i++)await new Promise(r=>setTimeout(r,5));a.equal(offered(),false,'not while it is open');
 bills.check();for(let i=0;i<200&&phase()!=='unconfirmed';i++)await new Promise(r=>setTimeout(r,5));a.equal(phase(),'unconfirmed','too early to say that it was not saved');
 now+=SETTLED_MS;bills.check();a.equal(await second,false);a.deepEqual([phase(),offered()],['refused',true]);
 status=0;await late();a.equal(await revision(),3);a.equal(await bills.undo(),true);a.deepEqual([phase(),offered(),await revision()],['saved',false,3]);a.deepEqual(shown(),before);
 // A change that is not an Undo offers nothing when it fails.
 status=400;a.equal(await bills.change(d=>model.remove(d,'rent'),say),false);a.equal(offered(),false);
});
test('a dropped connection sends nothing and keeps the Undo that was offered',async t=>{
 const {call}=await fixture(t);await call('POST','',{content:doc(bill('rent','2026-12-31'),bill('water','2027-01-05'))});
 const writes=[],cut={now:false},serve=(method,...rest)=>{if(method!=='GET')writes.push(method);return call(method,...rest);},{bills,load,doc:shown}=tab(t,serve,undefined,undefined,cut),notice=()=>bills.notice.getSnapshot();
 await load();const before=shown();a.equal(await bills.change(d=>model.remove(d,'rent'),say),true);
 cut.now=true;a.equal(await bills.change(d=>model.skip(d,'water'),say),false);a.match(notice().text,/could not be reached, so that was not saved. Try again/);a.equal(notice().undo,true);
 a.equal(await bills.undo(),false);a.match(notice().text,/not undone. Try again/);a.equal(notice().undo,true);a.equal(shown().bills.length,1);a.equal(writes.length,1);
 cut.now=false;a.equal(await bills.undo(),true);a.deepEqual((await call('GET')).data.content,before);a.equal(writes.length,2);
});
test('an amount far outside what this bill has cost is questioned, and a normal change is not',()=>{
 const fixed=bill('x','2027-01-05',{amount:49900,paid:[['2026-12-05',49900,'2026-12-05']]}),power=bill('p','2027-01-05',{amount:null,paid:[90000,310000,120000,80000].map(paise=>['2026-12-05',paise,'2026-12-05'])});
 const asks=(b,paise)=>model.amountSlip(paise,b)?.text.replace(/\u00a0/g,'')??null;
 a.equal(asks(fixed,4990000),'₹49,900? You last paid ₹499 for this bill.','a missing decimal point');a.ok(asks(fixed,499000),'an extra digit');a.ok(asks(fixed,4900),'a missing digit');
 for(const [b,paise] of [[fixed,49900],[fixed,64900],[power,390000],[power,1200000],[null,45000000]])a.equal(asks(b,paise),null);
 a.ok(asks(null,60000000),'a new bill: only a very large amount');
 // The whole form: a value that was already saved is never questioned, whatever it is.
 const fields=(b,old=null)=>model.billSlips(b,old,TODAY).map(s=>s.field),odd=bill('o','2036-12-24',{amount:90000000,every:99});
 a.deepEqual(fields(odd),['amount','due','every']);a.deepEqual(fields({...odd,note:'Moved'},odd),[]);
 a.deepEqual(fields({...fixed,due:'2028-01-05'},fixed),['due']);a.deepEqual(fields({...fixed,due:'2025-01-05'},fixed),['due']);a.deepEqual(fields({...fixed,due:'2026-11-05'},fixed),[]);
 a.deepEqual(fields(bill('y','2028-06-01',{unit:'year',every:2})),[],'every two years');a.deepEqual(fields({...fixed,unit:'year',amount:598800},fixed),[],'monthly became yearly');
});
test('a double press on Save anyway sends one save',async t=>{
 const {call}=await fixture(t);let writes=0;const {bills,load,doc:now}=tab(t,call,method=>{if(method!=='GET')writes++;return false;});await load();
 const press=()=>bills.change(d=>model.put(d,bill('rent','2026-12-31',{amount:4990000})),say);
 a.deepEqual(await Promise.all([press(),press()]),[true,false]);a.equal(writes,1);a.equal(now().bills.length,1);a.equal((await call('GET')).data.revision,1);
});
test('two tabs never overwrite each other, and a lost answer is checked instead of sent again',async t=>{
 const {call}=await fixture(t);await call('POST','',{content:doc(bill('rent','2026-12-31'),bill('water','2027-01-05'))});
 let lost=false;const first=tab(t,call),second=tab(t,call,method=>lost&&method!=='GET');await first.load();await second.load();
 a.equal(await first.bills.change(d=>model.pay(d,'rent',45000,TODAY),say),true);
 a.equal(await second.bills.change(d=>model.remove(d,'rent'),say),false);a.equal(second.phase(),'changed');
 a.equal(second.doc().bills[0].due,'2027-01-31','the newer version is shown');a.equal(second.doc().bills.length,2);
 lost=true;a.equal(await second.bills.change(d=>model.skip(d,'water'),say),true,'it had been saved');lost=false;
 a.equal((await call('GET')).data.revision,3);a.equal(second.doc().bills[1].due,'2027-02-05');
 await first.load();a.equal(await first.bills.undo(),false,'Undo would drop the other tab’s change');a.equal(first.phase(),'changed');a.equal((await call('GET')).data.revision,3);
});
test('amounts are read as paise, an edit keeps the date rule, and the old finance page never joins Bills in a menu',()=>{
 for(const [text,paise] of [['1,249.50',124950],['₹ 1,20,000',12000000],['0.1',10],['19.99',1999],['0',null],['1.234',null],['-5',null],['1e5',null]])a.equal(model.parseAmount(text),paise,text);
 a.equal(model.rupees(12000000).replace(/\s/g,''),'₹1,20,000');
 const old=bill('x','2027-02-28',{start:'2027-01-31',decideDays:14}),same=model.readForm({...model.formOf(old),note:'Moved'},old,'x').bill;
 a.deepEqual(same,{...old,note:'Moved'},'the 31st is remembered');a.equal(model.readForm({...model.formOf(old),due:'2027-02-20',decide:''},old,'x').bill.start,'2027-02-20');
 const yearly=bill('y','2027-06-01',{unit:'year',amount:1200000}),weekly=bill('w',TODAY,{unit:'week',amount:10000}),sum=model.totals(doc(yearly,weekly,bill('v','2027-01-01',{amount:null})),TODAY);
 a.deepEqual(sum,{soon:50000,month:1720000/12,year:1720000,estimated:0,unknown:1});
 a.deepEqual([model.homeLine({week:3,late:1,decide:2}),model.homeLine({week:0,late:0,decide:1}),model.homeLine({week:0,late:0,decide:0})],['3 bills this week, 1 past its date','1 renewal to decide on',null]);
 const finance={id:'finance'},notes={id:'notes',additional:[{id:'bills'}]};a.deepEqual(withoutOldFinance([finance,notes]),[notes]);a.deepEqual(withoutOldFinance([finance]),[finance]);
});
// The Festivals page and the homepage on one device, over the real route beside the bills.
function festivals(t,{port,c},route=createHiddenFestivalsRoute(port,async()=>true)){
 const writes=[],net={answer:null,cut:false},send=(url,init)=>route(new Request('https://fixture.invalid'+url,{method:init.method,headers:init.headers,body:init.body}),c,'fixture-correlation');
 const transport=async(url,init)=>{if(init.method==='GET')return send(url,init);writes.push(init.method);return net.answer?net.answer(()=>send(url,init)):send(url,init);};
 const session={verifyFeature:async()=>{if(net.cut)throw new ReadError('unreached');return true;},invalidate(){},canAccess:()=>true,csrfFor:()=>'c'.repeat(43),subscribe:()=>()=>{}},store=createHiddenFestivals(session,'device',transport),until=async done=>{for(let i=0;i<400&&!done();i++)await new Promise(r=>setTimeout(r,5));a.ok(done());};
 const now=()=>store.getSnapshot(),shown=()=>[...now().hidden].sort();let loads=0;
 return {writes,net,shown,now,set:store.set,until,async load(){const seen=now();store.load();loads++;await until(()=>now()!==seen&&(loads>1||now().state!=='loading'));await new Promise(r=>setTimeout(r,30));}};
}
const stored=async f=>(await (await createHiddenFestivalsRoute(f.port,async()=>true)(new Request('https://fixture.invalid/api/v1/library/festivals'),f.c,'x')).json()).data;
test('hidden festivals: quick changes are all kept, for every year, and another device adds to them',async t=>{
 const f=await fixture(t),phone=festivals(t,f),computer=festivals(t,f);await phone.load();await computer.load();
 phone.set('yugadi',true);phone.set('christmas-2026',true);phone.set('onam',true);phone.set('onam',false);
 a.deepEqual(phone.shown(),['christmas','yugadi'],'shown before any answer');
 await phone.until(()=>phone.writes.length>1);await new Promise(r=>setTimeout(r,40));
 a.deepEqual((await stored(f)).hidden,['christmas','yugadi']);
 // The computer still has the empty list, and adds to the newer one instead of replacing it.
 computer.set('kailpodh',true);await computer.until(()=>computer.shown().length===3);await new Promise(r=>setTimeout(r,40));
 a.deepEqual((await stored(f)).hidden,['christmas','kailpodh','yugadi']);
 await phone.load();phone.set('christmas',false);await new Promise(r=>setTimeout(r,40));a.deepEqual((await stored(f)).hidden,['kailpodh','yugadi']);
 a.doesNotMatch(JSON.stringify(f.db.prepare('SELECT * FROM bill_record').all()),/yugadi/);
});
test('a festival that could not be saved goes back and says so, and a lost answer is looked for, not sent again',async t=>{
 const f=await fixture(t),page=festivals(t,f);await page.load();
 page.net.cut=true;page.set('yugadi',true);a.deepEqual(page.shown(),['yugadi']);await page.until(()=>page.now().failed.size===1);
 a.deepEqual(page.shown(),[]);a.match(page.now().failed.get('yugadi'),/could not be reached/);a.equal(page.writes.length,0);page.net.cut=false;
 page.net.answer=async go=>{await go();throw new TypeError('no answer');};page.set('yugadi',true);await new Promise(r=>setTimeout(r,60));
 a.deepEqual([page.shown(),page.now().failed.size,page.writes.length],[['yugadi'],0,1],'it had been saved');
 page.net.answer=async()=>{throw new TypeError('no answer');};page.set('onam',true);await page.until(()=>page.now().failed.size===1);
 a.deepEqual([page.shown(),page.writes.length],[['yugadi'],2]);a.match(page.now().failed.get('onam'),/may not be saved/);
 // Tried again without a connection: that save may still arrive, until a newer list shows that it cannot.
 const again=async()=>{page.net.cut=true;page.set('onam',true);a.equal(page.now().failed.size,0);await page.until(()=>page.now().failed.size===1);page.net.cut=false;return page.now().failed.get('onam');};
 a.match(await again(),/may not be saved/);
 const other=festivals(t,f);await other.load();other.set('diwali',true);await new Promise(r=>setTimeout(r,60));await page.load();
 a.equal(page.now().failed.get('onam'),'Not saved. Try again.','the newer list settles it');
 a.match(await again(),/^Not saved: the server could not be reached/);a.equal(page.writes.length,2);
});
test('hidden festivals and bills share a table without touching each other, and an older server only refuses the list',async t=>{
 const f=await fixture(t),page=festivals(t,f);await page.load();page.set('yugadi',true);await page.until(()=>page.writes.length===1);await new Promise(r=>setTimeout(r,40));
 a.deepEqual((await f.call('GET')).data,{available:true,revision:null,content:null});a.deepEqual((await f.call('GET','/summary')).data,{week:0,late:0,decide:0});
 a.equal((await f.call('POST','',{content:doc(bill('rent','2026-12-31'))})).status,201,'the first bill after a hidden festival');
 a.deepEqual((await stored(f)).hidden,['yugadi']);
 const older=festivals(t,f,createLibraryRoute(f.port,async()=>true));await older.load();a.equal(older.now().state,'retrying');older.set('onam',true);a.deepEqual([older.shown(),older.writes.length],[[],0]);
 const bare=festivals(t,await fixture(t,false));await bare.load();a.equal(bare.now().state,'unavailable');
});
