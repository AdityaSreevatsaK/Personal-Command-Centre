const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createWellnessRecords}=require('../.build/apps/api/src/core/wellness-records');
const {wellnessToday}=require('../.build/apps/api/src/modules/health/wellness');
const {decodeWorkoutCommand,planImportFrom,WORKOUT_LIMITS}=require('../.build/apps/api/src/modules/health/workouts');
const {createWellnessClient}=require('../.build/apps/web/src/modules/health/wellness-client');
const {createWorkoutsClient}=require('../.build/apps/web/src/modules/health/workouts-client');
const {libraryOf}=require('../.build/apps/web/src/modules/health/workout-library');
const {problemText,readWorkoutFile}=require('../.build/apps/web/src/modules/health/exercise-import');
const model=require('../.build/apps/web/src/modules/health/workout-model');
const edit=require('../.build/apps/web/src/modules/health/workout-plan-edit');
const {SECTIONS}=require('../.build/apps/web/src/modules/health/workout-lines');
const sql=name=>fs.readFileSync(path.join(__dirname,'..','migrations',name),'utf8'),today=wellnessToday(Date.now()),month=today.slice(0,7);
// Invented exercises only.
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const exercise=(name,more)=>({name,muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:{sets:2,low:5,high:9,loadG:null},pace:null,restS:null,video:'',level:'',how:'',safety:'',progression:'',...more});
const saved=(n,name,more)=>({id:uuid(n),revision:1,data:exercise(name,more)});
const library=libraryOf([saved(1,'Sample squat',{pace:{lowerS:3,holdS:0,resetS:1},restS:75}),saved(2,'Sample hold',{unit:'seconds',target:{sets:2,low:20,high:40,loadG:null}}),saved(3,'Sample climb',{unit:'climbs',target:{sets:1,low:4,high:4,loadG:null}}),saved(4,'Sample press',{load:'weight',side:'arm',target:{sets:3,low:8,high:10,loadG:7500}})]);
const command=plan=>({command:'save-workout-plan',profileId:'p',plan,expected:0}),accepted=plan=>decodeWorkoutCommand(JSON.parse(JSON.stringify(command(plan))),today,Date.now());
// The same numbers on every run, so that a failure can be repeated.
function dice(seed){let x=seed;const next=()=>{x=(x*1103515245+12345)%2147483648;return x/2147483648;};return {below:n=>Math.floor(next()*n),of:list=>list[Math.floor(next()*list.length)]};}

test('whatever is pressed or typed, a workout that can be saved is one that the server accepts',()=>{
 let read=0,refused=0,circuits=0,serial=100;const newId=()=>uuid(serial++),texts=['','0','1','7','30','600','601','99999','x',' 12 ','-3','2.5'],notes=['','A note','\u0007 bell\tand tab','half \ud83d',' '.repeat(5)];
 for(let seed=1;seed<=300;seed++){
  const {below,of}=dice(seed);let draft=edit.draftOf(null,library);
  for(let step=0;step<60;step++){
   const line=of(draft.lines),circuit=of(draft.circuits);
   // Most typed values are left alone, so that many of the workouts can be saved.
   const typed=below(12)===0?of(texts):of(['1','5','30']);
   draft=[
    ()=>edit.addLine(draft,of(library),below(2)&&circuit?circuit.id:null),()=>line?edit.setCircuit(draft,line.key,of([null,'new',circuit?.id??null]),newId):draft,
    ()=>line?edit.moveLine(draft,line.key,of([-1,1])):draft,()=>circuit?edit.moveCircuit(draft,circuit.id,of([-1,1])):draft,()=>line&&below(3)===0?edit.removeLine(draft,line.key):draft,
    ()=>line?edit.pickExercise(draft,line.key,of(library)):draft,()=>line?edit.setSection(draft,line.key,of(Object.keys(SECTIONS))):draft,
    ()=>line?edit.changeLine(draft,line.key,of([{rest:typed},{note:of(notes)},{seconds:typed},{steps:typed},{pace:{...line.pace,[of(['lower','hold','reset'])]:typed}},{typed:{...line.typed,[of(['sets','load'])]:typed}}])):draft,
    ()=>circuit?edit.changeCircuit(draft,circuit.id,{[of(['work','rest','roundRest','rounds'])]:typed}):draft,()=>({...draft,name:of(['Sample A','Sample B\u0000',below(9)?'Sample C':' ']),steady:!!below(2)})
   ][below(10)]();
   a.ok(draft.lines.length<=WORKOUT_LIMITS.lines&&draft.circuits.length<=WORKOUT_LIMITS.circuits);a.equal(new Set(draft.lines.map(x=>x.key)).size,draft.lines.length);
   const template=edit.readDraft(draft,'t1');
   if('wrong' in template){refused++;a.ok(template.wrong&&template.text);continue;}
   read++;circuits+=template.circuits.length;const plan=edit.withTemplate(null,template);
   a.deepEqual(accepted(plan)?.plan,plan,'seed '+seed+', step '+step);
   // Opening it again and saving it without a change alters nothing.
   if(step===59)a.deepEqual(edit.readDraft(edit.draftOf(template,library),'t1'),template);
  }
 }
 a.ok(read>3000&&refused>1000&&circuits>1000,[read,refused,circuits].join());
});
test('a circuit stays together, gives its lines their target, and gives it back when they leave',()=>{
 const names=draft=>draft.lines.map(x=>x.from.name.slice(7)+(x.circuit?'*':'')).join(' '),by=name=>library.find(x=>x.data.name==='Sample '+name);
 let draft=['squat','hold','press'].reduce((now,name)=>edit.addLine(now,by(name)),{...edit.draftOf(null,library),name:'Sample A'});
 draft=edit.setCircuit(draft,0,'new',()=>'c1');draft=edit.setCircuit(draft,2,'c1',()=>'');a.equal(names(draft),'squat* press* hold');
 // A line by itself passes the whole circuit, and one inside it cannot leave it with the arrows.
 a.equal(names(edit.moveLine(draft,1,-1)),'hold squat* press*');a.equal(edit.moveLine(draft,2,1),draft);
 const {lines:[first],circuits}=edit.readDraft(edit.changeCircuit(draft,'c1',{work:'40',rounds:'2'}),'t1');
 a.deepEqual([first.unit,first.target,circuits.length],['seconds',{sets:2,low:40,high:40,loadG:null},1]);
 // Opened again, the exercise is still one that is counted in reps outside of the circuit.
 draft=edit.draftOf(edit.readDraft(draft,'t1'),library);draft=edit.setCircuit(draft,0,null,()=>'');a.equal(names(draft),'press* squat hold');
 const out=edit.readDraft(draft,'t1').lines[1];a.deepEqual([out.unit,out.target.low,out.target.high],['reps',5,9]);
 a.deepEqual(edit.removeLine(draft,1).circuits,[],'an empty circuit goes');
});
test('what becomes neck and shoulders moves in front of everything else, behind what is there already',()=>{
 const names=draft=>draft.lines.map(x=>x.from.name.slice(7)+(x.circuit?'*':'')).join(' '),by=name=>library.find(x=>x.data.name==='Sample '+name);
 let draft=['squat','hold','press','climb'].reduce((now,name)=>edit.addLine(now,by(name)),{...edit.draftOf(null,library),name:'Sample A'});
 draft=edit.setSection(draft,3,'neck');a.equal(names(draft),'climb squat hold press');
 draft=edit.setCircuit(draft,2,'new',()=>'c1');draft=edit.setCircuit(draft,1,'c1',()=>'');const together=names(edit.setSection(draft,2,'neck'));
 a.equal(together,'climb press* hold* squat','a circuit moves as one');a.deepEqual(edit.setSection(draft,2,'neck').lines.map(x=>x.section),['neck','neck','neck','main']);
 a.equal(names(edit.setSection(draft,0,'stretch')),names(draft),'nothing else moves');
});
test('the build-up that is typed is one that the server accepts, from the Monday of any day',()=>{
 let draft=edit.addStage(edit.addStage(edit.buildUpDraft(null,'2027-01-06')));draft=edit.changeStage(draft,0,{sets:'2',low:'3',high:''});draft=edit.changeStage({...draft,from:'2027-01-08'},2,{rounds:'4'});
 const buildUp=edit.readBuildUp(draft);a.deepEqual([buildUp.from,buildUp.stages.map(x=>x.weeks),buildUp.stages[0].climbs],['2027-01-04',[4,4,null],{low:3,high:3}]);
 a.ok(accepted({templates:[],week:Array(7).fill(null),buildUp}));a.deepEqual(edit.stageRows(buildUp,'2027-02-02').map(x=>[x.title,x.now]),[['Weeks 1 to 4',false],['Weeks 5 to 8',true],['From week 9',false]]);
 // The stage before a removed last one goes on instead, whatever its weeks were.
 const less=edit.readBuildUp(edit.removeStage(draft,2));a.deepEqual(less.stages.map(x=>x.weeks),[4,null]);
 for(const [key,change,box] of [[0,{weeks:'0'},'weeks-0'],[1,{sets:'21'},'sets-1'],[0,{low:'',high:'4'},'low-0'],[0,{high:'2'},'high-0']])a.equal(edit.readBuildUp(edit.changeStage(draft,key,change)).wrong,box);
 a.equal(edit.readBuildUp({...draft,from:''}).wrong,'from');
});

const file=()=>({exercises:[exercise('Sample squat'),exercise('Sample lunge')],plan:{templates:[{name:'Sample A',steady:false,circuits:[],lines:[{exercise:'sample  SQUAT',target:{sets:2,low:5,high:9,loadG:null},section:'main',note:'',circuit:null}]}],week:['Sample A',null,null,null,null,null,'rest'],buildUp:null}});
const bytes=value=>Buffer.from(JSON.stringify(value));
test('a file with a plan is read whole, or the place is named and nothing that stands there',()=>{
 const {exercises,plan,problems}=readWorkoutFile(bytes(file()));a.deepEqual([exercises.length,plan.templates.length,problems],[2,1,[]]);
 const wrong=change=>{const value=file();change(value);const read=readWorkoutFile(bytes(value));if(!read.plan)return read.problems;const made=planImportFrom(library,read,()=>uuid(9));return 'wrong' in made?[problemText(made.wrong)]:[];};
 const line=value=>value.plan.templates[0].lines[0];
 for(const [change,place] of [[x=>{line(x).exercise='Secret name';},/^Workout 1, line 1: check "exercise"\./],[x=>{line(x).Secret=1;},/^Workout 1, line 1: A field is missing/],[x=>{x.plan.week[2]='Secret';},/^Week, day 3: /],[x=>{x.plan.buildUp={from:'2027-01-05',stages:[]};},/^Build-up: check "from"/],[x=>{x.exercises[1].video='https://secret.example/';},/^Exercise 2: check "video"/],[x=>{x.Secret=1;},/^File: /],[x=>{x.plan.templates[0].circuits=[{name:'Secret',workS:30,restS:0,roundRestS:0,rounds:2}];},/^Workout 1, circuit 1: /]]){
  const found=wrong(change);a.equal(found.length,1);a.match(found[0],place);a.doesNotMatch(found[0],/secret/i);
 }
});
// The real server records over an in-memory database, behind a connection each test can disturb.
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const name of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','optional/0012_wellness_records.sql','optional/0018_wellness_workouts.sql'])db.exec(sql(name));
 const now=Date.now()-2000,expires=now+3600000,csrf='c'.repeat(32);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,1,1,1)').run('owner','issuer','subject');
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,1,?,?,?,0)').run('hash','session','owner','issuer','subject',expires-28800000,expires,'sealed');
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,1,1,1,1,1)').run('owner','recipient');
 const port={prepare:text=>({bind:(...args)=>({text,args})}),async batch(statements){db.exec('BEGIN IMMEDIATE');try{const out=statements.map(s=>({success:true,results:db.prepare(s.text).all(...s.args)}));db.exec('COMMIT');return out;}catch(error){db.exec('ROLLBACK');throw error;}}};
 const records=createWellnessRecords(port,await createPrivateRecordBox('ab'.repeat(32))),context=()=>({principal:{kind:'owner',ownerId:'owner',sessionId:'session',issuer:'issuer',subject:'subject',csrf,revoked:false,expiresAtMs:expires},recipientScope:'recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:Date.now(),scopeExpiresAtMs:expires});
 const f={calls:[],answer:null,hold:null,ended:false},transport=async(url,init={})=>{
  const {method='GET',headers,body}=init;f.calls.push({method,key:headers?.['Idempotency-Key']});
  if(method==='PUT'&&f.hold)await f.hold;
  const response=await records[method==='PUT'?'mutate':method==='POST'?'reconcile':'read'](new Request('https://fixture.invalid'+url,{method,headers,body}),context(),'correlation');
  if(method==='PUT'&&f.answer){const status=f.answer;f.answer=null;return Response.json({ok:false,error:{code:'UNAVAILABLE',correlationId:'x'}},{status});}
  return response;
 };
 // Ends the session with the test, so that nothing tries again afterwards.
 t.after(()=>{f.ended=true;});
 const session={verifyFeature:async()=>true,invalidate(){},canAccess:()=>!f.ended,csrfFor:()=>csrf,subscribe:()=>()=>{}};
 f.wellness=createWellnessClient(session,'k',transport);f.connect=()=>createWorkoutsClient(session,'k',transport,()=>true,[5]);f.workouts=f.connect();
 a.ok(await f.wellness.write({command:'save-profile',profileId:null,slot:1,name:'Synthetic',expected:0}));
 f.id=(await f.wellness.overview(AbortSignal.timeout(5000))).profiles[0].id;f.load=(client=f.workouts)=>client.load(f.id,month,month,AbortSignal.timeout(5000));
 f.state=()=>f.wellness.getSnapshot().write;f.importing=expected=>f.wellness.write({command:'import-workout-plan',profileId:f.id,...file(),expected});
 return f;
}
test('a plan is replaced only at the revision that was asked about, and a lost answer is checked, not sent again',async t=>{
 const f=await fixture(t);f.answer=503;
 a.equal(await f.importing(0),null);a.equal(f.state().phase,'unconfirmed');a.match(f.state().notice,/may or may not have been stored/);
 await f.wellness.check();a.equal(f.state().phase,'idle');a.equal(f.calls.filter(x=>x.method==='PUT').length,2,'the profile and one import');
 a.equal(await f.importing(0),null);a.match(f.state().notice,/^Nothing was imported\. Your plan was changed meanwhile/);
 a.deepEqual((await f.importing(1)).imported,{added:0,duplicates:2,conflicts:0});a.equal((await f.load()).plan.revision,2);
 const many=Array.from({length:199},(_,i)=>exercise('Sample '+i));a.equal(await f.wellness.write({command:'import-workout-plan',profileId:f.id,exercises:many,plan:file().plan,expected:2}),null);
 a.match(f.state().notice,/no room for this many exercises/);a.equal((await f.load()).exercises.length,2);
});
test('a workout deleted here, or ended on another device, is not offered again as if it were open',async t=>{
 const f=await fixture(t),template={id:'t1',name:'Sample A',lines:[{exerciseId:uuid(1),name:'Sample squat',unit:'reps',side:'',load:'body',target:{sets:2,low:5,high:9,loadG:null},section:'main',pace:null,restS:null,note:'',circuit:null}],circuits:[],steady:false};
 const log=async()=>{const keeper=f.workouts.open(f.id,model.startSession(template,today,null,library),true);keeper.change(model.confirmSet(keeper.getSnapshot().data,0,0,8,null));while(keeper.unsaved()||keeper.getSnapshot().phase!=='idle')await new Promise(next=>setTimeout(next,5));return keeper;};
 // The deletion goes through the Wellness client, and the list that is on the screen is from before it.
 let keeper=await log(),old=(await f.load()).months,release;a.equal(f.workouts.current(old).sessions.length,1);
 f.hold=new Promise(next=>{release=next;});a.equal(f.workouts.discard(keeper.id),false);f.workouts.follow(keeper.id,f.wellness);
 const deleted=f.wellness.write({command:'delete-workout-session',profileId:f.id,id:keeper.id,expected:1});
 a.equal(f.workouts.deleting(keeper.id),true);a.equal(f.workouts.current(old).sessions.length,1);release();a.ok(await deleted);f.hold=null;
 a.equal(f.workouts.deleting(keeper.id),false);a.equal(f.workouts.current(old).sessions.length,0);
 // One whose deletion is refused stays.
 keeper=await log();const list=(await f.load()).months;f.workouts.follow(keeper.id,f.wellness);a.equal(await f.wellness.write({command:'delete-workout-session',profileId:f.id,id:keeper.id,expected:7}),null);
 a.deepEqual([f.workouts.deleting(keeper.id),f.workouts.current(list).sessions.length],[false,1]);
 // Another device finishes the one that is held open here.
 a.ok(f.workouts.opened(f.id));a.equal(f.workouts.endedElsewhere(list),false);
 const other=f.connect(),[entry]=(await f.load(other)).months.sessions;
 a.ok(await f.wellness.write({command:'save-workout-session',profileId:f.id,id:entry.id,data:{...entry.data,status:'finished'},expected:entry.revision}));
 a.equal(f.workouts.endedElsewhere(list),false,'an older read says nothing');a.equal(f.workouts.endedElsewhere((await f.load()).months),true);
 keeper.change(model.confirmSet(keeper.getSnapshot().data,0,1,7,null),300);a.equal(f.workouts.endedElsewhere((await f.load()).months),false,'not with a set that is not saved');
});
