const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createWellnessRecords}=require('../.build/apps/api/src/core/wellness-records');
const {MAX_SEALED_WORKOUT}=require('../.build/apps/api/src/core/workout-records');
const {exerciseHistory,nextVersions,plannedOn,summariseWeek}=require('../.build/apps/api/src/modules/health/workouts');
const ROOT='https://fixture.invalid/api/v1/health/wellness',WORKOUTS='optional/0018_wellness_workouts.sql';
const sql=name=>fs.readFileSync(path.join(__dirname,'..','migrations',name),'utf8');
// Synthetic owner, session, key, names and numbers only. The date is set by each test.
async function fixture(t,{table=true}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const name of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','optional/0012_wellness_records.sql',...(table?[WORKOUTS]:[])])db.exec(sql(name));
 const now=Date.now()-2000,expires=now+60000;
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,1,1,1)').run('owner','issuer','subject');
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,1,?,?,?,0)').run('hash','session','owner','issuer','subject',expires-28800000,expires,'sealed');
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,1,1,1,1,1)').run('owner','recipient');
 const f={db,trips:0,beforeWrite:null,today:'2026-03-04'};
 const port={prepare:text=>({bind:(...args)=>({text,args})}),async batch(statements){
  f.trips++;if(f.beforeWrite&&statements.some(s=>/^INSERT/.test(s.text))){f.beforeWrite();f.beforeWrite=null;}
  db.exec('BEGIN IMMEDIATE');try{const out=statements.map(s=>({success:true,results:db.prepare(s.text).all(...s.args)}));db.exec('COMMIT');return out;}catch(error){db.exec('ROLLBACK');throw error;}}};
 const context={principal:{kind:'owner',ownerId:'owner',sessionId:'session',issuer:'issuer',subject:'subject',csrf:'c'.repeat(32),revoked:false,expiresAtMs:expires},recipientScope:'recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs:expires};
 const records=createWellnessRecords(port,await createPrivateRecordBox('ab'.repeat(32)),()=>Date.parse(f.today+'T06:00:00Z'));
 let serial=0;
 const call=async(handler,method,suffix,body,key='key-'+ ++serial)=>{const response=await records[handler](new Request(ROOT+suffix,{method,headers:{'Idempotency-Key':key,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),context,'correlation');return {status:response.status,...await response.json()};};
 f.get=suffix=>call('read','GET',suffix);f.put=(body,key)=>call('mutate','PUT','',body,key);
 for(const slot of [1,2])await f.put({command:'save-profile',profileId:null,slot,name:'Synthetic '+slot,expected:0});
 [f.one,f.two]=(await f.get('')).data.profiles.map(x=>x.id);
 f.check=key=>call('reconcile','POST','/reconcile',undefined,key);
 f.save=async(command,more,expected=0,profileId=f.one)=>(await f.put({command:command.replace('-','-workout-'),profileId,...more,expected})).status;
 f.base=async(profile=f.one)=>(await f.get('/'+profile+'/workouts')).data;
 f.months=async(range,profile=f.one)=>f.get('/'+profile+'/workouts/'+range);
 f.stored=(tables=['wellness_workout','wellness_receipt'])=>JSON.stringify(tables.map(table=>db.prepare('SELECT * FROM '+table).all()));
 return f;
}
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const move=(exerciseId=uuid(101),more)=>({exerciseId,name:'Sample move',unit:'reps',side:'',load:'body',...more}),target=(sets=2,loadG=null)=>({sets,low:5,high:9,loadG});
const template=(id,name,sets=2)=>({id,name,lines:[{...move(),target:target(sets)}]});
const plan=(sets=2)=>({templates:[template('t1','Sample A',sets),template('t2','Sample B')],week:['t1',null,'t1',null,'t2',null,'rest']});
const exercise=name=>({name,muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:target(),level:'easy',how:'Slowly.\nStop when unsteady.',safety:'',progression:''});
const set=(state,value=null,loadG=null)=>({planned:true,state,value,loadG});
const session=(date,sets,more,item)=>({date,name:'Sample A',templateId:'t1',status:'finished',startedAtMs:null,minutes:20,effort:'',note:'',items:[{...move(),target:target(),added:false,swappedFrom:null,ended:'',effort:'',note:'',discomfort:[],sets,...item}],...more});
test('a plan or exercise edit never changes a saved session or an earlier planned day',async t=>{
 const f=await fixture(t),planned=async date=>{const day=plannedOn((await f.base()).plan.data,date);return day&&[day.kind,day.sets];};
 a.equal(await f.save('save-plan',{plan:plan()}),200);
 a.equal(await f.save('save-exercise',{id:uuid(101),data:exercise('Own name')}),200);
 const saved=session('2026-03-04',[set('done',9),set('open')]);
 a.equal(await f.save('save-session',{id:uuid(1),data:saved}),200);
 const row=()=>JSON.stringify(f.db.prepare("SELECT * FROM wellness_workout WHERE kind='workout-session'").all()),before=row();
 f.today='2026-03-09';
 a.equal(await f.save('save-plan',{plan:{...plan(5),week:['t1','t2','rest',null,'t2',null,'rest']}},1),200);
 a.equal(await f.save('save-exercise',{id:uuid(101),data:{...exercise('Renamed'),unit:'seconds'}},1),200);
 a.equal(row(),before);
 a.deepEqual((await f.months('2026-03_2026-03')).data.sessions,[{id:uuid(1),revision:1,data:saved}]);
 a.deepEqual(await Promise.all(['2026-03-03','2026-03-04','2026-03-08','2026-03-09','2026-03-10','2026-03-11'].map(planned)),[null,['workout',2],['rest',undefined],['workout',5],['workout',2],['rest',undefined]]);
 // The same plan again, or a change to an exercise line that leaves the week the same, adds no version.
 f.today='2026-03-12';const {data,revision}=(await f.base()).plan;a.equal(data.versions.length,2);
 a.equal(await f.save('save-plan',{plan:{templates:data.templates,week:data.week}},revision),200);a.deepEqual((await f.base()).plan.data,data);
});
test('plan versions: one a day, a change taken back leaves none, and the newest sixty stay',()=>{
 let content=null;const save=(sets,today)=>{content={...plan(sets),versions:nextVersions(content,plan(sets),today)};return content.versions.map(x=>x.from);};
 save(1,'2026-03-01');a.deepEqual(save(2,'2026-03-05'),['2026-03-01','2026-03-05']);
 a.deepEqual(save(3,'2026-03-05'),['2026-03-01','2026-03-05']);a.equal(content.versions[1].week[0].sets,3);
 a.deepEqual(save(1,'2026-03-05'),['2026-03-01']);
 for(let i=0;i<70;i++)save(2+i%2,new Date(Date.UTC(2026,3,1+i)).toISOString().slice(0,10));
 a.deepEqual([content.versions.length,content.versions.at(-1).from],[60,'2026-06-09']);
});
test('an unconfirmed set can never be stored as done, and nothing else half filled is accepted',async t=>{
 const f=await fixture(t),before=f.stored(),put=(sets,more,item)=>f.save('save-session',{id:uuid(1),data:session('2026-03-04',sets,more,item)});
 for(const bad of [set('done'),set('done',0),set('done',null,7500),set('open',9),set('skipped',9),set('open',null,7500),set('planned'),{planned:true,state:'done',value:9}])a.equal(await put([set('done',9),bad]),400,JSON.stringify(bad));
 a.equal(await put([set('done',9)],{date:'2026-03-05'}),400,'tomorrow');
 const now=Date.parse('2026-03-04T06:00:00Z');for(const startedAtMs of [now+11*60000,8.64e15,8.64e15+1])a.equal(await put([set('done',9)],{startedAtMs}),400,'a start still to come');
 a.equal(await put([set('done',9)],{},{discomfort:[{kind:'joint',place:'',severity:'mild',lasted:'',resolved:'yes',action:'stopped'}]}),400);
 a.equal(await f.save('save-stairs',{date:'2026-03-05',climbs:2}),400);
 // Ids stay readable in the database, so one that says something is refused. A plan sends no versions.
 for(const id of ['2026-03-04','my-own-exercise','x01'])for(const [command,data] of [['save-session',session('2026-03-04',[])],['save-exercise',exercise('Sample')]])a.equal(await f.save(command,{id,data}),400,id);
 a.equal(await put([set('done',9)],{},{exerciseId:'x01'}),400);a.equal(await f.save('save-plan',{plan:{...plan(),templates:plan().templates.map(x=>({...x,lines:[{...x.lines[0],exerciseId:'x01'}]}))}}),400);
 a.equal(await f.save('save-plan',{plan:{...plan(),versions:[]}}),400);a.equal(await f.save('save-plan',{plan:{...plan(),week:[...plan().week.slice(1),'gone']}}),400);
 a.equal(f.stored(),before);
 a.equal(await put([set('done',9,7500),set('open'),set('skipped')],{startedAtMs:now+9*60000}),200);
});
test('a stale, unknown, withdrawn or overtaken save stores nothing, and each has its own answer',async t=>{
 const f=await fixture(t),data=session('2026-03-04',[set('done',9)]),id=uuid(1);
 a.equal(await f.save('save-session',{id,data}),200);
 a.equal(await f.save('save-session',{id,data:{...data,note:'Second'}},1),200);
 a.equal(await f.save('save-plan',{plan:plan()}),200);a.equal(await f.save('save-stairs',{date:'2026-03-04',climbs:3}),200);
 const before=f.stored(),same=()=>a.equal(f.stored(),before);
 for(const expected of [0,1,3])a.equal(await f.save('save-session',{id,data},expected),412);
 a.equal(await f.save('save-plan',{plan:plan(4)}),412);a.equal(await f.save('save-stairs',{date:'2026-03-03',climbs:1}),412);a.equal(await f.save('delete-session',{id},1),412);
 a.equal(await f.save('save-session',{id:uuid(2),data},1),404);a.equal(await f.save('delete-session',{id:uuid(2)},1),404);a.equal(await f.save('save-stairs',{date:'2026-03-03',climbs:0},1),404);
 a.equal(await f.save('save-session',{id:uuid(2),data},0,'nobody'),404);same();
 // Both conditions change after the first check, just before the write.
 f.beforeWrite=()=>f.db.exec("UPDATE wellness_workout SET revision=9 WHERE kind='workout-session'");
 a.equal(await f.save('save-session',{id,data},2),503);f.db.exec("UPDATE wellness_workout SET revision=2 WHERE kind='workout-session'");same();
 f.beforeWrite=()=>f.db.exec('UPDATE auth_session SET revoked=1');
 a.equal(await f.save('save-session',{id,data},2),503);same();
 a.equal((await f.get('/'+f.one+'/workouts')).status,503,'a signed-out session reads nothing');
});
test('a request delivered twice is answered as saved when its first delivery was',async t=>{
 const f=await fixture(t),id=uuid(1),data=session('2026-03-04',[set('done',9)]),twice=async(body,key)=>{
  f.trips=0;const first=await f.put(body,key);a.deepEqual([first.status,f.trips],[200,2],key);
  const before=f.stored(),again=await f.put(body,key);a.deepEqual([again.status,again.data],[200,{saved:true}],key);a.equal(f.stored(),before);
  // The same change under a key of its own is still refused.
  return (await f.put(body)).status;
 };
 a.equal(await twice({command:'save-workout-session',profileId:f.one,id,data,expected:0},'create'),412);
 a.equal(await twice({command:'delete-workout-session',profileId:f.one,id,expected:1},'delete'),404);
 const day={command:'save-day',profileId:f.one,day:{date:'2026-03-04',weightG:null,steps:4000},expected:0};a.equal(await twice(day,'day'),412);
 // An import that is refused the second time says saved without counts, because they are not known.
 const rows={command:'import-days',profileId:f.one,rows:[{date:'2026-03-03',metric:'steps',value:5}]};a.deepEqual((await f.put(rows,'import')).data.imported,{added:1,duplicates:0,conflicts:0});
 f.db.exec('PRAGMA foreign_keys=OFF');f.db.prepare('DELETE FROM wellness_profile WHERE id=?').run(f.one);
 a.deepEqual((await f.put(rows,'import')).data,{saved:true});a.equal((await f.put(rows)).status,404);
 // A key closed by a check never counts as saved, and a signed-out session learns nothing.
 f.db.exec("UPDATE wellness_receipt SET state='void' WHERE write_key='day'");a.equal((await f.put(day,'day')).status,404);
 f.db.exec('UPDATE auth_session SET revoked=1');a.equal((await f.put(rows,'import')).status,503);
});
test('an import adds every exercise or none, and only names that are not there yet',async t=>{
 const f=await fixture(t),send=(rows,more)=>f.put({command:'import-workout-exercises',profileId:f.one,rows,...more}),names=async profile=>(await f.base(profile)).exercises.map(x=>x.data.name).sort(),many=(n,from=0)=>Array.from({length:n},(_,i)=>exercise('Sample '+(from+i)));
 a.equal(await f.save('save-exercise',{id:uuid(101),data:exercise('Sample One')}),200);let before=f.stored();const same=()=>{a.equal(f.stored(),before);};
 for(const bad of [exercise(''),{...exercise('Sample two'),id:uuid(1)},{...exercise('Sample two'),target:target(21)},{...exercise('Sample two'),how:'x'.repeat(1201)},null])a.equal((await send([exercise('Sample two'),bad])).status,400);
 for(const rows of [[],many(201),{}])a.equal((await send(rows)).status,400);
 a.equal((await send(many(1),{expected:0})).status,400);a.equal((await send(many(1),{profileId:'nobody'})).status,404);same();
 f.trips=0;const {status,data}=await send([exercise('sample  ONE'),exercise('Sample two'),exercise('Sample three'),exercise('Sample Two')]);
 a.deepEqual([status,data.imported,f.trips],[200,{added:2,duplicates:2,conflicts:0},2]);a.deepEqual(await names(),['Sample One','Sample three','Sample two']);a.deepEqual(await names(f.two),[],'the other profile keeps its own list');
 const {exercises}=await f.base();a.equal(new Set(exercises.map(x=>x.id)).size,3);a.ok(exercises.every(x=>x.revision===1&&/^[0-9a-f-]{36}$/.test(x.id)));a.ok(!f.stored().includes('Sample'),'names are sealed');
 // One too many, and a list that changes just before the write: nothing is added.
 before=f.stored();a.equal((await send(many(198))).status,409);same();
 f.beforeWrite=()=>f.db.prepare('DELETE FROM wellness_workout WHERE id=?').run(uuid(101));a.equal((await send(many(3))).status,503);a.deepEqual(await names(),['Sample three','Sample two']);
 a.equal((await send(many(198))).status,200);a.equal((await names()).length,200);
});
test('an import that is repeated, or arrives late, adds nothing twice',async t=>{
 const f=await fixture(t),body={command:'import-workout-exercises',profileId:f.one,rows:[exercise('Sample one'),exercise('Sample two')]},count=async()=>(await f.base()).exercises.length;
 a.equal((await f.put(body,'first')).status,200);const before=f.stored();
 a.equal((await f.put(body,'first')).status,503,'the browser then checks its key');a.equal((await f.check('first')).data.saved,true);a.equal(f.stored(),before);
 a.deepEqual((await f.put(body,'second')).data.imported,{added:0,duplicates:2,conflicts:0});a.equal(await count(),2);
 // Checked and closed first, so the original can no longer be saved when it arrives at last.
 const late={...body,rows:[exercise('Sample three')]};a.equal((await f.check('late')).data.saved,false);a.equal((await f.put(late,'late')).status,503);a.equal(await count(),2);
 // The same import from two devices at once: the one that is overtaken adds nothing.
 let other;f.beforeWrite=()=>{f.db.prepare("INSERT INTO wellness_workout SELECT owner,profile,kind,?,month,1,sealed FROM wellness_workout LIMIT 1").run(uuid(7));other=f.db.prepare('SELECT COUNT(*) n FROM wellness_workout').get().n;};
 a.equal((await f.put(late,'overtaken')).status,503);a.equal(f.db.prepare('SELECT COUNT(*) n FROM wellness_workout').get().n,other);
});
test('a record of one profile is not listed for the other, and a copied one does not open there',async t=>{
 const f=await fixture(t),data=session('2026-03-04',[set('done',9)]);
 await f.save('save-session',{id:uuid(1),data});await f.save('save-plan',{plan:plan()});
 a.deepEqual([(await f.base(f.two)).plan,(await f.months('2026-03_2026-03',f.two)).data.sessions],[null,[]]);
 a.equal(await f.save('delete-session',{id:uuid(1)},1,f.two),404);
 for(const {sealed} of f.db.prepare('SELECT sealed FROM wellness_workout').all())a.match(sealed,/^pcc1\.k1\.[A-Za-z0-9_-]+$/);
 f.db.prepare('INSERT INTO wellness_workout SELECT owner,?,kind,id,month,revision,sealed FROM wellness_workout WHERE profile=?').run(f.two,f.one);
 a.deepEqual([(await f.get('/'+f.two+'/workouts')).status,(await f.months('2026-03_2026-03',f.two)).status],[503,503]);
 // A session filed under another month would be missed there, so it is not shown here either.
 f.db.exec("UPDATE wellness_workout SET month='2026-02' WHERE kind='workout-session'");a.equal((await f.months('2026-02_2026-02')).status,503);
});
test('without the new table the rest of Wellness works, and adding it changes nothing else',async t=>{
 const f=await fixture(t,{table:false}),old=['wellness_profile','wellness_record','wellness_receipt'];
 const day={date:'2026-03-04',weightG:null,steps:4000},ailment={name:'Sample',onset:null,status:'active',notes:''};
 a.equal((await f.put({command:'save-day',profileId:f.one,day,expected:0})).status,200);
 a.equal((await f.put({command:'save-medical',profileId:f.one,kind:'health-condition',id:null,data:ailment,expected:0})).status,200);
 const works=async()=>{a.deepEqual((await f.get('/'+f.one+'/days')).data.days,[day]);a.equal((await f.get('/'+f.one+'/medical')).data.ailments[0].data.name,'Sample');};
 a.deepEqual(await f.base(),{state:'unavailable'});a.equal((await f.months('2026-03_2026-03')).status,503);await works();
 const before=f.stored(old),schema=()=>JSON.stringify(f.db.prepare("SELECT * FROM sqlite_schema WHERE tbl_name<>'wellness_workout'").all().map(({rootpage,...x})=>x)),objects=schema();
 a.equal(await f.save('save-plan',{plan:plan()}),503);a.equal(f.stored(old),before);
 f.db.exec(sql(WORKOUTS));a.equal(schema(),objects);a.equal(f.stored(old),before);await works();
 a.deepEqual(await f.base(),{state:'ready',profileId:f.one,plan:null,exercises:[]});
 // Any other failure is an error, never "not set up".
 f.db.exec('ALTER TABLE wellness_workout RENAME COLUMN sealed TO other');a.equal((await f.get('/'+f.one+'/workouts')).status,503);
});
test('months are read in order within their range, stairs keep a total a day, and each takes few trips',async t=>{
 const f=await fixture(t),dates=['2026-03-02','2026-01-31','2026-02-10','2026-03-01'];
 for(const [i,date] of dates.entries())a.equal(await f.save('save-session',{id:uuid(9-i),data:session(date,[set('done',9)])}),200);
 a.equal(await f.save('save-stairs',{date:'2026-03-03',climbs:2}),200);a.equal(await f.save('save-stairs',{date:'2026-03-01',climbs:4},1),200);
 a.equal(await f.save('save-stairs',{date:'2026-03-03',climbs:5},2),200);a.equal(await f.save('save-stairs',{date:'2026-03-01',climbs:0},3),200);
 f.trips=0;const {data}=await f.months('2026-02_2026-03');a.equal(f.trips,1);
 a.deepEqual(data.sessions.map(x=>x.data.date),['2026-02-10','2026-03-01','2026-03-02']);a.deepEqual(data.stairs,[{month:'2026-03',revision:4,days:[{date:'2026-03-03',climbs:5}]}]);
 // A date corrected into another month moves the workout there.
 f.trips=0;a.equal(await f.save('save-session',{id:uuid(8),data:session('2026-02-28',[set('done',9)])},1),200);a.equal(f.trips,2);
 a.deepEqual((await f.months('2026-01_2026-01')).data.sessions,[]);
 for(const range of ['2026-03_2026-02','2025-03_2026-03','2026-13_2026-13'])a.equal((await f.months(range)).status,400,range);
 a.equal((await f.months('2025-04_2026-03')).status,200);a.equal((await f.get('/'+f.one+'/workouts/2026-03')).status,404);
});
test('a full store is refused by name, and years of plan changes still fit',async t=>{
 const f=await fixture(t);a.ok(sql(WORKOUTS).includes('length(sealed) BETWEEN 40 AND '+MAX_SEALED_WORKOUT+')'),'the table allows the same');
 const fill=(kind,count,month)=>f.db.prepare("WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO wellness_workout SELECT 'owner',?,?,'x'||i,?,1,? FROM n").run(count,f.one,kind,month,'x'.repeat(40));
 fill('workout-exercise',199,null);a.equal(await f.save('save-exercise',{id:uuid(101),data:exercise('Sample')}),200);
 a.equal(await f.save('save-exercise',{id:uuid(102),data:exercise('Sample')}),409);a.equal(await f.save('save-exercise',{id:uuid(101),data:exercise('Edited')},1),200,'a full list can still be edited');
 fill('workout-session',100,'2026-02');a.equal(await f.save('save-session',{id:uuid(1),data:session('2026-02-01',[])}),409);a.equal(await f.save('save-session',{id:uuid(1),data:session('2026-03-01',[])}),200);
 const note='x'.repeat(1200),items=Array.from({length:30},()=>({...session('2026-03-01',Array(10).fill(set('done',9))).items[0],note}));
 a.equal(await f.save('save-session',{id:uuid(2),data:{...session('2026-03-01',[]),items}}),409,'too large for one record');
 f.db.exec("DELETE FROM wellness_workout WHERE id GLOB 'x*'");
 // Seven workouts with long names, changed on seventy days.
 const big=n=>{const templates=Array.from({length:7},(_,i)=>({id:uuid(i),name:'Sample workout with a long name '+i,lines:Array.from({length:8},()=>({...move(uuid(50)),target:target(1+n%3)}))}));return {templates,week:templates.map(x=>x.id)};};
 for(let i=0;i<70;i++){f.today=new Date(Date.UTC(2026,2,4+i)).toISOString().slice(0,10);a.equal(await f.save('save-plan',{plan:big(i)},i),200,String(i));}
 const {data}=(await f.base()).plan;a.equal(data.versions.length,60);a.deepEqual(plannedOn(data,'2026-05-11'),{kind:'workout',templateId:uuid(0),name:'Sample workout with a long name 0',sets:24});
});
test('a plan that differs every week keeps saving, and only its oldest versions go',async t=>{
 const f=await fixture(t),weekly=(n,lines=8)=>{const templates=Array.from({length:7},(_,i)=>({id:uuid(i),name:'Week '+n+' long sample workout '+i,lines:Array.from({length:lines},()=>({...move(uuid(50)),target:target(3)}))}));return {templates,week:templates.map(x=>x.id)};};
 const dates=Array.from({length:70},(_,i)=>new Date(Date.UTC(2026,2,4+7*i)).toISOString().slice(0,10));
 for(const [i,date] of dates.entries()){f.today=date;a.equal(await f.save('save-plan',{plan:weekly(i)},i),200,date);}
 const {data}=(await f.base()).plan,kept=data.versions.length;a.ok(kept>30&&kept<60,String(kept));
 a.deepEqual(data.versions.map(x=>x.from),dates.slice(-kept));a.equal(plannedOn(data,dates.at(-kept)).name,'Week '+(70-kept)+' long sample workout 2');
 const before=f.stored(),huge=weekly(70,20),lines=huge.templates[0].lines.map(line=>({...line,name:'x'.repeat(40)}));
 a.equal(await f.save('save-plan',{plan:{...huge,templates:huge.templates.flatMap((x,i)=>[{...x,lines},{...x,lines,id:uuid(20+i)}])}},70),409,'the plan alone is too large');a.equal(f.stored(),before);
});
test('a week counts confirmed work only, against what was planned at the time',()=>{
 const content={...plan(),versions:nextVersions(null,plan(),'2026-03-04')},saved=(n,...rest)=>({id:uuid(n),revision:1,data:session(...rest)});
 const sessions=[saved(1,'2026-03-02',[set('done',12),set('done',12)]),saved(2,'2026-03-04',[set('done',9),set('open')],{status:'open',minutes:null}),saved(3,'2026-03-06',[set('open'),set('skipped')]),saved(4,'2026-02-25',[set('done',10),set('done',10)],{minutes:15})];
 const week=summariseWeek({plan:content,sessions,stairs:[{date:'2026-03-05',climbs:3},{date:'2026-03-09',climbs:9}],day:'2026-03-05',today:'2026-03-05'});
 const {more,...counts}=week;
 // Monday was before the first plan, so it is not known to have been planned. Friday has nothing confirmed.
 a.deepEqual(counts,{from:'2026-03-02',to:'2026-03-08',planned:2,plannedSoFar:1,kept:1,workouts:2,full:1,sets:3,exercises:1,climbs:3,minutes:20});
 a.deepEqual(more,[],'the latest total, 9, is not more than 20');
 a.deepEqual(exerciseHistory(sessions,uuid(101)).map(x=>[x.date,x.total]),[['2026-02-25',20],['2026-03-02',24],['2026-03-04',9]]);
 const better=summariseWeek({plan:null,sessions:sessions.filter(x=>x.id!==uuid(2)),stairs:[],day:'2026-03-02',today:'2026-03-05'});
 a.deepEqual([better.planned,better.kept,better.more.map(x=>[x.before.total,x.now.total])],[null,0,[[20,24]]]);
});
