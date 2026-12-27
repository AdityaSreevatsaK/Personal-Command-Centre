const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createWellnessRecords}=require('../.build/apps/api/src/core/wellness-records');
const {wellnessToday}=require('../.build/apps/api/src/modules/health/wellness');
const {createWellnessClient}=require('../.build/apps/web/src/modules/health/wellness-client');
const {createWorkoutsClient,isOver}=require('../.build/apps/web/src/modules/health/workouts-client');
const {createLeaving}=require('../.build/apps/web/src/modules/health/workout-leaving');
const {libraryOf}=require('../.build/apps/web/src/modules/health/workout-library');
const {readExerciseFile}=require('../.build/apps/web/src/modules/health/exercise-import');
const {createKeeper}=require('../.build/apps/web/src/modules/health/workout-keeper');
const {createDay}=require('../.build/apps/web/src/modules/health/workout-day');
const model=require('../.build/apps/web/src/modules/health/workout-model');
const sql=name=>fs.readFileSync(path.join(__dirname,'..','migrations',name),'utf8'),today=wellnessToday(Date.now()),month=today.slice(0,7);
const sample=(n,name)=>({id:'00000000-0000-4000-8000-00000000000'+n,revision:1,data:{name,muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:{sets:1,low:8,high:12,loadG:null},level:'',how:'',safety:'',progression:''}});
const library=libraryOf([sample(2,'Sample two'),sample(3,'Sample three'),sample(1,'Sample one')]),[own]=library,lines=[{exerciseId:own.id,name:own.data.name,unit:'reps',side:'',load:'body',target:{sets:2,low:5,high:9,loadG:null}}],template={id:'t1',name:'Sample A',lines};
const until=async(done,what)=>{for(let i=0;i<400;i++){if(done())return;await new Promise(next=>setTimeout(next,5));}a.fail('Timed out: '+what);};
// The real server records over an in-memory database, behind a connection each test can disturb.
async function fixture(t,{table=true}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const name of ['hosted-pilot/0001_auth.sql','hosted-pilot/0002_scope_preferences.sql','optional/0012_wellness_records.sql',...(table?['optional/0018_wellness_workouts.sql']:[])])db.exec(sql(name));
 const now=Date.now()-2000,expires=now+3600000,csrf='c'.repeat(32);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,1,1,1)').run('owner','issuer','subject');
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,1,?,?,?,0)').run('hash','session','owner','issuer','subject',expires-28800000,expires,'sealed');
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,1,1,1,1,1)').run('owner','recipient');
 const port={prepare:text=>({bind:(...args)=>({text,args})}),async batch(statements){db.exec('BEGIN IMMEDIATE');try{const out=statements.map(s=>({success:true,results:db.prepare(s.text).all(...s.args)}));db.exec('COMMIT');return out;}catch(error){db.exec('ROLLBACK');throw error;}}};
 const records=createWellnessRecords(port,await createPrivateRecordBox('ab'.repeat(32)));
 const context=()=>({principal:{kind:'owner',ownerId:'owner',sessionId:'session',issuer:'issuer',subject:'subject',csrf,revoked:false,expiresAtMs:expires},recipientScope:'recipient',authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:Date.now(),scopeExpiresAtMs:expires});
 const f={db,calls:[],running:0,most:0,online:true,before:async()=>{},after:async()=>{},ended:false};
 const transport=async(url,init={})=>{
  const call={path:String(url).replace('/api/v1/health/wellness',''),method:init.method??'GET',key:init.headers?.['Idempotency-Key'],body:init.body?JSON.parse(init.body):null},write=call.method!=='GET';f.calls.push(call);
  if(write)f.most=Math.max(f.most,++f.running);
  try{await f.before(call);const {method,headers,body}=init,response=await records[method==='PUT'?'mutate':method==='POST'?'reconcile':'read'](new Request('https://fixture.invalid'+url,{method,headers,body}),context(),'correlation');await f.after(call);return response;}finally{if(write)f.running--;}
 };
 // Ends the session with the test, so a failed one leaves nothing trying again.
 t.after(()=>{f.ended=true;});
 const session={verifyFeature:async()=>!f.ended,invalidate:()=>{f.ended=true;},canAccess:()=>!f.ended,csrfFor:()=>f.ended?null:csrf,subscribe:()=>()=>{}};
 f.wellness=createWellnessClient(session,'k',transport);f.connect=()=>createWorkoutsClient(session,'k',transport,()=>f.online,[5]);f.client=f.connect();
 a.ok(await f.wellness.write({command:'save-profile',profileId:null,slot:1,name:'Synthetic',expected:0}));
 f.id=(await f.wellness.overview(AbortSignal.timeout(5000))).profiles[0].id;f.calls.length=0;
 f.load=(client=f.client)=>client.load(f.id,month,month,AbortSignal.timeout(5000));
 f.begin=()=>f.client.open(f.id,model.startSession(template,today,1,library),true);f.puts=()=>f.calls.filter(x=>x.method==='PUT');
 f.done=(keeper,at,set,value,load=null)=>keeper.change(model.confirmSet(keeper.getSnapshot().data,at,set,value,load));
 f.settled=keeper=>until(()=>keeper.getSnapshot().phase==='idle'&&!keeper.unsaved(),'saved');
 return f;
}
const values=session=>session.items[0].sets.map(set=>[set.state,set.value]);
test('a planned number is never sent as done, and nothing is stored before the first confirmed set',async t=>{
 const f=await fixture(t),keeper=f.begin(),{data}=keeper.getSnapshot();
 a.deepEqual(values(data),[['open',null],['open',null]]);
 keeper.change(model.editItem(data,0,{note:'Later'}));await new Promise(next=>setTimeout(next,30));
 a.equal(f.calls.length,0);a.equal(keeper.unsaved(),false);
 f.done(keeper,0,0,7);await f.settled(keeper);a.deepEqual(values(f.puts()[0].body.data),[['done',7],['open',null]]);
 // Adding, swapping, ending and finishing leave every other set without a value.
 let next=model.swapExercise(model.addSet(keeper.getSnapshot().data,0),0,library[1]);next=model.addExercise(next,library[2]);next=model.endItem(next,2);
 keeper.change(model.finishSession(model.resumeItem(next,0),{minutes:5,effort:'',note:''}));await f.settled(keeper);
 const [{data:stored}]=(await f.load()).months.sessions,sets=stored.items.flatMap(item=>item.sets);
 a.deepEqual(sets.filter(set=>set.state==='done').map(set=>set.value),[7]);a.ok(sets.filter(set=>set.state!=='done').every(set=>set.value===null&&set.loadG===null));
});
test('background saves go one at a time and join what changed meanwhile',async t=>{
 const f=await fixture(t),keeper=f.begin();let release;f.before=call=>call.method==='PUT'&&!release?new Promise(next=>{release=next;}):undefined;
 f.done(keeper,0,0,8);await until(()=>release,'the first save');
 f.done(keeper,0,1,9);keeper.change(model.addSet(keeper.getSnapshot().data,0));f.done(keeper,0,2,10);a.equal(keeper.unsaved(),true);
 release();await f.settled(keeper);
 a.equal(f.most,1);a.deepEqual(f.puts().map(({body})=>[body.expected,values(body.data).filter(([state])=>state==='done').length]),[[0,1],[1,3]]);
 a.equal(new Set(f.puts().map(x=>x.key)).size,2);a.equal(f.client.anyUnsaved(),false);
});
test('a lost reply is checked under its own key and never sent again',async t=>{
 for(const arrived of [true,false]){
  const f=await fixture(t),keeper=f.begin();let lost=0,blind=2;
  const lose=call=>{if(call.method==='PUT'&&!lost++)throw Error('Connection lost');};
  if(arrived)f.after=async call=>lose(call);else f.before=async call=>lose(call);
  const check=f[arrived?'before':'after'];f[arrived?'before':'after']=async call=>{await check(call);if(call.method==='POST'&&blind-->0)throw Error('Still no connection');};
  f.done(keeper,0,0,8);await until(()=>keeper.getSnapshot().phase==='waiting','the lost reply');
  f.done(keeper,0,1,9);await f.settled(keeper);
  const order=f.calls.filter(x=>x.method!=='GET'),[first]=order;
  // Three checks of the original key, and only then the newer state under a new key.
  a.deepEqual(order.map(x=>x.method),['PUT','POST','POST','POST','PUT'],String(arrived));a.ok(order.slice(1,4).every(x=>x.key===first.key));
  a.notEqual(order[4].key,first.key);a.equal(order[4].body.expected,arrived?1:0);
  const {months:{sessions}}=await f.load();a.equal(sessions.length,1);a.deepEqual(values(sessions[0].data),[['done',8],['done',9]]);
 }
});
test('without a connection nothing is sent, and it goes on where it was',async t=>{
 const f=await fixture(t),keeper=f.begin();f.online=false;f.done(keeper,0,0,8);await until(()=>keeper.getSnapshot().phase==='waiting','waiting');
 a.equal(f.calls.length,0);a.equal(f.client.anyUnsaved(),true);a.equal(f.ended,false);f.online=true;f.client.retry();await f.settled(keeper);a.equal(f.puts().length,1);
});
test('a workout changed on another device stops the saving, loses nothing and waits for a choice',async t=>{
 for(const choice of ['mine','theirs']){
  const f=await fixture(t),keeper=f.begin();f.done(keeper,0,0,8);await f.settled(keeper);
  const other=f.connect(),[saved]=(await f.load(other)).months.sessions,elsewhere=other.open(f.id,saved,true);
  f.done(elsewhere,0,1,5);await f.settled(elsewhere);
  f.done(keeper,0,1,9);await until(()=>keeper.getSnapshot().theirs,'both versions');const sent=f.puts().length;
  f.done(keeper,0,0,10);await new Promise(next=>setTimeout(next,40));
  const {phase,data,theirs}=keeper.getSnapshot();a.equal(phase,'changed');a.deepEqual([values(data),values(theirs.data)],[[['done',10],['done',9]],[['done',8],['done',5]]]);a.equal(f.puts().length,sent);
  keeper.choose(choice);await f.settled(keeper);
  a.deepEqual(values((await f.load()).months.sessions[0].data),choice==='mine'?[['done',10],['done',9]]:[['done',8],['done',5]]);a.deepEqual(values(keeper.getSnapshot().data),values((await f.load()).months.sessions[0].data));
 }
});
test('a workout deleted elsewhere is put back under a new id, and shown once',async t=>{
 const f=await fixture(t),keeper=f.begin();f.done(keeper,0,0,8);await f.settled(keeper);const before=(await f.load()).months,[{id,revision}]=before.sessions;
 a.ok(await f.wellness.write({command:'delete-workout-session',profileId:f.id,id,expected:revision}));
 f.done(keeper,0,1,9);await until(()=>keeper.getSnapshot().theirs,'the answer');a.equal(keeper.getSnapshot().theirs.data,null);
 keeper.choose('mine');await f.settled(keeper);f.done(keeper,0,1,10);await f.settled(keeper);
 const {sessions}=(await f.load()).months;a.equal(sessions.length,1);a.notEqual(sessions[0].id,id);a.equal(keeper.id,sessions[0].id);a.deepEqual(values(sessions[0].data),[['done',8],['done',10]]);
 // Also beside what was read before, and it opens as the same workout again.
 a.deepEqual(f.client.current(before).sessions,sessions);f.done(keeper,0,0,7);a.equal(f.client.open(f.id,sessions[0],true),keeper);await f.settled(keeper);
});
test('a workout left while it is being deleted keeps its name and date, and can be opened again',async t=>{
 const f=await fixture(t),keeper=f.begin();let cut=true;f.after=async call=>{if(cut&&call.method==='PUT')throw Error('Connection lost');};f.before=async call=>{if(cut&&call.method==='POST')throw Error('Connection lost');};
 f.done(keeper,0,0,8);await until(()=>keeper.getSnapshot().phase==='waiting','the lost reply');keeper.change(null);
 const {data,stored}=keeper.getSnapshot();a.deepEqual([data,stored.data],[null,null]);f.client.close();
 const [left]=f.client.unsaved(f.id);a.deepEqual([left.name,left.date],['Sample A',today]);f.client.reopen(left);a.equal(f.client.opened(f.id).keeper,keeper);
 cut=false;f.client.retry();await f.settled(keeper);a.deepEqual((await f.load()).months.sessions,[]);
});
test('a workout saved after the person went elsewhere moves nothing, and the next one asks again',async t=>{
 const f=await fixture(t),moves=[],said=[];let at='/log';
 const leaving=createLeaving({address:()=>at,close:f.client.close,say:text=>said.push(text),back:()=>{moves.push('back');return false;},replace:to=>moves.push(to)});
 const end=async(online,elsewhere)=>{const keeper=f.begin();f.online=online;f.done(keeper,0,0,8);keeper.change(model.finishSession(keeper.getSnapshot().data,{minutes:5,effort:'',note:''}));if(elsewhere){await until(()=>keeper.getSnapshot().phase==='waiting','waiting');at=elsewhere;leaving.drawn(false);}a.equal(isOver(keeper),false);f.online=true;f.client.retry();await f.settled(keeper);a.equal(isOver(keeper),true);leaving.leave('Workout saved.','/log','/tabs');};
 await end(false,'/elsewhere');a.deepEqual([moves,said,f.client.opened(f.id),leaving.going()],[[],['Workout saved.'],null,false]);
 a.deepEqual((await f.load()).months.sessions.map(x=>x.data.status),['finished']);
 at='/log';await end(true);a.deepEqual([moves,leaving.going()],[['back','/tabs'],true]);
 leaving.drawn(true);a.equal(leaving.going(),true);leaving.drawn(false);a.equal(leaving.going(),false);
});
test('a workout deleted while a set waits is gone, with nothing left to save',async t=>{
 for(const lost of [false,true]){
  const f=await fixture(t),keeper=f.begin();f.done(keeper,0,0,8);await f.settled(keeper);const {id}=keeper,before=(await f.load()).months;a.equal(f.client.discard(id),false);
  // Nothing waits, so the page deletes it, but it is closed at once and Back cannot open it.
  a.equal(f.client.opened(f.id),null);f.client.reopen(keeper);
  let cut=lost;f.after=async call=>{if(cut&&call.method==='PUT'){cut=false;throw Error('Connection lost');}};f.online=lost;
  f.done(keeper,0,1,9);await until(()=>keeper.getSnapshot().phase==='waiting','waiting');f.online=true;a.equal(f.client.discard(id),true);a.equal(f.client.opened(f.id),null);await f.settled(keeper);
  a.deepEqual([(await f.load()).months.sessions,f.client.current(before).sessions,f.client.anyUnsaved()],[[],[],false]);
 }
});
test('after midnight nothing is dated the day that was on the screen',()=>{
 let now=Date.parse('2026-12-26T18:29:59Z'),drawn=0;const day=createDay(()=>now),shown=day.getSnapshot();day.subscribe(()=>{drawn++;});
 a.deepEqual([shown,day.still(shown),drawn],['2026-12-26',true,0]);now+=1000;
 a.deepEqual([day.still(shown),day.getSnapshot(),drawn],[false,'2026-12-27',1]);a.equal(day.still('2026-12-27'),true);
});
test('answered checks do not hurry on saves that keep failing',async()=>{
 let puts=0,answer='unknown';const keeper=createKeeper({put:async()=>{puts++;return answer;},check:async()=>false,newest:async()=>({revision:0,data:null}),active:()=>puts<20},{stored:{revision:0,data:null},data:null,auto:true,delays:[1,1,60000]});
 keeper.change('x');await new Promise(next=>setTimeout(next,150));const sent=puts;answer='saved';keeper.retry();await until(()=>!keeper.unsaved(),'saved');a.equal(sent,3);
});
test('a clock that is far ahead is left out of the workout, and nothing else is lost',async t=>{
 const f=await fixture(t),keeper=f.client.open(f.id,model.startSession(template,today,Date.now()+3600000,library),true);
 f.done(keeper,0,0,8);await f.settled(keeper);
 a.deepEqual(f.puts().map(x=>x.body.data.startedAtMs!==null),[true,false]);a.notEqual(f.puts()[0].key,f.puts()[1].key);
 const [{data}]=(await f.load()).months.sessions;a.equal(data.startedAtMs,null);a.deepEqual(values(data),[['done',8],['open',null]]);
});
test('a file of exercises is read as a whole, or its problems are named',()=>{
 const read=value=>readExerciseFile(typeof value==='string'?Buffer.from(value):Buffer.from(JSON.stringify(value))),{data}=library[0],{muscles,...less}=data;
 a.deepEqual(read('\ufeff'+JSON.stringify({exercises:[data]},null,1)),{rows:[data],problems:[]});
 const {rows,problems}=read({exercises:[data,{...data,unit:'miles',target:{...data.target,low:20}},less,{...data,extra:1},'Sample']});
 a.deepEqual(rows,[]);a.deepEqual(problems.slice(0,3),['Exercise 2 (Sample one): check "unit", "target".','Exercise 3 (Sample one): check "muscles".','Exercise 4 (Sample one): check "extra".']);a.equal(problems.length,4);
 for(const wrong of ['','name,sets',[data],{exercises:{}},{exercises:[data],more:1},{exercises:[]},{exercises:Array(201).fill(1)},'null',{exercises:Array(60).fill({...data,how:'x'.repeat(1200)})}]){const found=read(wrong);a.deepEqual([found.rows.length,found.problems.length],[0,1]);}
});
test('an import whose reply was lost is checked, never sent again, and adds each exercise once',async t=>{
 const f=await fixture(t),rows=library.map(x=>x.data),command={command:'import-workout-exercises',profileId:f.id,rows};let cut=true;
 f.after=async call=>{if(cut&&call.method==='PUT'){cut=false;throw Error('Connection lost');}};
 a.equal(await f.wellness.write(command),null);a.equal(f.wellness.getSnapshot().write.phase,'unconfirmed');a.equal(await f.wellness.write(command),null,'waits for the check');
 await f.wellness.check();a.equal(f.wellness.getSnapshot().write.phase,'idle');a.deepEqual([f.puts().length,f.calls.filter(x=>x.method==='POST').map(x=>x.key===f.puts()[0].key)],[1,[true]]);
 const receipt=await f.wellness.write(command);a.deepEqual(receipt.imported,{added:0,duplicates:3,conflicts:0});a.deepEqual((await f.load()).exercises.map(x=>x.data.name).sort(),rows.map(x=>x.name).sort());
});
test('a plan that is too large says so and suggests what to do',async t=>{
 const f=await fixture(t),long=[...lines,...lines,...lines,...lines].flatMap(line=>Array(5).fill({...line,name:'x'.repeat(80)})),plan={templates:Array.from({length:14},(_,i)=>({id:'t'+i,name:'Sample '+i,lines:long})),week:Array(7).fill(null)};
 a.equal(await f.wellness.write({command:'save-workout-plan',profileId:f.id,plan,expected:0}),null);
 const {phase,notice}=f.wellness.getSnapshot().write;a.equal(phase,'refused');a.match(notice,/plan is too large.*fewer or shorter workouts/);
});
test('climbs of two days share a month record, so only its revision moves and no question is asked',async t=>{
 const f=await fixture(t),read=(await f.load()).months,keeper=f.client.stairs(f.id,today,read),day=today.endsWith('-01')?null:month+'-01';
 keeper.change(2);await f.settled(keeper);
 // The week shows them beside what was read before.
 const shown=()=>f.client.current(read).stairs.flatMap(x=>x.days);a.deepEqual(shown(),[{date:today,climbs:2}]);
 if(day)a.ok(await f.wellness.write({command:'save-workout-stairs',profileId:f.id,date:day,climbs:4,expected:1}));
 keeper.change(3);await f.settled(keeper);
 a.deepEqual((await f.load()).months.stairs[0].days,[...(day?[{date:day,climbs:4}]:[]),{date:today,climbs:3}]);
 const later=(await f.load()).months;a.deepEqual(f.client.current(later).stairs,later.stairs);
 keeper.change(0);await f.settled(keeper);a.deepEqual(shown(),[]);
});
test('a plan still starts a workout when the list of exercises is empty',()=>{
 const [item]=model.startSession(template,today,1,libraryOf([])).items;a.deepEqual([item.name,item.exerciseId,item.sets.length],[own.data.name,own.id,2]);
});
test('a saved workout and a running one keep their own copy after plan and exercise edits',async t=>{
 const f=await fixture(t),week=['t1',null,null,null,null,null,'rest'],write=command=>f.wellness.write({profileId:f.id,...command});
 a.ok(await write({command:'save-workout-plan',plan:{templates:[template],week},expected:0}));
 const keeper=f.begin();f.done(keeper,0,0,8);await f.settled(keeper);const [before]=(await f.load()).months.sessions;
 a.ok(await write({command:'save-workout-plan',plan:{templates:[{...template,name:'Renamed',lines:[{...lines[0],target:{sets:5,low:20,high:30,loadG:7500}}]}],week},expected:1}));
 a.ok(await write({command:'save-workout-exercise',id:own.id,data:{...own.data,name:'Own name',unit:'seconds'},expected:0}));
 const read=await f.load();a.deepEqual(read.months.sessions,[before]);a.deepEqual(f.client.current(read.months).sessions,[before]);
 f.done(keeper,0,1,9);await f.settled(keeper);const [{data}]=(await f.load()).months.sessions;
 a.deepEqual([data.name,data.items[0].name,data.items[0].unit,data.items[0].target],['Sample A',own.data.name,'reps',lines[0].target]);
});
test('daily records work while workouts are not set up or fail, and the session goes on',async t=>{
 const f=await fixture(t,{table:false}),day={date:today,weightG:null,steps:4000};
 a.ok(await f.wellness.write({command:'save-day',profileId:f.id,day,expected:0}));
 const works=async()=>{a.deepEqual((await f.wellness.days(f.id,AbortSignal.timeout(5000))).days,[day]);a.equal(f.ended,false);};
 f.calls.length=0;a.deepEqual(await f.load(),{state:'unavailable'});a.equal(f.calls.length,1,'the months are not asked for');await works();
 f.db.exec(sql('optional/0018_wellness_workouts.sql'));f.db.exec('ALTER TABLE wellness_workout RENAME COLUMN sealed TO other');await a.rejects(f.load());await works();
});
