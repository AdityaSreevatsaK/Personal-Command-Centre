const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createWellnessRecords}=require('../.build/apps/api/src/core/wellness-records');
const {readCsv,csvTable,repeatedStepDays,normalisePacer}=require('../.build/apps/web/src/modules/health/pacer-import');
const {planDaySave,stepStretches,rateBmi,rateSugar,ratePressure,latestPressure,rangeStart,summarise,headline,chartX,dateMarks,buildSeries,lonePoint,carriedIn,longGap,parseSugarRange,stepMarks}=require('../.build/apps/web/src/modules/health/wellness-series');
const {weightFacts,stepFacts,sideFacts,sugarFacts,pressureFacts,sugarNote,pressureNote}=require('../.build/apps/web/src/modules/health/wellness-facts');
const {findProfile,defaultProfile,computerPerson}=require('../.build/apps/web/src/modules/health/wellness-profile');
const {oddValues,oddTargets,oddImport,slipHint}=require('../.build/apps/web/src/modules/health/wellness-outliers');
const {createWellnessClient}=require('../.build/apps/web/src/modules/health/wellness-client');
const {createHeldReads}=require('../.build/apps/web/src/core/held-reads');
const {planImport}=require('../.build/apps/api/src/modules/health/wellness');
const {visitReport,ownRangesLine,visitMedicines,countPages}=require('../.build/apps/web/src/modules/health/doctor-visit');
const ROOT='https://fixture.invalid/api/v1/health/wellness';
const sql=name=>fs.readFileSync(path.join(__dirname,'..','migrations',name),'utf8');
// Synthetic owner, session and key only.
async function fixture(t,{tables=true}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const name of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql',...(tables?['optional/0012_wellness_records.sql']:[])])db.exec(sql(name));
 const now=Date.now()-2000,expires=now+60000;
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,1,1,1)').run('owner','issuer','subject');
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,1,?,?,?,0)').run('hash','session','owner','issuer','subject',expires-28800000,expires,'sealed');
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,1,1,1,1,1)').run('owner','recipient');
 const port={prepare:text=>({bind:(...args)=>({text,args})}),async batch(statements){db.exec('BEGIN IMMEDIATE');try{const out=statements.map(s=>({success:true,results:db.prepare(s.text).all(...s.args)}));db.exec('COMMIT');return out;}catch(error){db.exec('ROLLBACK');throw error;}}};
 const context={principal:{kind:'owner',ownerId:'owner',sessionId:'session',issuer:'issuer',subject:'subject',csrf:'c'.repeat(32),revoked:false,expiresAtMs:expires},recipientScope:'recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:expires};
 const records=createWellnessRecords(port,await createPrivateRecordBox('ab'.repeat(32)));
 let serial=0;
 const call=async(handler,method,suffix='',{body,key}={})=>{const response=await records[handler](new Request(ROOT+suffix,{method,headers:{'Idempotency-Key':key??'key-'+ ++serial,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),context,'correlation');return {status:response.status,...await response.json()};};
 return {db,context,records,get:suffix=>call('read','GET',suffix),put:(body,key)=>call('mutate','PUT','',{body,key}),check:key=>call('reconcile','POST','/reconcile',{key})};
}
const profile=(slot,name)=>({command:'save-profile',profileId:null,slot,name,expected:0});
// Every column but the ciphertext is compared exactly, and the ciphertext has no JSON
// punctuation. Searching for the values fails by chance: random ids and ciphertext can hold any digits.
function storedSealed(f,table,order,expected){
 const stored=f.db.prepare('SELECT * FROM '+table+' ORDER BY '+order).all();
 a.deepEqual(stored.map(({sealed,...open})=>open),expected);
 for(const {sealed} of stored)a.match(sealed,/^pcc1\.k1\.[A-Za-z0-9_-]+$/);
}
const rows=[{date:'2026-01-30',metric:'steps',value:4321},{date:'2026-01-30',metric:'weightG',value:71234},{date:'2026-02-01',metric:'steps',value:0}];
test('before the migration Wellness is unavailable, never empty, and writes nothing',async t=>{
 const f=await fixture(t,{tables:false});
 a.deepEqual((await f.get('')).data,{state:'unavailable'});
 a.equal((await f.put(profile(1,'Synthetic One'))).status,503);
});
test('a database clock slightly behind still reads; a refusal is a named failure, not a missing setup',async t=>{
 const f=await fixture(t),read=()=>f.records.read(new Request(ROOT),f.context,'correlation');
 f.context.requestNowMs=Date.now()+500;
 a.equal((await read()).status,200,'clock skew within the tolerance');
 a.equal((await f.put(profile(1,'Synthetic One'))).data.saved,true);
 const refused=async()=>{const r=await read();return [r.status,r.headers.get('X-PCC-Reason')];};
 f.context.requestNowMs=Date.now()+5000;
 a.deepEqual(await refused(),[503,'NOT_ADMITTED']);
 f.context.requestNowMs=Date.now();f.db.exec('UPDATE auth_session SET revoked=1');
 a.deepEqual(await refused(),[503,'NOT_ADMITTED']);
});
test('records are stored sealed, a re-import adds nothing and one profile cannot read another',async t=>{
 const f=await fixture(t);
 a.equal((await f.put(profile(1,'Synthetic One'))).data.saved,true);await f.put(profile(2,'Synthetic Two'));
 const [one,two]=(await f.get('')).data.profiles,load=id=>f.get('/'+id+'/days');
 const send={command:'import-days',profileId:one.id,rows};
 a.deepEqual((await f.put(send)).data.imported,{added:3,duplicates:0,conflicts:0});
 a.deepEqual((await f.put({...send,rows:[...rows.slice(1),{...rows[0],value:9999}]})).data.imported,{added:0,duplicates:2,conflicts:1});
 a.deepEqual((await load(one.id)).data.days,[{date:'2026-01-30',weightG:71234,steps:4321},{date:'2026-02-01',weightG:null,steps:0}]);
 a.deepEqual((await load(two.id)).data.days,[]);
 storedSealed(f,'wellness_profile','slot',[{owner:'owner',id:one.id,slot:1,revision:1},{owner:'owner',id:two.id,slot:2,revision:1}]);
 storedSealed(f,'wellness_record','id',['2026-01','2026-02'].map(id=>({owner:'owner',profile:one.id,kind:'health-day',id,revision:1})));
 f.db.prepare("INSERT INTO wellness_record SELECT owner,?,kind,id,revision,sealed FROM wellness_record WHERE profile=?").run(two.id,one.id);
 a.equal((await load(two.id)).status,503,'a copied row does not open under another profile');
});
test('a stale write is refused and a checked key can never apply later',async t=>{
 const f=await fixture(t);await f.put(profile(1,'Synthetic One'));
 const [{id}]=(await f.get('')).data.profiles,day=(steps,expected)=>({command:'save-day',profileId:id,day:{date:'2026-01-30',weightG:null,steps},expected});
 await f.put(day(100,0));
 a.equal((await f.put(day(200,0))).status,412);
 a.deepEqual((await f.check('lost-key')).data,{saved:false});
 a.equal((await f.put(day(300,1),'lost-key')).status,503);
 a.equal((await f.get('/'+id+'/days')).data.days[0].steps,100);
 f.db.exec('UPDATE auth_session SET revoked=1');
 a.equal((await f.put(day(400,1))).status,503);
});
test('a form sends nothing over a change it has not shown',()=>{
 const day=(date,steps)=>({date,weightG:null,steps}),data=(revision,...days)=>({profileId:'p',revisions:{'2026-01':revision},days});
 const seen=day('2026-01-30',100),typed={date:'2026-01-30',weightG:70000,steps:null};
 // Another device changed the day, and the page has read it again.
 const newer=data(2,day('2026-01-30',200));
 a.equal(planDaySave(newer,seen,typed,false),null);
 a.equal(planDaySave(newer,null,typed,true),null);
 a.deepEqual(planDaySave(newer,day('2026-01-30',200),typed,true),{day:{date:'2026-01-30',weightG:70000,steps:200},expected:2});
 // A change to another day of the month is nothing this form could overwrite.
 a.equal(planDaySave(data(3,day('2026-01-29',5),seen),seen,typed,false).expected,3);
});
const bytes=text=>new TextEncoder().encode(text);
const read=text=>csvTable(readCsv(bytes(text)));
const mapped={dateColumn:0,stepsColumn:1,weightColumn:2,dateFormat:'ISO',weightUnit:'kg',today:'2026-02-01'};
test('Pacer CSV: quoting, units and disagreeing rows',()=>{
 const table=read('\ufeffDate,Steps,Weight,Note\r\n2026-01-02,100,150,"a, ""quoted""\nnote"\r\n2026-01-02 21:30,100,,\r\n2026-01-03,5,,\r\n2026-01-03,6,,\r\n2026-13-01,1,,\r\n2026-01-04,"1,000",-1,\r\n2099-01-01,1,,\r\n\r\n\r\n');
 const result=normalisePacer(table,{...mapped,weightUnit:'lb'});
 a.deepEqual(result.rows,[{date:'2026-01-02',metric:'steps',value:100},{date:'2026-01-02',metric:'weightG',value:68039}]);
 a.deepEqual(result.issues.map(x=>[x.line,x.code]),[[4,'REPEATED'],[5,'CONFLICT'],[6,'CONFLICT'],[7,'INVALID_DATE'],[8,'INVALID_STEPS'],[8,'INVALID_WEIGHT'],[9,'FUTURE_DATE']]);
});
test('Pacer CSV: title lines, odd headings, uneven rows and other separators',()=>{
 const table=read('Export;made 2026-01-31\n\nDate;Steps;Weight;Steps;;\n2 Jan 2026;100;70,5;7;;\n3 Jan 2026;200\n4 Jan 2026;1;000;70;9;;shifted\n');
 a.deepEqual(table.header,['Date','Steps (column 2)','Weight','Steps (column 4)']);
 const result=normalisePacer(table,mapped);
 a.deepEqual(result.rows,[{date:'2026-01-02',metric:'steps',value:100},{date:'2026-01-02',metric:'weightG',value:70500},{date:'2026-01-03',metric:'steps',value:200}]);
 a.deepEqual(result.issues,[{line:6,code:'UNEVEN'}]);
 // An unquoted thousands separator must not be read as the number 1.
 a.deepEqual(normalisePacer(read('Date\tSteps\tWeight\n01/02/26\t5\t\n'),{...mapped,dateFormat:'DMY'}).rows,[{date:'2026-02-01',metric:'steps',value:5}]);
 a.deepEqual(normalisePacer(read('Date,Steps,,\n2026-01-02,1,000,,\n'),{...mapped,weightColumn:null}).rows.length,0);
});
test('Pacer CSV: several step rows in a day are combined only as chosen and never counted twice',()=>{
 const table=read('Time,Steps,Weight\n2026-01-02 08:00,100,\n2026-01-02 09:00,100,\n2026-01-02 09:00,100,\n2026-01-02 18:00,50,\n2026-01-03 08:00,10,\n2026-01-03 09:00,x,\n');
 a.equal(repeatedStepDays(table,mapped),2);
 const steps=rule=>normalisePacer(table,{...mapped,stepsRule:rule});
 a.deepEqual(steps('SUM').rows,[{date:'2026-01-02',metric:'steps',value:250}]);
 a.equal(steps('SUM').combinedDays,1);
 // The repeated line counts once, and a day with an unreadable row is not saved short.
 a.deepEqual(steps('SUM').issues,[{line:4,code:'REPEATED'},{line:6,code:'DAY_LEFT_OUT'},{line:7,code:'INVALID_STEPS'}]);
 a.deepEqual(steps('MAX').rows,[{date:'2026-01-02',metric:'steps',value:100}]);
 // With no choice, differing values are never added or picked between.
 a.deepEqual(steps(null).rows,[{date:'2026-01-03',metric:'steps',value:10}]);
});
test('Pacer CSV: a very long cell cannot stall the import',()=>{
 // Without a length limit on dates these 400 rows take several seconds.
 const started=Date.now(),table=read('Date,Steps\n'+('a'+' '.repeat(4000)+'b,1\n').repeat(400));
 a.equal(normalisePacer(table,{...mapped,weightColumn:null}).issues.length,400);
 a.ok(Date.now()-started<2500);
});
test('Pacer CSV: a damaged file says what is wrong and where, without repeating it',()=>{
 for(const [text,message] of [['',/empty/],['just one column\n1\n',/No heading row/],['Date,Steps\r\n',/^Line 1: there are no rows/],['Date,Steps\n\n2026-01-01,"SECRET',/^Line 3: a quote is opened/],['Date,Steps\n2026-01-01,"1"SECRET\n',/^Line 2: there is text straight after/],['Date,Steps\nSECRET\0,2',/^Line 2: the file is not plain text/]])
  a.throws(()=>read(text),error=>message.test(error.message)&&!error.message.includes('SECRET'),JSON.stringify(text));
 a.throws(()=>readCsv(Uint8Array.from([...bytes('Date,Steps\n'),0xff,10])),{message:/^Line 2: the text is not UTF-8/});
});

test('step stretches ride over short breaks and end on frequent or long ones',()=>{
 // h is at or over 10,000, l is below it and a dot is a day with no record.
 const runs=pattern=>stepStretches([...pattern].flatMap((mark,i)=>mark==='.'?[]:[{date:'2026-03-'+String(i+1).padStart(2,'0'),weightG:null,steps:mark==='h'?10000:9999}]),10000,'2026-03-01','2026-03-31').map(run=>[Number(run.from.slice(8)),Number(run.to.slice(8)),run.over]);
 a.deepEqual(runs('lhhhl.hhhh'),[[2,10,7]],'two breaks, one not recorded, stay inside one stretch');
 a.deepEqual(runs('hhhh...hhhh'),[[1,4,4],[8,11,4]],'three days in a row end it');
 a.deepEqual(runs('hhhlhlhlhhh'),[[1,7,5],[9,11,3]],'a third break within seven days ends it');
 a.deepEqual(runs('hhllllhh'),[],'fewer than three days at or over are not a stretch');
});
test('step streaks count days in a row on target, and an open today or a late import never resets them',()=>{
 const {stepStreaks,streakRules}=require('../.build/apps/web/src/modules/health/wellness-series');
 // h is exactly 8,000, l is one step below it and a dot is a day with no steps logged. The run starts on 27 February.
 const streaks=(pattern,today)=>{
  const days=[...pattern].map((mark,i)=>({date:new Date(Date.UTC(2026,1,27+i)).toISOString().slice(0,10),weightG:70000,steps:mark==='.'?null:mark==='h'?8000:7999}));
  const {current,longest,asOf}=stepStreaks(days,8000,today),short=run=>run&&[run.from.slice(5),run.to.slice(5),run.days];
  return [short(current),short(longest),asOf.slice(5)];
 };
 a.deepEqual(streaks('hhhlhh','2026-03-04'),[['03-03','03-04',2],['02-27','03-01',3],'03-04'],'today counts once met, and a run crosses a month end');
 for(const today of ['l','.',''])a.deepEqual(streaks('h.hh'+today,'2026-03-03'),[['03-01','03-02',2],['03-01','03-02',2],'03-02'],'a day not logged ends a streak; today, as '+(today||'nothing')+', does not');
 for(const today of ['..','.l'])a.deepEqual(streaks('lhh'+today,'2026-03-03'),[['02-28','03-01',2],['02-28','03-01',2],'03-01'],'steps logged only up to an earlier day are read at that day');
 a.deepEqual(streaks('hhl','2026-03-02'),[null,['02-27','02-28',2],'03-01'],'a finished day below target ends it');
 a.deepEqual(streaks('hhlhh','2026-03-04')[1],['03-02','03-03',2],'the newer of two equal streaks is the longest');
 a.deepEqual(streaks('l','2026-02-27'),[null,null,'02-26']);
 // A day at 10,000 under the target carries Momentum on and ends the Target streak.
 const days=[15000,15000,10000,15000,9999,12000,15000].map((steps,i)=>({date:'2026-03-0'+(i+1),weightG:null,steps}));
 const lengths=target=>streakRules(target).map(({kind,steps,share})=>{const {current,longest}=stepStreaks(days,steps,'2026-03-08');return [kind,share,current?.days,longest?.days];});
 a.deepEqual(lengths(15000),[['target',null,1,2],['momentum',67,2,4]]);
 a.deepEqual(lengths(10000),[['target',null,2,4]],'a target of 10,000 or less needs no second streak');
 a.deepEqual(lengths(null),[['momentum',null,2,4]]);
 a.equal(streakRules(10001)[1].share,99);
});
test('step marks count single days of the chosen period at or above each mark, also when bars are averages',()=>{
 const day=(date,steps)=>({date,weightG:null,steps}),today='2026-06-30';
 const days=[day('2026-01-01',25000),day('2026-06-23',21000),day('2026-06-24',20000),day('2026-06-25',19999),day('2026-06-26',15000),day('2026-06-27',null),day('2026-06-28',14999),day('2026-06-29',10000),day('2026-06-30',9999)];
 const counts=range=>stepMarks(days,range,today).map(mark=>[mark.steps,mark.days]);
 a.deepEqual(counts(7),[[10000,5],[15000,3],[20000,1]]);
 a.equal(buildSeries(days,'steps','all',today).unit,'week');
 a.deepEqual(counts('all'),[[10000,7],[15000,5],[20000,3]]);
});
test('over all time each graph starts at its own first reading, and lines on one graph start together',()=>{
 const day=(date,values)=>({date,weightG:null,steps:null,...values}),today='2026-06-30',sugars=['fbs','pp','rbs'];
 const days=[day('2025-06-01',{weightG:70000}),day('2026-05-01',{rbs:120}),day('2026-06-01',{steps:9000}),day('2026-06-10',{fbs:95}),day('2026-06-30',{steps:11000,systolic:145,diastolic:80})];
 const shape=({unit,points,recorded,total})=>[unit,points[0].from,points.length,recorded,total];
 a.deepEqual(shape(buildSeries(days,'steps','all',today)),['day','2026-06-01',30,2,30],'an older weight neither moves the start nor groups the steps by week');
 a.deepEqual(shape(buildSeries(days,'weightG','all',today)),['day','2025-06-01',395,1,395]);
 a.deepEqual(sugars.map(metric=>shape(buildSeries(days,metric,'all',today,sugars))),[1,0,1].map(recorded=>['day','2026-05-01',61,recorded,61]));
 a.deepEqual(shape(buildSeries(days,'systolic','all',today)),['day',today,1,1,1],'a first reading today');
 a.deepEqual(shape(buildSeries(days,'steps',90,today)),['day','2026-04-02',90,2,90],'fixed periods stay');
 a.deepEqual([rangeStart(days,'all',today),rangeStart([],'all',today)],['2025-06-01',today]);
});
test('BMI bands change exactly at their limits',()=>{
 a.deepEqual([18.4,18.5,22.9,23,24.9,25].map(x=>rateBmi(x).label),['Underweight','Healthy','Healthy','Overweight','Overweight','Obese']);
});
test('height and targets are stored sealed and a rename keeps them',async t=>{
 const f=await fixture(t);await f.put(profile(1,'Synthetic One'));
 const load=async()=>(await f.get('')).data.profiles[0],{id}=await load(),targets={heightMm:1723,targetWeightG:68250,targetSteps:8765};
 a.equal((await f.put({command:'save-targets',profileId:id,targets,expected:1})).data.saved,true);
 a.equal((await f.put({command:'save-targets',profileId:id,targets:{...targets,targetSteps:1},expected:1})).status,412);
 await f.put({command:'save-profile',profileId:id,slot:1,name:'Synthetic Renamed',expected:2});
 a.deepEqual(await load(),{id,slot:1,revision:3,name:'Synthetic Renamed',...targets});
 storedSealed(f,'wellness_profile','slot',[{owner:'owner',id,slot:1,revision:3}]);
});
// Seals content as a release that can write logs and ranges would, on the row's own revision.
async function sealed(t){
 const f=await fixture(t),box=await createPrivateRecordBox('ab'.repeat(32));await f.put(profile(1,'Synthetic One'));
 const {id}=(await f.get('')).data.profiles[0],profileScope=revision=>({owner:'owner',kind:'health-profile',id,revision}),monthScope=(month,revision)=>({owner:'owner',kind:'health-day',id:id+'_'+month,revision});
 const row=(table,where='')=>f.db.prepare('SELECT revision,sealed FROM '+table+where).get();
 return {...f,id,
  days:async()=>(await f.get('/'+id+'/days')).data.days,
  profile:async()=>(await f.get('')).data.profiles[0],
  storedProfile:async()=>{const x=row('wellness_profile');return box.open(profileScope(x.revision),x.sealed);},
  writeProfile:async content=>f.db.prepare('UPDATE wellness_profile SET sealed=?').run(await box.seal(profileScope(row('wellness_profile').revision),content)),
  writeMonth:async(month,revision,days)=>{const text=await box.seal(monthScope(month,revision),{days});f.db.prepare("INSERT OR REPLACE INTO wellness_record VALUES('owner',?,'health-day',?,?,?)").run(id,month,revision,text);return text.length;}};
}
const log=[{at:null,tags:[],fbs:99},{at:'07:10',tags:['fasting','medicine'],fbs:97,bp:[[128,84],[124,80]]},{at:'21:15',tags:[],weightG:70500,bp:[[131,85]]}];
test('a day log is read, kept by every other save, import and delete, and is only sent beside a day',async t=>{
 const {decodeDays}=require('../.build/apps/web/src/modules/health/wellness-client');
 const f=await sealed(t),own={weightG:70500,steps:null,fbs:97,systolic:131,diastolic:85},day={date:'2026-01-30',...own,log},other={date:'2026-01-29',weightG:null,steps:5};
 await f.writeMonth('2026-01',1,[other,day]);
 const {data}=await f.get('/'+f.id+'/days');a.deepEqual(data.days,[other,day]);a.deepEqual(decodeDays(data,f.id),data,'the browser accepts what the server sends');
 const send=(body,expected)=>f.put({profileId:f.id,expected,...body}),edited={date:day.date,...own,steps:4000};
 // The form's own save leaves the log out, when adding to a day and when editing it.
 for(const adding of [true,false])a.deepEqual(planDaySave(data,day,{date:day.date,weightG:null,...(adding?{}:own),steps:4000},adding).day,edited);
 a.equal((await send({command:'save-day',day:{...edited,log}},1)).status,400);
 a.equal((await send({command:'save-day',day:edited},1)).data.saved,true);
 a.equal((await send({command:'save-day',day:{...other,steps:6}},2)).data.saved,true);
 const row=(metric,value)=>({date:day.date,metric,value});
 a.deepEqual((await f.put({command:'import-days',profileId:f.id,rows:[row('pp',150),row('fbs',88),row('steps',4000)]})).data.imported,{added:1,duplicates:1,conflicts:1});
 a.equal((await send({command:'delete-day',date:other.date},4)).data.saved,true);
 a.deepEqual(await f.days(),[{...edited,pp:150,log}]);
});
test('a log that is out of order, half read, wrongly tagged or empty is never accepted',()=>{
 const {decodeDay}=require('../.build/apps/api/src/modules/health/wellness'),read=log=>decodeDay({date:'2026-01-30',weightG:null,steps:null,fbs:97,log}),one=change=>[{...log[1],...change}];
 a.ok(read(log));
 for(const bad of [null,[],[log[2],log[1]],Array(13).fill(log[1]),one({at:'24:00'}),one({at:'7:10'}),one({tags:['fasting','fasting']}),one({tags:['other']}),one({bp:[]}),one({bp:[[128,84],[124,80],[122,80]]}),one({bp:[[128,84],[124]]}),one({bp:[[80,120]]}),one({fbs:null}),one({note:'x'}),[{at:'07:10',tags:['fasting']}]])a.equal(read(bad),null,JSON.stringify(bad));
});
test('a month saves up to the table limit, and past it is refused as full with nothing lost',async t=>{
 const {MAX_SEALED_RECORD}=require('../.build/apps/api/src/core/wellness-records'),f=await sealed(t),month='2026-01';
 a.ok(sql('optional/0012_wellness_records.sql').includes('length(sealed) BETWEEN 40 AND '+MAX_SEALED_RECORD+')'),'the table allows the same');
 // 12,254 bytes of JSON seal to exactly the limit. Leave room for one more day whose steps have three digits.
 const days=Array.from({length:30},(_,i)=>({date:month+'-'+String(i+1).padStart(2,'0'),weightG:70000,steps:null,log:[]})),size=()=>JSON.stringify({days}).length,extra=day=>JSON.stringify(day).length+1;
 const last=steps=>({date:month+'-31',weightG:null,steps}),room=12254-extra(last(123)),small={at:'07:10',tags:[],rbs:100};
 for(let i=0;size()+extra(small)<=room;i++)days[i%30].log.push(small);
 for(let i=0;size()<room;i++)days[i].steps=[10000,100000,1000000][Math.min(3,room-size())-1];
 await f.writeMonth(month,1,days);
 const save=(steps,expected)=>f.put({command:'save-day',profileId:f.id,day:last(steps),expected}),imported=await f.put({command:'import-days',profileId:f.id,rows:[{date:'2026-02-01',metric:'steps',value:5},{date:month+'-31',metric:'steps',value:1234}]});
 a.deepEqual([(await save(1234,1)).status,imported.status],[409,409],'one character too many');
 a.deepEqual(await f.days(),days,'nothing was written, in this month or another');
 a.equal((await save(123,1)).data.saved,true);
 a.equal(f.db.prepare('SELECT length(sealed) AS size FROM wellness_record').get().size,MAX_SEALED_RECORD);
 a.deepEqual(await f.days(),[...days,last(123)]);
 a.equal((await f.put({command:'delete-day',profileId:f.id,date:month+'-01',expected:2})).data.saved,true,'a full month can be thinned out');
});
test('saving only steps replaces the steps and keeps every other value and reading of the day',async t=>{
 const f=await sealed(t),date='2026-01-30',log=[{at:'07:10',tags:['medicine'],bp:[[127,84],[124,81]]},{at:'08:00',tags:[],weightG:70500}];
 const day={date,weightG:70500,steps:4000,fbs:97,pp:150,rbs:133,systolic:126,diastolic:83,log};
 await f.writeMonth('2026-01',1,[day]);
 const {data}=await f.get('/'+f.id+'/days'),plan=planDaySave(data,data.days[0],{date,weightG:null,steps:6200},true);
 a.equal((await f.put({command:'save-day',profileId:f.id,...plan})).data.saved,true);
 a.deepEqual(await f.days(),[{...day,steps:6200}]);
 a.equal((await f.put({command:'save-day',profileId:f.id,...plan})).status,412,'a save based on the older day is refused');
});
test('two readings on one day keep their values, and the day shows the newest',async t=>{
 const {addSitting,removeSitting,fromLog,readingsIn}=require('../.build/apps/api/src/modules/health/wellness-log');
 const f=await sealed(t),date='2026-01-30',load=async()=>(await f.days())[0],bp=(at,tags,...bp)=>({at,tags,bp});
 const save=async(plan,expected)=>a.equal((await f.put({command:'save-day',profileId:f.id,...plan,expected})).data.saved,true);
 // The day already has a typed pressure and sugar, without a time.
 await save({day:{date,weightG:null,steps:4000,fbs:98,systolic:120,diastolic:79}},0);
 const evening=bp('21:15',['unwell'],[141,90],[136,87]),morning=bp('07:10',['medicine'],[127,84],[124,81]);
 await save(addSitting(await load(),date,evening),1);
 // Logged later, but taken earlier: the evening stays the newest.
 await save(addSitting(await load(),date,morning),2);
 const both={date,weightG:null,steps:4000,fbs:98,systolic:139,diastolic:89,log:[bp(null,[],[120,79]),morning,evening]};
 a.deepEqual(await load(),both,'the typed pressure is kept too');
 a.deepEqual([...fromLog(await load())],['systolic','diastolic'],'the typed sugar can still be edited on the day');
 a.deepEqual(readingsIn([await load()],date,date,'medicine').map(x=>x.sitting),[morning]);
 // Another save of the day leaves the log out, and the log stays.
 await save({day:{date,weightG:null,steps:5000,fbs:98,systolic:139,diastolic:89}},3);
 let day=await load();a.deepEqual(day,{...both,steps:5000});
 await save(removeSitting(day,day.log[2]),4);day=await load();
 a.deepEqual([day.systolic,day.diastolic,day.log.length],[126,83,2]);
 // A pressure changed by a release that only keeps the log is not lost by the next reading.
 const changed=addSitting({...day,systolic:133,diastolic:85},date,bp('22:00',[],[118,77]));
 a.deepEqual([changed.day.systolic,changed.log[0].bp,changed.log.length],[118,[[133,85]],4]);
 // Taking the last reading away removes the log, and a day with nothing left is deleted.
 await save(removeSitting({...day,log:[day.log[1]]},day.log[1]),5);a.deepEqual(await load(),{date,weightG:null,steps:5000,fbs:98});
 const only=addSitting(null,date,morning);a.equal(removeSitting({...only.day,log:only.log},morning),null);
 a.equal(addSitting({...only.day,log:Array(12).fill(morning)},date,morning),null,'a full day takes no more');
});
test('own ranges are saved, kept by an older page, removed on request and refused by halves',async t=>{
 const f=await sealed(t),targets={heightMm:null,targetWeightG:null,targetSteps:null},range=(low,high)=>({low,high}),ranges={fbs:range(80,115),bp:{systolic:range(100,130),diastolic:range(65,84)}};
 const save=(expected,change)=>f.put({command:'save-targets',profileId:f.id,targets,expected,...change});
 a.equal((await save(1,{ranges})).data.saved,true);await save(2,{rbsRange:range(90,120)});
 a.deepEqual((await f.profile()).ranges,ranges,'a page that does not know the ranges keeps them');
 for(const bad of [{fbs:{low:80}},{fbs:range(80,126)},{pp:range(69,150)},{bp:{systolic:range(100,130)}},{bp:{systolic:range(100,140),diastolic:range(65,84)}},{}])a.equal((await save(3,{ranges:bad})).status,400,JSON.stringify(bad));
 await save(3,{ranges:null});a.deepEqual(await f.storedProfile(),{name:'Synthetic One',...targets,rbsRange:range(90,120)});
});
test('own ranges rate sugar and pressure inside the general limits, which stay the same without them',()=>{
 const {RANGE_LIMITS}=require('../.build/apps/api/src/modules/health/wellness'),{parsePressureRange}=require('../.build/apps/web/src/modules/health/wellness-series');
 const range=(low,high)=>({low,high}),own={ranges:{fbs:range(80,115),pp:range(90,130),bp:{systolic:range(100,130),diastolic:range(65,84)}}};
 a.deepEqual([69,70,80,115,116,125,126,180,250].map(x=>rateSugar(x,'fbs',own).label),['Low','Below range','Good','Good','Above range','Above range','Slightly high','High','Very high']);
 a.deepEqual([69,89,130,131,199,200,250,300].map(x=>rateSugar(x,'pp',own).label),['Low','Below range','Good','Above range','Above range','Slightly high','High','Very high']);
 a.deepEqual([[100,65],[130,84],[131,70],[99,70],[125,59],[135,59],[140,70],[150,55],[160,70],[120,110]].map(([s,d])=>ratePressure(s,d,own).label),['Good','Good','Above range','Below range','Low','Low','Slightly high','Slightly high','High','Very high']);
 // The widest allowed range ends exactly where the general Low and Slightly high begin.
 for(const key of ['fbs','pp']){const {min,max}=RANGE_LIMITS[key];a.deepEqual([min-1,min,max,max+1].map(x=>rateSugar(x,key).label),['Low','Normal','A little raised','Slightly high'],key);}
 const {systolic:s,diastolic:d}=RANGE_LIMITS;
 a.deepEqual([ratePressure(s.min-1,70),ratePressure(s.max+1,70),ratePressure(110,d.min-1),ratePressure(110,d.max+1)].map(x=>x.label),['Low','Slightly high','Low','Slightly high']);
 a.deepEqual([ratePressure(s.min,d.min),ratePressure(s.max,d.max)].map(x=>x.label),['Normal','A little raised']);
 a.deepEqual(parsePressureRange(['100','130'],['65','84']),{range:own.ranges.bp,error:''});a.deepEqual(parsePressureRange(['',''],['','']),{range:null,error:''});
 for(const typed of [[['100','130'],['','']],[['100',''],['65','84']],[['100','140'],['65','84']]])a.ok(parsePressureRange(...typed).error);
});
test('own ranges are read, kept by a rename and by saving targets, and never half accepted',async t=>{
 const {decodeProfileContent}=require('../.build/apps/api/src/modules/health/wellness'),{decodeOverview}=require('../.build/apps/web/src/modules/health/wellness-client');
 const f=await sealed(t),targets={heightMm:1723,targetWeightG:null,targetSteps:8765},range=(low,high)=>({low,high}),ranges={fbs:range(80,115),pp:range(90,160),bp:{systolic:range(100,130),diastolic:range(65,84)}},rbsRange=range(90,120);
 await f.writeProfile({name:'Synthetic One',...targets,rbsRange,ranges});
 const {data}=await f.get('');a.deepEqual(decodeOverview(data),data,'the browser accepts what the server sends');
 await f.put({command:'save-profile',profileId:f.id,slot:1,name:'Synthetic Renamed',expected:1});
  const cleared={heightMm:null,targetWeightG:null,targetSteps:null};
 await f.put({command:'save-targets',profileId:f.id,targets:cleared,rbsRange:null,expected:2});
 a.deepEqual(await f.storedProfile(),{name:'Synthetic Renamed',...cleared,ranges},'the ranges stay when everything else is removed');
 for(const bad of [{},null,{fbs:{low:80}},{fbs:range(80,null)},{fbs:range(115,115)},{fbs:range(9,115)},{bp:{systolic:range(100,130)}},{bp:{systolic:range(100,130),diastolic:{high:84}}},{rbs:range(90,120)}])a.equal(decodeProfileContent({name:'Synthetic',...targets,ranges:bad}),null,JSON.stringify(bad));
});
test('sugar and blood pressure ranges change exactly at their limits',()=>{
 const levels={Normal:'good',High:'poor','Very high':'poor'},rated=label=>({level:levels[label]??'caution',label});
 const sugars={fbs:{Low:[20,69],Normal:[70,110],'A little raised':[111,125],'Slightly high':[126,179],High:[180,249],'Very high':[250,600]},pp:{Low:[20,69],Normal:[70,139],'A little raised':[140,199],'Slightly high':[200,249],High:[250,299],'Very high':[300,600]}};
 for(const [metric,words] of Object.entries(sugars))for(const [label,ends] of Object.entries(words))for(const x of ends)a.deepEqual(rateSugar(x,metric),rated(label),metric+' '+x);
 const bands={Low:[[89,70],[100,59]],Normal:[[90,60],[129,84]],'A little raised':[[130,70],[110,85],[139,89],[135,55]],'Slightly high':[[140,70],[110,90],[159,99],[150,55]],High:[[160,70],[110,100],[179,109]],'Very high':[[180,70],[120,110]]};
 for(const [label,pressures] of Object.entries(bands))for(const [s,d] of pressures)a.deepEqual(ratePressure(s,d),rated(label),s+'/'+d);
});
test('a lone raised pressure and a recent very high one are marked, and nothing else is',()=>{
 const day=(date,systolic,diastolic,log)=>({date,weightG:null,steps:null,systolic,diastolic,...(log?{log}:{})}),marks=(days,own)=>{const {alone,again}=latestPressure(days,'2026-02-10',own);return [alone,again];};
 a.deepEqual(marks([day('2026-01-03',145,80)]),[true,false],'whatever its age');
 a.deepEqual([marks([day('2026-02-03',120,70),day('2026-02-10',145,80)]),marks([day('2026-02-04',120,70),day('2026-02-10',145,80)])],[[true,false],[false,false]]);
 a.deepEqual(marks([day('2026-02-10',145,80,[{at:'07:00',tags:[],bp:[[146,81],[144,79]]}])]),[false,false],'two readings are not one');
 a.deepEqual([marks([day('2026-02-10',120,70)]),marks([day('2026-02-10',135,80)],{ranges:{bp:{systolic:{low:100,high:138},diastolic:{low:60,high:85}}}})],[[false,false],[false,false]]);
 a.deepEqual(['2026-02-10','2026-02-09','2026-02-08'].map(date=>marks([day(date,185,95)])),[[false,true],[false,true],[false,false]]);
 a.equal(latestPressure([],'2026-02-10'),null);
});
test('random sugar has the after-meal bands, and an own range replaces only Normal and A little raised',()=>{
 const {afterEating}=require('../.build/apps/web/src/modules/health/wellness-series');
 a.deepEqual([69,70,139,140,199,200,249,250,299,300].map(x=>rateSugar(x,'rbs').label),['Low','Normal','Normal','A little raised','A little raised','Slightly high','Slightly high','High','High','Very high']);
 const labels=(low,high)=>[69,70,low-1,low,high,high+1,199,200,250,300].map(x=>rateSugar(x,'rbs',{rbsRange:{low,high}}).label);
 a.deepEqual(labels(90,120),['Low','Below range','Below range','Good','Good','Above range','Above range','Slightly high','High','Very high']);
 a.deepEqual(labels(70,199),['Low','Good','Low','Good','Good','Slightly high','Good','Slightly high','High','Very high'],'the widest range never hides the general labels outside it');
 a.deepEqual([afterEating(139,{}),afterEating(140,{}),afterEating(199,{}),afterEating(200,{}),afterEating(160,{rbsRange:{low:90,high:120}})].map(Boolean),[false,true,true,false,false]);
});
test('a stored random sugar range is read, kept by other saves and never half accepted',async t=>{
 const {decodeProfileContent}=require('../.build/apps/api/src/modules/health/wellness'),{decodeOverview}=require('../.build/apps/web/src/modules/health/wellness-client');
 const f=await fixture(t),box=await createPrivateRecordBox('ab'.repeat(32));await f.put(profile(1,'Synthetic One'));
 const load=async()=>{const {data}=await f.get('');a.deepEqual(decodeOverview(data),data,'the browser accepts what the server sends');return data.profiles[0];},{id}=await load();
 const scope=revision=>({owner:'owner',kind:'health-profile',id,revision}),stored=async()=>{const {revision,sealed}=f.db.prepare('SELECT revision,sealed FROM wellness_profile').get();return box.open(scope(revision),sealed);};
 const targets={heightMm:1723,targetWeightG:null,targetSteps:8765},rbsRange={low:90,high:120};
 a.deepEqual(await stored(),{name:'Synthetic One'});
 await f.put({command:'save-targets',profileId:id,targets,expected:1});
 a.deepEqual(await stored(),{name:'Synthetic One',...targets},'without a range a profile is written as before');
 f.db.prepare('UPDATE wellness_profile SET sealed=?').run(await box.seal(scope(2),{name:'Synthetic One',...targets,rbsRange}));
 await f.put({command:'save-profile',profileId:id,slot:1,name:'Synthetic Renamed',expected:2});
 a.deepEqual(await load(),{id,slot:1,revision:3,name:'Synthetic Renamed',...targets,rbsRange});
 const cleared={heightMm:null,targetWeightG:null,targetSteps:null};
 await f.put({command:'save-targets',profileId:id,targets:cleared,expected:3});
 a.deepEqual(await stored(),{name:'Synthetic Renamed',...cleared,rbsRange},'removing every target keeps the range');
 for(const bad of [{low:90},{low:90,high:null},{low:120,high:120},{low:120,high:90},{low:69,high:120},{low:90,high:200},{low:90.5,high:120},null])a.equal(decodeProfileContent({name:'Synthetic',...targets,rbsRange:bad}),null,JSON.stringify(bad));
});
test('a random sugar range is saved sealed, kept by an older page, removed on request and refused by halves',async t=>{
 const f=await fixture(t);await f.put(profile(1,'Synthetic One'));
 const load=async()=>(await f.get('')).data.profiles[0],{id}=await load(),targets={heightMm:1723,targetWeightG:null,targetSteps:null},rbsRange={low:105,high:130};
 const save=(expected,range)=>f.put({command:'save-targets',profileId:id,targets,expected,...range});
 a.equal((await save(1,{rbsRange})).data.saved,true);
 storedSealed(f,'wellness_profile','slot',[{owner:'owner',id,slot:1,revision:2}]);
 await save(2);a.deepEqual((await load()).rbsRange,rbsRange,'a page that does not know the range keeps it');
 for(const bad of [{low:105},{low:105,high:null},{low:130,high:105},{low:60,high:130},'105-130'])a.equal((await save(3,{rbsRange:bad})).status,400,JSON.stringify(bad));
 await save(3,{rbsRange:null});a.deepEqual(await load(),{id,slot:1,revision:4,name:'Synthetic One',...targets});
});
test('the range form takes both ends or neither and says what is wrong',()=>{
 a.deepEqual(parseSugarRange(' 90','120 '),{range:{low:90,high:120},error:''});
 a.deepEqual(parseSugarRange('',' '),{range:null,error:''});
 for(const [low,high,error] of [['90','',/both/],['','120',/both/],['69','120',/from 70 to 199/],['90','200',/from 70 to 199/],['90.5','120',/whole numbers/],['120','120',/lower than/]]){const result=parseSugarRange(low,high);a.equal(result.range,null);a.match(result.error,error);}
});
test('readings are stored sealed beside older days, and half a blood pressure is never saved',async t=>{
 const f=await fixture(t);await f.put(profile(1,'Synthetic One'));
 const [{id}]=(await f.get('')).data.profiles,load=async()=>(await f.get('/'+id+'/days')).data.days;
 const old={date:'2026-01-30',weightG:71234,steps:null},day={date:'2026-01-31',weightG:null,steps:null,fbs:103,pp:187,systolic:131,diastolic:83};
 await f.put({command:'save-day',profileId:id,day:old,expected:0});
 a.equal((await f.put({command:'save-day',profileId:id,day,expected:1})).data.saved,true);
 a.deepEqual(await load(),[old,day]);
 storedSealed(f,'wellness_record','id',[{owner:'owner',profile:id,kind:'health-day',id:'2026-01',revision:2}]);
 const row=(metric,value)=>({date:'2026-01-30',metric,value}),send=rows=>f.put({command:'import-days',profileId:id,rows});
 a.equal((await send([row('systolic',120)])).status,400);
 a.equal((await send([row('systolic',80),row('diastolic',120)])).status,400);
 a.equal((await f.put({command:'save-day',profileId:id,day:{...old,diastolic:80},expected:2})).status,400);
 // An import fills the readings an older day lacks and leaves saved ones alone.
 a.deepEqual((await send([row('fbs',91),row('systolic',118),row('diastolic',76),{...row('pp',150),date:day.date}])).data.imported,{added:3,duplicates:0,conflicts:1});
 a.deepEqual(await load(),[{...old,fbs:91,systolic:118,diastolic:76},day]);
});
test('a day saved before RBS existed still reads, and RBS is added beside its other values',async t=>{
 const f=await fixture(t);await f.put(profile(1,'Synthetic One'));
 const [{id}]=(await f.get('')).data.profiles,load=async()=>(await f.get('/'+id+'/days')).data.days,old={date:'2026-01-30',weightG:null,steps:null,fbs:97,pp:151};
 await f.put({command:'save-day',profileId:id,day:old,expected:0});a.deepEqual(await load(),[old]);
 const row=(date,value)=>({date,metric:'rbs',value});
 a.deepEqual((await f.put({command:'import-days',profileId:id,rows:[row('2026-01-30',133),row('2026-01-31',142)]})).data.imported,{added:2,duplicates:0,conflicts:0});
 a.deepEqual(await load(),[{...old,rbs:133},{date:'2026-01-31',weightG:null,steps:null,rbs:142}]);
 a.equal((await f.put({command:'save-day',profileId:id,day:{...old,rbs:9},expected:2})).status,400);
});
test('FBS, PP and RBS are averaged apart, a single reading is found, and only long gaps are faint',()=>{
 const day=(date,values)=>({date,weightG:null,steps:null,...values}),today='2026-01-31';
 const days=[day('2026-01-01',{fbs:90}),day('2026-01-10',{fbs:100,pp:150}),day('2026-01-12',{rbs:190}),day('2026-01-20',{fbs:110,pp:170})];
 a.deepEqual(['fbs','pp','rbs'].map(metric=>summarise(days,metric,'all',today).average),[100,160,190]);
 a.deepEqual(['fbs','pp','rbs'].map(metric=>lonePoint(buildSeries(days,metric,'all',today,['fbs','pp','rbs']))),[null,null,11]);
 a.deepEqual([longGap('2026-01-01','2026-01-08'),longGap('2026-01-01','2026-01-09')],[false,true]);
 a.deepEqual(carriedIn(days,'fbs','2026-01-15',today),{value:105,long:true});
 a.equal(carriedIn(days,'rbs','2026-01-15',today),null);
});
test('CSV: sugar and blood pressure columns are optional and pressure stays paired',()=>{
 const table=read('Date,FBS,PP,Sys,Dia\n2026-01-02,95,140.0,120,80\n2026-01-03,5.4,,120,\n2026-01-04,,,130,85\n2026-01-04,,,130,90\n');
 const result=normalisePacer(table,{...mapped,stepsColumn:null,weightColumn:null,fbsColumn:1,ppColumn:2,systolicColumn:3,diastolicColumn:4});
 a.deepEqual(result.rows.map(x=>[x.date,x.metric,x.value]),[['2026-01-02','diastolic',80],['2026-01-02','fbs',95],['2026-01-02','pp',140],['2026-01-02','systolic',120]]);
 // The same file with an RBS column chosen adds only RBS rows; without one, nothing above changes.
 const random=normalisePacer(read('Date,FBS,RBS\n2026-01-02,95,133\n2026-01-03,,7.4\n'),{...mapped,stepsColumn:null,weightColumn:null,fbsColumn:1,rbsColumn:2});
 a.deepEqual([random.rows.map(x=>[x.metric,x.value]),random.issues.map(x=>[x.line,x.code])],[[['fbs',95],['rbs',133]],[[3,'INVALID_RBS']]]);
 a.deepEqual(result.issues.map(x=>[x.line,x.code]),[[3,'INVALID_FBS'],[3,'INVALID_PRESSURE'],[4,'CONFLICT'],[5,'CONFLICT']]);
});
test('the figure above a sugar graph is the latest reading with the period’s average beneath, and a lone reading has no average',()=>{
 const day=(date,fbs)=>({date,weightG:null,steps:null,...(fbs===undefined?{}:{fbs})}),days=[day('2026-01-01',200),day('2026-01-09',90),day('2026-01-11'),day('2026-01-12',101)];
 a.deepEqual(headline(summarise(days,'fbs',7,'2026-01-12')),{value:101,note:'12 Jan 2026'});
 a.deepEqual(headline(summarise(days.slice(0,3),'fbs',7,'2026-01-12')),{value:90,note:'9 Jan 2026'});
 a.equal(headline(summarise(days,'pp',7,'2026-01-12')),null);
});
test('weight is never averaged: the figure is the last reading and every point is a real one at its own date',()=>{
 // Two readings share a week and a month, and the whole period is long enough to group other metrics by month.
 const today='2026-06-30',days=[['2022-01-03',70000],['2026-06-01',64000],['2026-06-02',61000],['2026-06-29',63500],['2026-06-30',null]].map(([date,weightG])=>({date,weightG,steps:5000}));
 a.equal(buildSeries(days,'steps','all',today).unit,'month');
 for(const [range,from] of [['all',0],[30,1],[7,3]]){
  const series=buildSeries(days,'weightG',range,today),expected=days.slice(from,4).map(day=>[day.date,day.date,day.weightG]);
  a.deepEqual(series.points.filter(point=>point.value!==null).map(point=>[point.from,point.to,point.value]),expected,String(range));
  a.equal(series.recorded,expected.length);
  a.deepEqual(headline(summarise(days,'weightG',range,today)),{value:63500,note:'29 Jun 2026'},String(range));
 }
});
test('sugar and pressure points are real readings over any period, never weekly or monthly averages',()=>{
 // The middle two share a week and a month, and steps over the same period are grouped by month.
 const today='2026-06-30',read=[['2022-01-03',131,84],['2026-06-01',128,82],['2026-06-02',118,76],['2026-06-29',122,79]],days=read.map(([date,systolic,diastolic])=>({date,weightG:null,steps:5000,fbs:systolic-20,systolic,diastolic}));
 a.equal(buildSeries(days,'steps','all',today).unit,'month');
 for(const [metric,value] of [['fbs',x=>x[1]-20],['systolic',x=>x[1]],['diastolic',x=>x[2]]])a.deepEqual(buildSeries(days,metric,'all',today).points.filter(point=>point.value!==null).map(point=>[point.from,point.to,point.value]),read.map(x=>[x[0],x[0],value(x)]),metric);
 a.deepEqual(headline(summarise(days,'systolic','all',today)),{value:122,note:'29 Jun 2026'});
});
test('the line under each graph states saved facts, names an older day and links to what is not set',()=>{
 const day=(date,values)=>({date,weightG:null,steps:null,...values}),today='2026-12-24',from='2026-12-18',said=facts=>facts.map(({text,link})=>(link?'> ':'')+text),range=(low,high)=>({low,high});
 const body=(heightMm,targetWeightG)=>({heightMm,targetWeightG}),weight=(days,own)=>said(weightFacts(days,own,from,today)),weighed=weightG=>[day('2026-12-20',{weightG})];
 a.deepEqual(weight(weighed(64000),body(1700,62000)),['BMI 22.1, Healthy','2 kg above target']);
 a.deepEqual([61500,62000,62004].map(grams=>weight(weighed(grams),body(1700,62000))[1]),['0.5 kg below target','At target','At target']);
 a.deepEqual(weight(weighed(64000),body(null,null)),['> Set height to see BMI','> Set a target weight']);
 a.deepEqual(weight([day('2026-12-01',{weightG:64000}),day('2026-12-20',{steps:1})],body(1700,62000)),['Last weighed on 1 Dec 2026','BMI 22.1, Healthy','2 kg above target']);
 a.deepEqual(weight([day('2026-12-20',{steps:1})],body(1700,62000)),['Add a weight to see BMI','Target 62 kg']);
 const walked=dates=>dates.map(date=>day('2026-12-'+date,{steps:8000})),steps=(days,target=8000)=>said(stepFacts(days,target,today));
 a.deepEqual(steps(walked(['10','11','12','23'])),['Target streak: 1 day in a row of 8,000+ steps','Longest: 3 days']);
 a.deepEqual(steps(walked(['10','11'])),['Target streak up to 11 Dec 2026: 2 days in a row of 8,000+ steps','Longest: 2 days']);
 a.deepEqual([steps(walked(['23']),9000),steps(walked(['23']),null),steps(weighed(64000))],[['Target streak: 0 days in a row of 9,000+ steps','Longest: none yet'],['> Set a step target to see your streak'],['Target 8,000 steps a day']]);
 const own={rbsRange:range(80,140),ranges:{fbs:range(80,110),pp:range(100,130),bp:{systolic:range(100,130),diastolic:range(65,84)}}},sugar=(days,mine=own)=>said(sugarFacts(days,mine,from,today)),pressure=(systolic,diastolic,mine=own,date='2026-12-20')=>said(pressureFacts([day(date,{systolic,diastolic})],mine,from,today));
 a.deepEqual([sugar([day('2026-12-20',{fbs:110,pp:100})]),sugar([day('2026-12-20',{fbs:95})]),sugar([])],[['All latest readings in your range'],['Latest reading in your range'],[]]);
 a.deepEqual(sugar([day('2026-12-02',{pp:120}),day('2026-12-20',{fbs:95})]),['Latest Post meal (PP), 2 Dec 2026: 120 mg/dL, Good','All latest readings in your range']);
 // One kind out of range, without a range or read before the period is named by itself, never hidden by the others.
 a.deepEqual(sugar([day('2026-12-02',{pp:120}),day('2026-12-20',{fbs:111,rbs:79})]),['Fasting (FBS): above your range','Latest Post meal (PP), 2 Dec 2026: 120 mg/dL, Good, in your range','Random (RBS): below your range']);
 a.deepEqual(sugar([day('2026-12-20',{fbs:95,pp:120})],{ranges:{fbs:own.ranges.fbs}}),['Fasting (FBS): in your range','Post meal (PP): by the general guide']);
 a.deepEqual([sugar([day('2026-12-20',{fbs:95})],{}),pressure(120,80,{})],[[],[]]);
 a.deepEqual([pressure(130,84),pressure(131,60),pressure(120,60),pressure(120,80,own,'2026-12-02')],[['Latest reading in your range'],['Latest reading above your range'],['Latest reading below your range'],['Latest blood pressure, 2 Dec 2026: 120/80 mmHg, Good','Latest reading in your range']]);
 // A reading from before the period is stated in full without own ranges too, and a note always names its reading.
 const old=[day('2026-12-02',{fbs:190}),day('2026-12-03',{rbs:150}),day('2026-12-04',{systolic:150,diastolic:95})];
 a.deepEqual(sugar(old,{}),['Latest Fasting (FBS), 2 Dec 2026: 190 mg/dL, High','Latest Random (RBS), 3 Dec 2026: 150 mg/dL, A little raised']);
 a.deepEqual(said(pressureFacts(old,{},from,today)),['Latest blood pressure, 4 Dec 2026: 150/95 mmHg, Slightly high']);
 a.deepEqual([sugarNote(old,{},from,today),sugarNote(old,{},'2026-12-01',today),sugarNote(old.slice(0,1),{},from,today)],['Random (RBS) on 3 Dec 2026: 140 to 199 can be normal soon after eating.','Random (RBS): 140 to 199 can be normal soon after eating.',undefined]);
 a.deepEqual([pressureNote(old,{},from,today),pressureNote(old,{},'2026-12-01',today)],['Blood pressure on 4 Dec 2026: one reading. A few over a week tell you more.','Blood pressure: one reading. A few over a week tell you more.']);
});
test('the facts beside the graphs are the last weight, its BMI, both targets and the streaks with what they count, each dated when it is not current',()=>{
 const day=(date,weightG,steps)=>({date,weightG,steps}),today='2026-12-24',own={heightMm:1700,targetWeightG:62000,targetSteps:12000},side=(days,profile=own,on=today)=>sideFacts(days,profile,on).map(({value,short,note,link})=>(link?'> ':'')+value+(short?' ('+short+')':'')+(note?', '+note:''));
 const walked=[day('2026-12-01',70000,9999),day('2026-12-21',null,11999),day('2026-12-22',null,12000),day('2026-12-23',null,12000),day('2026-12-24',64250,300)];
 a.deepEqual(side(walked),['64.25 kg (64.25)','22.2','62 kg (62)','2 days (2)','3 days (3)']);
 a.deepEqual(side([day('2025-12-30',64000,null),day('2026-12-20',null,10000)],{heightMm:null,targetWeightG:null,targetSteps:null}),['64 kg (64), 30 Dec 2025','> Set height (Set)','> Set target (Set)','> Set step target (Set)','1 day (1), to 20 Dec']);
 a.deepEqual([side([]),side([day('2026-12-23',61000,9999)])],[['None yet (–)','None yet (–)','62 kg (62)','None yet (–)','None yet (–)'],['61 kg (61), 23 Dec','21.1','62 kg (62)','0 days (0)','0 days (0)']]);
 // Today can count for Momentum while the Target streak still stands at an older day.
 a.deepEqual(side([day('2026-12-20',null,12000),day('2026-12-24',null,10000)]).slice(3),['1 day (1), to 20 Dec','1 day (1)']);
 // Early in January a day in December needs no year.
 a.deepEqual(side([day('2026-12-28',61000,12000)],own,'2027-01-05'),['61 kg (61), 28 Dec','21.1','62 kg (62)','1 day (1), to 28 Dec','1 day (1), to 28 Dec']);
 // The small text gives the person's own number, and never rounds it up to one that is not yet a day on target.
 const small=(days,targetSteps)=>sideFacts(days,{...own,targetSteps},today).map(({detail,brief,rating})=>rating?rating.level+' | '+rating.label:detail&&detail+' | '+brief).filter(Boolean),momentum='in a row of 10,000+ steps | 10k+';
 a.deepEqual([small(walked,10480),small(walked,800),small([],12000)],[['good | Healthy','in a row of 10,480+ steps | 10.48k+',momentum],['good | Healthy','in a row of 800+ steps | 800+',momentum],['days in a row of 12,000+ steps | 12k+','days '+momentum]]);
 // The lines under the graphs give the same BMI and Target streak.
 a.equal(weightFacts(walked,own,'2026-12-18',today)[0].text,'BMI 22.2, Healthy');
 for(const days of [walked,[day('2026-12-20',null,12000)]]){const {value,note}=sideFacts(days,own,today)[3];a.equal(stepFacts(days,own.targetSteps,today)[0].text,'Target streak'+(note?' up to '+note.slice(3)+' 2026':'')+': '+value+' in a row of 12,000+ steps');}
});
test('the doctor sheet lists every reading in the chosen dates, both ends included, and nothing outside them',()=>{
 const start=Date.parse('2026-01-01'),days=Array.from({length:400},(_,i)=>({date:new Date(start+i*86400000).toISOString().slice(0,10),weightG:i%2?60000+i:null,steps:i%5?null:i,...(i%3?{}:{fbs:100+i}),...(i%4?{}:{systolic:120,diastolic:40+i%100})}));
 const topics=new Set(['pressure','sugar','weight','steps']),from=days[10].date,to=days[390].date,inside=days.slice(10,391),report=visitReport(days,from,to,topics);
 a.deepEqual(report.columns,['BP (mmHg)','FBS (mg/dL)','Weight (kg)','Steps a day']);
 const expected=inside.map(day=>[day.date,day.systolic?day.systolic+'/'+day.diastolic:'',day.fbs?String(day.fbs):'',day.weightG?String(Math.round(day.weightG/10)/100):'',day.steps===null?'':String(day.steps)]).filter(row=>row.slice(1).some(Boolean));
 a.deepEqual(report.rows.map(row=>[row.date,...row.cells]),expected);
 a.deepEqual(report.summary.map(row=>[row.name,row.readings,row.days]),[['Blood pressure, upper (mmHg)',95,95],['Blood pressure, lower (mmHg)',95,95],['Fasting sugar, FBS (mg/dL)',127,127],['Weight (kg)',190,190],['Steps a day',77,77]]);
 a.equal(report.summary[3].average,'Not averaged');
 a.deepEqual(visitReport(days,from,to,new Set(['steps'])).rows.map(row=>row.cells[0]),inside.filter(day=>day.steps!==null).map(day=>String(day.steps)));
});
test('the doctor sheet prints every logged reading with a day value its log does not hold, and sums up all of them',()=>{
 const all=new Set(['pressure','sugar','weight','steps']),report=(days,topics=all)=>visitReport(days,'2026-01-29','2026-01-31',topics),lines=(days,topics)=>report(days,topics).rows.map(row=>[row.date.slice(8),...row.cells]);
 const plain={date:'2026-01-29',weightG:70500,steps:null,fbs:101},morning={at:'07:10',tags:['fasting','medicine'],fbs:97,bp:[[128,84],[125,80]]},evening={at:'21:15',tags:[],bp:[[141,91]]};
 const day={date:'2026-01-30',weightG:null,steps:4000,fbs:97,systolic:141,diastolic:91,log:[morning,evening]},twice='128/84, 125/80 (average 127/82)';
 const {columns,summary,twice:noted}=report([plain,day]);
 a.deepEqual(columns,['Time','BP (mmHg)','FBS (mg/dL)','Weight (kg)','Steps a day','Tags']);
 a.deepEqual(lines([plain,day]),[['29','','','101','70.5','',''],['30','07:10',twice,'97','','4,000','Fasting, Medicine taken'],['30','21:15','141/91','','','','']]);
 a.deepEqual(summary.slice(0,3).map(row=>[row.readings,row.days,row.latest,row.average,row.lowest,row.highest]),[[3,1,'141 on 30 Jan 2026','131','125','141'],[3,1,'91 on 30 Jan 2026','85','80','91'],[2,2,'97 on 30 Jan 2026','99','97','101']]);
 a.equal(noted,true);
 // The day's own pressure was changed without its log: it is printed too, without a time.
 a.deepEqual(lines([{...day,systolic:133,diastolic:86}],new Set(['pressure','steps'])),[['30','','133/86','4,000',''],['30','07:10',twice,'','Fasting, Medicine taken'],['30','21:15','141/91','','']]);
 // Or removed from the day: the log still prints, and steps never need a reading beside them.
 const {systolic:_s,diastolic:_d,...cleared}=day;a.deepEqual(report([cleared],new Set(['pressure'])).summary[0].highest,'141');
 // Values without a time share a line, but two of one kind never do.
 const untimed=fbs=>({at:null,tags:[],fbs});a.deepEqual(lines([{...day,fbs:99,log:[untimed(95),evening]}],new Set(['sugar','weight'])),[['30','99'],['30','95']]);
 a.deepEqual(lines([{...day,fbs:95,systolic:133,diastolic:86,log:[untimed(95)]}]),[['30','133/86','95','4,000']]);
 a.deepEqual(lines([plain,day],new Set(['steps'])),[['30','4,000']]);
});
test('each reading is named by its own range, and the doctor sheet prints the ranges',()=>{
 const range=(low,high)=>({low,high}),own={rbsRange:range(125,140),ranges:{fbs:range(80,110),pp:range(100,130),bp:{systolic:range(100,130),diastolic:range(65,84)}}};
 // The same number is outside two of the ranges and inside the third.
 a.deepEqual(['fbs','pp','rbs'].map(metric=>rateSugar(120,metric,own).label),['Above range','Good','Below range']);
 a.equal(ownRangesLine(own,new Set(['sugar','pressure'])),'Own ranges, set by the person: FBS 80 to 110, PP 100 to 130, RBS 125 to 140 mg/dL; BP 100/65 to 130/84 mmHg.');
 a.deepEqual([ownRangesLine(own,new Set(['weight'])),ownRangesLine({},new Set(['sugar']))],['','']);
});
test('the doctor sheet keeps current medicines and those stopped since its first date, and counts pages with repeated headings',()=>{
 const medicine=(name,status,start,end)=>({id:name,revision:1,data:{name,dosage:'',schedule:'',start,end,status,notes:''}}),rows=[medicine('current','active',null,null),medicine('during','stopped','2026-01-01','2026-12-01'),medicine('before','stopped',null,'2026-11-30'),medicine('later','active','2026-12-25',null),medicine('undated','stopped',null,null)];
 a.deepEqual(visitMedicines(rows,'2026-12-01','2026-12-24').map(x=>x.name),['current','during']);
 // Rows of 10 under a repeated header of 10, on pages of 100: 9 rows, then 9 a page.
 const table=n=>[{top:0,bottom:10,keep:true,repeat:0},...Array.from({length:n},(_,i)=>({top:10+i*10,bottom:20+i*10,keep:false,repeat:10}))];
 a.deepEqual([1,9,10,18,19].map(n=>countPages(table(n),100)),[1,1,2,2,3]);
 // A heading moves to the next page with the line it belongs to.
 a.equal(countPages([{top:0,bottom:85,keep:false,repeat:0},{top:85,bottom:95,keep:true,repeat:0},{top:95,bottom:105,keep:false,repeat:0},{top:105,bottom:185,keep:false,repeat:0}],100),2);
});
test('the box on a day holds only its own values, and the target stays in the legend and the spoken description',()=>{
 const React=require('react'),ts=require('typescript'),{renderToStaticMarkup}=require('react-dom/server'),built='../.build/apps/web/src/modules/health/';
 const source=fs.readFileSync(path.join(__dirname,'../apps/web/src/modules/health/WellnessChart.tsx'),'utf8'),{outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}});
 // Static markup has no pointer or focus, so the box starts open here.
 const open={...React,useState:initial=>React.useState(initial===false?true:initial)},loaded={exports:{}};
 new Function('require','module','exports',outputText)(name=>name==='react'?open:require(built+name),loaded,loaded.exports);
 const {trendLine}=require(built+'wellness-series'),today='2026-12-20',days=[['2026-12-18',4000,81000],['2026-12-19',6000,82000],[today,8000,83000]].map(([date,steps,weightG])=>({date,steps,weightG}));
 const draw=(metric,name,more)=>{const series=buildSeries(days,metric,7,today),html=renderToStaticMarkup(React.createElement(loaded.exports.WellnessChart,{name,title:name,metric,series,empty:'',summary:summarise(days,metric,7,today),...more(series)})),text=part=>part.replace(/<[^>]*>/g,'|').replace(/\|+/g,'|');
  return {box:text(html.match(/<div class="wellness-tooltip"[^>]*>(.*?)<\/div>/)[1]),value:html.match(/aria-valuetext="([^"]*)"/)[1],spoken:html.match(/<p class="wellness-hidden"[^>]*>(.*?)<\/p>/)[1],legend:text(html.match(/<p class="wellness-legend">(.*?)<\/p>/)[1])};};
 const same=draw('steps','Steps',series=>({goal:9000,threshold:9000,trend:trendLine(days,'steps',series)})),apart=draw('steps','Steps',()=>({goal:9000,threshold:5000})),weight=draw('weightG','Weight',()=>({goal:77000}));
 a.match(same.box,/^\|[^|]*20 Dec[^|]*\|Steps\|8,000\|7-day average\|6,000\|$/);a.match(apart.box,/^\|[^|]*20 Dec[^|]*\|Steps\|8,000\|$/);a.match(weight.box,/^\|[^|]*20 Dec[^|]*\|Weight\|83 kg\|$/);
 for(const {value} of [same,apart,weight])a.doesNotMatch(value,/Target|Highlight/i);
 for(const [chart,wanted] of [[same,['Target and highlight','9,000']],[apart,['Target','9,000']],[apart,['Highlight','5,000']],[weight,['Target','77 kg']]]){a.ok(chart.spoken.includes(wanted.join(': ')+'.'));a.ok(chart.legend.includes(wanted.join(' ')));}
});
test('a week names every day, longer views name both ends, and every bar stays inside the graph',()=>{
 a.deepEqual(dateMarks(7),[0,1,2,3,4,5,6]);
 a.deepEqual(dateMarks(30),[0,7,15,22,29]);
 for(const count of [1,2,7,30,90]){
  // The widest bar is 68% of a slot and never more than 5% of the graph.
  const half=Math.min(100/count*.68,5)/2;
  a.ok(chartX(0,count)-half>0&&chartX(count-1,count)+half<100,String(count));
  a.ok(Math.abs(chartX(0,count)+chartX(count-1,count)-100)<1e-9,String(count));
 }
});
const on=(date,more)=>({date,weightG:null,steps:null,...more});
test('a value in the wrong box or unit is asked about, and says what it is compared with',()=>{
 const days=[on('2026-01-10',{weightG:61500,steps:7400}),on('2026-01-20',{weightG:61000,steps:9100})],odd=(day,values)=>oddValues(days,day,values,true);
 a.deepEqual(odd('2026-01-25',{weightG:745000,steps:61}),[
  {field:'weightG',text:'Weight 745 kg? The last saved weight was 61 kg on 20 Jan 2026. It may be a step count.'},
  {field:'steps',text:'Steps 61? It is close to the saved weight of 61 kg on 20 Jan 2026.'}]);
 a.match(odd('2026-01-25',{weightG:610000})[0].text,/decimal point/);a.match(odd('2026-01-25',{weightG:134500})[0].text,/pounds/);
 a.match(odd('2026-01-05',{weightG:90000})[0].text,/The nearest saved weight is 61\.5 kg on 10 Jan 2026/);
 a.equal(odd('2026-01-25',{steps:82000}).length,1);
 a.match(slipHint('weightG','8,200'),/step count/);a.match(slipHint('steps','61.5'),/weight/);a.match(slipHint('heightMm','5.8'),/feet/);a.match(slipHint('heightMm','1.72'),/172 cm/);a.match(slipHint('fbs','5.4'),/mmol/);a.equal(slipHint('weightG','abc'),'');
 const saved={heightMm:1720,targetWeightG:null,targetSteps:null},typed={heightMm:680,targetWeightG:130000,targetSteps:8};
 a.deepEqual(oddTargets(days,saved,typed).map(({field})=>field),['heightMm','targetWeightG','targetSteps']);
 a.deepEqual(oddTargets(days,saved,{heightMm:1725,targetWeightG:55000,targetSteps:8000}),[]);
});
test('ordinary changes, a growing child, a new profile and a saved value are never asked about',()=>{
 const days=[on('2026-01-10',{weightG:61500,steps:900,fbs:92,systolic:118,diastolic:76}),on('2026-01-12',{weightG:615000}),on('2026-01-20',{weightG:61000,steps:14000,fbs:128,systolic:134,diastolic:88})];
 a.deepEqual(oddValues(days,'2026-01-21',{weightG:63200,steps:240,fbs:171,systolic:158,diastolic:97},true),[]);
 a.deepEqual(oddValues(days,'2026-01-12',{weightG:615000,steps:5000},true),[],'saved and unchanged');
 a.deepEqual(oddValues(days,'2026-01-12',{weightG:61200},true),[],'the slip is corrected');
 a.deepEqual(oddValues([on('2024-01-10',{weightG:14000})],'2026-01-10',{weightG:20500},true),[]);
 a.deepEqual(oddValues([],'2026-01-21',{weightG:18000,steps:70,fbs:210,systolic:92,diastolic:58},true),[]);
 a.equal(oddValues([],'2026-01-21',{weightG:745000},true).length,1);
 // An extreme but true value is only asked about until it has a saved neighbour like it.
 a.equal(oddValues([],'2026-01-21',{fbs:430},false).length,1);a.deepEqual(oddValues([on('2026-01-20',{fbs:415})],'2026-01-21',{fbs:430},false),[]);
});
test('an import names a wrong column or unit once, and lists single odd values',()=>{
 const saved=[on('2026-01-01',{weightG:61000})],rows=(...values)=>values.map((value,i)=>({date:'2026-01-0'+(i+2),metric:'weightG',value})),check=list=>oddImport(saved,list,planImport(saved,list),[]);
 a.deepEqual(check(rows(61200,610000,60900,61100)),{columns:[],rows:[{date:'2026-01-03',metric:'weightG',value:610000}]});
 a.deepEqual(check(rows(134900,134500,135100)),{columns:[{metric:'weightG',odd:3,of:3,example:134900}],rows:[]});
});
test('pressing Save twice sends one save',async()=>{
 let sent=0;const session={canAccess:()=>true,csrfFor:()=>'token',verifyFeature:async()=>true,invalidate(){},subscribe:()=>()=>{}};
 const client=createWellnessClient(session,'fixture',async()=>{sent++;return Response.json({ok:true,data:{saved:true}});},()=>'key');
 const press=()=>client.write({command:'save-day',profileId:'p',day:on('2026-01-21',{weightG:180000}),expected:0});
 a.deepEqual(await Promise.all([press(),press()]),[{saved:true},null]);a.equal(sent,1);
});
// The evening close and the Wellness records it fills, joined by the browser's own client.
async function closing(t){
 const {createClosingSteps}=require('../.build/apps/web/src/modules/workspace/closing-steps'),f=await fixture(t),day='2026-01-31',ids=[];
 for(const [slot,name] of [[1,'Synthetic One'],[2,'Synthetic Two']]){await f.put(profile(slot,name));ids.push((await f.get('')).data.profiles[slot-1].id);}
 const save=(id,values,expected)=>f.put({command:'save-day',profileId:id,day:{date:day,weightG:null,steps:null,...values},expected}),days=async id=>(await f.get('/'+id+'/days')).data.days;
 const net={sent:0,before:null,lose:false,down:false},session={canAccess:()=>true,csrfFor:()=>'token',verifyFeature:async()=>true,invalidate(){},subscribe:()=>()=>{}};
 const client=createWellnessClient(session,'fixture',async(input,init)=>{
  if(net.down)throw Error('down');
  const put=init.method==='PUT';if(put){net.sent++;await net.before?.();net.before=null;}
  const reply=await f.records[init.method==='GET'?'read':put?'mutate':'reconcile'](new Request('https://fixture.invalid'+input,{method:init.method,headers:init.headers,...(init.body?{body:init.body}:{})}),f.context,'correlation');
  if(put&&net.lose){net.lose=false;throw Error('lost');}return reply;
 }),steps=createClosingSteps(client);
 return {day,ids,save,days,net,steps,state:steps.getSnapshot};
}
test('closing the day fills only missing steps, and overwrites nothing that arrived meanwhile',async t=>{
 const {day,ids:[one,two],save,days,net,steps,state}=await closing(t);
 await save(one,{weightG:70000,systolic:120,diastolic:80},0);await steps.read(day);
 a.deepEqual(state().missing,[{id:one,name:'Synthetic One'},{id:two,name:'Synthetic Two'}]);
 // Another device corrects the weight of one person and logs the steps of the other.
 net.before=async()=>{await save(one,{weightG:71000,systolic:121,diastolic:81},1);await save(two,{steps:4000},0);};
 a.equal(await steps.save({[one]:8200,[two]:5000}),false,'a number that was not used is shown before the day closes');
 a.deepEqual(state().kept.map(({steps,arrived})=>[steps,arrived]),[[8200,false],[4000,true]]);a.deepEqual([state().phase,state().missing],['ready',[]]);
 a.deepEqual(await days(one),[{date:day,weightG:71000,steps:8200,systolic:121,diastolic:81}]);a.deepEqual(await days(two),[{date:day,weightG:null,steps:4000}]);
 await steps.read(day);a.deepEqual([state().phase,state().missing],['ready',[]]);await steps.read('2026-02-01');a.equal(state().missing.length,2,'the next day is asked about anew');
 // Closing the dialog keeps a number that was typed but not saved, for that day only.
 steps.type({[one]:'82'});steps.leave();await steps.read('2026-02-01');a.deepEqual(steps.typed(),{[one]:'82'});await steps.read(day);a.deepEqual(steps.typed(),{});
});
test('a lost or failed save of steps stops the rest, keeps what was saved and is never sent twice',async t=>{
 const {day,ids:[one,two],days,net,steps,state}=await closing(t),typed={[one]:8200,[two]:5000};await steps.read(day);
 net.lose=true;a.equal(await steps.save(typed),false);a.deepEqual([state().phase,net.sent],['unsure',1]);
 await steps.save(typed);a.equal(net.sent,1,'nothing is sent while it is unconfirmed');
 await steps.check();a.deepEqual([state().phase,state().missing.map(x=>x.id),state().kept.map(x=>x.steps)],['ready',[two],[8200]]);
 net.down=true;a.equal(await steps.save(typed),false);a.match(state().notice,/^Steps for Synthetic Two: Not saved/);a.deepEqual(state().kept.map(x=>x.id),[one]);
 net.down=false;a.equal(await steps.save(typed),true);a.equal(net.sent,2);a.deepEqual([await days(one),await days(two)],[8200,5000].map(steps=>[{date:day,weightG:null,steps}]));
 await steps.read('2026-02-01');const saving=steps.save(typed);steps.leave();a.equal(await saving,false,'leaving sends nothing more');a.deepEqual((await days(two)).length,1);
 net.down=true;await steps.read(day);a.equal(state().phase,'failed');
});
test('the pages share one read of a profile, and never see it as it was before a save or after signing out',async t=>{
 const f=await fixture(t),day='2026-01-31',ids=[],reads=[],net={lose:false,hold:null},listeners=new Set();let signedIn=true,ended=false;
 for(const [slot,name] of [[1,'Synthetic One'],[2,'Synthetic Two']]){await f.put(profile(slot,name));ids.push((await f.get('')).data.profiles[slot-1].id);}
 const [one,two]=ids,session={canAccess:()=>signedIn,csrfFor:()=>signedIn?'token':null,verifyFeature:async()=>signedIn&&!ended,invalidate(){},subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
 const client=createWellnessClient(session,'fixture',async(input,init)=>{
  const read=init.method==='GET',reply=await f.records[read?'read':init.method==='PUT'?'mutate':'reconcile'](new Request('https://fixture.invalid'+input,{method:init.method,headers:init.headers,...(init.body?{body:init.body}:{})}),f.context,'correlation');
  if(read){reads.push(input);await net.hold;}else if(net.lose){net.lose=false;throw Error('lost');}
  return reply;
 }),count=()=>reads.splice(0).length,signal=()=>new AbortController().signal,save=(steps,expected)=>client.write({command:'save-day',profileId:one,day:{date:day,weightG:null,steps},expected});
 const stepsOf=async id=>(await client.days(id,signal())).days.map(x=>x.steps);
 // Three pages open one profile, and one of them is left again before the answer.
 const left=new AbortController(),open=[client.overview(signal()),client.days(one,left.signal),stepsOf(one),stepsOf(one)];left.abort();
 a.deepEqual((await Promise.allSettled(open)).map(x=>x.status),['fulfilled','rejected','fulfilled','fulfilled']);a.deepEqual(await stepsOf(one),[]);a.equal(count(),2,'the profiles and the days once each');
 await save(4000,0);a.deepEqual([await stepsOf(one),await stepsOf(two),await stepsOf(one)],[[4000],[],[4000]]);a.equal(count(),2,'each profile has its own answer');
 // A read that began before a save is not handed on after it.
 client.forget();let go;net.hold=new Promise(done=>{go=done;});const early=stepsOf(one);while(!reads.length)await new Promise(r=>setImmediate(r));
 await save(5000,1);net.hold=null;const late=stepsOf(one);go();a.deepEqual([await early,await late,await stepsOf(one)],[[4000],[5000],[5000]]);count();
 // An unconfirmed save may be stored at any moment, so every read is a new one until it is settled.
 net.lose=true;await save(6000,2);a.equal(client.getSnapshot().write.phase,'unconfirmed');await stepsOf(one);await stepsOf(one);a.equal(count(),2);
 await client.check();a.deepEqual(await stepsOf(one),[6000]);count();
 // The server ended the session, and this tab has not heard of it yet.
 ended=true;await a.rejects(stepsOf(one));ended=false;a.deepEqual(await stepsOf(one),[6000]);a.equal(count(),0);
 signedIn=false;for(const listener of listeners)listener();await a.rejects(stepsOf(one));signedIn=true;await stepsOf(one);a.equal(count(),1,'nothing was held after signing out');
});
test('a shared answer ages while the device sleeps, whichever clock stands still',async()=>{
 let clocks=[0,0],reads=0;const shared=createHeldReads(1000,()=>clocks),ask=()=>shared.read('x',async()=>++reads,new AbortController().signal);
 a.equal(await ask(),1);clocks=[999,999];a.equal(shared.holds('x'),true);a.equal(await ask(),1);
 clocks=[36000000,999];a.equal(shared.holds('x'),false);a.equal(await ask(),2);
 clocks=[0,1999];a.equal(await ask(),3);
});
test('a list that does not know who is asked for never falls back to another person',()=>{
 const A={id:'a',name:'Person A',slot:1},B={id:'b',name:'Person B',slot:2},nobody={slug:null,profileId:null},asks=(slug,profileId)=>({slug,profileId});
 const found=(profiles,asked,fresh,put=asked,saving=false)=>{const {wait,missing,profile}=findProfile(profiles,asked,{fresh,put,saving,person:null});if(wait||missing)a.equal(profile,null);return wait?'wait':missing?'missing':profile?.id??'none';};
 // B was added and chosen while this screen was hidden: by address, by choice, or both.
 for(const asked of [asks('person-b','b'),asks('person-b','a'),asks('person-a','b'),asks(null,'b')]){
  a.equal(found([A],asked,false),'wait');
  // The screen's version is unchanged when another device added B, so its list still counts as fresh.
  a.equal(found([A],asked,true,asks('person-a','a')),'wait');
 }
 a.deepEqual([found([A,B],asks('person-b','b'),true),found([A,B],asks('person-b','a'),true),found([A,B],asks('person-b','a'),true,nobody,true)],['b','b','a']);
 // Once read again, an unknown name still gives way to nobody, also while something is being saved.
 a.deepEqual([found([A,B],asks('gone','b'),true),found([A,B],asks('gone',null),true),found([],asks('gone',null),true),found([A,B],asks('gone','b'),true,asks('gone','b'),true)],['missing','missing','missing','missing']);
 // Only an address without a name leaves the choice open: the person last chosen, then the first.
 a.deepEqual([found([A,B],asks(null,'b'),true),found([A,B],asks(null,'gone'),true),found([A,B],nobody,true),found([],nobody,true),found([],nobody,false)],['b','a','a','none','none']);
 // An open screen stays through its own refresh. An older list in which the name and the choice differ may predate a rename.
 a.deepEqual([found([A,B],asks('person-b','b'),false),found([A,B],asks(null,'b'),false),found([A,B],asks('person-a','b'),false)],['b','b','wait']);
});
test('another person\u2019s computer starts with the profile of that name, and only when nobody was chosen',()=>{
 const A={id:'a',name:'Asha Example',slot:1},B={id:'b',name:'Zo\u00eb Sample',slot:2},starts=(person,profiles=[A,B])=>defaultProfile(profiles,person)?.id??'none';
 // Case, spaces and the way an accent is stored do not matter, and one matching first word is enough.
 a.deepEqual(['Zo\u00eb Sample','zoe\u0308  SAMPLE','Zo\u00ebsample','Zo\u00eb','Zo\u00eb Other','Asha'].map(name=>starts(name)),['b','b','b','b','b','a']);
 // Nobody, part of a word, or a name that fits both: the first profile, as on the owner's own sign-in.
 a.deepEqual([starts(null),starts('Ravi'),starts('Zo'),starts('Sample'),starts('Zo\u00eb',[]),starts('Asha',[B,A]),starts('Asha',[B,A,{id:'c',name:'Asha Other',slot:2}])],['a','a','a','a','none','a','b']);
 a.equal(starts('Asha Other',[A,{...B,name:'Asha Other'}]),'b','the whole name decides first');
 a.deepEqual([computerPerson({remembered:true,displayName:'Zo\u00eb'}),computerPerson({remembered:true}),computerPerson({displayName:'Zo\u00eb'})],['Zo\u00eb',null,null]);
 const found=(slug,profileId,fresh=true,profiles=[A,B],put={slug,profileId})=>{const {wait,missing,profile}=findProfile(profiles,{slug,profileId},{fresh,put,saving:false,person:'Zo\u00eb'});return wait?'wait':missing?'missing':profile?.id??'none';};
 a.deepEqual([found(null,null),found('asha-example',null),found(null,'a'),found('asha-example','b')],['b','a','a','a']);
 // A name that is not in the list still shows nobody, never the person of this computer.
 a.deepEqual([found('gone',null),found('gone',null,false),found(null,'a',false,[B])],['missing','wait','wait']);
});
test('logging a reading opens on steps for today, with the total the day already has',()=>{
 const React=require('react'),ts=require('typescript'),{renderToStaticMarkup}=require('react-dom/server'),built='../.build/apps/web/src/modules/health/';
 const source=fs.readFileSync(path.join(__dirname,'../apps/web/src/modules/health/WellnessLog.tsx'),'utf8'),{outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}});
 // Only what the first drawing of the form calls is stood in for.
 const stubs={react:React,'./wellness-log.css':{},'./WellnessForms':{blocked:()=>false,useCheckedSave:()=>()=>{},useOpeningFocus:()=>({current:null})},'./OddQuestion':{useOddQuestion:()=>({odd:[],withdraw(){},asks:()=>false})},'./WellnessVitals':{},'./WellnessEntryForm':{},'../../core/TimeField':{},'../../core/use-unsaved-text':{useUnsavedText(){}}},loaded={exports:{}};
 new Function('require','module','exports',outputText)(name=>stubs[name]??require(name.startsWith('./')?built+name.slice(2):name.replace('../../../../','../.build/apps/')),loaded,loaded.exports);
 const today='2026-12-20',html=renderToStaticMarkup(React.createElement(loaded.exports.LogReading,{today,write:{phase:'idle',notice:''},data:{profileId:'one',revisions:{},days:[{date:today,weightG:null,steps:8200}]}}));
 a.deepEqual([...html.matchAll(/aria-pressed="(true|false)">(Steps|Weight|Blood pressure|Blood sugar|Whole day)</g)].map(([,pressed,name])=>[name,pressed]),[['Steps','true'],['Weight','false'],['Blood pressure','false'],['Blood sugar','false'],['Whole day','false']]);
 a.match(html,/data-field="steps"/);a.match(html,/This day already has 8,200/);a.ok(html.includes('value="'+today+'"'));
});
test('a month or own dates cover exactly their days, and never days to come',()=>{
 const {periodBounds,periodEnd,settledPeriod,monthChoices}=require('../.build/apps/web/src/modules/health/wellness-period'),today='2027-01-02';
 for(const [month,last] of [['2026-12','31'],['2026-11','30'],['2027-02','28'],['2028-02','29']])a.deepEqual(periodBounds(month),{from:month+'-01',to:month+'-'+last});
 a.equal(periodEnd('2026-12',today),'2026-12-31');a.equal(periodEnd('2027-01',today),today);a.equal(periodEnd(30,today),today);
 a.deepEqual(monthChoices('2026-11-20',today,null),['2027-01','2026-12','2026-11']);a.deepEqual(monthChoices('2026-12-31',today,'2026-03'),['2027-01','2026-12','2026-03']);
 a.deepEqual(['2027-02','2027-01-03-to-2027-01-09','2026-12-30-to-2027-01-09','2026-12'].map(range=>settledPeriod(range,today,30)),[30,30,'2026-12-30-to-2027-01-02','2026-12']);
});
test('averages of a period are over its recorded days only, also when the graph shows weeks',()=>{
 const {periodAverages}=require('../.build/apps/web/src/modules/health/wellness-series'),today='2027-01-02',day=(date,steps,more={})=>({date,weightG:null,steps,...more});
 const days=[day('2026-06-01',1000),day('2026-11-30',90000),day('2026-12-01',4000,{weightG:70000}),day('2026-12-02',6000),day('2026-12-30',null,{fbs:95,systolic:121,diastolic:80}),day('2026-12-31',11000,{weightG:71000,systolic:124,diastolic:83}),day('2027-01-01',50000)];
 a.deepEqual(periodAverages(days,'2026-12',today),[{name:'Steps a day',value:'7,000',recorded:3},{name:'Fasting (FBS)',value:'95 mg/dL',recorded:1},{name:'Blood pressure',value:'123/82 mmHg',recorded:2}]);
 a.deepEqual(periodAverages(days,'2026-10',today),[]);
 // Weight is never averaged, so only weights give no averages.
 a.deepEqual(periodAverages([day('2026-12-01',null,{weightG:70000}),day('2026-12-02',null,{weightG:71000})],'2026-12',today),[]);
 // Two days of one week and one of another: the average of weekly averages would be 8,000.
 const range='2026-06-01-to-2026-12-31',own=[day('2026-12-01',4000),day('2026-12-02',6000),day('2026-12-31',11000)];
 a.equal(buildSeries(own,'steps',range,today).unit,'week');a.equal(periodAverages(own,range,today)[0].value,'7,000');
 const december=buildSeries(days,'steps','2026-12',today);a.deepEqual([december.total,december.recorded,december.points[0].from,december.points.at(-1).to],[31,3,'2026-12-01','2026-12-31']);
});
test('the line under a graph tells a past period as it was then',()=>{
 const {stepFacts,weightFacts,pressureFacts}=require('../.build/apps/web/src/modules/health/wellness-facts'),today='2027-01-02',day=(date,steps,weightG=null)=>({date,weightG,steps});
 const days=[day('2026-12-28',9000,70000),day('2026-12-29',9000),day('2026-12-30',9000),day('2026-12-31',100),day('2027-01-01',9000,75000)];
 // The last day of the period was missed, and the day after it does not count towards it.
 a.match(stepFacts(days,8000,today,'2026-12-31')[0].text,/^Target streak up to 31 Dec 2026: 0 days /);a.match(stepFacts(days,8000,today,'2026-12-30')[0].text,/^Target streak up to 30 Dec 2026: 3 days /);
 a.match(stepFacts(days,8000,today)[0].text,/^Target streak: 1 day /);
 a.equal(weightFacts(days,{heightMm:null,targetWeightG:69000},'2026-12-01','2026-12-31').at(-1).text,'1 kg above target');
 const pressure=[{date:'2026-12-10',weightG:null,steps:null,systolic:120,diastolic:80},{date:'2027-01-01',weightG:null,steps:null,systolic:150,diastolic:95}];
 a.equal(pressureFacts(pressure,{ranges:{bp:{systolic:{low:100,high:130},diastolic:{low:60,high:85}}}},'2026-12-01','2026-12-31')[0].text,'Latest reading in your range');
});
