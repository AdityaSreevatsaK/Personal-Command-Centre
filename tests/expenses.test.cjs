// Expenses. All amounts are samples. The storage rules that the page shares with Outings are tested there.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records'),{createExpensesRoute}=require('../.build/apps/api/src/modules/library/expenses-route');
const {createExpenses}=require('../.build/apps/web/src/modules/expenses/expenses-client'),model=require('../.build/apps/web/src/modules/expenses/expenses-model'),{readDate,readPaste,readTime}=require('../.build/apps/web/src/modules/expenses/expenses-paste');
const {EXPENSES_PATH,EXPENSE_LIMITS:LIMITS,expenseContent,monthId,SETTINGS_ID,STARTERS}=require('../.build/packages/shared-core/expenses');
const {createOutingsCopy}=require('../.build/apps/web/src/offline/outings-copy'),{expensesPort}=require('../.build/apps/web/src/offline/expenses-copy'),{expensesDeviceOf}=require('../.build/apps/web/src/offline/expenses-keeper'),{deviceOf}=require('../.build/apps/web/src/offline/outings-keeper');
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8'),NOW=Date.parse('2027-01-18T09:00:00+05:30');
const spend=(id,date,rupees,more={})=>({id,date,time:'',paise:rupees*100,place:'',category:'gro',type:'need',method:'upi',note:'',...more});
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','optional/0021_page_records.sql'])db.exec(sql(n));
 const now=Date.now(),expires=now+28799000;
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run('fixture-owner','https://issuer.invalid','fixture-subject',1,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run('fixture-owner','fixture-recipient',1,1,1,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token','fixture-session','fixture-owner','https://issuer.invalid','fixture-subject',1,now-1000,expires,'fixture-csrf',0);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){return list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});}};
 const c={principal:{kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'https://issuer.invalid',subject:'fixture-subject',csrf:'fixture-csrf',expiresAtMs:expires,revoked:false},recipientScope:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:expires};
 const route=createExpensesRoute({db:D1,box:await createPrivateRecordBox('ab'.repeat(32))},async()=>true);
 // device: one browser. serve can lose the request (no call) or the answer (call, then null).
 const device=(serve=(_request,send)=>send(),on)=>{
  const sent=[],transport=async(url,init={})=>{
   const request={method:init.method,url,body:init.body&&JSON.parse(init.body)};sent.push(request);
   const r=await serve(request,()=>route(new Request('https://fixture.invalid'+url,init),c,'fixture-correlation'));if(!r)throw new TypeError('no answer');return r;
  };
  const page=createExpenses({verifyFeature:async()=>true,invalidate(){on?.end?.();},canAccess:()=>!on?.ended?.(),csrfFor:()=>'c'.repeat(43),subscribe:()=>()=>{}},'tab',transport,on?.clock??(()=>NOW),0,on),state=page.state.getSnapshot;t.after(()=>{page.reading.cancel();page.dispose();});
  const until=async ready=>{for(let i=0;i<600&&!ready();i++)await new Promise(done=>setTimeout(done,5));a.ok(ready());};
  return {page,sent,state,until,settled:()=>until(()=>['idle','stopped'].includes(state().saving.phase)),load:async()=>{page.reading.load();await until(()=>!page.reading.getSnapshot().pending);a.equal(page.reading.getSnapshot().failure,null);},
   do:(...changes)=>a.equal(page.commit(changes.map(([was,now])=>({id:(was??now).id,was,now}))),null),rows:()=>state().here.entries.map(e=>e.id+' '+e.paise/100),before:()=>state().before.entries.map(e=>e.id+' '+e.paise/100)};
 };
 return {db,device,send:(method,suffix,body,match)=>route(new Request('https://fixture.invalid'+EXPENSES_PATH+suffix,{method,headers:{'Idempotency-Key':'k'+Math.random().toString(36).slice(2),'Content-Type':'application/json',...(match?{'If-Match':'"'+match+'"'}:{})},body:JSON.stringify(body)}),c,'fixture-correlation')};
}
test('two devices and lost answers: nothing is lost, added twice or overwritten without asking',async t=>{
 const {device}=await fixture(t);let lose=0;
 const one=device(async(request,send)=>{if(lose&&request.method!=='GET'){const how=lose;lose=0;if(how>0)await send();return null;}return send();}),two=device();await one.load();await two.load();
 // Edits that follow each other quickly are one save.
 const milk=spend('milk','2027-01-02',50),more={...milk,paise:6000};one.do([null,milk]);one.do([milk,more]);one.do([null,spend('rice','2027-01-03',900)]);await one.settled();a.equal(one.sent.filter(x=>x.method==='POST').length,1);a.deepEqual(one.rows(),['milk 60','rice 900']);
 // The other device still has an empty month.
 two.do([null,spend('tea','2027-01-04',20)]);await two.settled();a.deepEqual(two.rows(),['milk 60','rice 900','tea 20']);
 // The first answer is lost after the save, and the second request never arrives.
 lose=1;one.do([null,spend('bus','2027-01-05',30)]);await one.settled();a.deepEqual(one.rows(),['milk 60','rice 900','tea 20','bus 30']);
 lose=-1;one.do([null,spend('cab','2027-01-05',200)]);await one.settled();await two.load();a.deepEqual(two.rows(),['milk 60','rice 900','tea 20','bus 30','cab 200']);
 // Both changed the same expense: the saved one stays until the person has chosen.
 const mine={...more,paise:7000},theirs={...more,paise:8000};two.do([more,theirs]);await two.settled();one.do([more,mine]);await one.settled();
 a.deepEqual(one.state().clashes,[{id:'milk',mine,there:theirs}]);a.equal(one.rows()[0],'milk 80');one.page.resolve('milk','mine');await one.settled();await two.load();a.equal(two.rows()[0],'milk 70');
 // Deleted there and changed here.
 const cab=two.state().here.entries.find(e=>e.id==='cab');two.do([cab,null]);await two.settled();one.do([cab,{...cab,note:'Sample'}]);await one.settled();a.equal(one.state().clashes[0].there,null);one.page.resolve('cab','there');await one.load();a.ok(!one.rows().some(x=>x.startsWith('cab')));
});
test('moving to another month: added there first, and an interruption never loses it or counts it twice',async t=>{
 const {device}=await fixture(t);let patches=null;
 const one=device((request,send)=>patches!==null&&request.method!=='GET'&&++patches>1?null:send());await one.load();
 const shoes=spend('shoes','2027-01-31',100),moved={...shoes,date:'2026-12-31'};one.do([null,shoes]);await one.settled();
 patches=0;one.do([shoes,moved]);await one.settled();a.equal(one.state().saving.phase,'stopped');a.deepEqual([one.rows(),one.before()],[[],['shoes 100']]);a.deepEqual(one.state().twins,[]);
 // Another device now sees both, counts one and asks.
 const two=device();await two.load();a.deepEqual(two.state().twins,[{id:'shoes',copies:[moved,shoes]}]);const {here,before,categories}=two.state();
 a.deepEqual([model.summary('2027-01','2027-02-01',here.entries,before.entries,categories)].map(s=>[s.now.spent,s.before.spent]),[[10000,0]]);
 patches=null;one.page.retry();await one.settled();await two.load();a.deepEqual([two.rows(),two.before(),two.state().twins],[[],['shoes 100'],[]]);
 // There and back again before anything was sent, and then while the first half is on its way.
 two.do([moved,shoes]);two.do([shoes,moved]);a.equal(two.state().saving.phase,'idle');
 two.do([moved,shoes]);while(two.state().saving.phase!=='sending')await new Promise(setImmediate);two.do([shoes,moved]);await two.settled();await one.load();a.deepEqual([one.rows(),one.before()],[[],['shoes 100']]);
});
test('records: one for each month under its own id, never deleted, and what does not belong is refused',async t=>{
 const {db,device,send}=await fixture(t),january=monthId('2027-01'),content=(...entries)=>({v:1,month:'2027-01',entries}),entry=['a1',31,100,'Sample shop','gro','need','upi','Sample note',''];
 a.equal(january,'20270100-0000-4000-8000-000000000000');a.equal((await send('POST','',{id:january,content:content(entry)})).status,201);a.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM page_record').all()),/Sample|gro|upi/);
 for(const [id,wrong] of [[monthId('2027-02'),content(entry)],[SETTINGS_ID,content(entry)],[january,{v:1,categories:STARTERS}],...[3,7].map(at=>[monthId('2027-03'),{v:1,month:'2027-03',entries:[entry.with(at,'4111 1111 1111 1111')]}])])a.equal((await send('POST','',{id,content:wrong})).status,400);
 a.equal((await send('DELETE','/'+january,undefined,1)).status,404);a.equal(db.prepare('SELECT deleted FROM page_record').get().deleted,0);
 for(const wrong of [{...content(entry),v:2},content(entry,entry),content(['a1',0,...entry.slice(2)]),content(['a1',31,0,...entry.slice(3)]),content(entry.with(5,'other')),content(entry.with(3,'x'.repeat(81))),content(entry.with(7,'x'.repeat(81))),content(entry.toSpliced(3,1)),content(entry.slice(0,8)),...['24:00','9:30','15:07 ','3:07 pm',null,907].map(time=>content(entry.with(8,time))),{...content(),month:'2027-13'}])a.equal(expenseContent(wrong),null);
 a.equal(expenseContent({v:1,month:'2027-02',entries:[['a1',29,...entry.slice(2)]]}),null);
 // The time is optional, and comes back as it was.
 for(const time of ['','00:00','15:07'])a.deepEqual(model.expensesOf(expenseContent(content(entry.with(8,time)))).map(e=>[e.date,e.time]),[['2027-01-31',time]]);a.equal(model.sameExpense(spend('a','2027-01-02',1),spend('a','2027-01-02',1,{time:'15:07'})),false);
 // A colour is one of the names in the list.
 a.ok(expenseContent({v:1,categories:STARTERS}));a.equal(new Set(STARTERS.map(c=>c.colour)).size,STARTERS.length);for(const colour of ['#ff0000','Green',undefined])a.equal(expenseContent({v:1,categories:[{...STARTERS[0],colour}]}),null);
 // A month that is full stays under what the table allows, and the page refuses one more with everything kept.
 const one=device();await one.load();const many=Array.from({length:160},(_,i)=>spend('e'+i,'2027-01-10',99999999,{place:'ಅ'.repeat(80),note:'ಅ'.repeat(80)}));
 one.do(...many.slice(0,135).map(e=>[null,e]));await one.settled();a.equal(one.state().saving.phase,'idle');a.ok(db.prepare('SELECT max(length(sealed)) AS n FROM page_record').get().n<100000);
 a.match(one.page.commit(many.slice(135).map(e=>({id:e.id,was:null,now:e}))),/no room .* January 2027/);a.equal(one.state().here.entries.length,136);
 // A newer shape is left alone.
 db.prepare("UPDATE page_record SET sealed='pcc1.k1."+'A'.repeat(60)+"',revision=revision+1").run();const two=device();await two.load();a.equal(two.state().here.locked,true);a.match(two.page.commit([{id:'x',was:null,now:spend('x','2027-01-01',1)}]),/can’t be opened/);
});
test('totals: to the same day, savings put aside, bills apart, and the categories of two devices joined',()=>{
 const list=[spend('a','2027-01-05',100),spend('b','2027-01-18',50,{type:'want',category:'eat'}),spend('c','2027-01-06',500,{type:'saving',category:'sav'}),spend('d','2027-01-25',70)],earlier=[spend('e','2026-12-18',30),spend('f','2026-12-19',40)];
 const now=model.summary('2027-01','2027-01-18',list,earlier,STARTERS),after=model.summary('2027-01','2027-02-02',list,earlier,STARTERS);
 a.deepEqual([now.day,now.now,now.before.spent,now.later],[18,{spent:15000,aside:50000},3000,7000]);a.deepEqual([after.day,after.now.spent,after.before.spent],[null,22000,7000]);a.deepEqual(now.categories.map(c=>c.id),['gro','eat']);
 a.equal(model.summary('2027-03','2027-03-31',[],[spend('x','2027-02-28',5)],STARTERS).before.spent,500);
 const bills={bills:[{name:'Sample broadband',paid:[['2026-12-30',79900,'2027-01-02'],['2026-11-30',79900,'2026-12-01']]}]};a.equal(model.billsPaid(bills,'2027-01'),79900);
 a.equal(model.likeABill(bills,spend('x','2027-01-05',799)),'Sample broadband');a.equal(model.likeABill(bills,spend('x','2027-01-06',799)),null);
 const change=(id,part)=>STARTERS.map(c=>c.id===id?{...c,...part}:c);
 a.deepEqual(model.mergedCategories(change('gro',{limitPaise:5}),STARTERS,change('eat',{name:'Food'})).filter(c=>c.limitPaise||c.name==='Food').map(c=>c.id),['gro','eat']);
 a.equal(model.mergedCategories(change('gro',{limitPaise:5}),STARTERS,change('gro',{limitPaise:9})),null);a.equal(model.mergedCategories(change('gro',{limitPaise:5}),STARTERS,change('gro',{limitPaise:9}),true)[0].limitPaise,9);
});
test('pasted rows: dates, amounts and names are read exactly or marked, and never guessed',()=>{
 const empty={date:'2027-01-18',time:'',amount:'',place:'',category:'',type:'',method:'upi',note:''},read=(text,from='date')=>readPaste(text,from,empty,STARTERS);
 a.deepEqual(read('05/01/2027\t₹1,386.50\tSample shop\tgroceries\tNeed\tCash\tRice\r\n\t240\t\tEating out\r\n').rows,[{date:'2027-01-05',time:'',amount:'₹1,386.50',place:'Sample shop',category:'gro',type:'need',method:'cash',note:'Rice'},{date:'2027-01-05',time:'',amount:'240',place:'',category:'eat',type:'want',method:'upi',note:''}]);
 a.equal(model.readAmount('₹1,386.50'),138650);a.equal(model.readAmount('Rs. 1,23,456'),12345600);for(const wrong of ['1,5','1.234,50','-5','(5)','0','12.345','5 Dr',''])a.equal(model.readAmount(wrong),null,wrong);
 const [odd]=read('soon\t12x\t\tPets\tLuxury\tCheque').rows,{expense,errors}=model.readRow(odd,STARTERS,'x');a.equal(expense,null);a.deepEqual(Object.keys(errors).sort(),['amount','category','date','method','type']);a.match(errors.category,/“Pets”/);
 // The heading names the columns, in any order. A cell in quotation marks can hold a line break.
 a.deepEqual(read('Note\tAmount\tPaid to\tDate\n"Two\nlines ""here"""\t10\tSample  shop\t2027-01-02').rows,[{...empty,date:'2027-01-02',amount:'10',place:'Sample shop',note:'Two lines "here"'}]);
 a.deepEqual(read('10\t\tFun\n20\t\tFun','amount').rows.map(r=>[r.amount,r.category,r.type]),[['10','fun','want'],['20','fun','want']]);a.match(read('1\t2','note').problem,/don’t fit/);
 for(const [typed,date] of [['5 Jan 2027','2027-01-05'],['05-Jan-27','2027-01-05'],['Jan 5, 2027','2027-01-05'],['Tue 5 January 2027','2027-01-05'],['5.1.2027','2027-01-05'],['31/02/2027',null],['5 Jan',null],['5/2027',null]])a.equal(readDate(typed),date,typed);
 // A name that every object in JavaScript has is ordinary text, not a heading.
 for(const word of ['constructor','__proto__'])a.deepEqual(read(word+'\nSample shop','place').rows.map(r=>r.place),[word,'Sample shop']);
 // One date that only works with the month first makes all dates of numbers in the list unclear.
 a.deepEqual(read('01/13/2027\t5\n01/02/2027\t5').rows.map(r=>r.date),['?01/13/2027','?01/02/2027']);
});
test('pasted times: with the date or in a column of their own, and one that could be morning or evening is marked',()=>{
 const empty={date:'2027-01-18',time:'',amount:'',place:'',category:'',type:'',method:'upi',note:''},read=(text,more={})=>readPaste(text,'date',{...empty,...more},STARTERS).rows.map(r=>[r.date,r.time,r.amount]);
 a.deepEqual(read('17/01/2027 15:07\t5\n17 Jan 2027, 3:07:45 PM\t6\n17/01/2027\t7\n\t8'),[['2027-01-17','15:07','5'],['2027-01-17','15:07','6'],['2027-01-17','','7'],['2027-01-17','','8']]);
 a.deepEqual(read('17/01/2027\t3 pm\t5\n\t\t6\n\tnoon\t7'),[['2027-01-17','15:00','5'],['2027-01-17','','6'],['2027-01-17','?noon','7']]);a.deepEqual(read('Amount\tTime\tDate\n5\t09:30\t17/01/2027'),[['2027-01-17','09:30','5']]);
 // 9:30 is only clear beside a time that shows the 24-hour clock. 0.25 is a quarter of a day in Excel.
 a.deepEqual(read('17/01/2027 9:30\t5'),[['2027-01-17','?9:30','5']]);a.deepEqual(read('17/01/2027 9:30\t5\n17/01/2027 18:00\t6').map(r=>r[1]),['09:30','18:00']);
 for(const wrong of ['25:10','15:60','15 pm','0.25','15','3:7 pm'])a.equal(readTime(wrong),null,wrong);a.equal(readTime('12:05 a.m.'),'00:05');
 // The list still says which way round its dates are, and two times for one expense are left to the person.
 a.deepEqual(read('01/13/2027 15:07\t5\n01/02/2027 15:07\t5').map(r=>r[0]),['?01/13/2027','?01/02/2027']);a.deepEqual(read('17/01/2027 15:07\t16:00\t5'),[['2027-01-17','?16:00','5']]);
 // Excel copies a date that shows as date and time with midnight. That is a day without a time, in each way it is written.
 a.deepEqual(read('17/01/2027 00:00\t5\n17/01/2027 0:00:00\t6\n17-Jan-2027 12:00:00 AM\t7\n17/01/2027 15:07\t8'),[['2027-01-17','','5'],['2027-01-17','','6'],['2027-01-17','','7'],['2027-01-17','15:07','8']]);a.deepEqual(read('17/01/2027 00:00\t16:00\t5'),[['2027-01-17','16:00','5']]);
 // So it doesn't show the 24-hour clock either, but midnight in a column of its own does.
 a.deepEqual(read('17/01/2027 00:00\t9:30\t5'),[['2027-01-17','?9:30','5']]);a.deepEqual(read('17/01/2027\t00:00\t5\n17/01/2027\t9:30\t6').map(r=>r[1]),['00:00','09:30']);
 // A date alone leaves the time that a row has. What is not understood keeps the row from being saved.
 a.deepEqual(read('17/01/2027\t5',{time:'15:07'}),[['2027-01-17','15:07','5']]);const row=time=>model.readRow({...empty,amount:'5',category:'gro',time},STARTERS,'x');a.equal(row('').expense.time,'');a.equal(row('?9:30').expense,null);a.match(row('?9:30').errors.time,/“9:30”/);
});
test('within a day, rows go by their time, and those without one follow in the order they were added',()=>{
 const list=[spend('none1','2027-01-17',5),spend('late','2027-01-17',5,{time:'21:15'}),spend('next','2027-01-18',5,{time:'08:00'}),spend('none2','2027-01-17',5),spend('early','2027-01-17',5,{time:'09:30'})],ids=sorting=>model.sorted(list,sorting,STARTERS).map(e=>e.id);
 a.deepEqual(ids(model.byDate),['early','late','none1','none2','next']);a.deepEqual(ids({by:'amount',down:false}),['early','late','none1','none2','next']);a.deepEqual(ids({by:'date',down:true}),['next','none1','none2','late','early']);
});
test('a known place fills the category and the payment method, and never what the person chose',()=>{
 const places=model.knownPlaces([spend('b','2027-01-09',1,{place:'Sample Mart',category:'sho',method:'card'}),spend('a','2027-01-02',1,{place:'sample mart'}),spend('c','2027-01-03',1,{place:'Sample Mart Cafe',category:'eat',method:'cash'})]);a.deepEqual([...places.values()].map(p=>p.name),['Sample Mart','Sample Mart Cafe']);
 const type=(...steps)=>{let row={text:{date:'2027-01-18',time:'',amount:'',place:'',category:'',type:'',method:'upi',note:''},chosen:[]};for(const [column,value] of steps)row=model.withChoice(row.text,row.chosen,column,value,STARTERS,places,'upi');const {category,type,method}=row.text;return [category,type,method];};
 a.deepEqual(type(['place','SAMPLE MART ']),['sho','want','card']);
 // One name can be the beginning of another, or of a place that is new.
 a.deepEqual(type(['place','Sample Mart'],['place','Sample Mart Cafe']),['eat','want','cash']);a.deepEqual(type(['place','Sample Mart'],['place','Sample Market']),['','','upi']);
 a.deepEqual(type(['category','gro'],['place','Sample Mart']),['gro','need','card']);a.deepEqual(type(['method','upi'],['place','Sample Mart'],['category','sho'],['place','']),['sho','want','upi']);
});
test('keys: Tab runs through the cells and rows, Enter goes down and makes a new row only after something was typed',()=>{
 const order=['one','two','blank'],go=(key,id,column,more={})=>{const next=model.nextCell(order,{id,column,saved:id!=='blank',filled:false,...more},{key:key.replace('Shift+',''),shiftKey:key.startsWith('Shift+')});return next&&[next.id,next.column];};
 a.equal(go('Tab','one','amount'),null);a.equal(go('Tab','one','note'),null,'the delete button is next');a.deepEqual(go('Tab','one',null),['two','date']);a.deepEqual(go('Shift+Tab','two','date'),['one','note']);a.equal(go('Shift+Tab','one','date'),null);
 a.deepEqual(go('Enter','one','category'),['two','category']);a.deepEqual(go('Enter','two','note'),['blank','note']);a.deepEqual(go('Shift+Enter','two','note'),['one','note']);a.equal(go('Enter','one',null),null,'the button itself');
 a.equal(go('Enter','blank','amount'),null);a.equal(go('Tab','blank','note'),null,'out of the table');a.deepEqual(go('Enter','blank','note',{filled:true}),[null,'amount']);a.deepEqual(go('Tab','blank',null,{filled:true}),[null,'date']);a.deepEqual(go('Escape','one','date'),null);
});
test('Undo of an addition that was edited since: both go, nothing is blamed on another device, and a real change there is still asked about',async t=>{
 const {device}=await fixture(t);let offline=false;const one=device((_request,send)=>offline?null:send()),two=device();await one.load();
 const tea=spend('tea','2027-01-04',20),more={...tea,paise:3000},bus=spend('bus','2027-01-05',30);
 offline=true;one.do([null,tea]);await one.settled();one.do([tea,more]);await one.settled();one.do([tea,null],[null,bus]);a.deepEqual(one.rows(),['bus 30']);
 offline=false;one.page.retry();await one.settled();a.deepEqual([one.rows(),one.state().clashes,one.state().saving.phase],[['bus 30'],[],'idle']);
 one.do([null,tea]);await one.settled();one.do([tea,more]);await one.settled();one.do([tea,null]);await one.settled();await two.load();a.deepEqual([one.state().clashes,two.rows()],[[],['bus 30']]);
 const theirs={...bus,paise:4000};two.do([bus,theirs]);await two.settled();one.do([bus,null]);await one.settled();a.deepEqual(one.state().clashes,[{id:'bus',mine:null,there:theirs}]);
});
test('moved here and changed there: both versions are shown before one of them is deleted',async t=>{
 const {device}=await fixture(t),one=device(),two=device();await one.load();const shoes=spend('shoes','2027-01-31',100),moved={...shoes,date:'2026-12-31'},theirs={...shoes,paise:25000,note:'Sample'};
 one.do([null,shoes]);await one.settled();await two.load();two.do([shoes,theirs]);await two.settled();one.do([shoes,moved]);await one.settled();
 a.deepEqual(one.state().twins,[{id:'shoes',copies:[moved,theirs]}]);one.page.keepIn('shoes',theirs.date);await one.settled();await two.load();a.deepEqual([two.rows(),two.before()],[['shoes 250'],[]]);
});
test('changed here and moved there: found in the months around it, so keeping mine does not count it twice',async t=>{
 const {device}=await fixture(t),one=device(),two=device();await one.load();const shoes=spend('shoes','2027-01-31',100),hat=spend('hat','2027-01-30',50),moved={...shoes,date:'2027-02-01'},mine={...shoes,paise:20000};
 one.do([null,shoes],[null,hat]);await one.settled();await two.load();two.do([shoes,moved],[hat,{...hat,date:'2026-08-30'}]);await two.settled();
 one.do([shoes,mine]);await one.settled();a.deepEqual(one.state().clashes,[{id:'shoes',mine,there:moved}]);one.page.resolve('shoes','mine');await one.settled();
 two.page.show('2027-02');await two.load();a.deepEqual([two.rows(),two.before()],[[],['shoes 200']]);
 // Further away it is not found, and the page says that it can't be sure.
 one.do([hat,{...hat,paise:1}]);await one.settled();a.equal(one.state().clashes[0].there,null);
});
test('a month that can’t be opened is skipped and named, and the others are still saved',async t=>{
 const {db,device}=await fixture(t),one=device(),two=device();await two.load();two.do([null,spend('old','2026-08-01',5)]);await two.settled();db.prepare("UPDATE page_record SET sealed='pcc1.k1."+'A'.repeat(60)+"',revision=revision+1").run();
 await one.load();one.do([null,spend('a','2026-08-02',1)],[null,spend('b','2027-01-02',2)]);await one.settled();a.equal(one.state().saving.phase,'stopped');a.match(one.state().saving.text,/August 2026 can’t be opened/);a.deepEqual([...one.state().waiting],['a']);
 one.do([null,spend('c','2027-01-03',3)]);await one.settled();a.match(one.state().saving.text,/August 2026/);await two.load();a.deepEqual(two.rows(),['b 2','c 3']);
});
test('pasted quotation marks and weekdays: no row is swallowed and no date is turned round',()=>{
 const empty={date:'2027-01-18',time:'',amount:'',place:'',category:'',type:'',method:'upi',note:''},read=(text,from='date')=>readPaste(text,from,empty,STARTERS).rows;
 a.deepEqual(read('5\t\tFun\t\t\t"Milk\n7\t\tFun\t\t\t12" pan','amount').map(r=>[r.amount,r.note]),[['5','"Milk'],['7','12" pan']]);
 a.deepEqual(read('5\t\tFun\t\t\t"Milk\n7\t\tFun\t\t\tTV 32"\n8\t\tFun\t\t\t"two\nlines"','amount').map(r=>[r.amount,r.note]),[['5','"Milk'],['7','TV 32"'],['8','two lines']]);
 a.deepEqual(read('5\t\tFun\t\t\t"Milk\n6\t\tFun\t\t\t"two\nlines, 12"" pan"\n7\t\tFun','amount').map(r=>[r.amount,r.note]),[['5','"Milk'],['6','two lines, 12" pan'],['7','']]);
 a.deepEqual(read('Wed 01/13/2027\t5\nTue 01/12/2027\t5').map(r=>r.date),['?Wed 01/13/2027','?Tue 01/12/2027']);
});
test('a new month is followed, unless another one was chosen or a row is being typed',async t=>{
 const {device}=await fixture(t),follow=(before=()=>{})=>{const {page,state}=device();before(page);page.follow('2027-02-01');return [page,state];};
 a.equal(follow()[1]().month,'2027-02');a.equal(follow(page=>page.show('2026-12'))[1]().month,'2026-12');
 const [page,state]=follow(x=>x.drafts.put({id:'x',month:'2027-01',base:null,text:{date:'2027-01-31',time:'',amount:'5',place:'',category:'',type:'',method:'upi',note:''},chosen:[],left:false,asked:false}));a.equal(state().month,'2027-01');
 page.drafts.drop('x');page.follow('2027-02-01');a.equal(state().month,'2027-02');page.show('2027-01');page.follow('2027-02-01');a.equal(state().month,'2027-01');
});
// The browser's database in memory, as one person's device. Each tab is a page over it. offline: no server to ask.
async function phone(device){
 const f={state:undefined,expenses:undefined,waiting:new Map(),now:NOW,offline:false,full:false,ended:false,news:new Set()},who={profile:'a'.repeat(64),endsAtMs:NOW+8*3600000};
 const change=async decide=>{
  const {result,wipe,state,expenses,put=[],drop=[]}=decide(structuredClone(f.state),structuredClone([...f.waiting.values()]),structuredClone(f.expenses));if(f.full&&(put.length||expenses))throw new DOMException('full','QuotaExceededError');
  if(wipe)f.state=f.expenses=undefined;if(state!==undefined)f.state=state;if(expenses!==undefined)f.expenses=structuredClone(expenses);for(const [,id] of drop)f.waiting.delete(id);for(const [,x] of put)f.waiting.set(x.id,structuredClone(x));
  if(put.length||drop.length)for(const seen of f.news)setImmediate(seen);return result;
 };
 const copy=createOutingsCopy({change,must:change,bare:async()=>{},read:async()=>{throw Error('not used');},destroy:async()=>{}},()=>f.now);await copy.begin(who);
 return Object.assign(f,{copy,who,keys:()=>[...f.waiting.keys()],changes:()=>[...f.waiting.values()].sort((x,y)=>x.n-y.n).map(x=>x.change.id+' '+(x.change.now?x.change.now.paise/100:'deleted')),
  tab(serve=(_request,send)=>send()){const tab=device((request,send)=>f.offline?null:serve(request,send),{clock:()=>f.now,away:()=>f.offline,ended:()=>f.ended,end:()=>{f.ended=true;},port:{...expensesPort(copy,who.profile,who.endsAtMs),watch:seen=>{f.news.add(seen);return()=>f.news.delete(seen);}}});
   return {...tab,kept:()=>tab.until(()=>tab.state().saving.phase==='kept'),idle:()=>tab.until(()=>tab.state().saving.phase==='idle'&&!f.waiting.size),shown:()=>tab.until(()=>tab.state().here&&!tab.state().here.partial)};}
 });
}
const pause=()=>new Promise(done=>setTimeout(done,30));
test('without a connection: kept over a reload, and joined with what another device saved in the same month meanwhile',async t=>{
 const {device}=await fixture(t),f=await phone(device),milk=spend('milk','2027-01-02',50),rice=spend('rice','2027-01-03',900),old=spend('old','2026-12-30',5);
 // The laptop is another person's computer that is only remembered. It saves online, and nothing is kept there.
 const session=more=>({getSnapshot:()=>({status:'ready',instanceKey:'tab',profile:f.who.profile,expiresAtMs:f.who.endsAtMs,capabilities:['notes'],...more}),subscribe:()=>()=>{}}),guest=session({remembered:true});
 for(const keeps of [expensesDeviceOf,deviceOf]){a.ok(keeps(session({})));a.equal(keeps(guest),undefined);}
 const laptop=device(undefined,expensesDeviceOf(guest));a.equal(laptop.state().device,null);
 const first=f.tab();await first.load();first.do([null,milk],[null,rice],[null,old]);await first.idle();f.offline=true;
 first.do([null,spend('tea','2027-01-04',20)]);first.do([rice,null]);first.do([null,spend('gone','2027-01-04',1)]);first.do([spend('gone','2027-01-04',1),null]);await first.kept();await pause();a.deepEqual(f.changes(),['tea 20','rice deleted'],'what was added and deleted again leaves nothing');first.page.dispose();
 // The other device saves the month twice, and deletes nothing that waits.
 await laptop.load();laptop.do([null,spend('bus','2027-01-05',30)]);await laptop.settled();laptop.do([milk,{...milk,paise:6000}]);await laptop.settled();
 // Opened again without a connection: the copy, and what waits.
 const second=f.tab();second.page.load();await second.shown();await second.kept();a.deepEqual([second.rows(),second.before(),second.state().device.removed.map(e=>e.id)],[['milk 50','tea 20'],['old 5'],['rice']]);
 // Brought back before it was ever sent.
 second.do([null,rice]);await pause();a.deepEqual(f.changes(),['tea 20']);second.do([rice,null]);await pause();
 f.offline=false;second.page.retry();await second.idle();await laptop.load();a.deepEqual(laptop.rows(),['milk 60','bus 30','tea 20']);a.equal(laptop.state().clashes.length,0);
 // The copy holds this month and the one before, as the server has them, and the categories once they were read.
 await second.load();await pause();a.deepEqual(f.expenses.items.map(x=>[x.id.slice(0,6),x.content.entries?.length??'categories']),[['202612',1],['202701',3],['ffffff','categories']]);
});
test('the month changes at midnight without a connection: the new one was never loaded, can be added to, and is joined later',async t=>{
 const {device}=await fixture(t),f=await phone(device),laptop=device(),one=f.tab();await one.load();one.do([null,spend('milk','2027-01-31',50)]);await one.idle();
 laptop.do([null,spend('rent','2027-02-01',9000)]);await laptop.settled();
 f.offline=true;f.now=Date.parse('2027-02-01T00:10:00+05:30');one.page.follow('2027-02-01');await pause();a.deepEqual([one.state().month,one.state().here.partial,one.before()],['2027-02',true,['milk 50']]);
 const tea=spend('tea','2027-02-01',20);one.do([null,tea]);one.do([tea,{...tea,paise:2500}]);await one.kept();a.deepEqual(one.rows(),['tea 25']);one.page.dispose();
 const two=f.tab();two.page.load();await two.kept();await two.until(()=>two.state().before!==null&&two.rows().length===1);a.deepEqual([two.state().here.partial,two.rows(),two.before()],[true,['tea 25'],['milk 50']]);
 f.offline=false;two.page.retry();await two.idle();await two.load();a.deepEqual(two.rows(),['rent 9000','tea 25']);await pause();a.deepEqual(f.expenses.items.map(x=>x.id.slice(0,6)),['202701','202702','ffffff'],'older months go from the copy');
});
test('changed on two devices while one was offline: nothing is overwritten, the question survives a reload, and each answer does what it says',async t=>{
 const {device}=await fixture(t),f=await phone(device),laptop=device(),milk=spend('milk','2027-01-02',50),rice=spend('rice','2027-01-03',900),one=f.tab();await one.load();one.do([null,milk],[null,rice]);await one.idle();await laptop.load();
 f.offline=true;const mine={...milk,paise:7000},theirs={...milk,paise:8000};one.do([milk,mine]);one.do([rice,null]);one.do([null,spend('tea','2027-01-04',20)]);await one.kept();await pause();
 const more={...rice,note:'Sample'};laptop.do([milk,theirs],[rice,more]);await laptop.settled();
 f.offline=false;one.page.retry();await one.until(()=>one.state().clashes.length===2&&one.state().saving.phase==='idle');a.deepEqual(one.state().clashes,[{id:'milk',mine,there:theirs},{id:'rice',mine:null,there:more}]);a.deepEqual(one.rows(),['milk 80','rice 900','tea 20']);await pause();a.deepEqual(f.changes(),['milk 70','rice deleted']);one.page.dispose();
 const two=f.tab(),three=f.tab();for(const tab of [two,three]){await tab.load();await tab.until(()=>tab.state().clashes.length===2);}
 two.page.resolve('milk','mine');two.page.resolve('rice','there');await two.idle();await three.until(()=>!three.state().clashes.length);await laptop.load();a.deepEqual(laptop.rows(),['milk 70','rice 900','tea 20']);
});
test('an answer that was lost: entered once, also by two tabs, and one that may have been deleted elsewhere since is asked about',async t=>{
 const {device}=await fixture(t),f=await phone(device),laptop=device();let lose=null;
 const serve=async(request,send)=>{if(lose&&request.method!=='GET'){const how=lose;if(how==='after')await send();return null;}return send();};
 const one=f.tab(serve);await one.load();const tea=spend('tea','2027-01-04',20);
 for(const how of ['after','before']){
  lose=how;one.do([null,{...tea,id:how}]);await one.kept();await pause();a.equal(f.changes().length,1);const tabs=[f.tab(serve),f.tab(serve)];lose=null;one.page.retry();await one.idle();for(const tab of tabs){await tab.until(()=>!tab.state().waiting.size);tab.page.dispose();}
  await laptop.load();a.equal(laptop.rows().filter(x=>x.startsWith(how)).length,1);
 }
 // It arrived, and was deleted on the other device before this one heard of it. It does not come back by itself.
 lose='after';one.do([null,tea]);await one.kept();await laptop.load();laptop.do([tea,null]);await laptop.settled();one.page.dispose();lose=null;const two=f.tab(serve);await two.until(()=>two.state().clashes.length===1);
 a.deepEqual(two.state().clashes,[{id:'tea',mine:tea,there:null,unsure:true}]);await laptop.load();a.ok(!laptop.rows().some(x=>x.startsWith('tea')));two.page.resolve('tea','there');await two.idle();
 // Added and deleted again here while the first try may still be on its way.
 let held;lose=null;const slow=f.tab(async(request,send)=>{if(!held&&request.method==='PATCH'){held=send;return null;}if(!held||!request.url.endsWith('reconcile'))return send();return null;});await slow.load();
 slow.do([null,tea]);await slow.kept();slow.do([tea,null]);await slow.idle();a.equal((await held()).status,412,'the late one is refused');await laptop.load();a.ok(!laptop.rows().some(x=>x.startsWith('tea')));
});
test('the sign-in ends while changes wait: they stay on the device and go out after the next one',async t=>{
 const {device}=await fixture(t),f=await phone(device),laptop=device();let refuse=true;
 const one=f.tab(async(request,send)=>refuse&&request.method!=='GET'?new Response(null,{status:401}):send());await one.load();one.do([null,spend('tea','2027-01-04',20)]);await one.until(()=>f.ended);await pause();one.page.dispose();
 a.deepEqual(f.changes(),['tea 20']);a.equal([...f.waiting.values()][0].tried,null,'a refusal is an answer');
 refuse=false;f.ended=false;f.now+=9*3600000;await f.copy.begin({...f.who,endsAtMs:f.now+8*3600000});const two=f.tab();await two.idle();await laptop.load();a.deepEqual(laptop.rows(),['tea 20']);
});
test('a full device: the page says that it could not keep the change, saves it from memory, and keeps it once there is room',async t=>{
 const {device}=await fixture(t),f=await phone(device),laptop=device(),one=f.tab();await one.load();f.offline=f.full=true;const tea=spend('tea','2027-01-04',20);one.do([null,tea]);await one.until(()=>one.state().saving.phase==='stopped');a.match(one.state().saving.text,/could not keep them either/);a.deepEqual([f.waiting.size,one.rows()],[0,['tea 20']]);
 f.full=false;one.do([tea,{...tea,paise:3000}]);await one.kept();await pause();a.deepEqual(f.changes(),['tea 30']);
 f.full=true;one.do([null,spend('bus','2027-01-05',30)]);await one.until(()=>one.state().saving.phase==='stopped');f.offline=false;one.page.retry();await one.until(()=>one.state().saving.phase==='idle');await laptop.load();a.deepEqual(laptop.rows(),['tea 30','bus 30']);
});
test('changed in one tab just as another has saved the expense: the month is read again first, and each answer to a real question holds',async t=>{
 const {device}=await fixture(t),f=await phone(device),laptop=device(),one=f.tab(),[deaf]=f.news,found=[];let arrive,held;const two=f.tab(async(request,send)=>{if(request.method!=='GET')await held;return send();});await one.load();await two.load();
 // elsewhere: a third change comes from the other device, so that there is something to ask.
 for(const elsewhere of [false,true])for(const how of ['mine','there']){
  const id=how+elsewhere,tea=spend(id,'2027-01-04',20),amount=tab=>tab.rows().find(x=>x.startsWith(id+' '));
  // The first tab shows what waits, and hears that it was saved only together with its own change.
  held=new Promise(done=>arrive=done);two.do([null,tea]);await one.until(()=>amount(one));await pause();f.news.delete(deaf);arrive();await two.idle();if(elsewhere){await laptop.load();laptop.do([tea,{...tea,paise:3000}]);await laptop.settled();}
  f.news.add(deaf);one.do([tea,{...tea,paise:7000}]);await pause();one.page.retry();await one.until(()=>one.state().clashes.length||one.state().saving.phase==='idle');
  const asked=one.state().clashes.map(c=>c.there?.paise??null);if(asked.length)one.page.resolve(id,how);await one.idle();await pause();await laptop.load();found.push([asked,amount(laptop),amount(one)]);
 }
 a.deepEqual(found,[[[],'minefalse 70','minefalse 70'],[[],'therefalse 70','therefalse 70'],[[3000],'minetrue 70','minetrue 70'],[[3000],'theretrue 30','theretrue 30']]);
});
test('a tab that shows an older month leaves this month and the one before in the copy',async t=>{
 const {device}=await fixture(t),f=await phone(device),one=f.tab();await one.load();one.do([null,spend('milk','2027-01-02',50)]);await one.idle();await pause();one.page.dispose();
 const two=f.tab();two.page.show('2026-10');await two.load();two.do([null,spend('old','2026-10-02',5)]);await two.idle();await pause();a.deepEqual(f.expenses.items.map(x=>[x.id.slice(0,6),x.content.entries?.length??'categories']),[['202612',0],['202701',1],['ffffff','categories']]);
});
