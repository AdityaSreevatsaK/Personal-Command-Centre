// Outings. All titles, places, people, dates and amounts are invented.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox,MAX_PRIVATE_RECORD_BYTES}=require('../.build/apps/api/src/core/private-records');
const {createOutingsRoute}=require('../.build/apps/api/src/modules/library/outings-route');
const {createOutings,draftChanged}=require('../.build/apps/web/src/modules/outings/outings-client'),model=require('../.build/apps/web/src/modules/outings/outings-model');
const {createOutingsCopy}=require('../.build/apps/web/src/offline/outings-copy'),{withWaiting}=require('../.build/apps/web/src/offline/outings-waiting');
const {SETTLED_MS}=require('../.build/apps/web/src/core/settle-write'),{ReadError}=require('../.build/apps/web/src/core/scoped-read'),{toastStore}=require('../.build/apps/web/src/core/toast-store');
const {decodeOutingsPage,isOutingDate,OUTING_LIMITS:LIMITS,OUTINGS_PATH,outingContent}=require('../.build/packages/shared-core/outings');
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8');
const TODAY='2026-12-26',NOW=Date.parse(TODAY+'T09:00:00+05:30');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const outing=(title,date,more={})=>({v:3,title,kind:'day',date,end:null,who:'',again:null,note:'',places:[],details:[],money:[],...more});
const paid=(item,paise,date=null,more={})=>({date,item,quantity:null,unit:'',paise,note:'',...more});
// What a release from before the money rows saved.
const firstOuting=(title,date,paise)=>{const {money:_,...base}=outing(title,date);return {...base,v:1,paise};};
// And one from before quantities were numbers: any text of up to 20 letters.
const secondOuting=(title,date,rows)=>({...outing(title,date),v:2,money:rows.map(([quantity,note='',item='Sample'])=>({date:null,item,quantity,paise:100,note}))});
async function fixture(t,table=true){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql'])db.exec(sql(n));
 const activate=()=>db.exec(sql('optional/0021_page_records.sql'));if(table)activate();
 const now=Date.now(),expires=now+28799000;
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run('fixture-owner','https://issuer.invalid','fixture-subject',1,1,1);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run('fixture-owner','fixture-recipient',1,1,1,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token','fixture-session','fixture-owner','https://issuer.invalid','fixture-subject',1,now-1000,expires,'fixture-csrf',0);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){db.exec('BEGIN');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const c={principal:{kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'https://issuer.invalid',subject:'fixture-subject',csrf:'fixture-csrf',expiresAtMs:expires,revoked:false},recipientScope:'fixture-recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:expires};
 const box=await createPrivateRecordBox('ab'.repeat(32)),route=createOutingsRoute({db:D1,box},async()=>true,()=>NOW);let n=0;
 const call=async(method,suffix='',{match,body,key='k'+n++}={},context=c)=>{const r=await route(new Request('https://fixture.invalid'+OUTINGS_PATH+suffix,{method,headers:{...(method==='GET'?{}:{'Idempotency-Key':key}),...(match?{'If-Match':'"'+match+'"'}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}),context,'fixture-correlation');return {status:r.status,text:await r.clone().text(),data:(await r.json()).data};};
 // Straight into the table, for the tests that need many or odd ones.
 const store=async(record,content)=>db.prepare('INSERT INTO page_record VALUES(?,?,?,1,1,1,0,?,?)').run('fixture-owner','outing',record,'k',await box.seal({owner:'fixture-owner',kind:'outing',id:record,revision:1},content));
 return {db,c,call,activate,store};
}
test('before its table exists the page is told that outings are not set up, and the table takes any page kind by its pattern',async t=>{
 const {db,call,activate}=await fixture(t,false),create={body:{id:id(1),content:outing('Sample hill','2019')}};
 a.deepEqual((await call('GET')).data,{available:false});a.equal((await call('POST','',create)).status,503);
 activate();a.deepEqual((await call('GET')).data,{available:true,items:[],nextCursor:null,marks:[]});a.equal((await call('POST','',create)).status,201);
 const insert=kind=>db.prepare("INSERT INTO page_record VALUES('fixture-owner',?,'x',1,1,1,0,'k',?)").run(kind,'pcc1.'+'x'.repeat(60));
 insert('later-page');for(const kind of ['','Outing','-x','a b','a1','x'.repeat(41)])a.throws(()=>insert(kind),/CHECK/,kind);
});
test('an outing is sealed whole, belongs to one owner, and an old copy or a deleted id never overwrites anything',async t=>{
 const {db,c,call}=await fixture(t),first=outing('Sample hill','2009-03',{who:'Sample friend',money:[paid('Sample ticket',123456)],note:'Sample note',places:[{name:'Sample fort',note:'Early'}],details:[{label:'Stayed at',value:'Sample lodge'}]});
 a.deepEqual((await call('POST','',{body:{id:id(1),content:first}})).data,{id:id(1),revision:1});
 a.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM page_record').all()),/Sample|2009|123456|Stayed|trip/);
 a.deepEqual((await call('GET')).data.items,[{id:id(1),revision:1,content:first}]);
 a.equal((await call('POST','',{body:{id:id(1),content:first}})).status,412,'an id is used once');
 a.equal((await call('POST','',{body:{id:id(2),content:first},key:'twice'})).status,201);a.deepEqual((await call('POST','',{body:{id:id(2),content:first},key:'twice'})).data,{id:id(2),revision:1},'a copy sent by the browser itself');a.deepEqual((await call('DELETE','/'+id(2),{match:1,key:'gone'})).data,(await call('DELETE','/'+id(2),{match:1,key:'gone'})).data);db.exec("DELETE FROM page_record WHERE write_key='gone'");
 const edit=(match,title)=>call('PATCH','/'+id(1),{match,body:{content:{...first,title}}});
 a.equal((await edit(1,'Second')).data.revision,2);a.equal((await edit(1,'Old copy')).status,412);a.equal((await edit(0,'Blind')).status,428);
 for(const context of [{...c,principal:{...c.principal,ownerId:'another-owner'}},{...c,recoveryEpoch:2}])for(const [method,suffix,more] of [['GET',''],['DELETE','/'+id(1),{match:2}],['PATCH','/'+id(1),{match:2,body:{content:first}}]])a.equal((await call(method,suffix,more,context)).status,503);
 a.equal((await call('GET')).data.items[0].content.title,'Second');
 a.equal((await call('DELETE','/'+id(1),{match:2})).status,200);a.deepEqual(db.prepare('SELECT revision,deleted,sealed FROM page_record').all().map(x=>({...x})),[{revision:3,deleted:1,sealed:null}]);
 a.equal((await call('POST','',{body:{id:id(1),content:first}})).status,412);a.deepEqual((await call('GET')).data.items,[]);
 for(const suffix of ['?q=fort','?cursor=x','?cursor='+id(1)+'&cursor='+id(1)]){const r=await call('GET',suffix);a.equal(r.status,400);a.doesNotMatch(r.text,/fort/);}
});
test('limits: the largest outing fits one record, a rough date is kept as rough, and anything else is refused',async t=>{
 const {db,call}=await fixture(t),ok=v=>outingContent(v)!==null,wide=n=>'€'.repeat(n);
 const largest=outing(wide(80),'2024-01-01',{end:'2024-12-31',who:wide(80),again:'maybe',note:wide(1000),places:Array(LIMITS.places).fill({name:wide(80),note:wide(200)}),details:Array(LIMITS.details).fill({label:wide(40),value:wide(200)})});
 // Beside every other field at its fullest: all the rows with 55 letters and a unit each, or 150 of them with 35 of the widest.
 const size=x=>Buffer.byteLength(JSON.stringify(x)),dated=(count,item,note)=>Array(count).fill(paid(item,LIMITS.paise,'2024-01-01',{quantity:1.5,unit:'kg',note}));
 for(const money of [dated(LIMITS.money,'x'.repeat(40),'x'.repeat(15)),dated(150,wide(20),wide(15))])a.ok(size({...largest,money})<=LIMITS.contentBytes);
 // The form stops at what one request and one record can hold, to the byte.
 largest.money=dated(LIMITS.money,'x'.repeat(50),'');for(let i=0;size(largest)<LIMITS.contentBytes;i++)largest.money[i]={...largest.money[i],note:'x'.repeat(Math.min(LIMITS.moneyNote,LIMITS.contentBytes-size(largest)))};
 a.equal(size(largest),LIMITS.contentBytes);a.deepEqual(model.readForm(model.formOf(largest),TODAY).outing,largest);
 const over=model.readForm(model.formOf({...largest,money:largest.money.with(-1,{...largest.money.at(-1),unit:'kgs'})}),TODAY);a.equal(over.outing,null);a.match(over.errors.get('out-title'),/more than one outing can hold/);
 a.ok(size({id:id(1),content:largest})<=LIMITS.requestBytes);a.ok(size(largest)<=MAX_PRIVATE_RECORD_BYTES);a.ok(Number.isSafeInteger(LIMITS.money*LIMITS.paise));
a.equal((await call('POST','',{body:{id:id(1),content:largest}})).status,201);a.deepEqual((await call('GET')).data.items[0].content,largest);
 for(const date of ['1900','2099-12','2024-02-29','1998-07-04'])a.equal(isOutingDate(date),true,date);
 for(const date of ['1899','2100','2026-13','2026-00','2026-02-30','2026-2-3','26','2026-','',null,2026])a.equal(isOutingDate(date),false,String(date));
 const base=outing('Sample','2026-03-04');
 for(const bad of [{v:4},{v:2,money:[paid('x',1)]},{v:1},{paise:1},{title:''},{title:' x'},{title:'a\nb'},{title:'x'.repeat(81)},{title:'\ud800'},{kind:'work'},{end:'2026-03-04'},{end:'2027-03-05'},{date:'2026-03',end:'2026-03-09'},{end:'2026-04'},...[{paise:-1},{paise:.5},{item:''},{date:'2026-03'},{quantity:'2'},{quantity:0},{quantity:-1},{quantity:1e9},{quantity:.00001},{unit:null},{unit:'x'.repeat(21)},{note:'x'.repeat(126)},{more:1}].map(part=>({money:[{...paid('x',1),...part}]})),{money:Array(201).fill(paid('x',1))},{again:'often'},{note:'\u0007'},{places:[{name:'',note:'x'}]},{places:Array(31).fill({name:'x',note:''})},{details:[{label:'x',value:''}]},{details:[{label:'x',value:'y',more:1}]},{extra:1}])a.equal(ok({...base,...bad}),false,JSON.stringify(bad).slice(0,60));
 a.equal(ok({...base,end:'2027-03-04'}),true,'366 days');a.equal((await call('POST','',{body:{id:id(2),content:{...base,v:4}}})).status,400);
 // A year of typing by hand never gets here, but the table must still stop.
 const fill=db.prepare("INSERT INTO page_record VALUES('fixture-owner','outing',?,1,1,1,0,'k',?)");db.exec('BEGIN');for(let i=2;i<=LIMITS.records;i++)fill.run(id(i),'pcc1.'+'x'.repeat(60));db.exec('COMMIT');
 a.equal((await call('POST','',{body:{id:id(9999),content:base}})).status,409);a.equal((await call('PATCH','/'+id(1),{match:1,body:{content:base}})).status,200,'a full list can still be edited');
});
// The page's client over the real route. `lose` drops the answer after the server has worked.
function tab(t,call,{lose=()=>false,cut={},device,clock=()=>NOW}={}){
 const sent=[];let active=0,most=0;
 const transport=async(url,init={})=>{
  const method=init.method??'GET';sent.push(method+' '+url.slice(OUTINGS_PATH.length));most=Math.max(most,++active);
  const r=await call(method,url.slice(OUTINGS_PATH.length),{match:init.headers?.['If-Match']?.replaceAll('"',''),key:init.headers?.['Idempotency-Key'],body:init.body?JSON.parse(init.body):undefined});await new Promise(done=>setTimeout(done,2));active--;
  if(lose(method,url))throw new TypeError('no answer');return new Response(r.text,{status:r.status,headers:{'Content-Type':'application/json'}});
 };
 const session={verifyFeature:async()=>{if(cut.now)throw new ReadError('unreached');return true;},invalidate(){},canAccess:()=>true,csrfFor:()=>'c'.repeat(43),subscribe:()=>()=>{}},page=createOutings(session,'tab',transport,clock,device);
 t.after(()=>{page.dispose();page.reading.cancel();});
 const until=async ready=>{for(let i=0;i<400&&!ready();i++)await new Promise(done=>setTimeout(done,5));a.ok(ready());},edit=()=>page.editing.getSnapshot(),phase=()=>edit().notice.phase;
 return {page,sent,most:()=>most,edit,phase,async load(){page.reading.load();await until(()=>!page.reading.getSnapshot().pending);},settled:()=>until(()=>!['sending','checking'].includes(phase())),
  items:()=>page.reading.getSnapshot().data.items,titles:()=>page.reading.getSnapshot().data.items.map(x=>x.content?.title).sort(),
  async write(change,another=false){const {draft}=edit();page.change({...draft.form,...change});page.save(model.readForm(edit().draft.form,TODAY).outing,another);await until(()=>!['sending','checking'].includes(phase()));}};
}
test('a thousand outings load in two rounds of requests, and one that a newer release saved is left alone',async t=>{
 const {call,store}=await fixture(t),count=1000;
 for(let i=0;i<count;i++)await store(require('node:crypto').randomUUID(),i===0?{v:4,name:'Later shape'}:outing('Sample '+i,String(1990+i%30),{note:'n'.repeat(300)}));
 const {page,sent,most,load,items}=tab(t,call);await load();
 a.equal(items().length,count);a.equal(new Set(items().map(x=>x.id)).size,count);a.equal(items().filter(x=>x.content===null).length,1);
 a.equal(sent.length,6,'five full pages, and one behind the last mark');a.equal(most(),5,'all but the first side by side');
 a.equal(model.sortOutings(items(),TODAY).done.length,count-1);page.reading.cancel();
 // A part that repeats or leaves its range is refused rather than shown.
 const row=n=>({id:id(n),revision:1,content:null}),reply=(...items)=>({available:true,items,nextCursor:null,marks:[]});
 a.ok(decodeOutingsPage(reply(row(2),row(3)),id(1),id(3)));for(const bad of [reply(row(1)),reply(row(4)),reply(row(3),row(2)),reply(row(2),row(2))])a.equal(decodeOutingsPage(bad,id(1),id(3)),null);
});
test('several in a row: each save clears the form and keeps the year or rough date, and Undo takes back a delete, an edit or an addition',async t=>{
 const {call}=await fixture(t),{page,edit,write,load,titles,items,settled}=tab(t,call);await load();page.add();
 a.equal(edit().draft.form.date,TODAY);
 await write({title:'Sample hill',precision:'month',year:'2009',month:'03',places:[{key:0,name:'Fort',note:''}],who:'A friend'},true);
 const {form}=edit().draft;a.deepEqual([form.title,form.precision,form.year,form.month,form.places,form.who],['','month','2009','03',[],'']);a.equal(draftChanged(edit().draft),false);
 await write({title:'Sample lake'});a.equal(edit().draft,null);a.deepEqual(titles(),['Sample hill','Sample lake']);
 const lake=()=>items().find(x=>x.content.title.startsWith('Sample lake')),before=lake().content;
 page.edit(lake());await write({title:'Sample lake again'});page.undo();await settled();a.deepEqual(lake().content,before);a.equal(edit().notice.undo,false);
 page.remove(lake());await settled();a.deepEqual(titles(),['Sample hill']);page.undo();await settled();a.deepEqual(lake().content,before);
 page.add();await write({title:'Mistake'});page.undo();await settled();a.deepEqual(titles(),['Sample hill','Sample lake']);
});
test('an Undo that fails is offered again, and it applies once however often it is sent',async t=>{
 const {db,call}=await fixture(t);let status=0,late=null,now=0;t.mock.method(performance,'now',()=>now);
 const serve=async(method,suffix,...rest)=>{if(method==='GET'||!status||status===504&&suffix==='/reconcile')return call(method,suffix,...rest);if(status===504)late=()=>call(method,suffix,...rest);return {status,text:'{}'};};
 const {page,edit,phase,load,titles,items,settled,write}=tab(t,serve),undo=async()=>{page.undo();await settled();return [phase(),edit().notice.undo];};
 const first=outing('Sample hill','2009-03-14',{note:'Sample note'});await call('POST','',{body:{id:id(1),content:first}});await load();
 const lost=async()=>{status=504;a.deepEqual(await undo(),['unconfirmed',false]);now+=SETTLED_MS;page.check();await settled();a.deepEqual([phase(),edit().notice.undo],['refused',true]);status=0;await late();};
 // A deleted outing: refused, then unanswered until the wait is over, then the lost try arrives after all.
 page.remove(items()[0]);await settled();status=400;a.deepEqual(await undo(),['refused',true]);await lost();
 a.deepEqual(await undo(),['saved',false]);await load();a.deepEqual(items().map(x=>[x.revision,x.content]),[[1,first]]);a.equal(db.prepare('SELECT count(*) AS n FROM page_record WHERE deleted=0').get().n,1);
 // An edited one, the same way.
 page.edit(items()[0]);await write({title:'Second'});status=400;a.deepEqual(await undo(),['refused',true]);await lost();
 a.deepEqual(await undo(),['saved',false]);await load();a.deepEqual(items().map(x=>[x.revision,x.content]),[[3,first]]);
 // Changed elsewhere in the meantime: nothing is overwritten, and there is nothing left to undo.
 page.edit(items()[0]);await write({title:'Third'});await call('PATCH','/'+items()[0].id,{match:4,body:{content:outing('Elsewhere','2010')}});
 a.deepEqual(await undo(),['changed',false]);await load();a.deepEqual(titles(),['Elsewhere']);
});
test('the toast undoes the change it names, keeps what is being typed, and goes once the outing has changed elsewhere',async t=>{
 t.after(toastStore.subscribe(()=>{}));const toasts=()=>toastStore.getSnapshot(),offered=()=>toasts().filter(x=>x.action).map(x=>x.message);
 const {call}=await fixture(t),{page,edit,write,load,titles,items,settled}=tab(t,call);await load();
 page.add();await write({title:'First'},true);a.deepEqual(offered(),['Added First.']);await write({title:'Second'},true);a.deepEqual(offered(),['Added Second.'],'only the latest');
 page.change({...edit().draft.form,title:'Typed'});toasts().find(x=>x.action).action.run();await settled();
 a.deepEqual(titles(),['First']);a.equal(edit().draft.form.title,'Typed');a.deepEqual(offered(),[],'an undo is not undone');page.discard();
 page.edit(items()[0]);await write({title:'Mine'});await load();a.deepEqual(offered(),['Saved Mine.']);
 await call('PATCH','/'+items()[0].id,{match:2,body:{content:outing('Elsewhere','2010')}});await load();a.deepEqual(offered(),[]);
 page.remove(items()[0]);await settled();await load();a.deepEqual(offered(),['Deleted Elsewhere.'],'a deleted one can still come back');
});
test('without a connection nothing is sent, the typing stays and the earlier Undo still works',async t=>{
 const {call}=await fixture(t),cut={},{page,sent,edit,phase,load,titles,items,settled,write}=tab(t,call,{cut});await call('POST','',{body:{id:id(1),content:outing('First','2020')}});await load();
 page.remove(items()[0]);await settled();const before=sent.length;cut.now=true;
 page.add();await write({title:'Typed'});a.deepEqual([phase(),edit().notice.undo,edit().draft.form.title],['refused',true,'Typed']);a.match(edit().notice.text,/could not be reached, so that was not saved/);
 page.undo();await settled();a.match(edit().notice.text,/was not undone/);a.equal(sent.length,before);
 cut.now=false;page.undo();await settled();a.deepEqual([phase(),titles()],['saved',['First']]);a.equal(edit().draft.form.title,'Typed');
});
test('a lost answer is checked and never sent again, a conflict keeps what was typed, and only one change is sent at a time',async t=>{
 const {call}=await fixture(t);await call('POST','',{body:{id:id(1),content:outing('First','2020')}});
 let lost=false,now=0;t.mock.method(performance,'now',()=>now);const one=tab(t,call),two=tab(t,call,{lose:()=>lost});await one.load();await two.load();
 // The write and the check both go unanswered; the later check finds the write by its key.
 two.page.edit(two.items()[0]);lost=true;await two.write({title:'Second'});a.equal(two.phase(),'unconfirmed');
 two.page.change({...two.edit().draft.form,title:'Typed meanwhile'});a.equal(two.edit().draft.form.title,'Second','nothing can be typed over a change that is still open');
 two.page.remove(two.items()[0]);a.equal(two.sent.filter(x=>/^(PATCH|DELETE)/.test(x)).length,1);
 lost=false;two.page.check();await two.settled();a.equal(two.phase(),'saved');a.deepEqual(two.titles(),['Second']);a.equal(two.sent.filter(x=>x.startsWith('PATCH')).length,1);
 // The first tab still has the older copy.
 one.page.edit(one.items()[0]);await one.write({title:'Mine'});a.equal(one.phase(),'changed');a.equal(one.edit().draft.form.title,'Mine');
 await one.load();a.deepEqual(one.titles(),['Second']);one.page.keepTyped(one.items()[0]);await one.write({});a.equal(one.phase(),'saved');a.equal((await call('GET')).data.items[0].content.title,'Mine');
 // Never arrived: it stays open until it can no longer arrive, then the form can be used again.
 const never=tab(t,async(method,...rest)=>method==='PATCH'?{status:503,text:'{}'}:call(method,...rest));await never.load();
 never.page.edit(never.items()[0]);await never.write({title:'Never'});a.equal(never.phase(),'unconfirmed');now+=SETTLED_MS;never.page.check();await never.settled();a.equal(never.phase(),'refused');a.equal(never.edit().draft.form.title,'Never');
});
test('rough dates sort last in their month or year, are never given a day, and say what is not known',()=>{
 const saved=(title,date,more)=>({id:id(title.length),revision:1,content:outing(title,date,more)}),sort=(...rows)=>model.sortOutings(rows.map(([title,date],i)=>({...saved(title,date),id:id(i)})),TODAY);
 const sorted=sort(['b','2009-03'],['c','2009'],['a','2009-03-01'],['d','2010-01-05'],['now','2026-12'],['this','2026'],['next','2027'],['soon','2027-01'],['dated','2027-01-30'],['old','1931']);
 a.deepEqual(sorted.done.map(x=>x.content.title),['now','this','d','a','b','c','old']);a.deepEqual(sorted.ahead.map(x=>x.content.title),['dated','soon','next']);a.deepEqual(sorted.years,['2026','2010','2009','1931']);
 a.deepEqual(model.groupOutings(sorted.done).map(g=>g.key),['2026-12','2026','2010-01','2009-03','2009','1931']);
 a.deepEqual([null,'2010','2015','1900'].map(year=>model.shownYear(sorted.years,year)),['2026','2010','2010','1931']);
 a.deepEqual(['2009','2009-03','2009-03-01'].map(model.dateText),['2009','March 2009','Sun, 1 Mar 2009']);
 const line=(...rows)=>model.summary(sort(...rows),TODAY);
 a.equal(line(['a','2026-12-13'],['b','2009']),'2 outings, 1 this year. The last was 13 days ago.');
 a.equal(line(['a','2026-12-13'],['b','2026']),'2 outings this year. The last with a full date was 13 days ago.');
 a.equal(line(['a','2009-03'],['b','1998']),'2 outings, none this year. The last was in March 2009.');
 const ended=(...rows)=>model.summary(model.sortOutings(rows.map(([date,end=null],i)=>({id:id(i),revision:1,content:outing('x',date,{end})})),TODAY),TODAY);
 a.equal(ended(['2026-12-10'],['2026-11-01','2026-12-20'],['2026-11']),'3 outings this year. The last was 6 days ago.','the one that ended last');
 a.equal(line(['a','2015-12-30']),'1 outing, none this year. The last was in December 2015.');
 // The form
 const form=model.newForm(TODAY),read=change=>model.readForm({...form,title:'x',...change},TODAY),rough=model.withPrecision({...form,date:'2009-03-14'},'month');
 a.equal(model.formDate(rough),'2009-03');a.equal(model.formDate(model.withPrecision(rough,'day')),'2009-03-14');
 a.equal(model.withPrecision({...rough,year:'1998'},'day').date,'','a day is asked for, not made up');
 const yearOnly=model.withPrecision(model.formOf(outing('x','2009')),'month');a.deepEqual([...model.readForm(yearOnly,TODAY).errors],[['out-month','Choose a month.']]);a.equal(model.readForm({...yearOnly,month:'03'},TODAY).outing.date,'2009-03');
 a.deepEqual([...read({precision:'year',year:'98'}).errors.keys()],['out-year']);a.deepEqual([...read({title:' ',date:'',money:[{key:3,date:'2026',item:'',quantity:'two',unit:'',amount:'x',note:''}],end:'2020-01-01'}).errors.keys()],['out-title','out-date','out-money-date-3','out-money-item-3','out-money-quantity-3','out-money-amount-3']);
 a.equal(read({precision:'year',year:'1998',end:'1998-02-01'}).outing.end,null);a.equal(read({precision:'year',year:'2027',again:'yes'}).outing.again,null);
 const full=read({date:'2009-03-14',money:[{key:0,date:'2009-03-01',item:' Boat ',quantity:'2',unit:' packets ',amount:'₹1,250.50',note:'Sample pier'},{key:1,date:'2009-03-14',item:'',quantity:'',unit:'',amount:' ',note:''}],places:[{key:0,name:' Fort ',note:''},{key:1,name:'',note:' '}],details:[{key:0,label:'Stayed at',value:'Sample lodge'}]}).outing;
 a.deepEqual([full.money,full.places,full.details],[[paid('Boat',125050,'2009-03-01',{quantity:2,unit:'packets',note:'Sample pier'})],[{name:'Fort',note:''}],[{label:'Stayed at',value:'Sample lodge'}]]);
 a.deepEqual([...read({places:[{key:4,name:'',note:'x'}],details:[{key:2,label:'x',value:''}]}).errors.keys()],['out-place-4','out-value-2']);
 for(const query of ['fort','lodge stayed','march','2009','boat','pier'])a.equal(model.matches({content:full},query),true,query);a.equal(model.foundIn({content:full},'fort'),'Fort');a.equal(model.foundIn({content:full},'pier'),'Boat, Sample pier');
});
test('an outing saved with one cost opens with that cost as a row, and stays as it was until it is saved',async t=>{
 const {call}=await fixture(t),costs=[123456,0,null],old=costs.map((paise,i)=>firstOuting('Sample '+i,'2009-03',paise));
 // Also what a page that is still open from before does: it adds and reads in its own shape.
 for(const [i,content] of old.entries())a.equal((await call('POST','',{body:{id:id(i+1),content}})).status,201);
 a.deepEqual((await call('GET')).data.items.map(x=>x.content),old);
 const {page,load,items,write,settled}=tab(t,call),stored=async()=>(await call('GET')).data.items[0];await load();
 a.deepEqual(items().map(x=>x.content.money),[[paid('Cost',123456)],[paid('Cost',0)],[]]);
 for(const {content} of items())a.deepEqual(model.readForm(model.formOf(content),TODAY).outing,content);
 page.edit(items()[0]);await write({title:'Second'});a.deepEqual((await stored()).content,outing('Second','2009-03',{money:[paid('Cost',123456)]}));
 a.equal((await call('PATCH','/'+id(1),{match:1,body:{content:old[0]}})).status,412,'the page from before has an old copy');
 page.undo();await settled();a.deepEqual((await stored()).content,old[0],'Undo puts back what was saved');
});
test('text quantities of version 2 open as a number and a unit or as notes, lose nothing, and stay as saved until that outing is saved',async t=>{
 const note='n'.repeat(100),long='x'.repeat(20),texts=['4','1.5 kg','1.5kg','2 nights','1,250 g','.5 litre','','a few','1/2 kg','2 x 3','1,5 kg','0','1234567890','2-3 plates'];
 const old=secondOuting('Sample','2026-03-04',[...texts.map(text=>[text]),['a few','For home'],[long,note]]),now=outingContent(old);
 const split=[[4,''],[1.5,'kg'],[1.5,'kg'],[2,'nights'],[1250,'g'],[.5,'litre']],kept=texts.slice(split.length);
 a.deepEqual(now.money.map(m=>[m.quantity,m.unit,m.note]),[...split.map(x=>[...x,'']),...kept.map(text=>[null,'',text]),[null,'','a few · For home'],[null,'',long+' · '+note]]);
 a.deepEqual(model.readForm(model.formOf(now),TODAY).outing,now,'and can be saved like that');
 const {call}=await fixture(t),stored=async n=>(await call('GET')).data.items.find(x=>x.id===id(n))?.content;
 // The largest one that version 2 could hold is larger in the new shape.
 const full=secondOuting('Full','2026-03-05',Array(200).fill(['a','€'.repeat(100),'€'.repeat(10)])),room=()=>LIMITS.contentBytes-Buffer.byteLength(JSON.stringify(full));
 full.details=Array(20).fill(0).map(()=>({label:'x',value:'y'}));full.money.length=180;for(const d of full.details)d.value+='y'.repeat(Math.max(0,Math.min(199,room())));a.equal(room(),0);
 for(const [i,content] of [old,full].entries())a.equal((await call('POST','',{body:{id:id(i+1),content}})).status,201);
 const {page,load,items,write,settled}=tab(t,call);await load();const item=n=>items().find(x=>x.id===id(n));
 const refused=model.readForm(model.formOf(item(2).content),TODAY);a.equal(refused.outing,null);a.match(refused.errors.get('out-title'),/more than one outing can hold/);
 page.remove(item(2));await settled();a.equal(await stored(2),undefined);page.undo();await settled();a.deepEqual((await call('GET')).data.items.find(x=>x.content.title==='Full').content,full,'a delete can be taken back at any size');
 page.edit(item(1));await write({title:'Second'});a.deepEqual(await stored(1),{...now,title:'Second'});page.undo();await settled();a.deepEqual(await stored(1),old);
});
test('a quantity is a number above zero and comes back as typed, and a unit can stand alone',()=>{
 const read=(quantity,unit='')=>model.readForm({...model.newForm(TODAY),title:'x',money:[{key:0,date:'',item:'x',quantity,unit,amount:'',note:''}]},TODAY);
 for(const typed of ['1.5','0.25','4','0.1','999999999.9999','0.0001']){const {outing}=read(typed,'kg');a.equal(model.formOf(JSON.parse(JSON.stringify(outing))).money[0].quantity,typed);}
 for(const typed of ['0','0.0','-1','1,5','1.23456','1e3','.','two','1.5 kg','1000000000'])a.deepEqual([...read(typed).errors.keys()],['out-money-quantity-0'],typed);
 a.deepEqual([read('','kg'),read(' ')].map(x=>x.outing.money[0]),[paid('x',null,null,{unit:'kg'}),paid('x',null)]);
});
test('a money row moves past the next one of its own date, also when rows of other days lie between them',()=>{
 const rows=[['a','2026-03-05'],['b','2026-03-04'],['c','2026-03-05'],['d',''],['e','2026-03-04'],['f','2026-03-05'],['g','']].map(([item,date],key)=>({key,date,item,quantity:'',unit:'',amount:'',note:''}));
 const moved=(key,step)=>{const {money,at,of}=model.moveMoney(rows,key,step),order=date=>money.filter(x=>x.date===date).map(x=>x.item).join('');return [order('2026-03-04'),order('2026-03-05'),order(''),at,of];};
 a.deepEqual([moved(5,-1),moved(0,1),moved(4,-1),moved(3,1)],[['be','afc','dg',2,3],['be','caf','dg',2,3],['eb','acf','dg',1,2],['be','acf','gd',2,2]]);
 a.deepEqual([moved(0,-1),moved(5,1)].map(x=>x[1]),['acf','acf'],'the first and last stay');
 // Before the trip two dates share one group, and stay in the order of their dates.
 const early=[paid('late',1,'2026-02-02'),paid('one',1,'2026-02-01'),paid('two',1,'2026-02-01')],{money}=model.moveMoney(model.formOf(outing('x','2026-03-04',{money:early})).money,2,-1);
 a.deepEqual(model.groupMoney({date:'2026-03-04',end:null},money)[0].rows.map(x=>x.item),['two','one','late']);
});
test('money rows are grouped by day with what lies before, after or has no date, and unknown amounts are never counted as nothing',()=>{
 const rows=[paid('Snack',2000,'2026-03-05'),paid('Unknown',null),paid('Train',50000,'2026-02-01'),paid('Lunch',30050,'2026-03-04'),paid('Print',900,'2026-03-20'),paid('Tea',null,'2026-03-05'),paid('Booking',100,'2026-01-09')];
 const groups=outing=>model.groupMoney(outing,rows).map(g=>[g.key,g.day,g.rows.map(x=>x.item).join(),g.total.paise,g.total.unknown]);
 a.deepEqual(groups({date:'2026-03-04',end:'2026-03-06'}),[['before',null,'Booking,Train',50100,0],['2026-03-04',1,'Lunch',30050,0],['2026-03-05',2,'Snack,Tea',2000,1],['after',null,'Print',900,0],['undated',null,'Unknown',null,1]]);
 a.deepEqual(groups({date:'2026-03',end:null}).map(([key,day])=>[key,day]),[['2026-01-09',null],['2026-02-01',null],['2026-03-04',null],['2026-03-05',null],['2026-03-20',null],['undated',null]]);
 a.deepEqual(model.moneyTotal(rows),{paise:83050,unknown:2});a.deepEqual(model.moneyTotal([paid('Free',0)]),{paise:0,unknown:0});
 const form=model.formOf(outing('x','2026-03-04',{money:rows}));a.deepEqual(model.moneyTotal(model.typedMoney(form.money)),{paise:83050,unknown:2});
 a.deepEqual([[form],[form,1],[form,2],[{...form,money:[]}],[model.formOf(outing('x','2026-03'))]].map(args=>model.newMoneyRow(...args).date),['2026-01-09','2026-03-05','2026-03-04','2026-03-04','']);
 // Days offered for a first row: all that are left, or on a long trip the next few after the last one filled in.
 const days=(end,...dates)=>model.emptyDays({date:'2026-03-04',end},dates.map(date=>({date}))).map(x=>x.day);
 a.deepEqual([days(null),days(null,'2026-03-04'),days('2026-03-06','2026-03-05'),days('2027-03-04'),days('2027-03-04','2026-03-20','2026-03-04','2026-02-01'),days('2026-03-10','2026-03-10'),days('2026-03-10','2026-03-09')],[[1],[],[1,3],[1,2,3],[18,19,20],[1,2,3],[7]]);
 a.deepEqual(model.emptyDays({date:'2026-03',end:null},[]),[]);
 // The days follow what is typed, and a last day that is not after the first is not a trip.
 a.deepEqual([{end:'2026-03-06'},{end:'2026-03-04'},{end:'2026-03-06',precision:'month'},{date:''}].map(change=>model.formSpan({...form,...change})),[{date:'2026-03-04',end:'2026-03-06'},{date:'2026-03-04',end:null},{date:'2026-03',end:null},null]);
});
// One device with its database in memory, and as many tabs on it as needed. `there`: whether it has a connection.
async function offlineDevice(t){
 const {call,db}=await fixture(t),f={now:NOW,there:false,state:undefined,outings:new Map(),waiting:new Map(),news:new Set()};
 const change=async decide=>{const {result,wipe,state,outings,put=[],drop=[]}=decide(structuredClone(f.state),structuredClone([...f.waiting.values()]));if(wipe){f.state=undefined;f.outings.clear();}if(outings)f.outings=new Map(outings.map(x=>[x.id,structuredClone(x)]));for(const [place,x] of drop)f[place].delete(x);for(const [place,x] of put)f[place].set(x.id,structuredClone(x));if(state!==undefined)f.state=structuredClone(state);if([...put,...drop].some(([place])=>place==='waiting'))for(const news of f.news)setTimeout(news);return result;};
 const copy=createOutingsCopy({change,read:async decide=>({result:await change(decide),outings:[...f.outings.values()]}),must:change,bare:async()=>{},destroy:async()=>{}},()=>f.now),owner={profile:'a'.repeat(64),endsAtMs:NOW+28800000};
 await copy.begin(owner);await copy.save(owner,[]);
 const port={list:()=>copy.waiting(owner.profile),hold:async x=>(await copy.hold(owner.profile,x)).state,alter:(...x)=>copy.alter(owner.profile,...x),arrived:(...x)=>copy.arrived(owner.profile,...x),watch:news=>{f.news.add(news);return()=>f.news.delete(news);}};
 const open=({call:over=call,...options}={})=>tab(t,over,{clock:()=>f.now,device:{port,away:()=>!f.there},...options}),until=async ready=>{for(let i=0;i<400&&!await ready();i++)await new Promise(done=>setTimeout(done,5));a.ok(await ready());};
 const rows=()=>db.prepare('SELECT id,revision,deleted FROM page_record ORDER BY id').all().map(x=>({...x})),saved=async()=>(await call('GET')).data.items.map(x=>[x.content.title,x.revision]);
 // Pages send by themselves when the browser says that the connection is back. There is no browser here, so a new page does it.
 return {f,copy,call,open,until,rows,saved,waits:()=>[...f.waiting.values()],empty:()=>until(()=>!f.waiting.size)};
}
test('an outing added without a connection is entered once, although a reply is lost and two tabs send it',async t=>{
 const {f,open,until,rows,saved,waits,empty}=await offlineDevice(t),first=open();first.page.add();await first.write({title:'Hill',money:[{key:0,date:'',item:'Tea',quantity:'2',unit:'cup',amount:'40',note:''}]});
 a.equal(first.edit().draft,null);a.equal(first.sent.length,0);a.equal(waits().length,1);a.equal(first.page.waiting.getSnapshot()[0].content.money[0].paise,4000);
 f.there=true;let lost=0;const lose=method=>method==='POST'&&!lost++;const one=open({lose}),two=open({lose});
 await until(()=>one.sent.concat(two.sent).filter(x=>x==='POST ').length>=2);await empty();
 a.equal(rows().length,1);a.deepEqual(await saved(),[['Hill',1]]);a.deepEqual([...f.outings.values()].map(x=>[x.content.title,x.revision]),[['Hill',1]],'the copy has it as well');
});
test('a change over one that may have arrived waits until that is known, and then replaces it or takes its place',async t=>{
 for(const came of [true,false]){
  const {f,call,open,until,rows,saved,waits,empty}=await offlineDevice(t),away=open();away.page.add();await away.write({title:'Hill'});
  // It went out, and no answer came back.
  const [w]=waits();if(came)a.equal((await call('POST','',{key:w.key,body:{id:w.id,content:w.content}})).status,201);f.waiting.set(w.id,{...w,sentAtMs:f.now});
  const next=open();await until(()=>next.page.waiting.getSnapshot().length===1);const [{key}]=waits();next.page.edit({id:w.id,revision:0,content:w.content,waiting:key});await next.write({title:'Hill, long way'});a.equal(waits()[0].earlier.key,key);
  f.there=true;const sender=open();if(!came){await until(()=>sender.sent.includes('POST /reconcile'));await new Promise(done=>setTimeout(done,30));a.deepEqual(rows(),[]);f.now+=SETTLED_MS;open();}
  await empty();a.deepEqual(await saved(),[['Hill, long way',came?2:1]]);a.equal(rows().length,1);
 }
 // Deleted again before anything was sent: nothing is left to send.
 const {f,open,until,waits}=await offlineDevice(t),away=open();away.page.add();await away.write({title:'Hill'});const [w]=waits();away.page.remove({id:w.id,revision:0,content:w.content,waiting:w.key});await until(()=>!f.waiting.size);
});
test('an outing changed or deleted elsewhere is never overwritten: both versions stay until one is chosen',async t=>{
 for(const [mine,elsewhere,how,result] of [['edit','edit','mine',[['Mine',3]]],['edit','edit','saved',[['Theirs',2]]],['delete','edit','mine',[]],['edit','delete','mine',[['Mine',1]]],['delete','delete',null,[]]]){
  const {f,call,open,until,saved,waits,empty}=await offlineDevice(t),content=outing('Hill','2026-03-04'),item={id:id(1),revision:1,content};await call('POST','',{body:{id:id(1),content}});
  const away=open();if(mine==='edit'){away.page.edit(item);await away.write({title:'Mine'});}else{away.page.remove(item);await until(()=>f.waiting.size);}
  if(elsewhere==='edit')await call('PATCH','/'+id(1),{match:1,body:{content:{...content,title:'Theirs'}}});else await call('DELETE','/'+id(1),{match:1});
  f.there=true;const page=open();if(how===null){await empty();a.deepEqual(await saved(),result);continue;}
  const fresh=()=>{const {data,pending}=page.page.reading.getSnapshot();return data&&!pending&&page.page.waiting.getSnapshot()[0]?.stop==='changed';};await until(fresh);
  a.deepEqual(await saved(),elsewhere==='edit'?[['Theirs',2]]:[]);a.equal(waits()[0].content?.title??null,mine==='edit'?'Mine':null);
  page.page.decide(page.page.waiting.getSnapshot()[0],how);await empty();await until(async()=>JSON.stringify(await saved())===JSON.stringify(result));
 }
});
test('a waiting change that another tab sends stays on screen until the saved outings are read, and typing over it makes no second outing',async t=>{
 for(const kind of ['add','edit']){
  const {f,call,open,until,saved,empty}=await offlineDevice(t),content=outing('Hill','2026-03-04');if(kind==='edit')await call('POST','',{body:{id:id(1),content}});
  const away=open();if(kind==='add'){away.page.add();await away.write({title:'Mine'});}else{away.page.edit({id:id(1),revision:1,content});await away.write({title:'Mine'});}
  // This tab has read the outings and shows the change. Another one sends it, and the next read is slow.
  f.there=true;let hold=false,free;const gate=new Promise(done=>{free=done;}),slow=async(...x)=>{const answer=await call(...x);if(hold&&x[0]==='GET')await gate;return answer;};
  f.there=false;const tab=open({call:slow});await until(()=>tab.page.waiting.getSnapshot().length===1);f.there=true;await tab.load();f.there=false;
  const shown=()=>withWaiting(tab.items(),[...tab.page.waiting.getSnapshot(),...tab.page.leaving.getSnapshot()]).map(x=>x.content.title);a.deepEqual(shown(),['Mine']);
  const [item]=withWaiting(tab.items(),tab.page.waiting.getSnapshot());tab.page.edit(item);tab.page.change({...tab.edit().draft.form,title:'Mine, longer'});
  hold=true;f.there=true;open();await empty();await until(()=>!tab.page.waiting.getSnapshot().length);a.deepEqual(shown(),['Mine']);
  const before=tab.edit().draft.id;tab.page.keepTyped(null);a.equal(tab.edit().draft.id,before,'no new id before the read');
  free();await until(()=>!tab.page.leaving.getSnapshot().length);a.deepEqual(shown(),['Mine']);
  const [now]=tab.items();a.equal(now.revision,kind==='add'?1:2);tab.page.keepTyped(now);await tab.write({title:'Mine, longer'});a.deepEqual(await saved(),[['Mine, longer',now.revision+1]]);
 }
});
test('an outing added with a lost reply, changed elsewhere and deleted here is not dropped without a word',async t=>{
 const {f,call,open,until,saved,waits,empty}=await offlineDevice(t),away=open();away.page.add();await away.write({title:'Hill'});
 const [w]=waits();await call('POST','',{key:w.key,body:{id:w.id,content:w.content}});f.waiting.set(w.id,{...w,sentAtMs:f.now});await call('PATCH','/'+w.id,{match:1,body:{content:{...w.content,title:'Theirs'}}});
 const here=open();await until(()=>here.page.waiting.getSnapshot().length===1);here.page.remove({id:w.id,revision:0,content:w.content,waiting:w.key});await until(()=>waits()[0]?.earlier);
 f.now+=SETTLED_MS;f.there=true;const tab=open();await until(()=>{const [mine]=tab.page.waiting.getSnapshot();return mine?.stop==='changed'&&tab.page.canChoose(mine);});
 a.deepEqual(await saved(),[['Theirs',2]]);tab.page.decide(tab.page.waiting.getSnapshot()[0],'mine');await empty();a.deepEqual(await saved(),[]);
});
