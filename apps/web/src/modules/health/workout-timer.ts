// The one timer of a workout: the rest after a set, the stopwatch of a timed set, the guide of a slow
// rep, a whole circuit, or a plain one.
// The time comes from the clock and never from counting ticks, so it is right after the page was
// hidden or the screen was locked. It lives in memory only and knows nothing of what is logged.
import {createStore,type Store} from '../workspace/resilient-read';
import type {SoundName} from './workout-sounds';
import {courseSeconds,lastTurn,stepAt,type Course,type Step} from './workout-course';
// The set that a stopwatch or guide is for.
export type TimedSet=Readonly<{item:number;exerciseId:string;name:string;set:number}>;
// Milliseconds. `kept` is what had passed before it last started, and below zero during the lead-in.
// The steps of a course follow each other, and `missed` holds the places of those that were skipped.
// One that ended stands still until it is stopped: what is counted never passes its length. Only a rest counts on.
export type Timer=Readonly<{kind:'rest'|'hold'|'free'|'pace'|'circuit';length:number|null;owner:TimedSet|null;kept:number;since:number|null;course:Course;missed:readonly number[];ended:boolean;
 // The finished work of this circuit is in the workout already. Going on with it makes this false again.
 logged:boolean}>;
export type Mark='go'|'half'|'end';
export const LEAD=3000,REST_LENGTHS=[60,90] as const;
// The device's clock counts on while it sleeps, but can be set back. The page's own never goes back,
// but may stand still during sleep. So the first is used, unless it falls behind the second.
export function createClock(wall:()=>number=Date.now,steady:()=>number=()=>performance.now()):()=>number{
 let time=0,lastWall=wall(),lastSteady=steady();
 return ()=>{const atWall=wall(),atSteady=steady(),passed=atSteady-lastSteady,shown=atWall-lastWall;time+=shown<passed-500?passed:shown;lastWall=atWall;lastSteady=atSteady;return time;};
}
export type Timers=Store<Timer|null>&Readonly<{
 // How long the present one has run, in milliseconds.
 elapsed():number;
 rest(seconds:number):void;
 hold(owner:TimedSet,seconds:number):void;
 pace(owner:TimedSet,course:Course):void;
 circuit(course:Course):void;
 // Without a length it only counts up.
 free(seconds:number|null):void;
 pause():void;resume():void;reset():void;
 more(seconds:number):void;resize(seconds:number):void;
 // Goes on to the next step of a course. The one it leaves does not count as done.
 skip():void;
 // Stops it where it is, so that what was counted can still be used, and it can go on from there.
 end():void;
 // What an ended circuit finished was put into the workout.
 markLogged():void;
 // Ends it and gives the whole seconds that it counted.
 stop():number;
 // The page is left: a circuit waits as it is, and is given back. Anything else ends.
 leave():Timer|null;
 // Raises each mark that was passed since the last look, once, with how late that is seen. Of the steps
 // of a course only the last is raised, because the ones before it are over.
 check():void;
}>;
// One stretch of exercise that is longer than this has a mark halfway. One that is seen later than HALF_LATE is no news.
const HALF_OVER=30000,HALF_LATE=1500;
// The middle of the stretch at a time: a timed set, or one time of work of a circuit. On a whole second, because that is
// when the time is looked at. Null for everything else.
function halfway({kind,length,course}:Timer,at:number):number|null{
 const here=kind==='circuit'?stepAt(course,at):null,from=here?.from??0,long=kind==='hold'?length!:here?.step.part==='work'?here.to-from:0;
 return long>HALF_OVER?from+Math.ceil(long/2000)*1000:null;
}
export function createTimers(now:()=>number,raise:(mark:Mark,late:number,timer:Timer,step:Step|null)=>void,first:Timer|null=null):Timers{
 const store=createStore<Timer|null>(first),{getSnapshot,subscribe}=store;let seen=first?.kept??0;
 const elapsed=()=>{const timer=getSnapshot();return timer?timer.kept+(timer.since===null?0:Math.max(0,now()-timer.since)):0;};
 const set=(next:Timer|null)=>{store.set(next);seen=elapsed();};
 const start=(kind:Timer['kind'],length:number|null,kept=0,owner:TimedSet|null=null,course:Course=[])=>set({kind,length,owner,kept,since:now(),course,missed:[],ended:false,logged:false});
 const guide=(kind:'pace'|'circuit',course:Course,owner:TimedSet|null=null)=>start(kind,courseSeconds(course)*1000,-LEAD,owner,course);
 const over=(timer:Timer)=>set({...timer,kept:timer.length!,since:null,ended:true});
 // A press that comes just at the middle has an answer of its own, so that mark is then left out.
 const check=(pressed=false)=>{
  const timer=getSnapshot();if(!timer||timer.since===null)return;
  const before=seen,at=elapsed();seen=at;
  if(timer.course.length){
   const turn=lastTurn(timer.course,before,at);
   if(turn){
    if(!turn.step)over(timer);
    // Without a rest between them, the next exercise begins as one ends. The end is what must be heard.
    const {step}=turn,ended=step?.part==='work'&&timer.course[timer.course.indexOf(step)-1]?.part==='work';
    raise(step&&!ended&&['work','lower','hold','reset'].includes(step.part)?'go':'end',at-turn.at,timer,step);return;
   }
  }else{
   if(before<0&&at>=0)raise('go',at,timer,null);
   if(timer.length!==null&&before<timer.length&&at>=timer.length){if(timer.kind!=='rest')over(timer);raise('end',at-timer.length,timer,null);return;}
  }
  const half=halfway(timer,at);if(half!==null&&!pressed&&before<half&&at>=half&&at-half<=HALF_LATE)raise('half',at-half,timer,stepAt(timer.course,at)?.step??null);
 };
 const change=(next:(timer:Timer,at:number)=>Partial<Timer>)=>{check(true);const timer=getSnapshot();if(timer)set({...timer,...next(timer,elapsed())});};
 const pause=()=>change((_,at)=>({kept:at,since:null})),stop=()=>{const seconds=Math.max(0,Math.floor(elapsed()/1000));set(null);return seconds;};
 return Object.freeze({getSnapshot,subscribe,elapsed,check:()=>check(),pause,stop,
  rest:(seconds:number)=>start('rest',seconds*1000),
  hold:(owner:TimedSet,seconds:number)=>start('hold',seconds*1000,-LEAD,owner),
  pace:(owner:TimedSet,course:Course)=>guide('pace',course,owner),
  circuit:(course:Course)=>guide('circuit',course),
  free:(seconds:number|null)=>start('free',seconds===null?null:seconds*1000),
  // Not once its whole length has passed.
  resume:()=>change((timer,at)=>timer.since===null&&(timer.length===null||at<timer.length)?{kept:at,since:now(),ended:false,logged:false}:{}),
  reset:()=>change(()=>({kept:0,since:null,ended:false})),
  // After the end, the extra seconds count from now.
  more:(seconds:number)=>change((timer,at)=>timer.length===null?{}:{length:Math.max(timer.length,at)+seconds*1000}),
  resize:(seconds:number)=>change(()=>({length:seconds*1000})),
  skip(){
   change(({course,since,missed},at)=>{
    if(at<0)return {kept:0,since:since===null?null:now()};
    const here=stepAt(course,at);return here?{kept:here.to,since:since===null?null:now(),missed:[...missed,here.index]}:{};
   });
   const timer=getSnapshot();if(timer?.course.length&&!stepAt(timer.course,elapsed()))over(timer);
  },
  end:()=>change((_,at)=>({kept:at,since:null,ended:true})),
  markLogged:()=>change(()=>({logged:true})),
  leave(){if(getSnapshot()?.kind==='circuit')pause();else stop();return getSnapshot();}
 });
}
// Which sound a raised mark has. In a circuit, work that begins after a rest is also the end of that rest. Any other
// start, and each part of a slow rep, is only a step. A plain timer that is up sounds like an exercise.
export function soundOf(mark:Mark,{kind,course}:Timer,step:Step|null):SoundName{
 if(mark==='half')return 'half';
 if(mark==='end')return kind==='rest'?'rest':'exercise';
 return kind==='circuit'&&step!==null&&course.indexOf(step)>0?'rest':'step';
}
// What the screen shows: the lead-in and a countdown go down, everything else and any time after the end goes up.
export function readTimer({kind,length,course}:Timer,at:number):Readonly<{phase:'lead'|'running'|'over';seconds:number}>{
 if(at<0)return {phase:'lead',seconds:Math.ceil(-at/1000)};
 const step=stepAt(course,at);if(step)return {phase:'running',seconds:Math.ceil((step.to-at)/1000)};
 const over=length!==null&&at>=length;
 return {phase:over?'over':'running',seconds:over||kind==='hold'||length===null?Math.floor(at/1000):Math.ceil((length-at)/1000)};
}
// Nobody still looks at a timer this long after its end, or at a stopwatch that has run for an hour, so the
// screen may switch itself off again.
const FORGOTTEN=10*60000,LONGEST=50*60000;
export const stillWatched=({length,ended}:Timer,at:number)=>!ended&&at<=(length??LONGEST)+FORGOTTEN;
// A page offers a few sips of water after about so many seconds of active time, and never because of a break. Both numbers
// are active seconds of the workout: now, and at the last sips.
const WATER_S=15*60;
export const waterDue=(activeS:number,lastS:number)=>activeS-lastS>=WATER_S;
// What counts as the last time when nobody knows it, as after the app was closed: an offer that was due by then is over.
export const lastWater=(activeS:number)=>activeS-activeS%WATER_S;
// Only between sets: never while a set, a circuit or a plain timer is on. A rest goes on under it.
export const waterFits=(timer:Timer|null)=>timer===null||timer.kind==='rest';
export const toNextSecond=(at:number)=>1000-((at%1000)+1000)%1000;
export function clockText(seconds:number):string{
 const two=(value:number)=>String(value).padStart(2,'0'),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60;
 return (hours?hours+':'+two(minutes):minutes)+':'+two(seconds%60);
}
