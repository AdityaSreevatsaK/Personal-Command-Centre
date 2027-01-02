const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createWellnessRecords}=require('../.build/apps/api/src/core/wellness-records');
const {wellnessToday}=require('../.build/apps/api/src/modules/health/wellness');
const {createWellnessClient}=require('../.build/apps/web/src/modules/health/wellness-client');
const {createWorkoutsClient,isNeedless,isOver,shiftMonth}=require('../.build/apps/web/src/modules/health/workouts-client');
const {createSessionClient,UNANSWERED_LIMIT_MS}=require('../.build/apps/web/src/modules/workspace/session-client');
const {unsavedWork}=require('../.build/apps/web/src/core/unsaved-work');
const {createLeaving}=require('../.build/apps/web/src/modules/health/workout-leaving');
const {libraryOf}=require('../.build/apps/web/src/modules/health/workout-library');
const {readWorkoutFile}=require('../.build/apps/web/src/modules/health/exercise-import');
const {createKeeper}=require('../.build/apps/web/src/modules/health/workout-keeper');
const {createDay}=require('../.build/apps/web/src/modules/health/workout-day');
const {createPress}=require('../.build/apps/web/src/modules/health/workout-press');
const {otherDay,tileParts}=require('../.build/apps/web/src/modules/health/workout-tile');
const {dueOn,dueToday}=require('../.build/apps/web/src/modules/health/workout-missed');
const {canReopen,completeToday,endWorkout,keepGoing,reopenMarked,startedElsewhere,undoComplete}=require('../.build/apps/web/src/modules/health/workout-complete');
const {activeMinutes,bodyOn,stepsWithin,typedMinutes,workoutDays,workoutKcal}=require('../.build/apps/web/src/modules/health/workout-energy');
const {energySeries,walkingKcal}=require('../.build/apps/web/src/modules/health/day-energy');
const {summariseWeek}=require('../.build/apps/api/src/modules/health/workouts');
const {usualMinutesOn}=require('../.build/apps/api/src/modules/health/workout-daily');
const {addDays,buildSeries}=require('../.build/apps/web/src/modules/health/wellness-series');
const model=require('../.build/apps/web/src/modules/health/workout-model');
const {createClock,createTimers,lastWater,readTimer,waterDue}=require('../.build/apps/web/src/modules/health/workout-timer');
const sql=name=>fs.readFileSync(path.join(__dirname,'..','migrations',name),'utf8'),today=wellnessToday(Date.now()),month=today.slice(0,7);
const sample=(n,name)=>({id:'00000000-0000-4000-8000-00000000000'+n,revision:1,data:{name,muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:{sets:1,low:8,high:12,loadG:null},pace:null,restS:null,video:'',level:'',how:'',safety:'',progression:''}});
const library=libraryOf([sample(2,'Sample two'),sample(3,'Sample three'),sample(1,'Sample one')]),[own]=library,lines=[{exerciseId:own.id,name:own.data.name,unit:'reps',side:'',load:'body',target:{sets:2,low:5,high:9,loadG:null},section:'main',pace:null,restS:null,circuit:null,note:''}],template={id:'t1',name:'Sample A',lines,circuits:[],steady:false};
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
 const f={db,csrf,expires,calls:[],running:0,most:0,online:true,before:async()=>{},after:async()=>{},ended:false};
 const transport=async(url,init={})=>{
  const call={path:String(url).replace('/api/v1/health/wellness',''),method:init.method??'GET',key:init.headers?.['Idempotency-Key'],body:init.body?JSON.parse(init.body):null},write=call.method!=='GET';f.calls.push(call);
  if(write)f.most=Math.max(f.most,++f.running);
  try{await f.before(call);const {method,headers,body}=init,response=await records[method==='PUT'?'mutate':method==='POST'?'reconcile':'read'](new Request('https://fixture.invalid'+url,{method,headers,body}),context(),'correlation');await f.after(call);return response;}finally{if(write)f.running--;}
 };
 // Ends the session with the test, so a failed one leaves nothing trying again.
 t.after(()=>{f.ended=true;});
 const session={verifyFeature:async()=>!f.ended,invalidate:()=>{f.ended=true;},canAccess:()=>!f.ended,csrfFor:()=>f.ended?null:csrf,subscribe:()=>()=>{}};
 f.transport=transport;f.wellness=createWellnessClient(session,'k',transport);f.connect=()=>createWorkoutsClient(session,'k',transport,()=>f.online,[5]);f.client=f.connect();
 a.ok(await f.wellness.write({command:'save-profile',profileId:null,slot:1,name:'Synthetic',expected:0}));
 f.id=(await f.wellness.overview(AbortSignal.timeout(5000))).profiles[0].id;f.calls.length=0;
 f.load=(client=f.client,from=month)=>client.load(f.id,from,month,AbortSignal.timeout(5000));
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
// The same records behind the real session, whose own checks can go without an answer.
async function closing(t){
 const f=await fixture(t),s={wall:Date.now(),csrf:f.csrf,status:200,capabilities:['health'],down:false};let views=0;
 const session=createSessionClient(async url=>{if(s.down)throw new TypeError('Failed to fetch');if(url.endsWith('/logout'))return new Response(null,{status:204});if(s.status!==200)return new Response(null,{status:s.status});const own={csrf:s.csrf,expiresAtMs:f.expires};return Response.json(url.endsWith('/auth/session')?{authenticated:true,...own}:{ok:true,data:{...own,capabilities:s.capabilities}});},()=>s.wall,()=>'view-'+(++views),undefined,()=>s.wall);
 t.after(()=>session.dispose());await session.verify();const key=session.getSnapshot().instanceKey,client=createWorkoutsClient(session,key,(...call)=>f.transport.answer?.()??f.transport(...call),()=>f.online,[5]);
 const keeper=client.open(f.id,model.startSession(template,today,1,library),true);
 return {f,s,session,client,key,keeper,
  silence:async()=>{s.down=true;await a.rejects(session.verifyCurrent(key,new AbortController().signal));},
  limit:async()=>{s.wall+=UNANSWERED_LIMIT_MS;a.equal(session.current(key),false);},writes:()=>f.calls.filter(x=>x.method!=='GET').length};
}
test('sets that are not saved outlive a workspace that closed without an answer, and are saved once',async t=>{
 for(const lost of ['request','reply','offline','complete','5xx']){
  const {f,s,session,client,key,keeper,silence,limit,writes}=await closing(t),cut=async call=>{if(s.down&&call.method!=='GET')throw Error('Connection lost');};
  await silence();if(lost==='offline')f.online=false;f[lost==='request'?'before':'after']=cut;f.before=lost==='request'?cut:async call=>{if(call.method==='POST')await cut(call);};
  const one=lost==='complete'?client.complete(f.id,model.completeSession(template,today,library)):keeper;
  if(one===keeper){f.done(keeper,0,0,8);await until(()=>keeper.getSnapshot().phase==='waiting','the lost save');f.done(keeper,0,1,9);}else await until(()=>one.getSnapshot().phase==='waiting','the lost save');
  if(lost==='5xx'){s.down=false;s.status=503;await a.rejects(session.verifyCurrent(key,new AbortController().signal));a.equal(client.serves(key),true,'a 5xx leaves the workout open');}await limit();const sent=writes();await session.verify();await new Promise(next=>setTimeout(next,30));
  a.deepEqual([writes(),client.serves(key),client.anyUnsaved(),client.latest(f.id)],[sent,true,true,null],lost+': kept, and nothing is sent');
  s.down=false;s.status=200;f.online=true;await session.verify();a.equal(client.serves(session.getSnapshot().instanceKey),true);await f.settled(one);
  const {sessions}=(await f.load()).months;a.deepEqual(sessions.map(x=>values(x.data)),[lost==='complete'?[['done',5],['done',5]]:[['done',8],['done',9]]],lost);a.equal(sessions[0].id,one.id);
  if(one===keeper){a.equal(client.opened(f.id).keeper,keeper);f.done(keeper,0,1,10);await f.settled(keeper);a.equal((await f.load()).months.sessions.length,1);}
 }
});
test('a workout left before its first set, or with a circuit that is not logged, goes on and asks before it is lost',async t=>{
 const {f,s,session,client,key,keeper,silence,limit,writes}=await closing(t),circuit={kind:'circuit',length:20000,owner:null,kept:20000,since:null,course:[{part:'work',seconds:20,round:0,work:{item:0,exerciseId:own.id,name:own.data.name,set:0}}],missed:[],ended:true};
 a.deepEqual([client.begun(f.id),unsavedWork.size],[[keeper],0],'nothing was entered yet, so nothing is asked');
 client.keepCircuit(keeper.opening,circuit);a.equal(unsavedWork.size,1);client.keepCircuit(keeper.opening,{...circuit,missed:[0]});a.equal(unsavedWork.size,0,'a circuit that finished nothing is no loss');client.keepCircuit(keeper.opening,{...circuit,logged:true});a.equal(unsavedWork.size,0,'nor one that is logged');
 client.keepCircuit(keeper.opening,circuit);keeper.change(model.editItem(keeper.getSnapshot().data,0,{note:'Sample note'}));
 await silence();await limit();s.down=false;await session.verify();a.equal(client.serves(session.getSnapshot().instanceKey),true);
 a.deepEqual([client.begun(f.id)[0],client.circuit(keeper.opening),keeper.getSnapshot().data.items[0].note,writes()],[keeper,circuit,'Sample note',0]);
 // Once it is saved, only its circuit would be lost, and not even that once the workout is over.
 f.done(keeper,0,0,8);await f.settled(keeper);a.deepEqual([client.begun(f.id),unsavedWork.size],[[],1]);
 keeper.change(model.finishSession(keeper.getSnapshot().data,{minutes:null,effort:'',note:''}));await f.settled(keeper);a.equal(unsavedWork.size,0);
});
test('sets that are not saved are gone once the session is over or is another one',async t=>{
 const later=async x=>{await x.silence();await x.limit();x.s.down=false;},ends={
  'signed out elsewhere':async x=>{await later(x);x.s.status=401;await x.session.verify();x.s.status=200;},
  'another session':async x=>{await later(x);x.s.csrf='d'.repeat(32);},'another scope':async x=>{await later(x);x.s.capabilities=['health','notes'];},
  'signed out here':async x=>{await x.session.logout();},'signed out after the limit':async x=>{await x.silence();x.s.wall+=UNANSWERED_LIMIT_MS;x.s.down=false;await x.session.logout();a.equal(x.client.anyUnsaved(),false);},
  'refused before the closing was over':async x=>{let answer;x.f.online=true;x.f.transport.answer=()=>new Promise(next=>{answer=next;});x.keeper.retry();await until(()=>answer,'a save on its way');await x.silence();await x.limit();a.equal(x.client.anyUnsaved(),true);answer(new Response(null,{status:401}));await until(()=>!x.client.anyUnsaved(),'dropped');x.s.down=false;},'refused while open':async x=>{x.s.status=403;await x.session.verifyCurrent(x.key,new AbortController().signal);x.s.status=200;}};
 for(const [name,end] of Object.entries(ends)){
  const x=await closing(t),{f,session,client,keeper}=x;f.online=false;f.done(keeper,0,0,8);await until(()=>keeper.getSnapshot().phase==='waiting','waiting');a.equal(client.anyUnsaved(),true);
  await end(x);await session.verify();const next=session.getSnapshot().instanceKey;a.ok(next,name);f.online=true;client.retry();keeper.retry();await new Promise(done=>setTimeout(done,30));
  a.deepEqual([client.serves(next),client.anyUnsaved(),client.unsaved(f.id),client.opened(f.id),x.writes()],[false,false,[],null,0],name);
 }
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
 const read=value=>readWorkoutFile(Buffer.from(typeof value==='string'?value:JSON.stringify(value))),{data}=library[0],{muscles,...less}=data;
 a.deepEqual(read('\ufeff'+JSON.stringify({exercises:[data]},null,1)),{exercises:[data],plan:null,problems:[]});
 const {exercises,problems}=read({exercises:[data,{...data,unit:'miles',target:{...data.target,low:20}},less,{...data,extra:1},'Sample']});
 a.deepEqual(exercises,[]);a.deepEqual(problems.slice(0,3),['Exercise 2: check "unit", "target".','Exercise 3: check "muscles".','Exercise 4: it has a field that does not belong there.']);a.equal(problems.length,4);
 for(const wrong of ['','name,sets',[data],{exercises:{}},{exercises:[data],more:1},{exercises:[]},{exercises:Array(201).fill(1)},'null',{exercises:Array(60).fill({...data,how:'x'.repeat(1200)})}]){const found=read(wrong);a.deepEqual([found.exercises.length,found.problems.length],[0,1]);}
});
test('an import whose reply was lost is checked, never sent again, and adds each exercise once',async t=>{
 const f=await fixture(t),rows=library.map(x=>x.data),command={command:'import-workout-exercises',profileId:f.id,rows};let cut=true;
 f.after=async call=>{if(cut&&call.method==='PUT'){cut=false;throw Error('Connection lost');}};
 a.equal(await f.wellness.write(command),null);a.equal(f.wellness.getSnapshot().write.phase,'unconfirmed');a.equal(await f.wellness.write(command),null,'waits for the check');
 await f.wellness.check();a.equal(f.wellness.getSnapshot().write.phase,'idle');a.deepEqual([f.puts().length,f.calls.filter(x=>x.method==='POST').map(x=>x.key===f.puts()[0].key)],[1,[true]]);
 const receipt=await f.wellness.write(command);a.deepEqual(receipt.imported,{added:0,duplicates:3,conflicts:0});a.deepEqual((await f.load()).exercises.map(x=>x.data.name).sort(),rows.map(x=>x.name).sort());
});
// The smallest file that is WebP by its parts, made here.
const webp=Buffer.concat([Buffer.from('RIFF'),Buffer.from([22,0,0,0]),Buffer.from('WEBPVP8 '),Buffer.from([10,0,0,0]),Buffer.from([0,0,0,0x9d,1,0x2a,40,0,30,0])]);
async function leavePictures(f){
 const {waitingPlanSQL,waitingPicturesSQL}=await import('../scripts/pcc-waiting-plan.mjs'),plan={templates:[],week:Array(7).fill(null),buildUp:null};
 f.db.exec(waitingPlanSQL(Buffer.from(JSON.stringify({exercises:library.map(x=>x.data),plan})),'owner',f.id).sql);
 for(const sql of waitingPicturesSQL(Buffer.from(JSON.stringify({pictures:library.map(({data})=>({exercise:data.name,frames:[{file:'x.webp',alt:'Sample'}]}))})),'owner',f.id,()=>webp).files)f.db.exec(sql);
}
test('every closing of the workspace forgets the pictures, also when it holds an unsaved workout',async t=>{
 const ask=x=>x.session.verifyCurrent(x.key,new AbortController().signal),ends={
  'the limit':async x=>{await x.silence();await x.limit();},'a 5xx until the limit':async x=>{x.s.status=503;await a.rejects(ask(x));await x.limit();},'a refusal':async x=>{x.s.status=403;await ask(x);},
  'signed out':x=>x.session.logout(),'expired':async x=>{x.s.wall=x.f.expires;a.equal(x.session.current(x.key),false);}};
 for(const [name,end] of Object.entries(ends)){
  const x=await closing(t),{f,s,session,client,keeper}=x,{pictures}=client,held=name.includes('the limit');await leavePictures(f);
  const {exercises:[{id},{id:late}]}=await f.load(client);await until(()=>pictures.of(f.id,id).phase==='loading'&&pictures.of(f.id,late).phase==='loading'&&f.running===0,'stored');
  // One is on the screen and one is on its way when the view ends.
  pictures.open(f.id,id);await until(()=>pictures.of(f.id,id).phase==='ready','the pictures');
  let arrive;f.after=call=>call.path.includes('/pictures/')?new Promise(next=>{arrive=next;}):undefined;pictures.open(f.id,late);await until(()=>arrive,'a read on its way');
  f.online=false;f.done(keeper,0,0,8);await until(()=>keeper.getSnapshot().phase==='waiting','an unsaved set');
  await end(x);arrive();f.after=async()=>{};await new Promise(done=>setTimeout(done,20));
  a.deepEqual([client.anyUnsaved(),pictures.of(f.id,id),pictures.of(f.id,late)],[held,{phase:'loading'},{phase:'loading'}],name);
  const reads=()=>f.calls.filter(call=>call.path.includes('/pictures/')).length,before=reads();pictures.open(f.id,id);a.equal(reads(),before,name+': nothing is read without a view');
  if(!held)continue;
  s.down=false;s.status=200;await session.verify();a.equal(client.serves(session.getSnapshot().instanceKey),true);a.equal(pictures.of(f.id,id).phase,'loading');
  pictures.open(f.id,id);await until(()=>pictures.of(f.id,id).phase==='ready',name+': read again for the same session');
 }
});
test('pictures that wait are stored after the plan, taken up again after a cut-off, read once and forgotten',async t=>{
 const {waitingPicturesSQL}=await import('../scripts/pcc-waiting-plan.mjs'),f=await fixture(t),{pictures}=f.client,file=webp;await leavePictures(f);
 // The first request for pictures never arrives and the second loses its reply. Then the connection is gone.
 const takes=()=>f.calls.filter(x=>x.body?.command==='take-waiting-pictures'),left=()=>f.db.prepare('SELECT COUNT(*) n FROM wellness_workout_waiting_picture').get().n;let nth=0;
 f.before=async call=>{if(call.body?.command==='take-waiting-pictures'&&++nth===1)throw Error('lost');};f.after=async call=>{if(call.body===takes()[1]?.body)throw Error('lost');};
 const {exercises}=await f.load(),phases=()=>exercises.map(({id})=>pictures.of(f.id,id).phase).sort();await until(()=>phases().includes('loading')&&f.running===0,'one is stored');
 a.ok(left()>0&&left()<3&&takes().length<=3);f.before=f.after=async()=>{};await f.load();await until(()=>left()===0&&!phases().includes('none'),'the rest is stored');a.equal(new Set(takes().map(x=>x.key)).size,takes().length);
 const reads=()=>f.calls.filter(x=>x.path.includes('/pictures/')).length,[{id},{id:other}]=exercises;a.equal(reads(),0,'nothing is read before it is opened');
 pictures.open(f.id,id);pictures.open(f.id,id);await until(()=>pictures.of(f.id,id).phase==='ready','the pictures');pictures.open(f.id,id);a.equal(reads(),1);
 a.deepEqual(pictures.of(f.id,id).frames,[{src:'data:image/webp;base64,'+file.toString('base64'),width:40,height:30,animated:false,alt:'Sample'}]);a.equal(pictures.of(f.id,id),pictures.of(f.id,id));
 // A failed read says so and can be tried again. An exercise without pictures is never asked for.
 f.before=async call=>{if(call.path.includes('/pictures/'))throw Error('lost');};pictures.open(f.id,other);await until(()=>pictures.of(f.id,other).phase==='failed','the failure');
 f.before=async()=>{};pictures.open(f.id,other);await until(()=>pictures.of(f.id,other).phase==='ready','the second try');const most=reads();pictures.open(f.id,'00000000-0000-4000-8000-000000000099');a.equal(reads(),most);
 // Another set of pictures takes the place of the one on the screen. Leaving forgets them all.
 for(const sql of waitingPicturesSQL(Buffer.from(JSON.stringify({pictures:[{exercise:exercises[0].data.name,frames:[{file:'x.webp',alt:'Newer'}]}]})),'owner',f.id,()=>file).files)f.db.exec(sql);
 await f.load();await until(()=>pictures.of(f.id,id).frames?.[0].alt==='Newer','the newer pictures');pictures.release();a.deepEqual(phases(),['loading','loading','loading']);
 a.equal(await f.wellness.write({command:'delete-workout-exercise',profileId:f.id,id,expected:1})!==null,true);await f.load();a.equal(pictures.of(f.id,id).phase,'none');
});
test('a waiting plan is there the first time Workouts opens, stored once whatever happens to the reply',async t=>{
 const {waitingPlanSQL}=await import('../scripts/pcc-waiting-plan.mjs'),line={exercise:'Sample one',target:{sets:2,low:5,high:9,loadG:null},section:'main',note:'',circuit:null},file={exercises:library.map(x=>x.data),plan:{templates:[{name:'Sample A',steady:false,circuits:[],lines:[line]}],week:Array(7).fill('Sample A'),buildUp:null}};
 for(const how of ['well','reply lost','request lost','two tabs']){
  const f=await fixture(t),left=()=>f.db.prepare('SELECT COUNT(*) n FROM wellness_workout_waiting').get().n;f.db.exec(waitingPlanSQL(Buffer.from(JSON.stringify(file)),'owner',f.id).sql);let cut=true;
  const lose=async call=>{if(cut&&call.method==='PUT'){cut=false;throw Error('Connection lost');}};if(how==='reply lost')f.after=lose;if(how==='request lost')f.before=lose;
  // The page and the card of one tab ask at once, and so may another tab.
  const reads=await Promise.all([f.load(),f.load(),...(how==='two tabs'?[f.load(f.connect())]:[])]),puts=f.puts().length;
  if(how==='request lost'){a.deepEqual([reads[0].plan,reads[0].waiting.wrong,left(),puts],[null,null,1,1]);reads.splice(0,2,await f.load());}
  for(const {plan,exercises,waiting} of reads)a.deepEqual([plan?.revision,plan?.data.templates[0].name,exercises.length,waiting],[1,'Sample A',3,undefined],how);
  a.equal(left(),0);a.equal(puts,how==='two tabs'?2:1,how);a.equal(f.wellness.getSnapshot().write.phase,'idle');
 }
});
// Today's plan in a build-up: two sets become three in its first stage. The second exercise has a weight.
async function planned(t){
 const f=await fixture(t),heavy={...lines[0],exerciseId:library[1].id,name:library[1].data.name,load:'weight',target:{sets:1,low:4,high:6,loadG:7500}};
 const plan={templates:[{...template,lines:[lines[0],heavy]}],week:Array(7).fill('t1'),buildUp:{from:'2026-01-05',stages:[{weeks:null,mainSets:3,rounds:null,climbs:null,note:''}]}};
 a.ok(await f.wellness.write({command:'save-workout-plan',profileId:f.id,plan,expected:0}));f.calls.length=0;
 // What is on its way counts as `sent` here.
 f.press=async client=>{const outcome=await f.complete(client);return typeof outcome==='string'?outcome:'sent';};
 f.complete=async(client=f.client)=>{const read=client.latest(f.id)??await f.load(client),shown=model.completeSession(model.plannedTemplate(read.plan.data,today),today,libraryOf(read.exercises));return completeToday({workouts:client,profileId:f.id,today,months:read.months,shown,still:()=>true});};
 f.saved=async()=>(await f.load(f.connect())).months.sessions;f.quiet=(client=f.client)=>until(()=>!client.anyUnsaved(),'saved');
 return f;
}
test('spare exercises that wait come in beside a plan by themselves, once, also when the reply is lost',async t=>{
 const {waitingPlanSQL}=await import('../scripts/pcc-waiting-plan.mjs'),file={spares:[{exercise:sample(4,'Sample spare').data,group:'strength',part:'legs',quieterOf:null}],grows:[]};
 for(const lost of [false,true]){
  const f=await fixture(t);a.ok(await f.wellness.write({command:'save-workout-plan',profileId:f.id,plan:{templates:[template],week:Array(7).fill('t1'),buildUp:null},expected:0}));f.db.exec(waitingPlanSQL(Buffer.from(JSON.stringify(file)),'owner',f.id).sql);
  if(lost)f.after=async call=>{if(call.method==='PUT'){f.after=async()=>{};throw Error('lost');}};
  const read=await f.load();a.deepEqual([read.plan.revision,read.exercises.map(x=>x.data.name),read.step.spares.length,'waitingSpares' in read],[1,['Sample spare'],1,false]);await f.load();a.deepEqual(f.puts().map(x=>x.body.command),['save-workout-plan','import-waiting-spares']);
 }
 // One that cannot be used is named and never sent.
 const f=await fixture(t);f.db.prepare('INSERT INTO wellness_workout_waiting VALUES(?,?,?,?,?)').run('owner',f.id,own.id,13,'{"spares":[]}');const read=await f.load();a.deepEqual(read.waitingSpares.wrong,{place:'file',field:''});a.equal(f.puts().length,0);
});
test('new names that wait come in by themselves, and logged workouts show them without being stored again',async t=>{
 const {waitingPlanSQL}=await import('../scripts/pcc-waiting-plan.mjs'),f=await fixture(t),file={names:[{from:'Sample A',to:'Sample Strength'}]},other={...template,id:'t2',name:'Sample B'},input={templates:[template,other],week:Array(7).fill('t1'),buildUp:null};
 a.ok(await f.wellness.write({command:'save-workout-plan',profileId:f.id,plan:input,expected:0}));
 for(const own of [template,other]){const keeper=f.client.open(f.id,model.startSession(own,today,1,library),true);f.done(keeper,0,0,7);await f.settled(keeper);}
 const stored=()=>JSON.stringify(f.db.prepare("SELECT * FROM wellness_workout WHERE kind='workout-session'").all()),kept=stored(),{sql,counts}=waitingPlanSQL(Buffer.from(JSON.stringify(file)),'owner',f.id);a.equal(counts.names,1);f.db.exec(sql);f.calls.length=0;
 const client=f.connect(),read=await f.load(client),names=()=>client.current(read.months).sessions.map(x=>x.data.name).sort();a.deepEqual([f.puts().map(x=>x.body.command),'waitingNames' in read,names()],[['import-waiting-names'],false,['Sample B','Sample Strength']]);a.equal(stored(),kept);
 // Correcting one starts from what is stored, so the shown name is never sent.
 const entry=client.current(read.months).sessions.find(x=>x.data.templateId==='t1');a.equal(client.open(f.id,entry,false).getSnapshot().data.name,'Sample A');a.equal(client.anyUnsaved(),false);
 // A workout that is gone from the plan is shown as it was logged.
 a.ok(await f.wellness.write({command:'save-workout-plan',profileId:f.id,plan:{...input,templates:[other],week:Array(7).fill('t2')},expected:2}));await f.load(client);a.deepEqual(names(),['Sample A','Sample B']);
});
test('changes to exercises that wait come in by themselves, and an open workout keeps the exercise it was started with',async t=>{
 const {waitingPlanSQL}=await import('../scripts/pcc-waiting-plan.mjs'),f=await fixture(t),{id,data}=library.find(x=>x.id===template.lines[0].exerciseId);
 a.ok(await f.wellness.write({command:'save-workout-exercise',profileId:f.id,id,data,expected:0}));a.ok(await f.wellness.write({command:'save-workout-plan',profileId:f.id,plan:{templates:[template],week:Array(7).fill('t1'),buildUp:null},expected:0}));
 const keeper=f.client.open(f.id,model.startSession(template,today,1,library),true);f.done(keeper,0,0,7);await f.settled(keeper);const open=JSON.stringify(keeper.getSnapshot().data);
 f.db.exec(waitingPlanSQL(Buffer.from(JSON.stringify({changes:[{replace:data.name,with:{...data,name:'Sample tilt'}}]})),'owner',f.id).sql);f.calls.length=0;
 const read=await f.load();a.deepEqual([f.puts().map(x=>x.body.command),'waitingChanges' in read,read.plan.data.templates[0].lines[0].name],[['import-waiting-changes'],false,'Sample tilt']);
 a.equal(JSON.stringify(keeper.getSnapshot().data),open);f.done(keeper,0,1,6);await f.settled(keeper);a.equal((await f.load(f.connect())).months.sessions[0].data.items[0].name,data.name);
});
test('mark complete records the numbers of the day once, also after a double press or a lost reply',async t=>{
 for(const lost of ['no','request','reply']){
  const f=await planned(t);let cut=lost!=='no';const cutting=async call=>{if(cut&&call.method==='PUT'){cut=false;throw Error('Connection lost');}};f[lost==='request'?'before':'after']=cutting;
  a.deepEqual((await Promise.all([f.press(),f.press()])).sort(),['saving','sent'],lost);await f.quiet();a.equal(await f.press(),'there');
  const [saved,...more]=await f.saved(),{data}=saved;a.deepEqual([more.length,data.date,data.status,data.startedAtMs,data.minutes],[0,today,'finished',null,2]);
  a.deepEqual(data.items.map(item=>item.sets.map(set=>[set.state,set.value,set.loadG])),[Array(3).fill(['done',5,null]),Array(3).fill(['done',4,7500])]);
  a.equal(f.puts().length,lost==='request'?2:1);a.equal(new Set(f.puts().map(x=>x.key)).size,f.puts().length);a.equal(f.client.opened(f.id),null);
 }
});
test('mark complete adds nothing to a day that has a workout elsewhere, or when it cannot ask',async t=>{
 const f=await planned(t),other=f.connect();await f.load();await f.load(other);
 // Both lists are from before. The other device is first, with a workout that is still open.
 const keeper=other.open(f.id,model.startSession(template,today,1,library),true);f.done(keeper,0,0,8);await f.settled(keeper);
 a.equal(await f.press(),'there');a.deepEqual((await f.saved()).map(x=>x.data.status),['open']);
 const g=await planned(t);await g.load();g.before=async()=>{throw Error('No connection');};a.equal(await g.press(),'unread');a.equal(g.client.anyUnsaved(),false);g.before=async()=>{};
 a.ok(await g.wellness.write({command:'save-workout-plan',profileId:g.id,plan:{templates:[template],week:Array(7).fill('t1'),buildUp:null},expected:1}));
 a.equal(await g.press(),'changed');a.deepEqual(await g.saved(),[]);
});
test('a list from before another device began a workout does not start a second one, but a second on purpose can start',async t=>{
 const f=await planned(t),other=f.connect(),{months}=await f.load(),ask=(shown,wait)=>startedElsewhere({workouts:f.client,profileId:f.id,today,months,shown},wait);a.equal(await ask([]),false);
 const keeper=other.open(f.id,model.startSession(template,today,1,library),true);f.done(keeper,0,0,8);await f.settled(keeper);
 a.equal(await ask([]),true);const here=f.client.current(f.client.latest(f.id).months).sessions;a.deepEqual(here.map(x=>x.data.status),['open'],'the page then has the one that exists');
 a.equal(await ask([here[0].id]),false);
 // A gym without a connection: the workout can start all the same, and soon.
 f.before=()=>new Promise((_,no)=>setTimeout(no,300,Error('No answer')));a.equal(await ask([],50),false);
});
test('undo of mark as done opens the workout as it was, and never once something was changed after it',async t=>{
 const f=await fixture(t),mark=async()=>{const keeper=f.begin();f.done(keeper,0,0,8);await f.settled(keeper);const before=keeper.getSnapshot().data,finished=model.finishSession(model.confirmRest(before),{minutes:5,effort:'',note:''});endWorkout(keeper,before,finished);await f.settled(keeper);f.client.close();return (await f.load()).months.sessions.find(x=>x.id===keeper.id);};
 // Its calories are worked out after the marking, and are none of the person's own work.
 f.client.weigh(f.id,()=>({kg:600,heightCm:null}));const first=await mark();a.ok(first.data.energy);a.equal(canReopen(first),true);reopenMarked(f.client,f.id,first);await until(()=>!f.client.anyUnsaved(),'saved');
 const [{data,revision}]=(await f.load()).months.sessions;a.deepEqual([data.status,data.minutes,values(data)],['open',null,[['done',8],['open',null]]]);a.equal(canReopen({...first,revision}),false);
 // The same workout goes on and is finished by hand, or is corrected later: that work is not taken back.
 const next=await mark(),own=f.client.open(f.id,next,true);own.change(model.editItem(next.data,0,{note:'Mine'}));await f.settled(own);const later=(await f.load()).months.sessions.find(x=>x.id===next.id);
 a.equal(canReopen(later),false);const puts=f.puts().length;reopenMarked(f.client,f.id,later);a.deepEqual([f.client.anyUnsaved(),f.puts().length],[false,puts]);
});
test('keep going opens a workout as it was before an end that is not stored, also after it was left',async t=>{
 const f=await fixture(t),keeper=f.begin();f.done(keeper,0,0,8);await f.settled(keeper);const before=keeper.getSnapshot().data;f.online=false;
 endWorkout(keeper,before,model.finishSession(model.confirmRest(before),{minutes:5,effort:'',note:''}));await until(()=>keeper.getSnapshot().phase==='waiting','waiting');
 f.client.close();f.client.reopen(f.client.unsaved(f.id)[0]);keepGoing(f.client.opened(f.id).keeper);f.online=true;f.client.retry();await f.settled(keeper);
 const [{data}]=(await f.load()).months.sessions;a.deepEqual([data.status,data.minutes,values(data)],['open',null,[['done',8],['open',null]]]);
 // One that was marked complete with one press had nothing logged before.
 const g=await planned(t);await g.load();g.before=async call=>{if(call.method==='PUT')throw Error('Connection lost');};const whole=await g.complete();await until(()=>whole.getSnapshot().phase==='waiting','waiting');
 keepGoing(whole);g.before=async()=>{};await g.quiet();a.deepEqual([whole.getSnapshot().data.status,whole.getSnapshot().data.items.flatMap(x=>x.sets).filter(x=>x.state!=='open').length,await g.saved()],['open',0,[]]);
});
test('a pasted character that the server refuses never holds back a set',async t=>{
 const f=await fixture(t),keeper=f.begin(),odd='One\u000btwo\ud83d',hurt={kind:'joint',place:'Knee',severity:'mild',lasted:'5\tminutes',resolved:'yes',action:'carried-on'};
 keeper.change({...model.editItem(keeper.getSnapshot().data,0,{note:odd,discomfort:[hurt]}),note:odd});f.done(keeper,0,0,8);await f.settled(keeper);
 let [{data}]=(await f.load()).months.sessions;a.deepEqual([data.note,data.items[0].note,data.items[0].discomfort[0].lasted,data.startedAtMs,values(data)[0]],['One two','One two','5 minutes',1,['done',8]]);
 keeper.change(model.finishSession(keeper.getSnapshot().data,{minutes:5,effort:'',note:'Line\n'+odd}));await f.settled(keeper);
 [{data}]=(await f.load()).months.sessions;a.deepEqual([data.status,data.minutes,data.note],['finished',5,'Line\nOne two']);
});
test('putting back a swapped exercise never makes more sets than a workout can hold',()=>{
 let s=model.swapExercise(model.confirmSet(model.startSession(template,today,1,library),0,0,8,null),0,library[1]);while(s.items[1].sets.length<30)s=model.addSet(s,1);
 const [item,...more]=model.resumeItem(s,0).items;a.deepEqual([more.length,item.sets.length,item.sets.filter(x=>x.state==='done').length],[0,30,1]);
});
test('calories are counted from logged sets only, and always on the low side',()=>{
 // Invented bodies. One main set of 10 reps with a minute of rest is 100 seconds, so 36 of them are an hour.
 const sets=(count,value,state='done')=>Array.from({length:count},()=>({planned:true,state,value:state==='done'?value:null,loadG:null})),item=(section,made,more)=>({...lines[0],section,restS:60,...more,sets:made});
 const work=(items,more)=>({minutes:null,circuits:[],items,...more}),hour=[item('main',sets(36,10))],body={kg:70,heightCm:170};
 a.equal(workoutKcal(work(hour),body),105,'1.5 x 70 kg');a.equal(workoutKcal(work(hour),{kg:70,heightCm:null}),89);a.equal(workoutKcal(work(hour),{kg:100,heightCm:170}),119,'the weight above a BMI of 25 counts for a quarter');
 a.deepEqual([1,30,1440].map(minutes=>workoutKcal(work(hour,{minutes}),body)),[105,105,105],'the minutes of the workout have no part in it');
 a.equal(workoutKcal(work([...hour,item('main',sets(30,0,'open')),item('main',sets(30,0,'skipped'))]),body),105);a.equal(workoutKcal(work([item('main',sets(36,10),{restS:600})]),body),105,'a long rest counts for a minute');
 const circuits=[{id:'c1',name:'Sample round',workS:40,restS:20,roundRestS:60,rounds:2}];a.equal(workoutKcal(work([item('extra',sets(48,40),{unit:'seconds',circuit:'c1'})],{circuits}),body),161);
 // An hour with 40 s of work and a minute of rest a set. The second side adds its 40 s, never another rest, and nothing in a circuit.
 a.equal(workoutKcal(work([item('main',sets(36,10),{side:'leg'})]),body),147,'80 s of work and one rest a set: 84 minutes');
 a.equal(workoutKcal(work([item('extra',sets(48,40),{unit:'seconds',circuit:'c1',side:'arm'})],{circuits}),body),161);
 a.equal(workoutKcal(work([item('neck',sets(36,10))]),body),null);a.equal(workoutKcal(work([item('main',sets(2,10))]),body),6);a.equal(workoutKcal(work([item('stairs',sets(30,3),{unit:'climbs'})]),body),175,'an hour of climbs, and none of the rest after them');a.equal(workoutKcal(work([item('main',sets(1,1),{restS:0})]),body),null,'nothing below 1');
 const climbs=steps=>workoutKcal(work([item('stairs',sets(30,3).map(set=>({...set,steps})),{unit:'climbs'})]),body);a.deepEqual([climbs(30),climbs(60),climbs(15)],[175,350,88],'30 steps are the 40 s of a climb without a number');a.equal(workoutKcal(work(hour),null),null);
 a.equal(workoutKcal(work([item('stairs',sets(200,200),{unit:'climbs'})]),{kg:300,heightCm:null}),3000,'what the server still accepts');
 const day=(date,weightG)=>({date,weightG,steps:null}),days=[day('2026-01-01',71000),day('2026-01-20',null),day('2026-01-10',70000),day('2026-02-01',69000)];
 a.deepEqual(bodyOn(days,1700,'2026-01-31'),body);a.deepEqual(bodyOn(days.slice(0,1),null,'2026-04-01'),{kg:71,heightCm:null});a.equal(bodyOn(days.slice(0,1),null,'2026-04-02'),null,'91 days old');
});
test('the time of a workout is that of its sets and rests, and a typed number stays',async t=>{
 // Invented: a set of 90 reps is 6 minutes at 4 s. The rest that the plan names counts for a minute at most.
 const own={...template,lines:[{...lines[0],restS:600,target:{sets:3,low:90,high:90,loadG:null}}]},begun=model.startSession(own,today,1,library),one=model.confirmSet(begun,0,0,90,null),end=(session,minutes)=>model.finishSession(session,{minutes,effort:'',note:''});
 a.deepEqual([begun,one,model.confirmRest(one)].map(x=>activeMinutes(x,null)),[null,7,21]);a.equal(activeMinutes(model.confirmRest(one),12),12,'quick reps, as the usual length says');a.equal(model.completeSession(own,today,library).minutes,21,'also when it is only ticked');
 a.deepEqual([end(one,7),end(one,30),{...one,minutes:7},end(one,null)].map(x=>typedMinutes(x,null)),[null,30,7,null],'while it is open only a person gives it minutes');
 const two=model.confirmSet(end(one,7),0,1,90,null);a.equal(typedMinutes(two,null,end(one,7)),null,'a correction counts again');a.equal(typedMinutes({...two,minutes:30},null,end(one,30)),30);a.equal(typedMinutes({...two,minutes:null},null,end(one,30)),null,'emptied in a correction, they follow every later set');
 a.deepEqual([waterDue(899,0),waterDue(900,0),waterDue(2000,lastWater(2000)),waterDue(2700,lastWater(2000))],[false,true,false,true]);
});
test('a workout of an earlier day goes on after the app was closed, keeps its day and loses nothing',async t=>{
 const f=await fixture(t),before=addDays(today,-1),keeper=f.client.open(f.id,model.startSession(template,before,1,library),true);f.done(keeper,0,0,8);await f.settled(keeper);
 const later=f.connect(),[entry]=(await f.load(later,before.slice(0,7))).months.sessions;a.deepEqual([entry.data.status,entry.data.date,entry.data.minutes,values(entry.data)[0]],['open',before,null,['done',8]]);
 const again=later.open(f.id,entry,true);f.done(again,0,1,9);await f.settled(again);const {data}=again.getSnapshot();endWorkout(again,data,model.finishSession(data,{minutes:activeMinutes(data,null),effort:'',note:''}));await f.settled(again);
 const [saved,...more]=(await f.load(f.connect(),before.slice(0,7))).months.sessions;a.deepEqual([more.length,saved.data.status,saved.data.date,saved.data.minutes,values(saved.data)],[0,'finished',before,activeMinutes(data,null),[['done',8],['done',9]]]);
});
test('the time from Start to Finish is fixed by the press, kept beside the workout and changes nothing else',async t=>{
 const f=await fixture(t),{startToFinish}=require('../.build/apps/web/src/modules/health/workout-lines'),start=Date.now()-27*3600000,at=start+26*3600000+5*60000,day=wellnessToday(start);
 const load=async()=>(await f.load(f.connect(),day.slice(0,7))).months.sessions[0].data,end=(keeper,now)=>{const {data}=keeper.getSnapshot();endWorkout(keeper,data,model.finishSession(data,{minutes:activeMinutes(data,null),effort:'',note:''}),now);};
 const keeper=f.client.open(f.id,model.startSession(template,day,start,library),true);f.done(keeper,0,0,8);await f.settled(keeper);end(keeper,at);await f.settled(keeper);
 const saved=await load();a.deepEqual([saved.finishedAtMs,startToFinish(saved),saved.minutes],[at,'26\u00a0h\u00a05\u00a0min',activeMinutes({...saved,finishedAtMs:undefined},null)]);
 // A correction goes the same way as an end, and keeps the time.
 const edit=f.connect();const [entry]=(await f.load(edit,day.slice(0,7))).months.sessions,fix=edit.open(f.id,entry,false);f.done(fix,0,1,9);end(fix,at+999999);await f.settled(fix);a.equal((await load()).finishedAtMs,at);
 // Going on again takes it back, and no start or a clock that was set back gives none.
 const held=(data)=>{let now=data;return {getSnapshot:()=>({data:now}),change:next=>{now=next;},save(){}};},one={...saved,status:'open'};delete one.finishedAtMs;
 const going=held(one);end(going,at);a.equal(going.getSnapshot().data.finishedAtMs,at);keepGoing(going);a.deepEqual(going.getSnapshot().data,one);const lost=held(saved);keepGoing(lost);a.deepEqual(lost.getSnapshot().data,one);
 for(const [data,now] of [[{...one,startedAtMs:null},at],[one,start-1]]){const none=held(data);end(none,now);a.ok(!('finishedAtMs' in none.getSnapshot().data));}
});
test('the usual length is the only limit, never the minutes, for the work that was logged',async t=>{
 // Invented: 6 sets of 100 reps are 40 minutes at 4 s, and usually take 20.
 const body={kg:70,heightCm:170},own={...template,lines:[{...lines[0],section:'warm-up',restS:0,target:{sets:6,low:100,high:100,loadG:null}}]},whole=model.completeSession(own,today,library),[item]=whole.items;
 const reps=(sets,minutes,more)=>({...whole,minutes,items:[{...item,sets:Array.from({length:sets},()=>item.sets[0])}],...more}),kcal=(sets,minutes,usual)=>workoutKcal(reps(sets,minutes),body,usual);
 a.deepEqual([20,1,15,300,null].map(minutes=>kcal(6,minutes,20)),[30,30,30,30,30],'whatever the minutes are');a.deepEqual([1,null].map(minutes=>kcal(6,minutes,null)),[61,61],'no limit without a usual length');
 a.deepEqual([3,6,8].map(sets=>kcal(sets,null,20)),[15,30,40],'less work gives less, and more gives more');
 a.deepEqual([kcal(6,null,90),kcal(6,null,5)],[61,61],'a long usual length adds nothing, and an impossible one is none');
 a.deepEqual([20,1,null].map(minutes=>stepsWithin(reps(6,minutes),false,20)),[2000,2000,2000],'the walking follows the same limit');
 const said=(templateId,minutes,from,to)=>({templateId,minutes,from,to}),spans=[said('t1',20,'2026-03-02','2026-03-08'),said('t1',25,'2026-03-10','2026-03-12'),said('t2',30,'2026-03-12',null)],on=(date,templateId='t1')=>usualMinutesOn(spans,{templateId,date});
 a.deepEqual([on('2026-03-04'),on('2026-03-11'),on('2026-03-01'),on('2026-03-20'),on('2026-03-04','t3'),on('2026-03-04',null)],[20,25,25,25,null,null]);
 // What method 4 stored is counted again, in the lists and in the graph alike, and nothing is sent until it is corrected.
 const f=await fixture(t);a.ok(await f.wellness.write({command:'save-workout-plan',profileId:f.id,plan:{templates:[own],week:Array(7).fill(null),buildUp:null},expected:0}));a.ok(await f.wellness.write({command:'save-workout-daily',profileId:f.id,mark:{templateId:'t1',minutes:20},expected:0}));
 a.ok(await f.wellness.write({command:'save-workout-session',profileId:f.id,id:'00000000-0000-4000-8000-0000000000ad',data:reps(6,1,{energy:{kcal:61,method:4}}),expected:0}));f.calls.length=0;f.client.weigh(f.id,()=>body);
 const {months}=await f.load(),entry=f.client.current(months).sessions[0],[day]=f.client.burnt(f.id,month,month).days;a.deepEqual([entry.data.energy,day.extra??day.workouts,day.within,f.puts().length],[{kcal:30,method:6},30,[{steps:2000,kcal:30}],0]);
 const keeper=f.client.open(f.id,entry,false);keeper.change({...keeper.getSnapshot().data,minutes:null});keeper.save();await f.settled(keeper);a.deepEqual(f.puts()[0].body.data.energy,{kcal:30,method:6});
 // A workspace that has not read the plan yet must not settle on the number without the limit.
 const early=f.connect(),before=addDays(today,-1);early.weigh(f.id,()=>body);const late=early.complete(f.id,{...whole,date:before});await f.settled(late);a.deepEqual(late.getSnapshot().data.energy,{kcal:61,method:4});a.deepEqual(early.current((await f.load(early,before.slice(0,7))).months).sessions.map(({data})=>data.energy.kcal),[30,30]);
});
test('an ended workout is stored with its calories, and a correction works them out again',async t=>{
 const f=await fixture(t),body=()=>({kg:70,heightCm:170}),end=session=>model.finishSession(session,{minutes:30,effort:'',note:''}),stored=async id=>(await f.load(f.connect())).months.sessions.find(x=>x.id===id).data;
 f.client.weigh(f.id,body);await f.load();const keeper=f.begin();f.done(keeper,0,0,90);await f.settled(keeper);a.equal(keeper.getSnapshot().data.energy,undefined,'not while it is open');
 const before=keeper.getSnapshot().data;endWorkout(keeper,before,end(before));await f.settled(keeper);a.deepEqual((await stored(keeper.id)).energy,{kcal:11,method:6});
 f.done(keeper,0,1,90);await f.settled(keeper);a.deepEqual((await stored(keeper.id)).energy,{kcal:21,method:6});a.ok(!JSON.stringify(f.puts().map(x=>x.body)).includes('heightCm'),'the body is never sent');
 // Without a weight they stay as long as the work does, and are never made up.
 const other=f.connect(),found=(await f.load(other)).months.sessions.find(x=>x.id===keeper.id),again=other.open(f.id,found,true);
 again.change(model.editItem(found.data,0,{note:'Mine'}));await f.settled(again);a.equal((await stored(keeper.id)).energy.kcal,21);
 f.done(again,0,1,9);await f.settled(again);a.equal((await stored(keeper.id)).energy,undefined);
 const g=await fixture(t);g.client.weigh(g.id,body);const whole=g.client.complete(g.id,model.completeSession({...template,lines:[{...lines[0],target:{sets:2,low:90,high:90,loadG:null}}]},today,library));await g.settled(whole);a.equal((await g.load()).months.sessions[0].data.energy.kcal,21,'marked complete, as planned');
});
test('steps give calories on the low side, never those of a finished workout again, and none without a weight',()=>{
 // Invented days of a 70 kg body, 1.70 m.
 const body={kg:70,heightCm:170},sets=(count,value)=>Array.from({length:count},()=>({planned:true,state:'done',value,loadG:null})),item=(section,made,more)=>({...lines[0],section,restS:60,...more,sets:made});
 const walked=(steps,...within)=>+walkingKcal(steps,within,body).toFixed(1);
 a.deepEqual([0,5000,8000,10000,12000].map(steps=>walked(steps)),[0,87.5,157.5,214.3,271.1],'the edges of the bands');
 const big={steps:3000,kcal:999},low={steps:3000,kcal:35},small={steps:1500,kcal:20};
 a.deepEqual([walked(11000,big),walked(8000,big),walked(2000,big),walked(8000,{steps:3000,kcal:0})],[157.5,87.5,0,157.5],'workouts come off the top');
 a.equal(walked(9000,low),150.9,'no more than its own 35 kcal');a.deepEqual([[low,big,small],[small,low,big]].map(list=>walked(9000,...list)),[55.8,55.8],'in any order');
 a.equal(walkingKcal(6000,[],null),null);
 const moving=[item('warm-up',sets(1,60),{unit:'seconds'}),item('stairs',sets(3,2),{unit:'climbs'}),item('extra',sets(3,20),{unit:'seconds',circuit:'c1'})],still=[item('main',sets(3,10)),item('neck',sets(2,10)),item('stretch',sets(2,30),{unit:'seconds'})],session=(items,more)=>({date:'2026-12-10',status:'finished',minutes:null,circuits:[],items,...more});
 a.equal(stepsWithin(session([...moving,...still]),false),1000,'2 + 4 + 4 minutes that count, so none of the rest after climbs');a.equal(stepsWithin(session(moving,{minutes:3}),false),1000,'whatever the minutes say');a.equal(stepsWithin(session(still),false),0);
 const saved=(id,data)=>({id,revision:1,data}),done=workoutDays([saved('a',session(moving,{energy:{kcal:40,method:2}})),saved('b',session(still)),saved('c',session(moving,{status:'open'}))],()=>body,()=>null,()=>null);a.deepEqual(done,[{date:'2026-12-10',workouts:40,extra:undefined,extraNames:[],within:[{steps:1000,kcal:40},{steps:0,kcal:0}]}]);
 const day=(date,steps,weightG=null)=>({date,steps,weightG}),days=[day('2026-08-01',9000),day('2026-12-08',null,70000),day('2026-12-09',6000),day('2026-12-10',7000)],series=energySeries(days,{days:done,marked:null},1700,7,'2026-12-12'),at=date=>series.points.find(({from})=>from===date);
 a.deepEqual([at('2026-12-09').total,at('2026-12-10').walking.kcal,at('2026-12-10').total,at('2026-12-11').total,at('2026-12-08').total],[111,111,151,null,null],'a day with neither is blank');a.deepEqual([series.all.recorded,series.all.total,series.extra],[2,131,null]);
 a.equal(energySeries(days,{days:[],marked:null},1700,7,'2026-12-12').points[4].total,134,'without its workouts a day keeps all of its steps');
 const early=energySeries(days,{days:[],marked:null},1700,'all','2026-08-02');a.deepEqual([early.points[0].walking,early.points[0].total,early.unweighed],[{kcal:null,unknown:true},null,true],'no weight is not zero');
});
test('no workout ever lowers the total of its day, whatever else was done',()=>{
 // Invented days of a 70 kg body, 1.70 m.
 const body={kg:70,heightCm:170},sets=(count,value)=>Array.from({length:count},()=>({planned:true,state:'done',value,loadG:null})),item=(section,made,more)=>({...lines[0],section,restS:60,...more,sets:made});
 const session=(date,items,more)=>({date,status:'finished',minutes:null,circuits:[],items,...more}),saved=list=>list.map((data,i)=>({id:'s'+i,revision:1,data}));
 const total=(date,steps,list,weighed)=>{
  const done=workoutDays(saved(list),()=>weighed,x=>x.daily?'Sample daily':null,()=>null);
  return energySeries([{date,steps,weightG:weighed&&70000}],{days:done,marked:null},1700,7,date).all.total??0;
 };
 // 30 minutes of main work are 53 kcal and take no steps off. 20 minutes of it for every day are 35, and as many as 2,000 steps.
 const made=(minutes,more)=>{const data=session(today,[item('main',sets(minutes,0),{unit:'seconds'})],more);return {...data,energy:{kcal:workoutKcal(data,body),method:6}};};
 const planned=made(30),daily=made(20,{daily:true}),timed=data=>({...data,items:data.items.map(x=>({...x,sets:x.sets.map(set=>({...set,value:0}))}))});
 a.deepEqual([planned.energy.kcal,daily.energy.kcal],[53,35]);
 a.deepEqual([total(today,8000,[timed(planned)],body),total(today,8000,[timed(planned),timed(daily)],body)],[211,211]);
 let seed=1;const random=n=>(seed=seed*48271%2147483647)%n,sections=['neck','warm-up','main','stairs','extra','stretch'];
 for(let day=0;day<400;day++){
  const weighed=day%9?body:null,list=Array.from({length:1+random(4)},()=>{
   const items=Array.from({length:1+random(3)},()=>item(sections[random(6)],sets(1+random(20),random(90)),{unit:'seconds'})),data=session(today,items,{daily:random(2)===0,minutes:random(3)?null:1+random(40)});
   // Some have a number that is unknown, or none at all.
   const kcal=random(7)?workoutKcal(data,weighed):null;return kcal===null?data:{...data,energy:{kcal,method:6}};
  }),steps=[0,random(500),random(4000),random(25000)][random(4)],all=total(today,steps,list,weighed);
  for(let i=0;i<list.length;i++)a.ok(total(today,steps,list.filter((_,n)=>n!==i),weighed)<=all,'day '+day+' without workout '+i);
 }
});
test('calories stand in the weeks and months of the steps graph, and their parts add up',()=>{
 for(const [length,unit] of [[120,'day'],[121,'week'],[1101,'month']]){
  const today='2026-12-20',days=Array.from({length},(_,i)=>({date:addDays(today,i+1-length),steps:i%3<2?5000+i%7*900:null,weightG:i%30?null:71000})),done=days.filter((_,i)=>i%5===0).map(({date},i)=>({date,workouts:i%2?70:undefined,extra:i%3?11:undefined,extraNames:i%3?['Sample daily']:[],within:[{steps:400,kcal:11}]}));
  const {unit:own,points}=energySeries(days,{days:done,marked:null},1650,'all',today),steps=buildSeries(days,'steps','all',today);a.equal(own,unit);a.equal(steps.unit,unit);
  a.deepEqual(points.map(({from,to})=>[from,to]),steps.points.map(({from,to})=>[from,to]));
  for(const {walking,workouts,extra,total} of points)if(total!==null)a.equal(total,(walking.kcal??0)+(workouts.kcal??0)+(extra.kcal??0));
  a.ok(points.some(({extra})=>extra.kcal));
 }
});
test('the workout for every day has a part of its own, and none of its time counts as walking too',async t=>{
 const f=await fixture(t),before=addDays(today,-1),daily=name=>({...template,id:'t2',name,lines:[{...lines[0],unit:'seconds',target:{sets:1,low:1200,high:1200,loadG:null}}]}),write=async command=>a.ok(await f.wellness.write({profileId:f.id,...command}));
 const plan=(templates,expected)=>write({command:'save-workout-plan',plan:{templates,week:Array(7).fill('t1'),buildUp:null},expected}),put=(n,own,date)=>write({command:'save-workout-session',id:'00000000-0000-4000-8000-0000000000b'+n,data:model.completeSession(own,date,library,own===template?null:20),expected:0});
 // Written straight to the server, so the month of the day before is read again too: on the first of a month it is another one.
 const burnt=async()=>{await f.load(f.client,before.slice(0,7));await f.client.history(f.id,'',month,AbortSignal.timeout(5000));return f.client.burnt(f.id,'',month);};
 await plan([template,daily('Sample daily')],0);f.client.weigh(f.id,()=>({kg:70,heightCm:170}));a.equal((await burnt()).marked,null);
 // The one from before the mark is like any other workout. In the new one 20 minutes of the main part are 35 kcal, and as many as 2,000 steps.
 await write({command:'save-workout-daily',mark:{templateId:'t2',minutes:20},expected:0});await put(1,daily('Sample daily'),before);await put(2,daily('Sample daily'),today);await put(3,template,today);
 const found=await burnt(),days=[{date:before,steps:6000,weightG:70000},{date:today,steps:6000,weightG:null}],series=energySeries(days,found,1700,7,today),[old,now]=series.points.slice(-2);
 a.deepEqual([old.walking.kcal,old.workouts.kcal,old.extra.kcal,old.total],[111,35,null,146]);a.deepEqual([now.walking.kcal,now.workouts.kcal,now.extra.kcal,now.total],[76,1,35,112],'each workout takes no more off the walking than it adds');a.equal(series.extra,'Sample daily');
 await plan([template,daily('Sample new name')],1);const renamed=await burnt();a.deepEqual([renamed.marked,renamed.days.at(-1).extraNames],['Sample new name',['Sample new name']]);
 await plan([template],2);const gone=await burnt();a.deepEqual([gone.marked,gone.days.at(-1).extraNames,gone.days.at(-1).extra],[null,['Sample daily'],35],'deleted from the plan');
});
test('calories by the older method are shown by the current one, and nothing is changed or sent until the workout is',async t=>{
 const f=await fixture(t),begun=model.startSession(template,today,1,library),made=model.finishSession(model.confirmSet({...begun,items:begun.items.map(item=>({...item,side:'leg'}))},0,0,60,null),{minutes:null,effort:'',note:''}),id='00000000-0000-4000-8000-0000000000aa';
 a.ok(await f.wellness.write({command:'save-workout-session',profileId:f.id,id,data:{...made,energy:{kcal:10,method:1}},expected:0}));f.calls.length=0;
 const shown=async()=>f.client.current((await f.load()).months).sessions[0];a.deepEqual((await shown()).data.energy,{kcal:10,method:1},'as long as no weight is known');
 f.client.weigh(f.id,()=>null);a.equal((await shown()).data.energy.kcal,10);f.client.weigh(f.id,()=>({kg:85,heightCm:190}));
 const entry=await shown();a.deepEqual([entry.revision,entry.data.energy],[1,{kcal:17,method:6}]);a.equal(f.client.burnt(f.id,month,month).days[0].workouts,17);
 const keeper=f.client.open(f.id,entry,false);keeper.save();await new Promise(next=>setTimeout(next,30));a.deepEqual([keeper.unsaved(),f.puts().length,keeper.getSnapshot().data.energy],[false,0,{kcal:10,method:1}]);
 keeper.change(model.editItem(keeper.getSnapshot().data,0,{note:'Mine'}));keeper.save();await f.settled(keeper);const [{body}]=f.puts();a.deepEqual([body.expected,body.data.energy],[1,{kcal:17,method:6}]);
});
test('old pain is marked as gone in the workout that holds it, and not over a change of another device',async t=>{
 const f=await fixture(t),{openPain,painGone}=require('../.build/apps/web/src/modules/health/workout-harder'),id='00000000-0000-4000-8000-0000000000ab',signal=AbortSignal.timeout(5000);
 const done=model.completeSession(template,'2026-12-03',library),pain={kind:'joint',place:'Knee',severity:'mild',lasted:'',resolved:'no',action:'carried-on'},made=model.editItem(done,0,{discomfort:[pain]}),store=(data,expected)=>f.wellness.write({command:'save-workout-session',profileId:f.id,id,data,expected});
 a.ok(await store(made,0));await f.load();await f.client.history(f.id,'',month,signal);const [found]=openPain(f.client.past(f.id,'',month)),mark=()=>f.client.correct(f.id,found.entry,session=>painGone(session,found));
 a.ok(await store({...made,note:'Theirs'},1));f.calls.length=0;mark();const [keeper]=f.client.unsaved(f.id);for(let i=0;i<100&&!keeper.getSnapshot().theirs;i++)await new Promise(next=>setTimeout(next,10));
 a.deepEqual([keeper.getSnapshot().phase,f.puts().length,f.puts()[0].body.expected],['changed',1,1]);
 keeper.choose('theirs');const [again]=openPain(f.client.past(f.id,'',month));a.deepEqual([again.entry.revision,again.entry.data.note],[2,'Theirs']);
 f.client.correct(f.id,again.entry,session=>painGone(session,again));await f.settled(keeper);for(let i=0;i<100&&f.client.anyUnsaved();i++)await new Promise(next=>setTimeout(next,10));
 const [now]=f.client.past(f.id,'',month);a.deepEqual([now.revision,now.data.note,now.data.items[0].discomfort[0].resolved,openPain([now]).length],[3,'Theirs','yes',0]);
});
test('the graph of calories asks only for months that nothing has read, and once',async t=>{
 const f=await fixture(t),signal=AbortSignal.timeout(5000),asked=()=>f.calls.splice(0).map(({path})=>path.split('/workouts')[1]);
 a.equal(f.client.burnt(f.id,'','2027-04'),null);const card=f.client.load(f.id,'2027-03','2027-04',signal);
 // It began while the card was reading, and nothing before December 2026 is asked for.
 a.equal(await f.client.history(f.id,'2027-03','2027-04',signal),true);await card;a.deepEqual(asked(),['','/2027-03_2027-03','/2027-04_2027-04']);
 a.equal(f.client.burnt(f.id,'','2027-04'),null,'months that are missing are never taken for empty ones');
 const before=f.client.getSnapshot();a.equal(await f.client.history(f.id,'','2027-04',signal),true);a.notEqual(f.client.getSnapshot(),before,'the graph is told');a.deepEqual(asked().sort(),['/2026-12_2026-12','/2027-01_2027-01','/2027-02_2027-02']);
 a.equal(await f.client.history(f.id,'','2027-04',signal),true);a.deepEqual([asked(),f.client.burnt(f.id,'','2027-04')],[[],{days:[],marked:null}]);
 const bare=await fixture(t,{table:false});a.equal(await bare.client.history(bare.id,'','2027-04',signal),false);a.equal(bare.client.burnt(bare.id,'','2027-04'),null);
});
test('nothing waits for the weight in a workspace that has closed, and a held workout keeps its calories',async t=>{
 const body=()=>({kg:70,heightCm:170}),long={...template,lines:[{...lines[0],target:{sets:2,low:90,high:90,loadG:null}}]};
 for(const end of ['signed out','the limit','the limit, and back']){
  const {f,s,session,client,silence,limit}=await closing(t);a.ok(await f.wellness.write({command:'save-workout-plan',profileId:f.id,plan:{templates:[long],week:Array(7).fill('t1'),buildUp:null},expected:0}));
  await f.load(client);client.weigh(f.id,body);let weigh;
  const pressed=completeToday({workouts:client,profileId:f.id,today,months:{from:month,to:month},shown:model.completeSession(long,today,libraryOf((await f.load()).exercises)),still:()=>true,weighed:()=>new Promise(next=>{weigh=next;})});
  // Whatever is read beside the weight has its answer before the workspace closes.
  await new Promise(done=>setTimeout(done,40));if(end==='signed out')await session.logout();else{await silence();await limit();}client.weigh(f.id,body);a.equal(client.body(f.id,today),undefined,end+': no weight stays');
  if(end==='the limit, and back'){s.down=false;await session.verify();client.weigh(f.id,body);}
  weigh();const made=await pressed;
  if(end!=='the limit, and back'){a.deepEqual([made,client.anyUnsaved(),client.unsaved(f.id),(await f.load()).months.sessions],['unread',false,[],[]],end);continue;}
  await f.settled(made);const [saved,...more]=(await f.load()).months.sessions;a.deepEqual([more.length,saved.data.energy],[0,{kcal:21,method:6}]);
 }
 // It ended without a connection, and gets a note after the workspace is back but before the weight is.
 const {f,s,session,client,keeper,silence,limit}=await closing(t);client.weigh(f.id,body);f.online=false;f.done(keeper,0,0,90);f.done(keeper,0,1,90);keeper.change(model.finishSession(keeper.getSnapshot().data,{minutes:30,effort:'',note:''}));
 await until(()=>keeper.getSnapshot().phase==='waiting','waiting');await silence();await limit();s.down=false;await session.verify();
 keeper.change(model.editItem(keeper.getSnapshot().data,0,{note:'Mine'}));f.online=true;client.retry();await f.settled(keeper);const [{data}]=(await f.load()).months.sessions;a.deepEqual([data.items[0].note,data.energy],['Mine',{kcal:21,method:4}]);
});
test('a second tap of one thumb does nothing on the screen that the first one brought, and every other press acts at once',async()=>{
 let now=1000,logged=0;const press=createPress(()=>now),set=press.once(()=>{logged++;}),tap=(x,y,after,many)=>{now+=after;if(press.early({clientX:x,clientY:y,timeStamp:now},many))return false;set();return true;};
 a.equal(tap(200,800,1000),true);press.drawn();a.equal(tap(205,803,150),false,'the same thumb again');a.equal(tap(300,500,30),true,'another control, while the screen still moves');press.drawn();
 a.equal(tap(200,800,60),true,'the next screen too');a.equal(logged,3);press.drawn();
 for(let i=0;i<12;i++)a.equal(tap(200,800,120),false,'tapping on and on stays one press');a.equal(tap(200,800,420),true);a.equal(logged,4);
 press.drawn();a.deepEqual([150,150,150,100].map(after=>tap(200,800,after,true)),[false,false,true,true],'a plus in that spot is held for a moment only');
 // The phone was busy drawing for longer than all that when the second tap came.
 now+=2000;a.equal(tap(200,800,0),true);const made=now;now+=900;press.drawn();a.equal(press.early({clientX:200,clientY:800,timeStamp:made+150}),true);a.equal(press.early({clientX:300,clientY:500,timeStamp:made+160}),false);
 now+=2000;await new Promise(done=>setTimeout(done,5));press.drawn();a.equal(tap(200,800,150),false,'a screen that came by itself: this was aimed at the old one');logged=0;a.equal(tap(200,800,160),true);
 set();a.equal(logged,1,'once on a screen that stays');
});
test('two versions of a workout are told apart by what differs',()=>{
 const start=model.startSession({...template,lines:[...lines,{...lines[0],exerciseId:library[1].id,}]},today,1,library),here=model.confirmSet(start,0,0,8,null);
 a.deepEqual(model.differences(model.confirmSet(start,1,1,6,null),here),['Sample one: nothing logged there, 8 reps here','Sample three: 6 reps there, nothing logged here']);
 a.deepEqual(model.differences({...model.confirmSet(start,0,1,8,null),status:'finished',note:'Sample'},here),['Finished there, still open here','Sample one: not the same open or skipped sets','The whole workout: not the same note']);
 a.deepEqual(model.differences(model.addExercise(here,library[2]),here),[library[2].data.name+': only there']);
});
test('two devices that mark one workout complete save it once, and the slower one shows the one that exists',async t=>{
 // The other device is faster between the read and the save, or while the save waits for a connection.
 for(const lost of [false,true]){
  const f=await planned(t),other=f.connect();let step=0;await f.load(other);
  f.before=async call=>{if(call.method!=='PUT'||step++)return;a.equal(await f.press(other),'sent');await f.quiet(other);if(lost)throw Error('Connection lost');};
  const keeper=await f.complete();await f.quiet();a.equal(isNeedless(keeper),true);
  const [one,...more]=await f.saved();a.equal(more.length,0);a.notEqual(one.id,keeper.id);a.deepEqual(f.client.current(f.client.latest(f.id).months).sessions,[one]);
  // A second workout of the day, logged on purpose, is saved as before.
  const second=f.begin();f.done(second,0,0,8);second.change(model.finishSession(second.getSnapshot().data,{minutes:5,effort:'',note:''}));await f.settled(second);a.equal((await f.saved()).length,2);
 }
});
test('undo takes back only what mark complete made, and the day can then be recorded again',async t=>{
 const f=await planned(t);await f.press();await f.quiet();const [first]=await f.saved();a.equal(model.markedWhole(first.data),true);
 const own=model.confirmSet(first.data,0,1,9,null);a.equal(model.markedWhole(own),false);a.equal(model.markedWhole({...first.data,note:'Mine'}),false);
 const puts=f.puts().length;undoComplete(f.client,f.id,{...first,data:own});a.deepEqual([f.client.anyUnsaved(),f.puts().length],[false,puts]);
 undoComplete(f.client,f.id,first);undoComplete(f.client,f.id,first);a.equal(await f.press(),'saving');await f.quiet();a.deepEqual(await f.saved(),[]);
 a.equal(await f.press(),'sent');await f.quiet();const [again,...more]=await f.saved();a.equal(more.length,0);a.notEqual(again.id,first.id);
});
test('marking the rest as done never changes what was logged, skipped, swapped or stopped',()=>{
 const four=[1,2,3,4].map(n=>({...lines[0],exerciseId:sample(n,'').id,name:'Sample '+n,load:'weight',target:{sets:3,low:5,high:9,loadG:4000}}));let s=model.startSession({...template,lines:four},today,1,library);
 s=model.confirmSet(s,0,0,11,6000);s=model.clearSet(s,0,1,'skipped');s=model.endItem(s,1);s=model.confirmSet(s,2,0,3,4000);s=model.confirmSet(s,3,0,4,4000);
 const hurt={kind:'joint',place:'Knee',severity:'mild',lasted:'',resolved:'yes',action:'carried-on'};s=model.editItem(s,3,{discomfort:[hurt]});s=model.swapExercise(s,2,library[0]);
 const next=model.confirmRest(s),sets=next.items.map(item=>item.sets.map(({state,value,loadG})=>[state,value,loadG].join(' ').trim()));
 // The weight goes on from the set before, and so does a number above the plan, as the log proposes them. A lower one does not.
 a.deepEqual(sets,[['done 11 6000','skipped','done 11 6000'],['open','open','open'],['done 3 4000'],['done 8','done 8'],['done 4 4000','done 5 4000','done 5 4000']]);
 a.deepEqual(next.items.map(({ended,swappedFrom,discomfort})=>[ended,swappedFrom,discomfort.length]),[['',null,0],['skipped',null,0],['stopped',null,0],['','Sample three',0],['',null,1]]);
 a.equal(model.openSets(next),0);a.equal(model.confirmRest(next),next);a.equal(model.openSets(s),5);
});
test('a plan that is too large says so and suggests what to do',async t=>{
 const f=await fixture(t),long=[...lines,...lines,...lines,...lines].flatMap(line=>Array(5).fill({...line,name:'x'.repeat(1500)})),plan={templates:Array.from({length:14},(_,i)=>({id:'t'+i,name:'Sample '+i,lines:long,circuits:[],steady:false})),week:Array(7).fill(null),buildUp:null};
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
 a.ok(await write({command:'save-workout-plan',plan:{templates:[template],week,buildUp:null},expected:0}));
 const keeper=f.begin();f.done(keeper,0,0,8);await f.settled(keeper);const [before]=(await f.load()).months.sessions;
 a.ok(await write({command:'save-workout-plan',plan:{templates:[{...template,name:'Renamed',lines:[{...lines[0],target:{sets:5,low:20,high:30,loadG:7500}}]}],week,buildUp:null},expected:1}));
 a.ok(await write({command:'save-workout-exercise',id:own.id,data:{...own.data,name:'Own name',unit:'seconds'},expected:0}));
 const read=await f.load();a.deepEqual(read.months.sessions,[before]);a.deepEqual(f.client.current(read.months).sessions,[{...before,data:{...before.data,name:'Renamed'}}],'only the name is the present one');
 f.done(keeper,0,1,9);await f.settled(keeper);const [{data}]=(await f.load()).months.sessions;
 a.deepEqual([data.name,data.items[0].name,data.items[0].unit,data.items[0].target],['Sample A',own.data.name,'reps',lines[0].target]);
});
test('a year is read month by month, a few at a time, and one month that fails never looks empty',async t=>{
 const f=await fixture(t),keeper=f.begin();f.done(keeper,0,0,8);await f.settled(keeper);
 const from=shiftMonth(month,-11),all=Array.from({length:12},(_,i)=>shiftMonth(from,i)),asked=()=>f.calls.map(x=>x.path.split('/workouts/')[1]).filter(Boolean),load=()=>f.client.load(f.id,from,month,AbortSignal.timeout(5000));
 await f.load();let open=0,most=0;f.calls.length=0;f.before=async()=>{most=Math.max(most,++open);await new Promise(next=>setTimeout(next,2));};f.after=async()=>{open--;};
 const {months}=await load();a.deepEqual(asked(),all.map(x=>x+'_'+x));a.ok(most<=4,String(most));a.deepEqual([months.from,months.to,months.sessions.length],[from,month,1]);
 f.calls.length=0;f.before=async({path})=>{if(path.includes(all[4]))throw Error('cut');};
 await a.rejects(load());a.ok(asked().length<12,'no more are asked for');a.equal(f.client.latest(f.id).months.sessions.length,1,'the last good read stays');
 f.before=async()=>{};a.equal((await load()).months.sessions.length,1);
});
test('daily records work while workouts are not set up or fail, and the session goes on',async t=>{
 const f=await fixture(t,{table:false}),day={date:today,weightG:null,steps:4000};
 a.ok(await f.wellness.write({command:'save-day',profileId:f.id,day,expected:0}));
 const works=async()=>{a.deepEqual((await f.wellness.days(f.id,AbortSignal.timeout(5000))).days,[day]);a.equal(f.ended,false);};
 f.calls.length=0;a.deepEqual(await f.load(),{state:'unavailable'});a.equal(f.calls.length,1,'the months are not asked for');await works();
 f.db.exec(sql('optional/0018_wellness_workouts.sql'));f.db.exec('ALTER TABLE wellness_workout RENAME COLUMN sealed TO other');await a.rejects(f.load());await works();
});
// A device clock and the page's own one, moved by hand.
function timing(){
 const at={wall:1e12,steady:0},raised=[],timers=createTimers(createClock(()=>at.wall,()=>at.steady),(mark,late,{kind})=>raised.push([kind,mark,late]));
 return {at,raised,timers,pass:(ms,asleep=false)=>{at.wall+=ms;if(!asleep)at.steady+=ms;},shows:()=>{const {phase,seconds}=readTimer(timers.getSnapshot(),timers.elapsed());return [phase,seconds];}};
}
const hold=(set=0)=>({item:0,exerciseId:own.id,name:own.data.name,set});
test('a rest is right after the page was hidden, says once that it is over, and goes on counting',()=>{
 const {raised,timers,pass,shows}=timing();timers.rest(60);pass(18000);timers.check();a.deepEqual(shows(),['running',42]);
 // Locked: nothing runs, and the page's own clock may stand still.
 pass(57000,true);timers.check();timers.check();a.deepEqual([shows(),raised],[['over',75],[['rest','end',15000]]]);
 timers.more(15);a.deepEqual(shows(),['running',15]);pass(15000);timers.check();a.deepEqual([shows(),raised.length],[['over',90],2]);
});
test('a device clock that is set back does not stop or lengthen a timer',()=>{
 const {at,raised,timers,pass,shows}=timing();timers.rest(60);pass(20000);timers.check();at.wall-=3600000;pass(10000);a.deepEqual(shows(),['running',30]);
 pass(30000);timers.check();a.deepEqual([shows(),raised.length],[['over',60],1]);
});
test('a pause does not count, and a reset starts from nothing',()=>{
 const {raised,timers,pass,shows}=timing();timers.free(60);pass(20500);timers.pause();pass(300000);timers.check();a.deepEqual(shows(),['running',40]);
 timers.resume();pass(39500);timers.check();a.deepEqual([shows(),raised.length],[['over',60],1]);
 timers.reset();pass(5000);a.deepEqual(shows(),['running',60]);timers.resume();pass(60000);timers.check();a.equal(raised.length,2);
});
test('only one timer runs, and a stopwatch counts from the end of its lead-in',()=>{
 const {raised,timers,pass,shows}=timing();timers.rest(60);pass(50000);timers.hold(hold(),30);a.deepEqual(shows(),['lead',3]);
 pass(2000);a.equal(timers.stop(),0,'stopped before it began');pass(60000);timers.check();a.deepEqual([timers.getSnapshot(),raised],[null,[]]);
 timers.hold(hold(),30);pass(3000);timers.check();a.deepEqual([shows(),raised.map(x=>x[1])],[['running',0],['go']]);
});
test('a timed set stops at its length, also when that is seen late, and one stopped before it goes on',()=>{
 const {raised,timers,pass,shows}=timing(),start=()=>{timers.hold(hold(),30);pass(3000);timers.check();};
 start();pass(12900);timers.end();pass(60000);a.deepEqual([shows(),timers.getSnapshot().ended],[['running',12],true]);
 // The end comes while the phone is locked.
 timers.resume();pass(57000,true);timers.check();pass(5000);timers.check();
 a.deepEqual([shows(),raised],[['over',30],[['hold','go',0],['hold','end',39900]]]);
 timers.resume();pass(5000);a.equal(timers.stop(),30,'nothing is left to go on with');
 start();timers.pause();pass(30000);timers.resume();pass(30400);timers.check();a.equal(timers.stop(),30);
 timers.free(null);pass(70000);timers.check();a.equal(timers.stop(),70);
 // Ended while it is paused: the pause does not count, and it can still go on.
 start();pass(12900);timers.pause();pass(30000);timers.end();a.deepEqual([shows(),timers.getSnapshot().ended],[['running',12],true]);timers.resume();pass(5000);a.equal(timers.stop(),17);
 timers.hold(hold(),30);pass(1000);timers.pause();pass(30000);a.equal(timers.stop(),0,'paused before it began');
});
test('on the tile the planned workout and the one for every day each keep their own state, in every combination',()=>{
 const every={...template,id:'t2',name:'Evening stretches'},plan={templates:[template,every],week:Array(7).fill('t1'),versions:[{from:'2026-01-01',week:Array(7).fill('t1')}],buildUp:null},extras=[{templateId:'t2',minutes:15,from:today,to:null}];
 const session=(own,status)=>({...model.startSession(own,today,null,library),status}),entry=(own,status)=>({id:own.id+status,revision:1,data:session(own,status)}),left=own=>({date:today,name:own.name,getSnapshot:()=>({data:session(own,'open')})});
 const add={todo:()=>{},open:(own,day)=>day.sessions.push(entry(own,'open')),begun:(own,day)=>day.begun.push(left(own)),saved:(own,day)=>day.sessions.push(entry(own,'finished'))};
 const see=(of,{sessions,begun},more={})=>{const {home,extra}=tileParts({plan:{...plan,...of},sessions,today,extras,grows:[],...more},begun),name=part=>part&&[part.state,(part.entry?.data??part.keeper??part.template)?.name];return [name(home),name(extra)];};
 for(const home of Object.keys(add))for(const extra of Object.keys(add)){
  const day={sessions:[],begun:[]};add[extra](every,day);add[home](template,day);a.deepEqual(see({},day),[[home,'Sample A'],[extra,'Evening stretches']],home+' and '+extra);
  // On a rest day the extra one is still only the extra one.
  if(home==='todo')a.deepEqual(see({week:Array(7).fill('rest')},day),[['none',undefined],[extra,'Evening stretches']]);
 }
 // Without the mark, or on a day that plans that very workout, there is only one part.
 const none={sessions:[],begun:[]};a.deepEqual(see({},none,{extras:[]}),[['todo','Sample A'],null]);a.deepEqual(see({week:Array(7).fill('t2')},{sessions:[entry(every,'finished')],begun:[]}),[['saved','Evening stretches'],null]);
});
test('a light day asks for the workout that was missed this week, and only for that',()=>{
 // Monday 2 March 2026: three workouts, rest, the first one again, the light one on Saturday, rest.
 const kind=(id,name,more={})=>({...template,id,name,...more}),[one,two,three,light,every]=[kind('a','Sample A'),kind('b','Sample B',{lines:lines.map(line=>({...line,section:'main',target:{...line.target,sets:3}}))}),kind('c','Sample C'),kind('l','Sample light',{steady:true}),kind('e','Sample daily')];
 const week=['a','b','c','rest','a','l','rest'],templates=[one,two,three,light,every],planFrom=(from,more={})=>({templates,week,buildUp:null,versions:[{from,week:[]}],...more}),plan=planFrom('2026-01-01'),saturday='2026-03-07';
 let n=0;const on=(day,own,more={})=>({id:'s'+n++,revision:1,data:{...model.completeSession(own??one,'2026-03-0'+day,library),...(own?{}:{templateId:null,name:'Workout'}),...more}});
 const due=(sessions,more={})=>{const {template:{id},moved}=dueToday({plan,sessions,today:saturday,extras:[],grows:[],...more});return moved?id+' from '+moved.from.slice(-1):id;};
 const all=[on(2,one),on(3,two),on(4,three),on(6,one)],without=(...days)=>all.filter(({data})=>!days.includes(Number(data.date.slice(-1))));
 a.equal(due(all),'l','nothing missed');a.equal(due(without(3)),'b from 3');a.equal(due(without(3,4)),'c from 4','the latest one');
 // Part of it is not missed, and one without a single set is.
 const half=model.confirmSet(model.startSession(two,'2026-03-03',null,library),0,0,8,null),none=model.finishSession(model.startSession(two,'2026-03-03',null,library),{minutes:null,effort:'',note:''});
 a.equal(due([...without(3),{id:'h',revision:1,data:half}]),'l');a.equal(due([...without(3),{id:'n',revision:1,data:none}]),'b from 3');
 // Made up on the rest day. The same workout of another day only makes up for itself, once.
 a.equal(due([...without(3),on(5,two)]),'l');a.equal(due(without(2)),'a from 2');a.equal(due([...without(2,6),on(5,one)]),'a from 6');
 // Tuesday's place was taken by Monday's workout, so Tuesday's own one is left. One that the week does not plan took its place.
 a.equal(due([on(3,one),on(4,three),on(6,one)]),'b from 3');a.equal(due([...without(3),on(3,null)]),'l');
 // Days before the plan are not known, and last week is over.
 a.equal(due([on(6,one)],{plan:planFrom('2026-03-05')}),'l');a.equal(due([],{plan:planFrom('2026-03-05')}),'a from 6');a.equal(due([],{today:'2026-03-02'}),'a');
 // The workout for every day neither counts for the planned one nor stands on today twice.
 const extras=[{templateId:'e',minutes:15,from:'2026-03-01',to:null}];a.equal(due([...without(3),on(3,every)],{extras}),'b from 3');a.equal(due(without(3),{extras:[{...extras[0],templateId:'b'}]}),'l');
 // It has its own numbers of today, also of the build-up, and the plan stays as it was.
 const buildUp={from:'2026-02-02',stages:[{weeks:null,mainSets:5,rounds:null,climbs:null,note:''}]},built=dueToday({plan:{...plan,buildUp},sessions:without(3),today:saturday,extras:[],grows:[]});a.deepEqual([built.template.lines[0].target.sets,built.moved.light.lines[0].target.sets],[5,2]);
 // What was begun or done on the light day stands there, and a day that is over shows no move.
 const data={plan,sessions:without(3),today:saturday,extras:[],grows:[]},home=(sessions,begun=[])=>tileParts({...data,sessions},begun).home,done=on(7,two);a.equal(home(data.sessions).moved.from,'2026-03-03');
 a.deepEqual([home([...data.sessions,on(7,light)]).state,home([...data.sessions,done]).entry?.id],['saved',done.id]);a.equal(home(data.sessions,[{date:saturday,getSnapshot:()=>({data:model.startSession(light,saturday,1,library)})}]).state,'begun');
 a.equal(otherDay({...data,today:'2026-03-08'},saturday,()=>null).home.title,'Sample light');
 const sum=summariseWeek({plan,sessions:[...data.sessions,done],stairs:[],day:saturday,today:saturday});a.deepEqual([sum.workouts,sum.kept,sum.plannedSoFar],[4,4,5]);a.equal(model.dayStatus(plan,[...data.sessions,done],'2026-03-03',saturday),'none');
});
test('a light day to come shows the workout that will take its place, and never one that today still asks for',()=>{
 // Monday 2 March 2026: a workout on every day but Thursday, and the light one on Sunday. Saturday is today.
 const kind=(id,name,more={})=>({...template,id,name,...more}),[one,two,three,light]=[kind('a','Sample A'),kind('b','Sample B'),kind('c','Sample C'),kind('l','Sample light',{steady:true})],saturday='2026-03-07',sunday='2026-03-08';
 const planOf=(...week)=>({templates:[one,two,three,light],week,buildUp:null,versions:[{from:'2026-01-01',week:[]}]}),plan=planOf('a','b','c','rest','b','a','l');
 const on=(day,own)=>({id:'s'+day+own.id,revision:1,data:model.completeSession(own,'2026-03-0'+day,library)}),all=[on(2,one),on(3,two),on(4,three),on(6,two)],without=day=>all.filter(({data})=>!data.date.endsWith(day));
 const due=(sessions,{date=sunday,...more}={})=>{const {template:{id},moved}=dueOn({plan,sessions,today:saturday,extras:[],grows:[],...more},date);return moved?id+' from '+moved.from.slice(-1):id;};
 a.equal(due(all),'l','nothing missed, and today is still open');a.equal(due(without(6)),'b from 6');a.equal(due([...without(6),on(7,one)]),'b from 6','today is done');a.equal(due([...without(6),on(7,two)]),'l','made up today');
 a.equal(due(without(6),{date:'2026-03-15'}),'l','next week');a.equal(due(all,{today:sunday}),'a from 7','today ended undone');
 // Monday's workout is planned for today again: doing it today is today's own one and makes up for nothing.
 a.equal(due([...without(2),on(7,one)]),'a from 2');
 // With two light days each missed workout is shown once, unless today was used for something else.
 const pair={plan:planOf('a','b','c','rest','b','l','l')};a.deepEqual([due(without(6),{...pair,date:saturday}),due(without(6),pair)],['b from 6','l']);a.equal(due([...without(6),on(7,light)],pair),'b from 6');
 a.equal(due([...without(6),{id:'o',revision:1,data:model.startSession(two,saturday,1,library)}],pair),'l','started today');
 // The card of that day says where it comes from, and has nothing that could be started.
 const {home}=otherDay({plan,sessions:without(6),today:saturday,extras:[],grows:[]},sunday,()=>70);a.deepEqual([home.title,home.facts[0],home.facts[1],home.facts.at(-1)],['Sample B','Planned','Moved from Friday','70 kcal']);a.ok(!('template' in home));
});
test('another day on the tile shows what that day holds, and nothing that could be saved to today',()=>{
 const React=require('react'),ts=require('typescript'),{renderToStaticMarkup}=require('react-dom/server'),built='../.build/apps/web/src/modules/health/',source=fs.readFileSync(path.join(__dirname,'../apps/web/src/modules/health/WorkoutCardParts.tsx'),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}),loaded={exports:{}},stubs={react:React,'../workspace/route-focus':{},'./WorkoutMarking':{},'./WorkoutParts':{Shape:()=>null}};
 new Function('require','module','exports',outputText)(name=>stubs[name]??require(built+name.slice(2)),loaded,loaded.exports);
 // Wednesday is today, Thursday is for rest, and the workout for every day was marked on Tuesday.
 const every={...template,id:'t2',name:'Evening stretches'},week=['t1','t1','t1','rest','t1',null,'t1'],plan={templates:[template,every],week,versions:[{from:'2026-01-01',week:week.map(id=>id==='t1'?{kind:'workout',templateId:id,name:'Sample A'}:id&&{kind:'rest'})}],buildUp:null},extras=[{templateId:'t2',minutes:15,from:'2026-03-03',to:null}];
 const done=own=>({id:own.id,revision:1,data:{...model.completeSession(own,'2026-03-03',library,null)}}),shown=(date,sessions=[],begun={plan,sessions,today:'2026-03-04',extras,grows:[]})=>{
  const other={date,...otherDay(begun,date,()=>5)},html=renderToStaticMarkup(React.createElement(loaded.exports.OtherParts,{...other,see(){},week(){}}));
  return [[other.home,other.extra].map(card=>card&&[card.title,card.facts[0]]),[...html.matchAll(/<button[^>]*>([^<]*)/g)].map(([,label])=>label)];
 };
 a.deepEqual(shown('2026-03-03',[done(template),done(every)]),[[['Sample A','Done'],['Evening stretches','Done']],['See it','See it']]);
 a.deepEqual(shown('2026-03-03'),[[['Sample A','Nothing recorded'],['Evening stretches','Nothing recorded']],['See it']]);
 a.deepEqual(shown('2026-03-02'),[[['Sample A','Nothing recorded'],null],['See it']],'not missed before it was marked');
 a.deepEqual(shown('2026-03-05'),[[['Recovery','Rest day'],['Evening stretches','Planned']],['See it']]);
 a.deepEqual(shown('2026-03-06'),[[['Sample A','Planned'],['Evening stretches','Planned']],['See it']]);
});
test('the planned workout and the one for every day are each marked once on one day, in either order, and the usual length is stored',async t=>{
 const {waitingPlanSQL}=await import('../scripts/pcc-waiting-plan.mjs'),line={exercise:'Sample one',section:'main',target:{sets:1,low:30,high:30,loadG:null},pace:null,restS:null,circuit:null,note:''},file={exercises:[sample(1,'Sample one').data],daily:{workout:{name:'Evening stretches',steady:true,circuits:[],lines:[line]},minutes:15}};
 for(const order of [['plan','extra'],['extra','plan']]){
  const f=await planned(t);f.db.exec(waitingPlanSQL(Buffer.from(JSON.stringify(file)),'owner',f.id).sql);const read=await f.load(),{plan:{data},daily:{spans}}=read,names={plan:'Sample A',extra:'Evening stretches'};a.ok(!('waitingDaily' in read));
  const press=async(which,client=f.client)=>{const own=which==='extra'?model.extraOn(data,spans,today,[]):model.plannedTemplate(data,today);return completeToday({workouts:client,profileId:f.id,today,months:read.months,shown:model.completeSession(own,today,libraryOf(read.exercises),which==='extra'?15:null),still:()=>true});};
  const marks=async()=>(await f.saved()).map(({data})=>[data.name,data.minutes]).sort(),[first,second]=order,status=async()=>model.dayStatus(data,await f.saved(),today,today,spans);
  a.equal(typeof await press(first),'object');await f.quiet();const alone=await status();a.equal(alone,first==='plan'?'done':'planned',first);if(first==='extra')a.equal(await press(first),'there');
  // Two tabs press the second one at once, and another tab the first one again. Each is stored once.
  const others=[f.connect(),f.connect()],pressed=await Promise.all(others.map(client=>press(second,client)));a.ok(pressed.some(x=>typeof x==='object'));await Promise.all(others.map(f.quiet));a.equal(await press(first,f.connect()),'there');
  a.deepEqual(await marks(),[[names.extra,15],[names.plan,2]]);a.equal(await status(),'done');
  // A press takes back only its own.
  const entry=(await f.saved()).find(({data})=>data.name===names.extra),own=f.connect();await f.load(own);undoComplete(own,f.id,{...entry,data:{...entry.data,minutes:16}},15);a.equal(own.anyUnsaved(),false);undoComplete(own,f.id,entry,15);await f.quiet(own);a.deepEqual(await marks(),[[names.plan,2]]);
 }
});
