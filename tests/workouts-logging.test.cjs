const test=require('node:test'),a=require('node:assert/strict');
const {climbedBetween,plannedOn,resolveTemplate,setCounts,nextVersions}=require('../.build/apps/api/src/modules/health/workouts');
const {circuitCourse,finishedItems,finishedWork,logFinished,logOffered,offeredSets,paceCourse,repsReached,stepAt,turnAt}=require('../.build/apps/web/src/modules/health/workout-course');
const {createClock,createTimers,soundOf,waterFits}=require('../.build/apps/web/src/modules/health/workout-timer');
const {createTone,readSettings}=require('../.build/apps/web/src/modules/health/workout-timer-device');
const {createPress}=require('../.build/apps/web/src/modules/health/workout-press');
const model=require('../.build/apps/web/src/modules/health/workout-model');
const id=n=>'00000000-0000-4000-8000-00000000000'+n;
const line=(n,name,target,more={})=>({exerciseId:id(n),name,unit:'reps',side:'',load:'body',target:{sets:2,low:5,high:9,loadG:null,...target},section:'main',pace:null,restS:null,circuit:null,note:'',...more});
const timed=(n,name)=>line(n,name,{sets:2,low:30,high:30},{unit:'seconds',section:'extra',circuit:'c1'});
const template={id:'t1',name:'Sample A',steady:false,circuits:[{id:'c1',name:'Sample circuit',workS:30,restS:10,roundRestS:60,rounds:2}],lines:[line(1,'Sample squat'),timed(2,'Sample hold'),timed(3,'Sample bridge'),line(4,'Sample stairs',{sets:1,low:2,high:3},{unit:'climbs',section:'stairs'})]};
// The circuit on a device clock and the page's own one, both moved by hand.
function running(session=model.startSession(template,'2026-12-28',1,[])){
 const at={wall:1e12,steady:0},raised=[],clock=createClock(()=>at.wall,()=>at.steady),timers=createTimers(clock,(mark,late,_,step)=>raised.push([mark,late,step?.work?.name??step?.part??'over']));
 const pass=(seconds,asleep=false)=>{at.wall+=seconds*1000;if(!asleep)at.steady+=seconds*1000;timers.check();},shows=()=>{const here=stepAt(timers.getSnapshot().course,timers.elapsed());return here&&[here.step.part,here.step.round,(here.to-timers.elapsed())/1000];};
 const done=()=>{const {course,missed}=timers.getSnapshot();return offeredSets(session,finishedWork(course,timers.elapsed(),missed)).map(({item,set,value})=>[item,set,value]);};
 timers.circuit(circuitCourse(session,'c1'));pass(3);return {session,timers,raised,pass,shows,done};
}
test('water waits for a set, a circuit and a plain timer, but not for a rest',()=>{
 const {timers}=running(),owner={item:0,exerciseId:'x',name:'Sample row',set:0},fits=[waterFits(null),waterFits(timers.getSnapshot())];
 for(const start of [()=>timers.hold(owner,30),timers.pause,timers.end,()=>timers.free(null),()=>timers.rest(60),timers.pause]){start();fits.push(waterFits(timers.getSnapshot()));}
 a.deepEqual(fits,[true,false,false,false,false,false,true,true]);
});
test('a circuit goes through its work and rests, and a pause stands still',()=>{
 const {timers,raised,pass,shows,done}=running();a.deepEqual(timers.getSnapshot().course.map(({part,seconds,round})=>[part,seconds,round]),[['work',30,0],['rest',10,0],['work',30,0],['round',60,1],['work',30,1],['rest',10,1],['work',30,1]]);
 a.deepEqual(shows(),['work',0,30]);pass(12);timers.pause();pass(500);a.deepEqual(shows(),['work',0,18]);timers.resume();pass(18);a.deepEqual([shows(),done()],[['rest',0,10],[[1,0,30]]]);
 a.deepEqual(raised.map(([mark,,what])=>[mark,what]),[['go','Sample hold'],['end','rest']]);
 pass(170);a.deepEqual(done(),[[1,0,30],[2,0,30],[1,1,30],[2,1,30]]);a.equal(timers.getSnapshot().ended,true);pass(1000);a.equal(done().length,4);
});
test('an exercise that ends without a rest after it sounds as an end, not as a step',()=>{
 const {raised,pass}=running(model.startSession({...template,circuits:[{...template.circuits[0],restS:0}]},'2026-12-28',1,[]));pass(30);pass(30);pass(60);
 a.deepEqual(raised.map(([mark,,what])=>[mark,what]),[['go','Sample hold'],['end','Sample bridge'],['end','round'],['go','Sample hold']]);
});
test('the end of an exercise and the end of a rest have their own sounds, whichever timer runs',()=>{
 let now=0,heard=[];const timers=createTimers(()=>now,(mark,_,timer,step)=>heard.push(soundOf(mark,timer,step))),owner={item:0,exerciseId:'x',name:'Sample row',set:0};
 const through=(start,...seconds)=>{heard=[];start();for(const passed of seconds){now+=passed*1000;timers.check();}return heard;},circuit=(restS,...seconds)=>through(()=>timers.circuit(circuitCourse(model.startSession({...template,circuits:[{...template.circuits[0],restS}]},'2026-12-28',1,[]),'c1')),...seconds);
 a.deepEqual(circuit(10,3,30,10,30,60,30,10,30),['step','exercise','rest','exercise','rest','exercise','rest','exercise']);
 a.deepEqual(circuit(0,3,30,30,60,30,30),['step','exercise','exercise','rest','exercise','exercise'],'no rest between exercises');
 a.deepEqual(through(()=>timers.rest(60),60),['rest']);a.deepEqual(through(()=>timers.hold(owner,30),3,30),['step','exercise']);a.deepEqual(through(()=>timers.free(60),60),['exercise']);
 a.deepEqual(through(()=>timers.pace(owner,paceCourse({lowerS:3,holdS:1,resetS:0},2)),3,3,1,1,3,1),['step','step','step','step','step','exercise']);
});
test('only a stretch of exercise of more than 30 seconds has a mark halfway, and it comes once and never late',()=>{
 let now=0,heard=[];const timers=createTimers(()=>now,(mark,_,timer,step)=>heard.push([now/1000,soundOf(mark,timer,step)])),owner={item:0,exerciseId:'x',name:'Sample hold',set:0};
 const begin=start=>{now=0;heard=[];start();},pass=seconds=>{for(let i=0;i<seconds;i++){now+=1000;timers.check();}},halves=()=>heard.filter(([,sound])=>sound==='half').map(([at])=>at);
 const circuit=(workS,own=workS)=>()=>timers.circuit(circuitCourse(model.startSession({...template,circuits:[{...template.circuits[0],workS,restS:40}],lines:template.lines.map(x=>x.circuit?{...x,target:{...x.target,low:x.exerciseId===id(2)?own:workS,high:x.exerciseId===id(2)?own:workS}}:x)},'2026-12-28',1,[]),'c1'));
 // Three seconds of lead-in come first.
 begin(()=>timers.hold(owner,30));pass(40);a.deepEqual(halves(),[]);begin(()=>timers.hold(owner,31));pass(40);a.deepEqual(halves(),[19]);begin(()=>timers.hold(owner,40));pass(60);a.deepEqual(heard,[[3,'step'],[23,'half'],[43,'exercise']]);
 begin(circuit(30));pass(400);a.deepEqual(halves(),[]);begin(circuit(40));pass(400);a.deepEqual(halves(),[23,103,203,283],'each work, and no rest of 40 or 60 seconds');
 begin(circuit(40,60));pass(400);a.deepEqual(halves(),[33,123,233,323],'one with an own time has its own middle');
 for(const start of [()=>timers.rest(60),()=>timers.free(60),()=>timers.pace(owner,paceCourse({lowerS:3,holdS:40,resetS:0},2))]){begin(start);pass(120);a.deepEqual(halves(),[]);}
 begin(()=>timers.hold(owner,40));pass(23);timers.pause();pass(50);timers.resume();pass(20);a.deepEqual(halves(),[23],'paused just after it');
 begin(()=>timers.hold(owner,40));pass(20);timers.pause();pass(50);timers.resume();pass(20);a.deepEqual(halves(),[73],'paused before it');
 begin(circuit(40));pass(22);now+=1100;timers.skip();pass(39);a.deepEqual(halves(),[],'skipped just then, and the rest after it');
 begin(circuit(40));pass(10);now+=20000;timers.check();pass(10);a.deepEqual(halves(),[],'the page was hidden over it');
});
test('an exercise with an own time runs, is logged and is swapped by that time, and the others by that of the circuit',()=>{
 const own={...template,lines:template.lines.map(x=>x.exerciseId===id(2)?{...x,target:{...x.target,low:60,high:60}}:x)},session=model.startSession(own,'2026-12-28',1,[]),course=circuitCourse(session,'c1');
 a.deepEqual(course.map(({part,seconds})=>[part,seconds]),[['work',60],['rest',10],['work',30],['round',60],['work',60],['rest',10],['work',30]]);
 const logged=logOffered(session,offeredSets(session,finishedWork(course,1e9,[])));a.deepEqual(logged.items.slice(1,3).map(({sets})=>sets.map(x=>x.value)),[[60,60],[30,30]]);
 const entry={id:id(5),revision:1,data:{name:'Sample other',unit:'seconds',side:'',load:'body',target:{sets:3,low:45,high:50,loadG:null},pace:null,restS:null}},swapped=model.swapExercise(session,1,entry);
 a.deepEqual([swapped.items[2].target,circuitCourse(swapped,'c1').filter(({work})=>work).map(({seconds})=>seconds)],[{sets:2,low:30,high:30,loadG:null},[30,30,30,30]]);
 a.deepEqual(circuitCourse(model.resumeItem(swapped,1),'c1'),course,'and back');
});
test('an ended circuit logs what it finished exactly once, also when it was ended early and goes on',()=>{
 const {session,timers,pass}=running();let data=session,changes=0;const keeper={getSnapshot:()=>({data}),change:next=>{data=next;changes++;}},log=()=>logFinished(timers,keeper),done=()=>setCounts(data).done;
 pass(35);a.equal(log(),null,'not while it runs');timers.pause();a.equal(log(),null);pass(5);timers.resume();pass(20);timers.end();
 a.deepEqual([log(),log(),done(),changes],[1,null,1,1]);
 // What was taken back by the person, or is missing in another version, is not logged again.
 const before=data;data=session;a.deepEqual([log(),timers.leave().logged,log()],[null,true,null]);data=before;
 // Early in the second exercise: its set is neither lost nor is the first one added twice.
 timers.resume();a.equal(log(),null);pass(15);timers.end();a.deepEqual([log(),done()],[1,2]);timers.resume();pass(60);timers.skip();pass(100);
 a.deepEqual([timers.getSnapshot().ended,log(),log(),done(),changes],[true,1,null,3,3]);
 const {course,kept,missed}=timers.getSnapshot();a.deepEqual(finishedItems(data,finishedWork(course,kept,missed)).map(({at,sets})=>[at,sets.length]),[[1,1],[2,2]]);a.equal(data.items[1].sets[1].state,'open','the skipped one');
});
test('an end that the device holds back sounds late, but not once the next set has begun, and old settings keep working',async t=>{
 // Only what starts and what fades counts here, so every part of the audio is the same stand-in.
 let wakes=[],started=0,faded=0;const param=()=>({value:0,setValueAtTime(){},exponentialRampToValueAtTime(){},linearRampToValueAtTime(){}}),part=()=>new Proxy({connect:to=>to,start(){started++;},stop(at){if(at===undefined||at<1)faded++;}},{get:(own,key)=>own[key]??(own[key]=param()),set:()=>true});
 class Audio{state='suspended';currentTime=0;destination={};resume(){return new Promise(done=>wakes.push(done));}suspend(){return Promise.resolve();}close(){return Promise.resolve();}createGain=part;createOscillator=part;createBiquadFilter=part;createDynamicsCompressor=part;}
 let now=0;t.mock.method(performance,'now',()=>now);const kept={AudioContext:globalThis.AudioContext,window:globalThis.window,localStorage:Object.getOwnPropertyDescriptor(globalThis,'localStorage')};
 t.after(()=>{globalThis.AudioContext=kept.AudioContext;globalThis.window=kept.window;delete globalThis.localStorage;if(kept.localStorage)Object.defineProperty(globalThis,'localStorage',kept.localStorage);});
 globalThis.AudioContext=Audio;globalThis.window={setTimeout:()=>0};
 const tone=createTone(),wake=async()=>{for(const done of wakes.splice(0))done();await new Promise(setImmediate);};
 tone.ready();tone.play('exercise');now=3000;await wake();a.ok(started>0,'three seconds late is still news');
 started=0;tone.hush();a.ok(faded>0,'a press fades it out');tone.play('exercise');tone.hush();await wake();a.equal(started,0,'the next set has begun');
 tone.play('step');now+=3000;await wake();a.equal(started,0,'a late step only confuses');
 for(const [stored,sound] of [['{"rest":90,"sound":true}',true],['{"rest":90,"sound":true,"end":"chime"}',true],['{"rest":90,"sound":false,"end":"buzzer"}',false]]){
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored}});a.deepEqual(readSettings(),{rest:90,sound});
 }
});
test('the guide of slow reps counts a rep once it has ended, and the last one without its way back',()=>{
 // Three seconds down, one held and one back: five for each rep, four for the last.
 const course=paceCourse({lowerS:3,holdS:1,resetS:0},12);
 a.deepEqual([-3000,4900,5000,40000,58900,59000].map(at=>repsReached(course,at)),[0,0,1,8,11,12]);
});
test('after the screen was locked a circuit is where the clock says, and only its present step is announced',()=>{
 const {raised,pass,shows,done}=running();raised.length=0;pass(75,true);a.deepEqual([shows(),done().length],[['round',1,55],2]);a.deepEqual(raised,[['end',5000,'round']]);
});
test('what is skipped is never offered, and stopping early keeps what was finished',()=>{
 const {session,timers,pass,shows,done}=running();pass(20);timers.skip();a.deepEqual(shows(),['rest',0,10]);timers.skip();pass(30);timers.skip();pass(29);timers.end();
 a.deepEqual([timers.getSnapshot().ended,done()],[true,[[2,0,30]]]);pass(500);a.deepEqual(done(),[[2,0,30]]);
 // Nothing is a set before it is logged, and the next start leads through the sets that are left.
 const {course,missed,kept}=timers.getSnapshot(),offers=offeredSets(session,finishedWork(course,kept,missed));a.equal(setCounts(session).done,0);
 const logged=logOffered(session,offers);a.equal(setCounts(logged).done,1);a.deepEqual(offeredSets(logged,finishedWork(course,kept,missed)),[]);
 a.deepEqual(circuitCourse(logged,'c1').filter(({work})=>work).map(({round,work})=>[round,work.item,work.set]),[[0,1,0],[1,1,1],[1,2,1]]);
});
test('a double tap on Skip leaves out one step, also at the start and just after a rest has ended',()=>{
 // As the screen does it: a new step is another screen, and the second tap of one thumb is left out there.
 const {timers,pass,shows}=running();timers.stop();timers.circuit(circuitCourse(model.startSession(template,'2026-12-28',1,[]),'c1'));let now=0,turn=-1;const press=createPress(()=>now),at=()=>turnAt(timers.getSnapshot().course,timers.elapsed());
 const drawn=()=>{if(at()!==turn){turn=at();press.drawn();}},tap=after=>{now+=after;if(!press.early({clientX:200,clientY:700,timeStamp:now}))timers.skip();drawn();},step=()=>[turn,shows()[0]];press.drawn();
 tap(1000);tap(120);a.deepEqual(step(),[0,'work'],'the lead-in');tap(1000);tap(120);a.deepEqual(step(),[1,'rest']);tap(1000);tap(120);a.deepEqual(step(),[2,'work']);
 return new Promise(done=>setTimeout(done,5)).then(()=>{pass(30);now+=5000;drawn();tap(100);a.deepEqual(step(),[3,'round'],'ended by itself');tap(1000);a.deepEqual(step(),[4,'work']);});
});
test('a circuit that was left waits, and goes on where it was',()=>{
 const {timers,pass,done}=running();pass(35);const left=timers.leave();let now=9e6;const again=createTimers(()=>now,()=>{},left);
 a.deepEqual([left.since,again.elapsed()],[null,35000]);again.resume();now+=35000;a.equal(finishedWork(left.course,again.elapsed(),left.missed).length,2);a.equal(done().length,1);
});
test('the plan of a day, its list and the workout that starts have the same number of sets in every stage',()=>{
 const buildUp={from:'2026-12-28',stages:[{weeks:1,mainSets:null,rounds:1,climbs:null,note:''},{weeks:2,mainSets:4,rounds:3,climbs:{low:5,high:6},note:'More'},{weeks:null,mainSets:5,rounds:null,climbs:null,note:''}]};
 const input={templates:[template],week:Array(7).fill('t1'),buildUp},plan={...input,versions:nextVersions(null,input,'2026-12-21')};
 for(const [day,sets] of [['2026-12-21',5],['2027-01-03',5],['2027-01-04',11],['2027-01-17',11],['2027-01-18',10]]){
  const own=resolveTemplate(plan,template,day),session=model.startSession(own,day,1,[]);
  a.deepEqual([plannedOn(plan,day).sets,model.templateSets(own),setCounts(session).planned],[sets,sets,sets],day);
  // The timer runs as many rounds as the list says.
  a.equal(circuitCourse(session,'c1').filter(({work})=>work).length,own.circuits[0].rounds*2,day);
 }
});
test('each logged set keeps its steps in a climb, and the next one begins with them',()=>{
 const stairs=line(4,'Sample stairs',{sets:3,low:1,high:1,steps:30},{unit:'climbs',section:'stairs'}),session=model.startSession({...template,circuits:[],lines:[stairs]},'2026-12-28',1,[]),[item]=session.items;
 a.deepEqual([model.usualSteps(item),model.targetText(stairs)],[30,'3 sets of 1 climb · 90 steps']);
 const two=model.confirmSet(session,0,0,1,null,24);a.equal(model.usualSteps(two.items[0]),24);const all=model.confirmRest(two);a.equal(model.doneText(all.items[0]),'1, 1 and 1 climbs · 72 steps');
 // One without a number is never counted as if it had one, and taking a set back takes its steps too.
 const some=model.confirmSet(all,0,2,1,null);a.equal(model.doneText(some.items[0]),'1, 1 and 1 climbs · at least 48 steps');a.deepEqual(model.clearSet(all,0,0,'open').items[0].sets[0],{planned:true,state:'open',value:null,loadG:null});
 const saved=[{id:'a',revision:1,data:{...all,status:'finished'}}],plan={templates:[{...template,lines:[stairs]}],week:[],buildUp:null,versions:[]},on=(date,sessions=saved)=>climbedBetween({plan,sessions,stairs:[{date,climbs:3}]},date,date);
 a.deepEqual([on('2026-12-29'),on('2026-12-27'),on('2026-12-28')],[{climbs:3,steps:72,known:3},{climbs:3,steps:90,known:3},{climbs:6,steps:144,known:6}],'extra stairs: as logged last by then, or else as planned');
 a.deepEqual(climbedBetween({plan:null,sessions:[],stairs:[{date:'2026-12-27',climbs:3}]},'2026-12-27','2026-12-27'),{climbs:3,steps:0,known:0});
});
