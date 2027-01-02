const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createWellnessRecords}=require('../.build/apps/api/src/core/wellness-records');
const {MAX_SEALED_WORKOUT}=require('../.build/apps/api/src/core/workout-records');
const {decodeExercise,decodePlanInput,decodeSession,exerciseHistory,nextVersions,planImportFrom,plannedOn,readPlanFile,resolveTemplate,stageOn,summariseWeek}=require('../.build/apps/api/src/modules/health/workouts');
const {isExtra}=require('../.build/apps/api/src/modules/health/workout-daily');
const {featureFor}=require('../.build/apps/api/src/core/application');
const {decodePictures,webpInfo}=require('../.build/apps/api/src/modules/health/workout-pictures');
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
const setting=(section='main',circuit=null)=>({section,pace:null,restS:null,circuit}),line=(sets=2,more)=>({...move(),target:target(sets),...setting(),note:'',...more});
const template=(id,name,sets=2)=>({id,name,lines:[line(sets)],circuits:[],steady:false});
const plan=(sets=2)=>({templates:[template('t1','Sample A',sets),template('t2','Sample B')],week:['t1',null,'t1',null,'t2',null,'rest'],buildUp:null});
const exercise=name=>({name,muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:target(),pace:null,restS:null,video:'',level:'easy',how:'Slowly.\nStop when unsteady.',safety:'',progression:''});
const set=(state,value=null,loadG=null)=>({planned:true,state,value,loadG});
const session=(date,sets,more,item)=>({date,name:'Sample A',templateId:'t1',status:'finished',startedAtMs:null,minutes:20,effort:'',note:'',circuits:[],items:[{...move(),target:target(),...setting(),lineNote:'',added:false,swappedFrom:null,ended:'',effort:'',note:'',discomfort:[],sets,...item}],...more});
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
 a.equal(await f.save('save-plan',{plan:{templates:data.templates,week:data.week,buildUp:data.buildUp}},revision),200);a.deepEqual((await f.base()).plan.data,data);
});
test('plan versions: one a day, a change taken back leaves none, and the newest sixty stay',()=>{
 let content=null;const save=(sets,today)=>{content={...plan(sets),versions:nextVersions(content,plan(sets),today)};return content.versions.map(x=>x.from);};
 save(1,'2026-03-01');a.deepEqual(save(2,'2026-03-05'),['2026-03-01','2026-03-05']);
 a.deepEqual(save(3,'2026-03-05'),['2026-03-01','2026-03-05']);a.equal(content.versions[1].week[0].sets,3);
 a.deepEqual(save(1,'2026-03-05'),['2026-03-01']);
 for(let i=0;i<70;i++)save(2+i%2,new Date(Date.UTC(2026,3,1+i)).toISOString().slice(0,10));
 a.deepEqual([content.versions.length,content.versions.at(-1).from],[60,'2026-06-09']);
});
// Two weeks, one week, then onwards. The first begins on a Monday before the new year.
const stage=(weeks,mainSets,rounds,climbs=null)=>({weeks,mainSets,rounds,climbs,note:''}),buildUp={from:'2026-12-21',stages:[stage(2,2,null,{low:2,high:3}),stage(1,null,null),stage(null,4,3)]};
const timed=(circuit,sets=2)=>line(sets,{unit:'seconds',target:{sets,low:30,high:30,loadG:null},...setting('extra',circuit)}),circuit={id:'c1',name:'Sample round',workS:30,restS:10,roundRestS:60,rounds:2};
const mixed=more=>({...template('t1','Sample A'),lines:[line(1,setting('warm-up')),line(3),timed('c1'),timed('c1'),line(1,{unit:'climbs',...setting('stairs')})],circuits:[circuit],...more});
test('the build-up gives every day its sets, rounds and climbs, also over the new year',()=>{
 const on=(day,more,plan=buildUp)=>{const {lines,circuits}=resolveTemplate({buildUp:plan},mixed(more),day);a.ok(lines[2].target.sets===circuits[0].rounds&&lines[3].target.sets===circuits[0].rounds);return [lines[1].target.sets,circuits[0].rounds,lines[4].target.low,lines[4].target.high,lines[0].target.sets].join(' ');};
 // Before it begins the first stage counts. A stage that says nothing leaves the plan as it is.
 for(const [day,sets] of [['2026-03-04','2 2 2 3 1'],['2026-12-20','2 2 2 3 1'],['2026-12-31','2 2 2 3 1'],['2027-01-03','2 2 2 3 1'],['2027-01-04','3 2 5 9 1'],['2027-01-10','3 2 5 9 1'],['2027-01-11','4 3 5 9 1'],['2031-06-01','4 3 5 9 1']])a.equal(on(day),sets,day);
 a.equal(on('2026-12-21',{steady:true}),'3 2 2 3 1','a steady workout still gets its climbs');a.equal(on('2027-01-11',{steady:true}),'3 2 5 9 1');
 const same=mixed();a.equal(resolveTemplate({buildUp:null},same,'2027-01-11'),same);a.deepEqual(same,mixed(),'the plan itself never changes');
 a.deepEqual(['2026-12-20','2027-01-04','2027-01-11'].map(day=>stageOn(buildUp,day).at),[0,1,2]);
});
test('past days keep the numbers of their own stage after the plan or its build-up changes',()=>{
 const input=more=>({templates:[template('t1','Sample A',1)],week:['t1',null,null,null,null,null,null],buildUp:{...buildUp,...more}});let content=null;
 const save=(next,today)=>{content={...next,versions:nextVersions(content,next,today)};return content.versions.length;},sets=()=>['2026-12-28','2027-01-04','2027-01-11','2027-01-18'].map(day=>plannedOn(content,day).sets);
 save(input(),'2026-12-22');a.equal(plannedOn(content,'2026-12-21'),null,'before the first plan');a.deepEqual(sets(),[2,1,4,4]);
 // Saved again unchanged, then with other numbers for all three stages.
 save(input(),'2027-01-12');a.deepEqual(sets(),[2,1,4,4]);
 save(input({stages:[stage(2,9,null),stage(1,9,null),stage(null,6,null)]}),'2027-01-13');a.deepEqual(sets(),[2,1,4,6]);
 // Taken back on the same day: nothing is left of it. A start still to come changes nothing before today.
 const kept=save(input(),'2027-01-13');a.deepEqual(sets(),[2,1,4,4]);a.equal(content.versions.at(-1).from,'2027-01-11');
 a.equal(save(input({from:'2027-02-01'}),'2027-01-13'),kept+1);a.deepEqual([...sets(),plannedOn(content,'2027-02-15').sets],[2,1,4,2,1]);
});
test('a circuit, stage, pace or video that does not hold together is refused',()=>{
 const read=(more,rest)=>decodePlanInput({...plan(),templates:[mixed(more),template('t2','Sample B')],buildUp,...rest});a.ok(read());
 const [warm,main,one,two]=mixed().lines;
 for(const [why,lines] of [['apart',[one,main,two]],['unknown',[one,two,timed('c2')]],['counted in reps',[one,{...two,unit:'reps'}]],['another time',[one,{...two,target:{...two.target,high:40}}]],['other rounds',[one,timed('c1',3)]],['empty',[warm]],['too many',Array(11).fill(one)]])a.equal(read({lines}),null,why);
 for(const circuits of [[],[circuit,circuit],[{...circuit,workS:4}],[{...circuit,id:'c1 '}]])a.equal(read({circuits}),null);
 for(const stages of [[],[stage(2,1,1)],[stage(null,1,1),stage(null,1,1)],[stage(null,0,1)],[stage(null,1,21)],[stage(null,1,1,{low:3,high:2})],[...Array(12).fill(stage(1,1,1)),stage(null,1,1)]])a.equal(read({},{buildUp:{...buildUp,stages}}),null);
 a.equal(read({},{buildUp:{...buildUp,from:'2026-12-22'}}),null,'a Tuesday');a.equal(read({lines:[{...main,pace:{lowerS:0,holdS:0,resetS:0}}],circuits:[]}),null);a.equal(read({lines:[{...main,note:'x'.repeat(121)}],circuits:[]}),null);
 const id='AbCdEfGh_-1',plain='https://www.youtube.com/',video=address=>decodeExercise({...exercise('Sample'),video:address})?.video;
 for(const [from,to] of [['',''],[plain+'shorts/'+id,plain+'shorts/'+id],['https://youtube.com/shorts/'+id+'?feature=share',plain+'shorts/'+id],['https://youtu.be/'+id+'?si=abc&t=10',plain+'watch?v='+id],['https://m.youtube.com/watch?list=x&v='+id+'#top',plain+'watch?v='+id]])a.equal(video(from),to,from);
 for(const bad of ['http://www.youtube.com/watch?v='+id,'https://www.youtube.com.invalid/watch?v='+id,'https://user@youtu.be/'+id,'https://youtu.be:444/'+id,plain+'watch?v='+id+'&v='+id,plain+'watch?v='+id+'x',plain+'embed/'+id,'https://youtu.be/','javascript:alert(1)//youtu.be/'+id,null])a.equal(video(bad),undefined,String(bad));
});
// A file names what the server gives ids to. Its lines may leave out what the exercise says.
const fileLine=(name,more)=>({exercise:name,target:target(),section:'main',note:'',circuit:null,...more}),fileTemplate=(name,...lines)=>({name,steady:false,circuits:[],lines});
const without=(key,{[key]:_,...others})=>others,round=without('id',circuit),inRound=name=>fileLine(name,{unit:'seconds',target:{sets:2,low:30,high:30,loadG:null},section:'extra',circuit:'sample ROUND'});
const planFile=more=>({templates:[fileTemplate('Sample A',fileLine('sample  ONE'),fileLine('Sample two',{pace:null,restS:0})),{...fileTemplate('Sample B',inRound('Sample one'),inRound('Sample two')),circuits:[round]}],week:['Sample A',null,'sample b',null,null,null,'rest'],buildUp,...more});
const paced=name=>({...exercise(name),side:'leg',pace:{lowerS:3,holdS:1,resetS:0},restS:90});
test('a file becomes a plan with ids, or names the place that is wrong and nothing it says',()=>{
 let serial=200;const read=(exercises,file)=>readPlanFile({exercises,plan:file}),saved=[{id:uuid(101),revision:4,data:paced('Sample One')}],make=(file,had=saved)=>'wrong' in file?file:planImportFrom(had,file,()=>uuid(++serial));
 const {add,skipped,plan:made}=make(read([paced('Sample two'),paced('SAMPLE one')],planFile()));a.deepEqual([add.map(x=>x.data.name),skipped.map(x=>x.name)],[['Sample two'],['SAMPLE one']]);
 const [first,second]=made.templates,[{id:held}]=second.circuits;a.deepEqual(made.week,[first.id,null,second.id,null,null,null,'rest']);a.equal(new Set([first.id,second.id,held,add[0].id]).size,4);
 a.deepEqual(first.lines.map(x=>[x.exerciseId,x.name,x.side,x.pace?.lowerS,x.restS]),[[uuid(101),'Sample One','leg',3,90],[add[0].id,'Sample two','leg',undefined,0]]);
 a.deepEqual(second.lines.map(x=>[x.circuit,x.unit,x.restS]),[[held,'seconds',90],[held,'seconds',90]]);a.deepEqual(made.buildUp,buildUp);
 const both=[paced('Sample one'),paced('Sample two')],at=(file,exercises=both,had=[])=>{const {wrong}=make(read(exercises,file),had);return wrong&&[wrong.place,wrong.field].join(': ');},only=(...lines)=>planFile({templates:[fileTemplate('Sample A',...lines)],week:Array(7).fill(null)});
 a.equal(at(planFile()),undefined);
 for(const [place,...given] of [
  ['exercise 2: video',planFile(),[both[0],{...both[1],video:'https://secret.invalid'}]],['exercise 1: ',planFile(),[{...both[0],secret:1}]],['exercise 1: restS',planFile(),[without('restS',both[0])]],
  ['workout 1, line 2: exercise',only(fileLine('Sample one'),fileLine('Secret')) ],['workout 1, line 1: exercise',only(fileLine('Sample one')),[],[saved[0],{...saved[0],id:uuid(102)}]],['workout 1, line 1: circuit',only(fileLine('Sample one',{circuit:'Secret'}))],
  ['workout 1, line 1: target',only(fileLine('Sample one',{target:target(21)}))],['workout 1, line 1: pace',only(fileLine('Sample one',{pace:'Secret'}))],['workout 1, line 1: section',only(without('section',fileLine('Sample one')))],['workout 1, line 1: ',only(fileLine('Sample one',{name:'Secret'}))],
  ['workout 1: lines',only(...Array(25).fill(fileLine('Sample one')))],['workout 2: name',planFile({templates:[fileTemplate('Sample A'),fileTemplate('sample a')]})],['workout 1: name',planFile({templates:[fileTemplate('Rest')]})],
  ['workout 1, circuit 1: ',planFile({templates:[{...fileTemplate('Sample A'),circuits:[round]}],week:Array(7).fill(null)})],['workout 1, circuit 1: rounds',planFile({templates:[{...fileTemplate('Sample A'),circuits:[{...round,rounds:0}]}]})],
  ['week, day 3: ',planFile({week:['Sample A',null,'Secret',null,null,null,'rest']})],['plan: week',planFile({week:[]})],['build-up: from',planFile({buildUp:{...buildUp,from:'2026-12-22'}})],['build-up, stage 1: weeks',planFile({buildUp:{...buildUp,stages:[stage(null,1,1),stage(null,1,1)]}})],['plan: ',{...planFile(),versions:[]}],
 ])a.equal(at(...given),place);
 // A saved exercise of that name that counts otherwise never changes what the numbers of the file mean.
 const lines=only(fileLine('Sample two'),fileLine('Sample one'));
 a.equal(at(lines,[both[1],{...both[0],unit:'seconds'}],saved),'workout 1, line 2: unit');a.equal(at(only(fileLine('Sample one',{unit:'seconds'})),[{...both[0],unit:'seconds'}],saved),undefined,'the line says its own unit');
 // "Each arm, 10 kg" over a saved exercise without a side or a weight would keep the 10 kg and lose what they mean.
 for(const [field,value] of [['side','arm'],['load','weight']]){a.equal(at(lines,[both[1],{...both[0],[field]:value}],saved),'workout 1, line 2: '+field);a.equal(at(only(fileLine('Sample one',{[field]:value})),[{...both[0],[field]:value}],saved),undefined,'the line says its own '+field);}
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
test('calories are kept as they were sent, or refused, and workouts without them stay valid',async t=>{
 const f=await fixture(t),done=[set('done',9)],put=(n,energy)=>f.save('save-session',{id:uuid(n),data:session('2026-03-04',done,energy===undefined?{}:{energy})});
 for(const bad of [null,80,{},{kcal:80},{kcal:-1,method:1},{kcal:3001,method:1},{kcal:80.5,method:1},{kcal:'80',method:1},{kcal:80,method:0},{kcal:80,method:1,kg:70}])a.equal(await put(1,bad),400,JSON.stringify(bad));
 a.equal(await put(1),200);a.equal(await put(2,{kcal:80,method:1}),200);a.equal(await put(3,{kcal:3000,method:1}),200);
 const {sessions}=(await f.months('2026-03_2026-03')).data;a.deepEqual(Object.fromEntries(sessions.map(({id,data})=>[id.at(-1),decodeSession(data)?.energy])),{1:undefined,2:{kcal:80,method:1},3:{kcal:3000,method:1}});
});
test('neck and shoulders is a part of a plan, a plan file and a workout, and other names are refused',async t=>{
 const f=await fixture(t),neck=plan();neck.templates[0].lines=[line(1,setting('neck')),line(1,setting('warm-up')),line(2)];
 a.equal(await f.save('save-plan',{plan:neck}),200);a.deepEqual((await f.base()).plan.data.templates[0].lines.map(x=>x.section),['neck','warm-up','main']);
 a.equal(await f.save('save-session',{id:uuid(1),data:session('2026-03-04',[set('done',9)],{},setting('neck'))}),200);
 a.equal(await f.save('save-plan',{plan:{...neck,templates:[{...neck.templates[0],lines:[line(1,setting('shoulders'))]},neck.templates[1]]}},1),400);
 const file=planFile();file.templates[0].lines[0].section='neck';const read=readPlanFile({exercises:[paced('Sample one'),paced('Sample two')],plan:file});a.equal(read.plan?.templates[0].lines[0].section,'neck',JSON.stringify(read));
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
test('a planned workout is marked complete once a day, and a second one is saved only on purpose',async t=>{
 const f=await fixture(t),done=session('2026-03-04',[set('done',5)]),count=()=>f.db.prepare('SELECT COUNT(*) n FROM wellness_workout').get().n,complete=(n,data=done,profile)=>f.save('complete-session',{id:uuid(n),data},0,profile);
 for(const wrong of [{...done,status:'open'},{...done,templateId:null}])a.equal(await complete(1,wrong),400);
 a.equal(await f.save('complete-session',{id:uuid(1),data:done},1),400);
 // Another device is faster after this one was checked: nothing is stored, and the same press again is refused.
 const faster=f.db.prepare("INSERT INTO wellness_workout SELECT owner,?,kind,?,month,revision,sealed FROM wellness_workout WHERE id=?");
 a.equal(await complete(1,{...done,templateId:'t2'}),200);f.beforeWrite=()=>faster.run(f.one,uuid(9),uuid(1));
 a.equal(await complete(2),503);a.equal(count(),2);f.db.prepare('DELETE FROM wellness_workout WHERE id=?').run(uuid(9));
 a.deepEqual([await complete(2),await complete(3),await complete(3,session('2026-03-03',[set('done',5)])),await complete(4,done,f.two)],[200,412,200,200]);
 a.equal(await f.save('save-session',{id:uuid(5),data:done}),200);a.equal(count(),5);
 // A workout of the month that was altered, filed under another month, or sealed without a day or a plan could
 // be the one that is there already: nothing is stored until it is gone. One that says both is enough to compare.
 const box=await createPrivateRecordBox('ab'.repeat(32)),put=async(value,change=x=>x)=>f.db.prepare("INSERT OR REPLACE INTO wellness_workout VALUES('owner',?,'workout-session',?,'2026-03',1,?)").run(f.one,uuid(8),change(await box.seal({owner:'owner',kind:'workout-session',id:f.one+'_'+uuid(8),revision:1},value)));
 const other={...done,date:'2026-03-02'},{date:_,...dateless}=other,{templateId:__,...planless}=other,flip=x=>x.slice(0,-3)+(x.at(-3)==='A'?'B':'A')+x.slice(-2);
 for(const [value,change] of [[other,flip],[{...other,date:'2026-02-02'}],[dateless],[planless],['text']]){await put(value,change);const before=f.stored();a.equal(await complete(6,session('2026-03-01',[set('done',5)])),503);a.equal(f.stored(),before);}
 await put({date:'2026-03-01',templateId:'t1'});a.equal(await complete(6,session('2026-03-01',[set('done',5)])),412);await put({date:'2026-03-02',templateId:'t1'});a.equal(await complete(6,session('2026-03-01',[set('done',5)])),200);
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
test('the largest plan and the largest workout that the rules allow can be saved, in any script',async t=>{
 const f=await fixture(t),long=n=>'\u0c95'.repeat(n),slow={pace:{lowerS:60,holdS:60,resetS:60},restS:600},most={sets:20,low:600,high:600,loadG:500000},circuits=i=>[0,1,2,3].map(n=>({id:uuid(i*4+n),name:long(80),workS:600,restS:600,roundRestS:600,rounds:20}));
 const row=(circuit,note)=>({...move(uuid(300),{name:long(80),unit:'seconds',side:'side',load:'weight'}),target:most,...setting('warm-up',circuit),...slow,...note}),templates=Array.from({length:14},(_,i)=>({id:uuid(100+i),name:long(79)+i%10,circuits:circuits(i),lines:Array.from({length:24},(_,n)=>row(circuits(i)[n>>3].id,{note:long(120)})),steady:false})).map(x=>({...x,circuits:x.circuits.slice(0,3)}));
 const input={templates,week:templates.slice(0,7).map(x=>x.id),buildUp:{from:'2026-03-02',stages:Array.from({length:12},(_,i)=>({...stage(i<11?52:null,20,20,{low:200,high:200}),note:long(120)}))}};
 a.equal(await f.save('save-plan',{plan:input}),200);a.deepEqual((({versions,...x})=>x)((await f.base()).plan.data),input);
 const hurt={kind:'soreness',place:long(120),severity:'moderate',lasted:long(120),resolved:'unknown',action:'carried-on'},item={...row(uuid(0),{lineNote:long(120)}),added:false,swappedFrom:long(80),ended:'stopped',effort:'right',note:long(1200),discomfort:Array(5).fill(hurt),sets:Array(30).fill({planned:false,state:'done',value:3600,loadG:500000})};
 const data={...session('2026-03-04',[]),name:long(80),note:long(1200),effort:'right',minutes:1440,circuits:circuits(0),items:Array(36).fill(item)};
 a.equal(await f.save('save-session',{id:uuid(1),data}),200);a.deepEqual((await f.months('2026-03_2026-03')).data.sessions[0].data,data);
 const sizes=f.db.prepare('SELECT MAX(length(sealed)) size FROM wellness_workout').get().size;a.ok(sizes>500000&&sizes<=MAX_SEALED_WORKOUT,String(sizes));
 // One more of anything is refused, and so is a large request for something small.
 const before=f.stored();a.equal(await f.save('save-session',{id:uuid(2),data:{...data,items:Array(37).fill(item)}}),400);a.equal(await f.save('save-plan',{plan:{...input,templates:[...templates,{...templates[0],id:uuid(99)}]}},1),400);
 a.equal((await f.put({command:'import-workout-exercises',profileId:f.one,rows:Array.from({length:50},(_,i)=>({...exercise('Sample '+i),how:'x'.repeat(1200),safety:'x'.repeat(1200)}))})).status,400);a.equal(f.stored(),before);
});
test('a plan file adds its exercises and its plan together, or nothing at all',async t=>{
 const f=await fixture(t),send=(more,key)=>f.put({command:'import-workout-plan',profileId:f.one,exercises:[paced('Sample one'),paced('Sample two')],plan:planFile(),expected:0,...more},key),names=async profile=>(await f.base(profile)).exercises.map(x=>x.data.name).sort();
 let before=f.stored();const same=()=>a.equal(f.stored(),before);
 // The answer names the place and never what stands there. A list of the other profile is not this one's.
 a.equal(await f.save('save-exercise',{id:uuid(101),data:paced('Sample three')},0,f.two),200);before=f.stored();
 const odd=await send({plan:planFile({templates:[fileTemplate('Sample A',fileLine('Sample three'))],week:Array(7).fill(null)})});a.deepEqual([odd.status,odd.error.place,odd.error.field],[400,'workout 1, line 1','exercise']);
 const wrong=await send({exercises:[paced('Sample one'),{...paced('Secret'),video:'Secret'}]});a.deepEqual([wrong.status,wrong.error.place,wrong.error.field],[400,'exercise 2','video']);a.ok(!JSON.stringify([odd,wrong]).includes('Secret'));
 a.equal((await send({profileId:'nobody'})).status,404);a.equal((await send({expected:1})).status,404);a.equal((await send({versions:[]})).status,400);same();
 f.trips=0;const {status,data}=await send({},'first');a.deepEqual([status,data.imported,f.trips],[200,{added:2,duplicates:0,conflicts:0},2]);
 const {plan:{revision,data:held},exercises}=await f.base();a.equal(revision,1);a.ok(held.templates.flatMap(x=>x.lines).every(x=>exercises.some(({id,data})=>id===x.exerciseId&&data.name===x.name)));a.equal(plannedOn(held,'2026-03-04').name,'Sample B');a.deepEqual(await names(f.two),['Sample three']);a.ok(!f.stored().includes('Sample'),'names are sealed');
 // The reply was lost: the same key says saved and changes nothing. A new key has to name the plan it replaces.
 before=f.stored();const again=await send({},'first');a.deepEqual([again.status,again.data],[200,{saved:true}]);a.equal((await send({})).status,412);same();
 // A workout that is there stays as it is. Only what is new is added, and the plan starts today.
 const logged=session('2026-03-04',[set('done',9)]);a.equal(await f.save('save-session',{id:uuid(1),data:logged}),200);f.today='2026-03-05';
 a.deepEqual((await send({exercises:[paced('SAMPLE ONE'),exercise('Sample four')],plan:planFile({week:['Sample B','rest',null,null,null,null,null]}),expected:1})).data.imported,{added:1,duplicates:1,conflicts:0});
 const next=(await f.base()).plan;a.deepEqual([next.revision,plannedOn(next.data,'2026-03-04').name,plannedOn(next.data,'2026-03-10').kind],[2,'Sample B','rest']);a.deepEqual((await f.months('2026-03_2026-03')).data.sessions[0].data,logged);
});
test('two plan imports at once, or a plan or list that changes meanwhile, never mix',async t=>{
 const f=await fixture(t),body=(name,expected)=>({command:'import-workout-plan',profileId:f.one,exercises:[exercise(name)],plan:planFile({templates:[fileTemplate(name,fileLine(name))],week:Array(7).fill(null)}),expected});
 a.equal((await f.put(body('Sample one',0))).status,200);const rest=f.db.prepare("SELECT * FROM wellness_workout").all();
 // Another change arrives between the read and the write: first a plan, then an exercise.
 for(const kind of ['workout-plan','workout-exercise']){
  let changed;f.beforeWrite=()=>{f.db.prepare('UPDATE wellness_workout SET revision=2 WHERE kind=?').run(kind);changed=f.stored(['wellness_workout']);};
  a.equal((await f.put(body('Sample two',1),kind)).status,503);a.equal(f.stored(['wellness_workout']),changed);a.equal((await f.check(kind)).data.saved,false);
  f.db.exec('UPDATE wellness_workout SET revision=1');
 }
 a.deepEqual(f.db.prepare('SELECT * FROM wellness_workout').all(),rest);
 // A full list refuses the plan as well.
 a.equal((await f.put({command:'import-workout-exercises',profileId:f.one,rows:Array.from({length:199},(_,i)=>exercise('Other '+i))})).status,200);
 const full=f.stored();a.equal((await f.put(body('Sample two',1))).status,409);a.equal(f.stored(),full);
});
// Leaves a file as the operator does: with the SQL that the script writes.
const TABLES=['wellness_workout','wellness_receipt','wellness_workout_waiting'];
async function leave(f,file,{profile=f.one,id,owner='owner'}={}){const {waitingPlanSQL}=await import('../scripts/pcc-waiting-plan.mjs'),made=waitingPlanSQL(Buffer.from(JSON.stringify(file)),owner,profile,id);f.db.exec(made.sql);return made;}
const waitingFile=(...names)=>({exercises:names.map(paced),plan:planFile()});
test('a plan that waits is stored once, sealed, for its own profile only, and its readable copy goes',async t=>{
 const f=await fixture(t),id='11111111-1111-4111-8111-111111111111',take=(more,key)=>f.put({command:'import-waiting-plan',profileId:f.one,id,expected:0,...more},key),left=()=>f.db.prepare('SELECT COUNT(*) n FROM wellness_workout_waiting').get().n;
 a.ok(!('waiting' in await f.base()));await leave(f,waitingFile('Sample one','Sample two'),{id});let before=f.stored(TABLES);const same=()=>a.equal(f.stored(TABLES),before);
 // Reading says that it waits and changes nothing. The other profile neither sees nor takes it.
 f.trips=0;a.deepEqual((await f.base()).waiting,{id,wrong:null});a.equal(f.trips,1);a.ok(!('waiting' in await f.base(f.two)));
 for(const command of ['import-waiting-plan','delete-waiting-plan'])a.equal((await f.put({command,profileId:f.two,id,...(command==='import-waiting-plan'?{expected:0}:{})})).status,404);
 a.equal((await take({id:uuid(9)})).status,404);a.equal((await take({expected:1})).status,404);same();
 // Another device takes it between the check and the write, and a file that is replaced meanwhile is not lost.
 for(const change of ['DELETE FROM wellness_workout_waiting',"UPDATE wellness_workout_waiting SET id='"+uuid(8)+"'"]){let changed;f.beforeWrite=()=>{f.db.exec(change);changed=f.stored(TABLES);};a.equal((await take()).status,503);a.equal(f.stored(TABLES),changed);await leave(f,waitingFile('Sample one','Sample two'),{id});}
 f.trips=0;const {status,data}=await take({},'first');a.deepEqual([status,data.imported,f.trips,left()],[200,{added:2,duplicates:0,conflicts:0},2,0]);
 const base=await f.base();a.deepEqual([base.plan.revision,base.plan.data.templates.length,base.exercises.length,'waiting' in base],[1,2,2,false]);a.ok(!f.stored(TABLES).includes('Sample'),'nothing readable is left');
 before=f.stored(TABLES);a.deepEqual((await take({},'first')).data,{saved:true},'the reply was lost');a.equal((await take()).status,404);same();
});
test('a waiting plan never replaces one by itself, and a file that is wrong stays and names its place only',async t=>{
 const f=await fixture(t),id=uuid(5),take=expected=>f.put({command:'import-waiting-plan',profileId:f.one,id,expected});
 a.equal(await f.save('save-plan',{plan:plan()}),200);await leave(f,waitingFile('Sample one','Sample two'),{id});const before=f.stored(TABLES);
 a.deepEqual((await f.base()).waiting,{id,wrong:null});a.equal((await take(0)).status,412);a.equal(f.stored(TABLES),before);
 // The answer of the person: keep mine, or use the other one.
 a.equal((await f.put({command:'delete-waiting-plan',profileId:f.one,id})).status,200);a.deepEqual([(await f.base()).plan.revision,'waiting' in await f.base()],[1,false]);
 await leave(f,waitingFile('Sample one','Sample two'),{id});a.equal((await take(1)).status,200);a.equal((await f.base()).plan.revision,2);
 // Its second workout names an exercise that neither the file nor the profile has.
 const odd={...waitingFile('Sample one'),plan:planFile({templates:[fileTemplate('Sample A'),fileTemplate('Sample B',fileLine('Sample one'),fileLine('Secret'))]})};await leave(f,odd,{id});
 const wrong={place:'workout 2, line 2',field:'exercise'},kept=f.stored(TABLES),refused=await take(2),{waiting}=await f.base();
 a.deepEqual([waiting,refused.status,refused.error.place],[{id,wrong},400,wrong.place]);a.ok(!JSON.stringify([waiting,refused]).includes('Secret'));a.equal(f.stored(TABLES),kept);
 f.db.exec("UPDATE wellness_workout_waiting SET file='{\"x\":1}',bytes=7");a.deepEqual((await f.base()).waiting.wrong,{place:'file',field:''});
});
// Small files with the parts of a real WebP file, made here. No picture of anyone's is part of the tests.
const u24=n=>[n&255,n>>8&255,n>>16&255],chunk=(kind,...bytes)=>Buffer.concat([Buffer.from(kind),Buffer.from([...u24(bytes.length),0]),Buffer.from(bytes),Buffer.alloc(bytes.length%2)]);
const riff=(...chunks)=>{const body=Buffer.concat([Buffer.from('WEBP'),...chunks]),size=Buffer.alloc(4);size.writeUInt32LE(body.length);return Buffer.concat([Buffer.from('RIFF'),size,body]);};
const lossy=(w,h,filler=1)=>chunk('VP8 ',0,0,0,0x9d,1,0x2a,w&255,w>>8,h&255,h>>8,...Array(filler).fill(7)),canvas=(w,h,flags=0)=>chunk('VP8X',flags,0,0,0,...u24(w-1),...u24(h-1)),anim=chunk('ANIM',0,0,0,0,0,0),frame=(w,h,...parts)=>chunk('ANMF',0,0,0,0,0,0,...u24(w-1),...u24(h-1),100,0,0,0,...Buffer.concat(parts));
const webp=(w=40,h=30,filler)=>riff(lossy(w,h,filler)),animation=(...frames)=>riff(canvas(40,30,2),anim,...frames),moving=animation(frame(40,30,lossy(40,30)),frame(20,10,chunk('ALPH',1,2),lossy(20,10)));
const pictureRows=f=>f.db.prepare('SELECT * FROM wellness_workout_waiting_picture').all();
async function leavePictures(f,pictures,{profile=f.one,run=true}={}){const {waitingPicturesSQL}=await import('../scripts/pcc-waiting-plan.mjs'),files={},entries=pictures.map(([exercise,...frames])=>({exercise,frames:frames.map((bytes,i)=>{const file='p'+Object.keys(files).length+'.webp';files[file]=bytes;return {file,alt:'Sample position '+(i+1)};})})),made=waitingPicturesSQL(Buffer.from(JSON.stringify({pictures:entries})),'owner',profile,name=>files[name]);if(run)for(const sql of made.files)f.db.exec(sql);return made;}
const pictures=async(f,id,profile=f.one)=>{const {status,data}=await f.get('/'+profile+'/workouts/pictures/'+id);return data??status;};
const takeAll=async(f,profile=f.one)=>{const {waitingPictures=[],pictures:has=[]}=await f.base(profile),out=[];for(const x of waitingPictures)out.push((await f.put({command:'take-waiting-pictures',profileId:profile,...x,expected:has.find(p=>p.exerciseId===x.exerciseId)?.revision??0})).status);return out;};
// The app asks by address which feature may answer, before any record is read.
test('every address that the Workouts page reads belongs to Wellness, and a longer one to nobody',()=>{
 const page='/api/v1/health/wellness/11111111-1111-4111-8111-111111111111/workouts',pictures=page+'/pictures/22222222-2222-4222-8222-222222222222';
 for(const path of [page,page+'/2026-03_2026-03',pictures])a.equal(featureFor(path),'health',path);
 for(const path of [pictures+'/more',page+'/pictures/other-name/22222222-2222-4222-8222-222222222222'])a.equal(featureFor(path),null,path);
});
test('only a plain WebP picture within the limits is taken, and its own size counts',async t=>{
 a.deepEqual(webpInfo(webp(400,300).toString('latin1')),{width:400,height:300,animated:false});a.deepEqual(webpInfo(moving.toString('latin1')),{width:40,height:30,animated:true});
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>'),cut=webp().subarray(0,-1),longer=Buffer.concat([webp(),Buffer.from('<script>')]);
 for(const [what,bytes] of Object.entries({svg,cut,longer,'only a header':riff(),'metadata':riff(canvas(40,30,8),lossy(40,30),chunk('EXIF',1,2)),'another chunk':riff(canvas(40,30),lossy(40,30),chunk('HTML',1,2)),'an image larger than its canvas':riff(canvas(40,30),lossy(1500,1500)),'no frames':animation(),'a colour profile':riff(canvas(40,30,32),chunk('ICCP',1,2),lossy(40,30)),'a colour profile of an animation':riff(canvas(40,30,34),chunk('ICCP',1,2),anim,frame(40,30,lossy(40,30))),'metadata in a frame':animation(frame(40,30,lossy(40,30),chunk('XMP ',1,2))),'a later frame without an image':animation(frame(40,30,lossy(40,30)),chunk('ANMF',...Array(40).fill(0))),'a frame larger than the canvas':animation(frame(41,30,lossy(41,30))),'too wide':webp(1601,30)}))a.equal(webpInfo(bytes.toString('latin1')),null,what);
 const frameOf=(bytes,more)=>({data:bytes.toString('base64'),width:40,height:30,animated:false,alt:'Sample',...more}),taken=(...frames)=>decodePictures({frames})!==null,exactly=size=>webp(40,30,size-30);
 a.ok(taken(frameOf(webp()))&&taken(frameOf(exactly(60*1024)),frameOf(exactly(50*1024))));
 for(const frames of [[],[frameOf(webp()),frameOf(webp()),frameOf(webp())],[frameOf(exactly(60*1024+2))],[frameOf(exactly(60*1024)),frameOf(exactly(50*1024+2))],[frameOf(webp(),{width:41})],[frameOf(webp(),{animated:true})],[frameOf(webp(),{alt:''})],[frameOf(webp(),{data:webp().toString('base64')+'    '})],[frameOf(webp(),{more:1})]])a.equal(taken(...frames),false);
 const f=await fixture(t);await a.rejects(leavePictures(f,[['Sample one',webp()],['Secret',svg]],{run:false}),error=>/exercise 2, frame 1/.test(error.message)&&!error.message.includes('Secret'));await a.rejects(leavePictures(f,[['Sample one',webp()],['SAMPLE  one',webp()]],{run:false}),/exercise 2/);
});
test('pictures that wait are stored sealed for their own exercise and profile, also after a cut-off',async t=>{
 const f=await fixture(t),names=['Sample one','Sample two','Sample three'],add=profile=>f.put({command:'import-workout-exercises',profileId:profile,rows:names.map(exercise)});await add(f.one);await add(f.two);
 const idOf=async(name,profile)=>(await f.base(profile)).exercises.find(x=>x.data.name===name).id,[one,two]=[await idOf('Sample one'),await idOf('Sample two')];
 a.equal(await pictures(f,one),404);a.ok(!('pictures' in await f.base()));
 const big=webp(400,300,54000),{files,counts}=await leavePictures(f,[['sample  ONE',big,big],["Sample two",moving],['Nobody\'s',webp()]]);a.ok(files.every(sql=>sql.split(/;\n/).every(x=>Buffer.byteLength(x)<100000)));a.equal(counts.statements,4);
 // The page data names the exercises only, in one trip. The other profile sees and takes nothing.
 f.trips=0;const base=await f.base();a.equal(f.trips,1);a.deepEqual([base.waitingPictures.map(x=>x.exerciseId).sort(),'pictures' in base,'waitingPictures' in await f.base(f.two)],[[one,two].sort(),false,false]);
 const {id}=base.waitingPictures.find(x=>x.exerciseId===one),take=(more,key)=>f.put({command:'take-waiting-pictures',profileId:f.one,id,exerciseId:one,expected:0,...more},key);
 const before=f.stored(['wellness_workout','wellness_workout_waiting_picture']),same=()=>a.equal(f.stored(['wellness_workout','wellness_workout_waiting_picture']),before);
 for(const [more,status] of [[{profileId:f.two},404],[{profileId:f.two,exerciseId:await idOf('Sample one',f.two)},404],[{exerciseId:two},404],[{expected:1},412]])a.equal((await take(more)).status,status);same();
 // Another device renames the exercise between the check and the write.
 const shift=by=>f.db.exec('UPDATE wellness_workout SET revision=revision'+by+" WHERE id='"+one+"'");f.beforeWrite=()=>shift('+1');a.equal((await take()).status,503);shift('-1');same();
 f.trips=0;a.equal((await take({},'first')).status,200);a.equal(f.trips,2);a.deepEqual((await take({},'first')).data,{saved:true},'the reply was lost');a.equal((await take()).status,404);
 a.deepEqual(await takeAll(f),[200]);a.deepEqual(pictureRows(f).map(x=>x.name),["nobody's"]);
 const stored=await pictures(f,one);a.deepEqual([stored.exerciseId,stored.revision,stored.frames.length,stored.frames[1].alt],[one,1,2,'Sample position 2']);a.ok(Buffer.from(stored.frames[0].data,'base64').equals(big));a.equal((await pictures(f,two)).frames[0].animated,true);
 const row=f.db.prepare("SELECT * FROM wellness_workout WHERE kind='workout-picture' AND id=?").get(one);a.match(row.sealed,/^pcc1\.k1\.[A-Za-z0-9_-]+$/);a.equal(await pictures(f,one,f.two),404);
 // A copied row opens neither for the other profile nor for another exercise.
 f.db.prepare('INSERT INTO wellness_workout VALUES(?,?,?,?,NULL,1,?)').run('owner',f.two,row.kind,one,row.sealed);a.equal(await pictures(f,one,f.two),503);const three=await idOf('Sample three');f.db.prepare('INSERT INTO wellness_workout VALUES(?,?,?,?,NULL,1,?)').run('owner',f.one,row.kind,three,row.sealed);a.equal(await pictures(f,three),503);f.db.prepare('DELETE FROM wellness_workout WHERE kind=? AND (id=? OR profile=?)').run(row.kind,three,f.two);
 // A second run replaces and adds. Renaming keeps the pictures, deleting the exercise removes them.
 await leavePictures(f,[['Sample one',webp(20,10)],['Sample three',webp()]]);a.deepEqual(await takeAll(f),[200,200]);a.deepEqual([(await pictures(f,one)).revision,(await pictures(f,one)).frames[0].width,(await pictures(f,three)).revision,(await f.base()).pictures.length],[2,20,1,3]);
 a.equal(await f.save('save-exercise',{id:one,data:exercise('Renamed')},1),200);a.equal((await pictures(f,one)).revision,2);
 a.equal(await f.save('delete-exercise',{id:one},2),200);a.equal(await pictures(f,one),404);a.ok(!(await f.base()).pictures.some(x=>x.exerciseId===one));
 // One that arrived in part does not count, and leaving it again puts it right.
 const {files:[text]}=await leavePictures(f,[['Sample two',big,big]],{run:false}),[first,...rest]=text.split(/;\n(?=UPDATE |$)/).filter(Boolean);f.db.exec(first);a.ok(rest.length>0&&!('waitingPictures' in await f.base()));f.db.exec(text);a.deepEqual(await takeAll(f),[200]);
 // 120 exercises at most have pictures; one that has them can still get others.
 const fill=n=>f.db.prepare("WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO wellness_workout SELECT 'owner',?,'workout-picture','x'||i,NULL,1,? FROM n").run(n,f.one,'x'.repeat(40));
 f.db.prepare("DELETE FROM wellness_workout WHERE kind='workout-picture' AND id=?").run(three);fill(119);await leavePictures(f,[['Sample two',webp()],['Sample three',webp()]]);a.deepEqual((await takeAll(f)).sort(),[200,409]);
});
// "Ready for a bit more?": a harder plan and the way back are one save, and spare exercises come in like a plan that waits.
const spare=(name,more)=>({exercise:exercise(name),group:'strength',part:'legs',quieterOf:null,...more}),grow=(name,more)=>({exercise:name,addS:10,everyWeeks:2,capS:90,...more});
test('a harder plan and its way back are stored together or not at all, and going back is exact',async t=>{
 const f=await fixture(t),before={...plan(),buildUp:{from:'2026-02-02',stages:[stage(2,2,null),stage(null,4,null)]}},harder=plan(5),step=async(profile=f.one)=>(await f.base(profile)).step,input=async()=>{const {versions:_,...rest}=(await f.base()).plan.data;return rest;};
 const raise=(more,key)=>f.put({command:'raise-workout-plan',profileId:f.one,plan:harder,refused:[uuid(7)],expected:1,stepExpected:0,...more},key),back=(expected,stepExpected,profileId=f.one)=>f.put({command:'restore-workout-plan',profileId,expected,stepExpected});
 a.equal(await f.save('save-plan',{plan:before}),200);a.equal(await step(),undefined);const kept=f.stored(),same=()=>a.equal(f.stored(),kept);
 for(const [more,status] of [[{expected:2},412],[{expected:0},400],[{stepExpected:1},404],[{profileId:f.two},404],[{profileId:'nobody'},404],[{refused:['x']},400],[{plan:{...harder,versions:[]}},400]])a.equal((await raise(more)).status,status);same();
 // Another device changes either record between the check and the write: neither is stored.
 for(const sql of ["UPDATE wellness_workout SET revision=2 WHERE kind='workout-plan'","INSERT INTO wellness_workout SELECT owner,profile,'workout-step','step',NULL,1,sealed FROM wellness_workout WHERE kind='workout-plan'"]){
  let changed;f.beforeWrite=()=>{f.db.exec(sql);changed=f.stored();};a.equal((await raise()).status,503);a.equal(f.stored(),changed);f.db.exec("DELETE FROM wellness_workout WHERE kind='workout-step'");f.db.exec("UPDATE wellness_workout SET revision=1");same();
 }
 f.trips=0;a.equal((await raise({},'first')).status,200);a.equal(f.trips,2);a.deepEqual((await raise({},'first')).data,{saved:true},'the reply was lost');
 a.deepEqual(await input(),harder);f.trips=0;a.deepEqual(await step(),{revision:1,quietUntil:'2026-03-18',refusals:0,refused:[uuid(7)],spares:[],grows:[],back:{changedOn:'2026-03-04',planRevision:2,workouts:['t1','t2']}});a.equal(f.trips,1);
 // The other profile neither sees nor uses it, and a copied record does not open there.
 a.equal(await step(f.two),undefined);a.equal((await back(2,1,f.two)).status,404);f.db.exec("INSERT INTO wellness_workout SELECT owner,'"+f.two+"',kind,id,month,revision,sealed FROM wellness_workout WHERE kind='workout-step'");a.equal((await f.get('/'+f.two+'/workouts')).status,503);f.db.exec("DELETE FROM wellness_workout WHERE profile='"+f.two+"'");
 a.equal((await back(2,2)).status,412);f.today='2026-03-10';a.equal((await back(2,1)).status,200);a.deepEqual(await input(),before);a.deepEqual([(await step()).back,(await step()).quietUntil],[null,'2026-03-24']);a.equal((await back(3,2)).status,412,'only once');
 a.deepEqual(['2026-03-04','2026-03-09','2026-03-16'].map(day=>plannedOn({...before,versions:[]},day)),[null,null,null]);const {data}=(await f.base()).plan;a.deepEqual(['2026-03-04','2026-03-09','2026-03-16'].map(day=>plannedOn(data,day).sets),[5,5,4],'past days keep what they asked');
 // After any other change of the plan there is no way back.
 a.equal((await raise({expected:3,stepExpected:2})).status,200);a.equal(await f.save('save-plan',{plan:plan(3)},4),200);const now=f.stored();a.equal((await back(5,3)).status,412);a.equal(f.stored(),now);
 // "Not now" is quiet for two weeks, then for four, and pain never makes that shorter.
 const quiet=async why=>{const {revision}=await step();a.equal((await f.put({command:'rest-workout-step',profileId:f.one,why,expected:revision})).status,200);return (await step()).quietUntil;};
 f.today='2026-04-01';a.deepEqual([await quiet('not-now'),await quiet('not-now'),await quiet('hurts')],['2026-04-15','2026-04-29','2026-04-29']);
});
test('spare exercises that wait are stored once, sealed and for their own profile, and keep what is there',async t=>{
 const f=await fixture(t),id=uuid(5),take=(more,key)=>f.put({command:'import-waiting-spares',profileId:f.one,id,...more},key),timed={...exercise('Sample walk'),unit:'seconds'};
 await f.save('save-exercise',{id:uuid(101),data:{...exercise('Sample one'),how:'My own words'}});await f.save('save-exercise',{id:uuid(102),data:timed});await f.save('save-plan',{plan:plan()});
 const file={spares:[spare('sample  ONE'),spare('Sample jump',{group:'cardio',part:'whole'}),spare('Sample quiet',{group:'cardio',part:'whole',quieterOf:'SAMPLE jump'})],grows:[grow('sample walk')]};
 const {counts}=await leave(f,file,{id});a.deepEqual([counts.spares,counts.grows],[3,1]);const base=await f.base();a.deepEqual([base.waitingSpares,'waiting' in base,'waitingSpares' in await f.base(f.two)],[{id,wrong:null},false,false]);
 const before=f.stored(TABLES),same=()=>a.equal(f.stored(TABLES),before);
 for(const more of [{profileId:f.two},{id:uuid(6)}])a.equal((await take(more)).status,404);a.equal((await f.put({command:'import-waiting-plan',profileId:f.one,id,expected:1})).status,400);same();
 for(const sql of ["DELETE FROM wellness_workout WHERE id='"+uuid(102)+"'",'DELETE FROM wellness_workout_waiting']){let changed;f.beforeWrite=()=>{f.db.exec(sql);changed=f.stored(TABLES);};const rows=f.db.prepare('SELECT * FROM wellness_workout').all();a.equal((await take()).status,503);a.equal(f.stored(TABLES),changed);
  for(const row of rows)f.db.prepare('INSERT OR IGNORE INTO wellness_workout VALUES(?,?,?,?,?,?,?)').run(...Object.values(row));if(!f.db.prepare('SELECT 1 FROM wellness_workout_waiting').get())await leave(f,file,{id});}
 a.deepEqual((await take({},'first')).data.imported,{added:2,duplicates:1,conflicts:0});a.deepEqual((await take({},'first')).data,{saved:true},'the reply was lost');a.equal((await take()).status,404);
 const {exercises,step,plan:{revision}}=await f.base(),idOf=name=>exercises.find(x=>x.data.name===name).id;a.equal(revision,1);a.equal(exercises.find(x=>x.id===uuid(101)).data.how,'My own words');a.ok(!f.stored(TABLES).includes('Sample'),'nothing readable is left');
 a.deepEqual(step.spares.map(x=>[x.exerciseId,x.group,x.quieterOf]),[[uuid(101),'strength',null],[idOf('Sample jump'),'cardio',null],[idOf('Sample quiet'),'cardio',idOf('Sample jump')]]);a.deepEqual(step.grows,[{exerciseId:uuid(102),from:'2026-03-04',addS:10,everyWeeks:2,capS:90}]);
 // A later file adds to the lists. A line that grows already keeps its first day.
 f.today='2026-05-04';await leave(f,{spares:[spare('Sample new')],grows:[grow('Sample walk',{capS:120})]},{id});a.equal((await take()).status,200);const later=(await f.base()).step;a.deepEqual([later.spares.length,later.grows],[4,[{...step.grows[0],capS:120}]]);
});
test('a file of spare exercises that is wrong names its place, stores nothing and says nothing of itself',async t=>{
 const f=await fixture(t),id=uuid(5),secret='Secret',put=file=>f.db.prepare('INSERT OR REPLACE INTO wellness_workout_waiting VALUES(?,?,?,?,?)').run('owner',f.one,id,Buffer.byteLength(JSON.stringify(file)),JSON.stringify(file));
 for(const [file,place,field] of [[{spares:[]},'file',''],[{spares:[],grows:[]},'file',''],[{spares:[spare(secret)],grows:[],plan:null},'file',''],[{spares:{},grows:[]},'file','spares'],[{spares:[spare('Sample one'),spare(secret,{group:'other'})],grows:[]},'spare 2','group'],[{spares:[spare(secret,{part:'toe'})],grows:[]},'spare 1','part'],
  [{spares:[{...spare(secret),exercise:{...exercise(secret),unit:'miles'}}],grows:[]},'spare 1, exercise','unit'],[{spares:[spare(secret,{quieterOf:'Nobody'})],grows:[]},'spare 1','quieterOf'],[{spares:[spare(secret,{quieterOf:secret})],grows:[]},'spare 1','quieterOf'],[{spares:[spare(secret),spare(secret.toLowerCase())],grows:[]},'spare 2, exercise','name'],
  [{spares:[],grows:[grow(secret)]},'grow 1','exercise'],[{spares:[spare(secret)],grows:[grow(secret)]},'grow 1','exercise'],[{spares:[],grows:[grow(secret,{everyWeeks:0})]},'grow 1','everyWeeks'],[{spares:[],grows:[{...grow(secret),note:''}]},'grow 1','']]){
  put(file);const kept=f.stored(TABLES),{waitingSpares}=await f.base(),refused=await f.put({command:'import-waiting-spares',profileId:f.one,id});
  a.deepEqual([waitingSpares,refused.status,refused.error.place],[{id,wrong:{place,field}},400,place],place+' '+field);a.ok(!JSON.stringify([waitingSpares,refused]).includes(secret));a.equal(f.stored(TABLES),kept);
 }
});
test('the operator script writes the whole file safely, in parts that D1 accepts, and refuses what the app would',async t=>{
 const f=await fixture(t),name=i=>"It's "+i+" \u0c95\u{1f3cb} \"; DROP TABLE x; --",file={exercises:Array.from({length:40},(_,i)=>({...paced(name(i)),how:"Don't.\n".repeat(150)+'\u0c95'.repeat(140)})),plan:planFile({templates:[fileTemplate("O'A",fileLine(name(1)))],week:Array(7).fill(null)})};
 const {sql:text,counts}=await leave(f,file,{id:uuid(5)}),statements=text.split(/;\n(?=INSERT |UPDATE |$)/).filter(Boolean),row=()=>f.db.prepare('SELECT * FROM wellness_workout_waiting').get();
 a.ok(counts.bytes>60000&&statements.length>1&&statements.length===counts.statements,JSON.stringify(counts));a.ok(statements.every(x=>Buffer.byteLength(x)<100000));a.deepEqual(JSON.parse(row().file),file);a.equal(Buffer.byteLength(row().file),row().bytes);a.equal((await f.base()).waiting.wrong,null);
 // A file that arrived in part is no file yet. Leaving it again puts it right.
 f.db.exec('DELETE FROM wellness_workout_waiting');f.db.exec(statements[0]);a.ok(!('waiting' in await f.base()));f.db.exec(text);a.equal((await f.put({command:'import-waiting-plan',profileId:f.one,id:uuid(5),expected:0})).status,200);a.equal((await f.base()).exercises.length,40);
 await a.rejects(leave(f,{exercises:[],plan:planFile({week:['Secret']})}),error=>/plan, field "week"/.test(error.message)&&!error.message.includes('Secret'));await a.rejects(leave(f,file,{owner:"o' OR 1"}),/owner id/);
 await a.rejects(leave(f,waitingFile('Sample one','Sample two'),{profile:'nobody'}),/FOREIGN KEY/);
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
 const before=f.stored(old),schema=()=>JSON.stringify(f.db.prepare("SELECT * FROM sqlite_schema WHERE tbl_name NOT IN('wellness_workout','wellness_workout_waiting','wellness_workout_waiting_picture')").all().map(({rootpage,...x})=>x)),objects=schema();
 a.equal(await f.save('save-plan',{plan:plan()}),503);a.equal(f.stored(old),before);
 f.db.exec(sql(WORKOUTS));a.equal(schema(),objects);a.equal(f.stored(old),before);await works();
 a.deepEqual(await f.base(),{state:'ready',profileId:f.one,plan:null,exercises:[]});
 // Any other failure is an error, never "not set up".
 f.db.exec('ALTER TABLE wellness_workout RENAME COLUMN sealed TO other');a.equal((await f.get('/'+f.one+'/workouts')).status,503);
});
test('a month is read in order, stairs keep a total a day, and each takes few trips',async t=>{
 const f=await fixture(t),dates=['2026-03-02','2026-01-31','2026-02-10','2026-03-01'];
 for(const [i,date] of dates.entries())a.equal(await f.save('save-session',{id:uuid(9-i),data:session(date,[set('done',9)])}),200);
 a.equal(await f.save('save-stairs',{date:'2026-03-03',climbs:2}),200);a.equal(await f.save('save-stairs',{date:'2026-03-01',climbs:4},1),200);
 a.equal(await f.save('save-stairs',{date:'2026-03-03',climbs:5},2),200);a.equal(await f.save('save-stairs',{date:'2026-03-01',climbs:0},3),200);
 f.trips=0;const {data}=await f.months('2026-03_2026-03');a.equal(f.trips,1);
 a.deepEqual(data.sessions.map(x=>x.data.date),['2026-03-01','2026-03-02']);a.deepEqual(data.stairs,[{month:'2026-03',revision:4,days:[{date:'2026-03-03',climbs:5}]}]);
 // A date corrected into another month moves the workout there.
 f.trips=0;a.equal(await f.save('save-session',{id:uuid(8),data:session('2026-02-28',[set('done',9)])},1),200);a.equal(f.trips,2);
 a.deepEqual((await f.months('2026-01_2026-01')).data.sessions,[]);
 for(const range of ['2026-03_2026-02','2026-02_2026-03','2026-13_2026-13'])a.equal((await f.months(range)).status,400,range);
 a.equal((await f.get('/'+f.one+'/workouts/2026-03')).status,404);
});
test('a full store is refused by name, and years of plan changes still fit',async t=>{
 const f=await fixture(t);const most=Number(/length\(sealed\) BETWEEN 40 AND (\d+)\)/.exec(sql(WORKOUTS))[1]);a.ok(most>=3*MAX_SEALED_WORKOUT&&most<1999000,'room for later fields, within a row of D1');
 const fill=(kind,count,month)=>f.db.prepare("WITH RECURSIVE n(i) AS(SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO wellness_workout SELECT 'owner',?,?,'x'||i,?,1,? FROM n").run(count,f.one,kind,month,'x'.repeat(40));
 fill('workout-exercise',199,null);a.equal(await f.save('save-exercise',{id:uuid(101),data:exercise('Sample')}),200);
 a.equal(await f.save('save-exercise',{id:uuid(102),data:exercise('Sample')}),409);a.equal(await f.save('save-exercise',{id:uuid(101),data:exercise('Edited')},1),200,'a full list can still be edited');
 fill('workout-session',100,'2026-02');a.equal(await f.save('save-session',{id:uuid(1),data:session('2026-02-01',[])}),409);a.equal(await f.save('save-session',{id:uuid(1),data:session('2026-03-01',[])}),200);
 f.db.exec("DELETE FROM wellness_workout WHERE id GLOB 'x*'");
 // Seven workouts with long names, changed on seventy days.
 const big=n=>{const templates=Array.from({length:7},(_,i)=>({...template(uuid(i),'Sample workout with a long name '+i),lines:Array(8).fill(line(1+n%3))}));return {templates,week:templates.map(x=>x.id),buildUp:null};};
 for(let i=0;i<70;i++){f.today=new Date(Date.UTC(2026,2,4+i)).toISOString().slice(0,10);a.equal(await f.save('save-plan',{plan:big(i)},i),200,String(i));}
 const {data}=(await f.base()).plan;a.equal(data.versions.length,60);a.deepEqual(plannedOn(data,'2026-05-11'),{kind:'workout',templateId:uuid(0),name:'Sample workout with a long name 0',sets:24});
});
test('a plan that differs every week keeps saving, and only its oldest versions go',async t=>{
 const f=await fixture(t),long=n=>'\u0c95'.repeat(n),lines=Array(24).fill(line(3,{name:long(80),note:long(120)})),weekly=n=>{const templates=Array.from({length:14},(_,i)=>({...template(uuid(i),long(74)+' '+n+' '+i),lines}));return {templates,week:templates.slice(0,7).map(x=>x.id),buildUp:null};};
 const dates=Array.from({length:62},(_,i)=>new Date(Date.UTC(2026,2,4+7*i)).toISOString().slice(0,10));
 for(const [i,date] of dates.entries()){f.today=date;a.equal(await f.save('save-plan',{plan:weekly(i)},i),200,date);}
 const {data}=(await f.base()).plan,kept=data.versions.length;a.ok(kept>30&&kept<60,String(kept));
 a.deepEqual(data.versions.map(x=>x.from),dates.slice(-kept));a.equal(data.versions[0].week[2].name,long(74)+' '+(62-kept)+' 2');a.equal(plannedOn(data,dates.at(-kept)).name,long(74)+' 61 2','shown under the present name');
});
test('a week counts confirmed work only, against what was planned at the time',()=>{
 const content={...plan(),versions:nextVersions(null,plan(),'2026-03-04')},saved=(n,...rest)=>({id:uuid(n),revision:1,data:session(...rest)});
 const sessions=[saved(1,'2026-03-02',[set('done',12),set('done',12)]),saved(2,'2026-03-04',[set('done',9),set('open')],{status:'open',minutes:null}),saved(3,'2026-03-06',[set('open'),set('skipped')]),saved(4,'2026-02-25',[set('done',10),set('done',10)],{minutes:15})];
 const week=summariseWeek({plan:content,sessions,stairs:[{date:'2026-03-05',climbs:3},{date:'2026-03-09',climbs:9}],day:'2026-03-05',today:'2026-03-05'});
 const {more,...counts}=week;
 // Monday was before the first plan, so it is not known to have been planned. Friday has nothing confirmed.
 a.deepEqual(counts,{from:'2026-03-02',to:'2026-03-08',planned:2,plannedSoFar:1,kept:1,workouts:2,full:1,extras:0,sets:3,exercises:1,climbed:{climbs:3,steps:0,known:0},minutes:20,kcal:null});
 const counted=sessions.map(({data,...x},i)=>({...x,data:{...data,energy:{kcal:[40,10,500,900][i],method:1}}}));a.equal(summariseWeek({plan:content,sessions:counted,stairs:[],day:'2026-03-05',today:'2026-03-05'}).kcal,50,'the one with nothing confirmed and the week before are left out');
 const beside=summariseWeek({plan:content,sessions,stairs:[],day:'2026-03-05',today:'2026-03-05',extra:({date})=>date==='2026-03-04'});a.deepEqual([beside.kept,beside.workouts,beside.extras,beside.sets,beside.minutes],[0,1,1,3,20],'an extra keeps no planned day, and its work counts');
 a.deepEqual(more,[],'the latest total, 9, is not more than 20');
 a.deepEqual(exerciseHistory(sessions,uuid(101)).map(x=>[x.date,x.total]),[['2026-02-25',20],['2026-03-02',24],['2026-03-04',9]]);
 const better=summariseWeek({plan:null,sessions:sessions.filter(x=>x.id!==uuid(2)),stairs:[],day:'2026-03-02',today:'2026-03-05'});
 a.deepEqual([better.planned,better.kept,better.more.map(x=>[x.before.total,x.now.total])],[null,0,[[20,24]]]);
});
test('more than last time compares a workout with itself, also when another one has its name',()=>{
 const saved=(n,date,reps,templateId,name='Same name')=>({id:uuid(n),revision:1,data:{...session(date,[set('done',reps)]),templateId,name}}),named=(...ids)=>({...plan(),versions:[],templates:ids.map(id=>({...plan().templates[0],id,name:'Same name'}))});
 const more=(content,...sessions)=>summariseWeek({plan:content,sessions,stairs:[],day:'2026-03-09',today:'2026-03-15'}).more.map(x=>[x.before.total,x.now.total]),now=saved(3,'2026-03-10',12,'t1'),own=saved(1,'2026-03-03',10,'t1'),other=saved(2,'2026-03-05',5,'t2');
 a.deepEqual(more(named('t1','t2'),own,other,now),[[10,12]],'not with the later one of the same name');
 a.deepEqual(more(named('t1','t2'),other,now),[],'it was not done the week before');
 a.deepEqual(more(named('t1'),other,now),[[5,12]],'made anew under its old name');
 a.deepEqual(more(named('t1','t2'),own,other,{...now,data:{...now.data,templateId:null}}),[],'the name could mean either');
});
// A workout for every day: exercises, one workout and how long it usually takes.
const dailyFile=(more,...names)=>({exercises:names.map(paced),daily:{workout:{...fileTemplate('Evening stretches',...names.map(name=>fileLine(name))),steady:true},minutes:15,...more}});
test('a workout for every day that waits is added once, sealed and for its own profile, and everything else stays',async t=>{
 const f=await fixture(t),id=uuid(5),take=(more,key)=>f.put({command:'import-waiting-daily',profileId:f.one,id,...more},key),file=dailyFile({},'sample  ONE','Sample two'),mine={...plan(),buildUp:{from:'2026-03-02',stages:[stage(null,3,null)]}};
 await f.save('save-exercise',{id:uuid(101),data:{...paced('Sample one'),how:'My own words'}});await f.save('save-plan',{plan:mine});const {counts}=await leave(f,file,{id});a.deepEqual([counts.exercises,counts.workouts,counts.lines],[2,1,2]);
 // Data of before this has no word of it, and only the own profile hears that something waits.
 const base=await f.base();a.deepEqual([base.waitingDaily,'waiting' in base,'daily' in base,'waitingDaily' in await f.base(f.two)],[{id,wrong:null},false,false,false]);
 const before=f.stored(TABLES),same=()=>a.equal(f.stored(TABLES),before);
 for(const more of [{profileId:f.two},{id:uuid(6)}])a.equal((await take(more)).status,404);a.equal((await f.put({command:'import-waiting-plan',profileId:f.one,id,expected:1})).status,400);same();
 // The plan, or the file, changes between the check and the write: nothing of it is stored.
 for(const sql of ["UPDATE wellness_workout SET revision=revision+1 WHERE kind='workout-plan'",'DELETE FROM wellness_workout_waiting']){let changed;const rows=f.db.prepare('SELECT * FROM wellness_workout').all();f.beforeWrite=()=>{f.db.exec(sql);changed=f.stored(TABLES);};a.equal((await take()).status,503);a.equal(f.stored(TABLES),changed);
  f.db.exec('DELETE FROM wellness_workout');for(const row of rows)f.db.prepare('INSERT INTO wellness_workout VALUES(?,?,?,?,?,?,?)').run(...Object.values(row));if(!f.db.prepare('SELECT 1 FROM wellness_workout_waiting').get())await leave(f,file,{id});}
 a.deepEqual((await take({},'first')).data.imported,{added:1,duplicates:1,conflicts:0});a.deepEqual((await take({},'first')).data,{saved:true},'the reply was lost');a.equal((await take()).status,404);a.ok(!f.stored(TABLES).includes('Sample'),'nothing readable is left');
 const after=await f.base(),{templates,week,buildUp}=after.plan.data,added=templates[2];
 a.deepEqual([templates.slice(0,2),week,buildUp,after.exercises.length,after.exercises.find(x=>x.id===uuid(101)).data.how],[mine.templates,mine.week,mine.buildUp,2,'My own words']);
 a.deepEqual([added.name,added.steady,added.lines[0].exerciseId],['Evening stretches',true,uuid(101)]);a.deepEqual(after.daily,{revision:1,spans:[{templateId:added.id,minutes:15,from:'2026-03-04',to:null}]});
 // The same file once more adds nothing, and only the length can change.
 await leave(f,dailyFile({minutes:25},'Sample one','Sample two'),{id});a.deepEqual((await take()).data.imported,{added:0,duplicates:2,conflicts:0});
 const again=await f.base();a.deepEqual([again.plan,again.exercises],[after.plan,after.exercises]);a.deepEqual(again.daily,{revision:2,spans:[{...after.daily.spans[0],minutes:25}]});a.ok(!('daily' in await f.base(f.two)));
 // A profile without a plan gets one with nothing in its week.
 await leave(f,file,{id,profile:f.two});a.equal((await take({profileId:f.two})).status,200);const other=await f.base(f.two);a.deepEqual([other.plan.data.templates.length,other.plan.data.week,other.daily.spans[0].templateId===other.plan.data.templates[0].id],[1,Array(7).fill(null),true]);
});
test('a file with a workout for every day that is wrong names its place, stores nothing and says nothing of itself',async t=>{
 const f=await fixture(t),id=uuid(5),secret='Secret',put=file=>f.db.prepare('INSERT OR REPLACE INTO wellness_workout_waiting VALUES(?,?,?,?,?)').run('owner',f.one,id,Buffer.byteLength(JSON.stringify(file)),JSON.stringify(file)),good=dailyFile({},secret);
 await f.save('save-plan',{plan:{...plan(),templates:[...plan().templates,...['t3','t4'].map(id=>template(id,'Twice'))]}});
 for(const [file,place,field] of [[{...good,plan:null},'file',''],[{exercises:[],daily:null},'daily',''],[dailyFile({minutes:0},secret),'daily','minutes'],[dailyFile({extra:1},secret),'daily',''],[dailyFile({workout:fileTemplate(secret)},secret),'workout 1','lines'],[dailyFile({workout:fileTemplate(secret,fileLine('Nobody'))},secret),'workout 1, line 1','exercise'],[dailyFile({workout:fileTemplate('twice',fileLine(secret))},secret),'workout 1','name']]){
  put(file);const kept=f.stored(TABLES),{waitingDaily}=await f.base(),refused=await f.put({command:'import-waiting-daily',profileId:f.one,id});
  a.deepEqual([waitingDaily,refused.status,refused.error.place],[{id,wrong:{place,field}},400,place],place+' '+field);a.ok(!JSON.stringify([waitingDaily,refused]).includes(secret));a.equal(f.stored(TABLES),kept);
 }
});
// New names for workouts: only the names change, whatever points to a workout by its id.
const renames=(...pairs)=>({names:pairs.map(([from,to])=>({from,to}))});
test('new names that wait change names only, once, with the way back, and never a plan that changed meanwhile',async t=>{
 const f=await fixture(t),id=uuid(5),take=(more,key)=>f.put({command:'import-waiting-names',profileId:f.one,id,...more},key),file=renames(['sample  A','Sample Strength'],['Sample B','Sample Strength']),before={...plan(),buildUp:{from:'2026-03-02',stages:[stage(null,3,null)]}},harder=plan(5);
 // Without a plan the file waits, and nothing says a word of it.
 await leave(f,file,{id});let base=await f.base();a.deepEqual([base.plan,'waiting' in base,'waitingNames' in base],[null,false,false]);a.equal((await take()).status,404);
 await f.save('save-plan',{plan:before});await f.save('save-daily',{mark:{templateId:'t2',minutes:15}});await f.save('save-session',{id:uuid(1),data:session('2026-03-04',[set('done',9)])});f.today='2026-03-05';
 a.equal((await f.put({command:'raise-workout-plan',profileId:f.one,plan:harder,refused:[],expected:1,stepExpected:0})).status,200);
 base=await f.base();a.deepEqual(base.waitingNames,{id,wrong:null});a.equal((await take({profileId:f.two})).status,404);a.equal((await take({id:uuid(6)})).status,404);
 // Another device changes the plan or its way back between the check and the write: nothing of the file is stored.
 for(const kind of ['workout-plan','workout-step']){let changed;f.beforeWrite=()=>{f.db.exec("UPDATE wellness_workout SET revision=revision+1 WHERE kind='"+kind+"'");changed=f.stored(TABLES);};a.equal((await take()).status,503);a.equal(f.stored(TABLES),changed);f.db.exec("UPDATE wellness_workout SET revision=revision-1 WHERE kind='"+kind+"'");}
 const rows=()=>JSON.stringify(f.db.prepare("SELECT * FROM wellness_workout WHERE kind IN ('workout-session','workout-daily')").all()),others=rows(),named=({templates,...rest})=>({...rest,templates:templates.map(x=>({...x,name:'Sample Strength'}))}),input=async()=>{const {versions:_,...rest}=(await f.base()).plan.data;return rest;};
 a.equal((await take({},'first')).status,200);a.deepEqual((await take({},'first')).data,{saved:true},'the reply was lost');a.equal((await take()).status,404);a.equal(rows(),others);a.ok(!f.stored(TABLES).includes('Strength'),'nothing readable is left');
 a.deepEqual(await input(),named(harder));base=await f.base();a.deepEqual([base.plan.revision,base.step.back],[3,{changedOn:'2026-03-05',planRevision:3,workouts:['t1','t2']}]);
 const monday=plannedOn(base.plan.data,'2026-03-09'),friday=base.plan.data.versions[0].week[4];a.deepEqual([monday.name,friday.name],['Sample Strength','Sample B']);
 // The same file once more changes nothing and goes.
 await leave(f,file,{id});a.equal((await take()).status,200);const again=await f.base();a.deepEqual([again.plan,again.step,'waitingNames' in again],[base.plan,base.step,false]);
 a.equal((await f.put({command:'restore-workout-plan',profileId:f.one,expected:3,stepExpected:2})).status,200);a.deepEqual(await input(),named(before),'back to the numbers from before, under the new names');
});
test('a file with new names that is wrong names its place, changes nothing and says nothing of itself',async t=>{
 const f=await fixture(t),id=uuid(5),secret='Secret',put=file=>f.db.prepare('INSERT OR REPLACE INTO wellness_workout_waiting VALUES(?,?,?,?,?)').run('owner',f.one,id,Buffer.byteLength(JSON.stringify(file)),JSON.stringify(file)),good=['Sample A',secret];
 await f.save('save-plan',{plan:{...plan(),templates:[...plan().templates,...['t3','t4'].map(id=>template(id,'Twice'))]}});
 for(const [file,place,field] of [[{...renames(good),plan:null},'file',''],[renames(),'file','names'],[renames(...Array.from({length:15},(_,i)=>['Sample '+i,secret])),'file','names'],[renames(good,['Sample B','x'.repeat(81)]),'name 2','to'],[renames(good,['sample a','Other']),'name 2','from'],[renames(good,['Nobody','Other']),'name 2','from'],[renames(good,['twice','Other']),'name 2','from'],
  // One after the other, the same file a second time would rename again.
  [renames(['Sample A','Sample B'],['Sample B',secret]),'name 1','to']]){
  put(file);const kept=f.stored(TABLES),{waitingNames}=await f.base(),refused=await f.put({command:'import-waiting-names',profileId:f.one,id});
  a.deepEqual([waitingNames,refused.status,refused.error.place],[{id,wrong:{place,field}},400,place],place+' '+field);a.ok(!JSON.stringify([waitingNames,refused]).includes(secret));a.equal(f.stored(TABLES),kept);
 }
});
// Changes to exercises: a new name, or another one in the same places of the plan. "Sample lift" stands in a warm-up that
// gets longer, in a circuit and in a second workout.
const changesFile=(...changes)=>({changes}),swap=(name,by,more)=>({replace:name,with:{...exercise(by),unit:'seconds',side:'side',target:{sets:9,low:20,high:25,loadG:null},restS:15,...more}});
const lifted=(sets=2)=>{const own={exerciseId:uuid(102),name:'Sample lift'},held=(n,more)=>({...timed('c1',n),...more});return {...plan(),templates:[{...template('t1','Sample A'),lines:[line(1,{...own,unit:'seconds',target:{sets:1,low:40,high:50,loadG:null},...setting('warm-up'),note:'Slowly'}),line(sets,{name:'Sample pull'}),held(2),held(2,{...own,note:'Last'})],circuits:[circuit]},{...template('t2','Sample B'),lines:[line(sets,own)]}],buildUp:{from:'2026-03-02',stages:[stage(null,3,3)]}};};
async function changing(t){
 const f=await fixture(t),id=uuid(5),more={unit:'seconds'};
 for(const [n,name] of [[101,'Sample pull'],[102,'Sample lift'],[103,'Sample other']])await f.save('save-exercise',{id:uuid(n),data:{...exercise(name),...more}});
 await f.save('save-plan',{plan:lifted()});await f.save('save-daily',{mark:{templateId:'t2',minutes:15}});await f.save('save-session',{id:uuid(1),data:session('2026-03-04',[set('done',9),set('open')],{status:'open'},{exerciseId:uuid(102),name:'Sample lift'})});
 await leave(f,{spares:[spare('Sample lift')],grows:[grow('Sample lift')]},{id});a.equal((await f.put({command:'import-waiting-spares',profileId:f.one,id})).status,200);
 a.equal((await f.put({command:'raise-workout-plan',profileId:f.one,plan:lifted(5),refused:[],expected:1,stepExpected:1})).status,200);f.today='2026-04-01';
 return {f,id,take:(more,key)=>f.put({command:'import-waiting-changes',profileId:f.one,id,...more},key)};
}
test('changes to exercises that wait reach every line, the way back and the longer warm-up, once, and no logged workout',async t=>{
 const {f,id,take}=await changing(t),file=changesFile({rename:'sample  PULL',to:'Sample row'},swap('Sample lift','Sample tilt')),input=async()=>{const {versions:_,...rest}=(await f.base()).plan.data;return rest;};
 const {counts}=await leave(f,file,{id});a.deepEqual([counts.renamed,counts.replaced],[1,1]);const base=await f.base();a.deepEqual([base.waitingChanges,'waiting' in base],[{id,wrong:null},false]);a.equal((await take({profileId:f.two})).status,404);a.equal((await take({id:uuid(6)})).status,404);
 // Another device changes one of the records between the check and the write: nothing of the file is stored.
 for(const kind of ['workout-plan','workout-step','workout-exercise']){let changed;f.beforeWrite=()=>{f.db.exec("UPDATE wellness_workout SET revision=revision+1 WHERE kind='"+kind+"'");changed=f.stored(TABLES);};a.equal((await take()).status,503);a.equal(f.stored(TABLES),changed);f.db.exec("UPDATE wellness_workout SET revision=revision-1 WHERE kind='"+kind+"'");}
 const rows=()=>JSON.stringify(f.db.prepare("SELECT * FROM wellness_workout WHERE kind IN ('workout-session','workout-daily')").all()),others=rows();
 a.equal((await take({},'first')).status,200);a.deepEqual((await take({},'first')).data,{saved:true},'the reply was lost');a.equal((await take()).status,404);a.equal(rows(),others);a.ok(!f.stored(TABLES).includes('Sample'),'nothing readable is left');
 const after=await f.base(),by=name=>after.exercises.find(x=>x.data.name===name),tilt=by('Sample tilt').id,of=(plan,sets)=>{const [one,two]=plan.templates,own={exerciseId:tilt,name:'Sample tilt',side:'side',restS:15},seconds=sets=>({sets,low:20,high:25,loadG:null});return {...plan,templates:[{...one,lines:[{...one.lines[0],...own,target:seconds(1)},...one.lines.slice(1,3),{...one.lines[3],...own}].map(x=>x.exerciseId===uuid(101)?{...x,name:'Sample row'}:x)},{...two,lines:[{...two.lines[0],...own,unit:'seconds',target:seconds(sets)}]}]};};
 a.deepEqual([after.exercises.length,by('Sample row').id,by('Sample row').revision,by('Sample lift').id,by('Sample lift').revision],[4,uuid(101),2,uuid(102),1]);a.deepEqual(await input(),of(lifted(5),5));
 a.deepEqual([after.plan.revision,after.step.back.planRevision,after.step.refused],[3,3,[uuid(102)]],'the old one is not offered again');a.deepEqual(after.step.grows,[{exerciseId:tilt,from:'2026-04-01',addS:10,everyWeeks:2,capS:90}]);
 // The same file once more changes nothing and goes.
 const kept=()=>JSON.stringify(f.db.prepare('SELECT * FROM wellness_workout ORDER BY kind,id').all()),before=kept();f.today='2026-05-01';await leave(f,file,{id});a.equal((await take()).status,200);a.equal(kept(),before);a.ok(!('waitingChanges' in await f.base()));
 a.equal((await f.put({command:'restore-workout-plan',profileId:f.one,expected:3,stepExpected:3})).status,200);a.deepEqual(await input(),of(lifted(),2),'back to the numbers from before, with the same changes');
 // An exercise that has the name of the new one is used as it is.
 await leave(f,changesFile(swap('Sample tilt','sample OTHER',{how:'Not mine'})),{id});a.equal((await take()).status,200);const last=await f.base();a.deepEqual([last.exercises.length,last.exercises.find(x=>x.id===uuid(103)).revision,last.plan.data.templates[1].lines[0].exerciseId],[4,1,uuid(103)]);
});
test('a file with changes to exercises that is wrong names its place, changes nothing and says nothing of itself',async t=>{
 const {f,id,take}=await changing(t),secret='Secret',put=file=>f.db.prepare('INSERT OR REPLACE INTO wellness_workout_waiting VALUES(?,?,?,?,?)').run('owner',f.one,id,Buffer.byteLength(JSON.stringify(file)),JSON.stringify(file)),good={rename:'Sample pull',to:secret};
 for(const n of [104,105])await f.save('save-exercise',{id:uuid(n),data:exercise('Twice')});
 for(const [changes,place,field] of [[[],'file','changes'],[[good,{rename:'Sample lift',to:'x'.repeat(81)}],'change 2','to'],[[{...good,note:''}],'change 1',''],[[{rename:'Nobody',to:secret}],'change 1','rename'],[[{rename:'Twice',to:secret}],'change 1','rename'],[[{rename:'Sample pull',to:'sample LIFT'}],'change 1','to'],
  [[good,swap('Nobody',secret+' two')],'change 2','replace'],[[swap('Sample lift',secret,{unit:'miles'})],'change 1, with','unit'],[[swap('Sample lift','twice')],'change 1, with','name'],[[swap('Sample lift','Sample lift')],'change 1, with','name'],
  // One after the other, the same file a second time would change more.
  [[good,swap(secret,'Sample new')],'change 2','replace']]){
  put({changes});const kept=f.stored(TABLES),{waitingChanges}=await f.base(),refused=await take();
  a.deepEqual([waitingChanges,refused.status,refused.error.place],[{id,wrong:{place,field}},400,place],place+' '+field);a.ok(!JSON.stringify([waitingChanges,refused]).includes(secret));a.equal(f.stored(TABLES),kept);
 }
});
// Lines of an exercise in the workouts of the week. "Sample hop" is twice in the first one, and its main part ends with a circuit.
// The third workout is the one for every day, which the week does not plan.
const hop=(sets,section)=>line(sets,{exerciseId:uuid(102),name:'Sample hop',...setting(section)}),tug=line(3,{exerciseId:uuid(103),name:'Sample tug',load:'weight',target:target(3,4000),...setting('main'),restS:25,note:'Own note'});
const lined=()=>({templates:[{...template('t1','Sample A'),lines:[hop(1,'warm-up'),hop(3,'main'),{...timed('c1'),section:'main'},{...timed('c1'),section:'main'},line(1,setting('stretch'))],circuits:[circuit]},{...template('t2','Sample B'),lines:[hop(1,'warm-up'),tug]},{...template('t3','Sample daily'),lines:[hop(1,'warm-up'),hop(1,'main')]}],week:['t1','t2',null,'t1',null,null,'rest'],buildUp:null});
const edits=()=>changesFile({setsOf:'Sample hop',section:'warm-up',sets:2},{remove:'sample HOP',section:'warm-up',beside:'main'},{setsOf:'Sample hop',section:'main',sets:2},{add:'Sample tug',section:'main',target:{sets:2,low:6,high:8}});
async function lining(t,plan=lined()){
 const f=await fixture(t),id=uuid(5);for(const [n,name] of [[101,'Sample move'],[102,'Sample hop'],[103,'Sample tug']])await f.save('save-exercise',{id:uuid(n),data:exercise(name)});
 a.equal(await f.save('save-plan',{plan}),200);await f.save('save-daily',{mark:{templateId:'t3',minutes:15}});
 return {f,id,take:()=>f.put({command:'import-waiting-changes',profileId:f.one,id})};
}
test('lines that a changes file adds, removes or counts anew reach each workout of the week once, and no circuit or daily workout',async t=>{
 const {f,id,take}=await lining(t),kept=()=>JSON.stringify(f.db.prepare('SELECT * FROM wellness_workout ORDER BY kind,id').all()),{templates:[one,two,daily]}=lined();
 await f.save('save-session',{id:uuid(1),data:session('2026-03-04',[set('open')],{status:'open'},{exerciseId:uuid(102),name:'Sample hop'})});const sessions=()=>JSON.stringify(f.db.prepare("SELECT * FROM wellness_workout WHERE kind IN ('workout-session','workout-daily')").all()),others=sessions();
 a.equal((await f.put({command:'raise-workout-plan',profileId:f.one,plan:lined(),refused:[],expected:1,stepExpected:0})).status,200);
 const {counts}=await leave(f,edits(),{id});a.deepEqual([counts.renamed,counts.added,counts.removed,counts.sets],[0,1,1,2]);a.equal((await take()).status,200);
 const wanted=[{...one,lines:[hop(2,'main'),one.lines[2],one.lines[3],{...tug,target:{sets:2,low:6,high:8,loadG:4000},note:''},one.lines[4]]},{...two,lines:[hop(2,'warm-up'),tug]},daily],after=await f.base();
 a.deepEqual([after.plan.data.templates,after.plan.revision,after.step.back.planRevision],[wanted,3,3]);a.equal(sessions(),others);
 const before=kept();await leave(f,edits(),{id});a.equal((await take()).status,200);a.equal(kept(),before,'the same file once more');
 a.equal((await f.put({command:'restore-workout-plan',profileId:f.one,expected:3,stepExpected:2})).status,200);a.deepEqual((await f.base()).plan.data.templates,wanted,'the way back has the same changes');
});
test('an added line stays out of a workout that has the exercise in unless, also the second time and beside a remove',async t=>{
 const {f,id,take}=await lining(t),[,remove,,add]=edits().changes,{templates:[one,two,daily]}=lined(),put=changes=>leave(f,changesFile(...changes),{id}),rest=exercise('Sample rest');await f.save('save-exercise',{id:uuid(104),data:rest});
 const held={add:'Sample rest',section:'main',target:{sets:2,low:6,high:8},unless:'sample TUG'},file=[remove,held],own=line(2,{exerciseId:uuid(104),name:'Sample rest',unit:rest.unit,side:rest.side,load:rest.load,pace:rest.pace,restS:rest.restS,target:{...held.target,loadG:rest.target.loadG},...setting('main')});
 await put(file);a.equal((await take()).status,200);const after=await f.base();a.deepEqual(after.plan.data.templates,[{...one,lines:[...one.lines.slice(1,4),own,one.lines[4]]},two,daily]);
 await put(file);a.equal((await take()).status,200);a.deepEqual((await f.base()).plan,after.plan,'the same file once more');
 for(const [changes,at] of [[[{...held,unless:'Nobody'}],1],[[{...held,unless:'sample  REST'}],1],[[{...held,unless:null}],1],[[held,add],1],[[{rename:'Sample tug',to:'Sample pull'},held],2]]){
  const text=JSON.stringify({changes});f.db.prepare('INSERT OR REPLACE INTO wellness_workout_waiting VALUES(?,?,?,?,?)').run('owner',f.one,id,Buffer.byteLength(text),text);
  a.deepEqual([(await f.base()).waitingChanges,(await take()).status],[{id,wrong:{place:'change '+at,field:'unless'}},400]);
 }
});
test('a changes file whose lines do not fit, or contradict each other, changes nothing',async t=>{
 const full=lined();full.templates[0]={...template('t1','Sample A'),lines:Array.from({length:24},()=>line())};
 const {f,id,take}=await lining(t,full),[sets,remove,,add]=edits().changes;
 for(const [changes,place,field] of [[[sets,add],'change 2','add'],[[{...add,add:'Nobody'}],'change 1','add'],[[{...add,target:{...add.target,loadG:null}}],'change 1','target'],[[{...remove,beside:'warm-up'}],'change 1','beside'],[[sets,{...sets,sets:3}],'change 2','setsOf'],[[sets,{rename:'Sample hop',to:'Sample skip'}],'change 1','setsOf']]){
  const file=JSON.stringify({changes});f.db.prepare('INSERT OR REPLACE INTO wellness_workout_waiting VALUES(?,?,?,?,?)').run('owner',f.one,id,Buffer.byteLength(file),file);
  const kept=f.stored(TABLES),{waitingChanges}=await f.base(),refused=await take();a.deepEqual([waitingChanges,refused.status,f.stored(TABLES)],[{id,wrong:{place,field}},400,kept],place+' '+field);
 }
});
// Own times in a circuit and the steps in one climb. The record beside the plan or the workout holds them, and without it
// everything is what an earlier release reads.
const aside="DELETE FROM wellness_workout WHERE kind='workout-amounts'",climbing=(steps,sets=1)=>line(sets,{exerciseId:uuid(103),name:'Sample stairs',unit:'climbs',...setting('stairs'),target:{sets,low:2,high:3,loadG:null,...(steps?{steps}:{})}});
const numbered=(own=45,steps=20)=>({...plan(),templates:[{...template('t1','Sample A'),lines:[line(),timed('c1'),{...timed('c1'),target:{sets:2,low:own,high:own,loadG:null}},climbing(steps)],circuits:[circuit]},template('t2','Sample B')]});
test('own times and steps are stored beside a plan and a workout that an earlier release can read',async t=>{
 const f=await fixture(t),data=(await f.save('save-plan',{plan:numbered()}),(await f.base()).plan.data);a.deepEqual(data.templates,numbered().templates);
 const climb=steps=>({...set('done',3),...(steps?{steps}:{})}),did=(...sets)=>session('2026-03-04',sets,{},{...climbing(20),note:'',lineNote:''}),months=async()=>(await f.months('2026-03_2026-03')).data.sessions.map(x=>x.data);
 const saved=(({note:_,...rest})=>rest)({...did(climb(20),climb(25),set('open')),note:''}),logged={...saved,note:''};a.equal(await f.save('save-session',{id:uuid(1),data:logged}),200);a.deepEqual(await months(),[logged]);
 a.ok(!f.stored(TABLES).includes('steps'));
 // Another number in the plan never changes a workout. The way back of a harder plan has the numbers from before.
 a.equal((await f.put({command:'raise-workout-plan',profileId:f.one,plan:numbered(60,30),refused:[],expected:1,stepExpected:0})).status,200);a.deepEqual([(await f.base()).plan.data.templates,await months()],[numbered(60,30).templates,[logged]]);
 a.equal((await f.put({command:'restore-workout-plan',profileId:f.one,expected:2,stepExpected:1})).status,200);a.deepEqual((await f.base()).plan.data.templates,numbered().templates);
 // A plan that an earlier release saved meanwhile keeps the numbers of the lines that are still there.
 const kept=f.db.prepare("SELECT * FROM wellness_workout WHERE kind='workout-amounts' AND id='plan'").get(),put=()=>f.db.prepare('INSERT INTO wellness_workout VALUES(?,?,?,?,?,?,?)').run(...Object.values(kept)),fewer={...numbered(30,0),templates:[{...numbered(30,0).templates[0],lines:numbered(30,0).templates[0].lines.slice(1)},template('t2','Sample B')]};
 a.equal(await f.save('save-plan',{plan:fewer},3),200);a.equal(f.db.prepare("SELECT count(*) AS n FROM wellness_workout WHERE kind='workout-amounts' AND id='plan'").get().n,0);put();a.deepEqual((await f.base()).plan.data.templates[0].lines,numbered().templates[0].lines.slice(1));
 f.db.exec(aside);a.deepEqual((await f.base()).plan.data.templates,fewer.templates);a.deepEqual(await months(),[{...logged,items:logged.items.map(x=>({...x,target:climbing().target,sets:[climb(),climb(),set('open')]}))}]);
 // They go with their workout.
 a.equal(await f.save('save-session',{id:uuid(1),data:logged},1),200);a.equal(await f.save('delete-session',{id:uuid(1)},2),200);a.ok(!f.stored(TABLES).includes(uuid(1)));
 for(const wrong of [numbered(4),numbered(601),numbered(45,501),{...plan(),templates:[{...template('t1','Sample A'),lines:[line(1,{target:{...target(1),steps:20}})]}]}])a.equal(decodePlanInput(wrong),null);
 a.equal(decodeSession({...logged,items:[{...logged.items[0],sets:[{...set('open'),steps:20}]}]}),null,'an open set holds nothing');
});
test('the finish time is stored beside a workout that an earlier release can read',async t=>{
 const f=await fixture(t),start=Date.parse('2026-03-04T04:00:00Z'),{note,...rest}=session('2026-03-04',[set('done',9)],{startedAtMs:start}),plain={...rest,note},timed={...plain,finishedAtMs:start+5700000},months=async()=>(await f.months('2026-03_2026-03')).data.sessions.map(x=>x.data);
 a.equal(await f.save('save-session',{id:uuid(1),data:{...plain,status:'open'}}),200);a.equal(await f.save('save-session',{id:uuid(1),data:timed},1),200);a.deepEqual(await months(),[timed]);
 // As an earlier release leaves it: the record of the workout is all that it reads, and the time stays beside it.
 const beside=f.db.prepare("SELECT * FROM wellness_workout WHERE kind='workout-times'").get();f.db.exec("DELETE FROM wellness_workout WHERE kind='workout-times'");a.deepEqual(await months(),[plain]);
 const put=()=>f.db.prepare('INSERT INTO wellness_workout VALUES(?,?,?,?,?,?,?)').run(...Object.values(beside));
 a.equal(await f.save('save-session',{id:uuid(1),data:{...plain,status:'open'}},2),200);put();a.deepEqual(await months(),[{...plain,status:'open'}],'opened again there, so the old time means nothing');
 a.equal(await f.save('save-session',{id:uuid(1),data:timed},3),200);a.equal(await f.save('delete-session',{id:uuid(1)},4),200);a.ok(!f.stored(TABLES).includes(uuid(1)));
 for(const wrong of [{...timed,status:'open'},{...timed,startedAtMs:null},{...timed,finishedAtMs:start-1},{...timed,finishedAtMs:null}])a.equal(decodeSession(wrong),null);
 a.equal(await f.save('save-session',{id:uuid(2),data:{...timed,finishedAtMs:start+86400000}}),400,'not from the future');
});
test('a changes file sets own times and steps in every workout, the same each time, or nothing at all',async t=>{
 const daily={...numbered(30,0).templates[0],id:'t3',name:'Sample daily'},start={...numbered(30,0),templates:[...numbered(30,0).templates,daily]},{f,id,take}=await lining(t,start),kept=()=>JSON.stringify(f.db.prepare('SELECT * FROM wellness_workout ORDER BY kind,id').all());
 await f.save('save-exercise',{id:uuid(103),data:{...exercise('Sample stairs'),unit:'climbs'}},1);const file=changesFile({secondsOf:'sample MOVE',section:'extra',seconds:60},{stepsOf:'Sample stairs',section:'stairs',steps:30});
 const {counts}=await leave(f,file,{id});a.deepEqual([counts.seconds,counts.steps],[1,1]);a.equal((await take()).status,200);
 const own=lines=>lines.map(x=>({...x,target:x.circuit?{...x.target,low:60,high:60}:x.unit==='climbs'?{...x.target,steps:30}:x.target})),after=(await f.base()).plan;a.deepEqual([after.revision,after.data.templates],[2,start.templates.map(x=>({...x,lines:own(x.lines)}))]);
 const before=kept();await leave(f,file,{id});a.equal((await take()).status,200);a.equal(kept(),before,'the same file once more');
 for(const [changes,place,field] of [[[file.changes[0],{...file.changes[1],steps:0}],'change 2','steps'],[[file.changes[0],{...file.changes[1],stepsOf:'Nobody'}],'change 2','stepsOf'],[[{...file.changes[0],seconds:601}],'change 1','seconds'],[[file.changes[0],file.changes[0]],'change 2','secondsOf']]){
  const text=JSON.stringify({changes});f.db.prepare('INSERT OR REPLACE INTO wellness_workout_waiting VALUES(?,?,?,?,?)').run('owner',f.one,id,Buffer.byteLength(text),text);a.deepEqual([(await f.base()).waitingChanges,(await take()).status],[{id,wrong:{place,field}},400]);a.equal(kept(),before);
 }
});
test('the mark for every day is kept beside the plan, and what was done under an old one stays an extra',async t=>{
 const f=await fixture(t),mark=(templateId,minutes,expected,profileId=f.one)=>f.save('save-daily',{mark:templateId&&{templateId,minutes}},expected,profileId);
 await f.save('save-plan',{plan:plan()});const row=()=>JSON.stringify(f.db.prepare("SELECT * FROM wellness_workout WHERE kind='workout-plan'").all()),before=row();
 a.equal(await mark('t9',20,0),412,'not in the plan');a.equal(await mark('t1',20,0,f.two),412);a.equal(await mark('t2',0,0),400);a.equal(await mark('t2',20,1),404);
 a.equal(await mark('t2',20,0),200);a.equal(await mark('t1',null,0),412,'another device was faster');a.ok(!('daily' in await f.base(f.two)));a.equal(row(),before);
 f.today='2026-03-10';a.equal(await mark('t1',null,1),200);f.today='2026-03-12';a.equal(await mark(null,null,2),200);
 const {plan:{data},daily}=await f.base();a.deepEqual(daily,{revision:3,spans:[{templateId:'t2',minutes:20,from:'2026-03-04',to:'2026-03-10'},{templateId:'t1',minutes:null,from:'2026-03-10',to:'2026-03-12'}]});
 const extra=(templateId,date)=>isExtra(daily.spans,data,{templateId,date});
 // 2026-03-06 is a Friday, which plans the second workout itself.
 a.deepEqual([extra('t2','2026-03-05'),extra('t2','2026-03-06'),extra('t1','2026-03-05'),extra('t1','2026-03-12'),extra('t1','2026-03-13'),extra(null,'2026-03-05')],[true,false,false,true,false,false]);
});
