// The timer of a running workout, and the ring that shows it. It never touches the workout: what a stopwatch or
// the rep guide counted is handed to `WorkoutLog`, which only fills the box with it.
import React,{useEffect,useId,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {useRouteFocus} from '../workspace/route-focus';
import {repsReached,roundsOf,stepAt,type Course,type Part,type Step} from './workout-course';
import {clockText,createClock,createTimers,readTimer,stillWatched,toNextSecond,type TimedSet,type Timer,type Timers} from './workout-timer';
import {createAwake,createTone,keepSettings,readSettings,vibrate,type TimerSettings} from './workout-timer-device';
import {END_SOUNDS} from './workout-sounds';
import {plural} from './workout-model';
import {Choices} from './WorkoutParts';
import {Icon,Sheet} from './WorkoutSheet';
import type {WorkoutsClient} from './workouts-client';
const LENGTHS={'0':'Stopwatch','60':'1 min','120':'2 min','180':'3 min','300':'5 min'} as const,RESTS={'60':'60 s','90':'90 s'} as const,SOUND={on:'On',off:'Off'} as const;
// An end that is seen this late, because the phone was locked, is left out: the screen shows it.
const LATE=5000;
export function useEverySecond(timers:Timers,act:()=>void):Timer|null{
 const timer=useSyncExternalStore(timers.subscribe,timers.getSnapshot,timers.getSnapshot),run=useRef(act);run.current=act;
 useEffect(()=>{
  if(!timer||timer.since===null)return;let next=0;
  const turn=()=>{clearTimeout(next);next=window.setTimeout(turn,toNextSecond(timers.elapsed()));run.current();};
  turn();document.addEventListener('visibilitychange',turn);
  return()=>{clearTimeout(next);document.removeEventListener('visibilitychange',turn);};
 },[timer,timers]);
 return timer;
}
export type WorkoutTimer=Readonly<{
 timers:Timers;timer:Timer|null;settings:TimerSettings;choose(change:Partial<TimerSettings>):void;
 // Without seconds, the person's usual rest.
 rest(seconds:number|null):void;hold(owner:TimedSet,seconds:number):void;free(seconds:number|null):void;resume():void;
 pace(owner:TimedSet,course:Course):void;circuit(course:Course):void;skip():void;
 // Plays the chosen end sound at once.
 tryEnd():void;
 // How far the last guide of slow reps came. It stays after the guide has ended.
 reached:Readonly<{owner:TimedSet;reps:number}>|null;
 // Heard by screen readers: starts and ends, never each second.
 said:string;
}>;
const stepWords=(step:Step|null)=>!step?'The circuit is over':step.work?.name??(step.part==='round'?'Rest before the next round':'Rest');
// `workout` tells one opened workout from another. Its circuit is kept in `circuits`, so that going back to the
// workout finds it paused.
export function useWorkoutTimer(workout:string,circuits:Pick<WorkoutsClient,'circuit'|'keepCircuit'>):WorkoutTimer{
 const usual=useRef(true),{active}=useRouteFocus(),[settings,setSettings]=useState(readSettings),[said,setSaid]=useState(''),[reached,setReached]=useState<WorkoutTimer['reached']>(null),chosen=useRef(settings);chosen.current=settings;
 const [{timers,own,tone,awake}]=useState(()=>{
  const tone=createTone(),awake=createAwake();
  const own=createTimers(createClock(),(mark,late,{kind,length,course},step)=>{
   if(kind==='circuit')setSaid(stepWords(step));
   else if(kind!=='pace')setSaid(mark==='go'?'Go':kind==='rest'?'Rest is over':kind==='hold'?plural(length!/1000,'second')+' reached':'Time is up');
   else if(!step)setSaid(plural(roundsOf(course),'rep')+' reached');
   if(late>LATE&&document.visibilityState==='visible')return;
   if(chosen.current.sound)tone.play(mark==='end'?chosen.current.end:'step');
   vibrate(mark==='end'?[350,120,350,120,600]:[80]);
  },circuits.circuit(workout));
  // A person's press also ends the sound. A timer that ends by itself, through `own`, lets it ring out.
  const hushed=<T,>(act:()=>T)=>()=>{tone.hush();return act();};
  const timers:Timers=Object.freeze({...own,pause:hushed(own.pause),reset:hushed(own.reset),end:hushed(own.end),stop:hushed(own.stop),skip:hushed(own.skip)});
  return {timers,own,tone,awake};
 });
 const timer=useEverySecond(timers,()=>{
  timers.check();const now=timers.getSnapshot();
  awake.want(now!==null&&stillWatched(now,timers.elapsed()));if(now!==null&&now.since!==null)tone.keep(true);
  if(now?.kind==='pace'){const owner=now.owner!,reps=repsReached(now.course,timers.elapsed());setReached(old=>old?.owner===owner&&old.reps===reps?old:{owner,reps});}
  // After a rest, or a guide that is through, the next thing to do is on the screen without a press.
  if(now?.kind==='rest'&&timers.elapsed()>=now.length!||now?.kind==='pace'&&now.ended)own.stop();
 });
 // The sound of an end is still heard after the timer stands still or is gone.
 useEffect(()=>{const runs=timer!==null&&timer.since!==null;tone.keep(runs);if(!runs)awake.want(false);},[timer]);
 useEffect(()=>circuits.keepCircuit(workout,timer?.kind==='circuit'?timer:null),[timer]);
 // Leaving the workout ends the timer, or pauses its circuit. Another browser tab or a locked screen does not.
 useEffect(()=>{if(active)return()=>{circuits.keepCircuit(workout,timers.leave());awake.want(false);tone.close();};return undefined;},[active]);
 const begin=(start:()=>void,words:string)=>{tone.hush();if(settings.sound)tone.ready();setSaid(words);start();};
 return {timers,timer,settings,said,reached,
  choose:change=>{const next={...settings,...change};setSettings(next);keepSettings(next);if(change.rest&&usual.current&&timers.getSnapshot()?.kind==='rest')timers.resize(change.rest);if(change.sound===false)tone.hush();if(change.sound&&timer)tone.ready();},
  rest:planned=>{const seconds=planned??settings.rest;usual.current=planned===null;begin(()=>timers.rest(seconds),'Rest, '+plural(seconds,'second'));},
  hold:(owner,seconds)=>begin(()=>timers.hold(owner,seconds),'The stopwatch starts in 3 seconds'),
  free:seconds=>begin(()=>timers.free(seconds),seconds===null?'Stopwatch started':'Timer started, '+plural(seconds/60,'minute')),
  resume:()=>begin(timers.resume,'Timer resumed'),
  pace:(owner,course)=>begin(()=>timers.pace(owner,course),'The rep guide starts in 3 seconds'),
  circuit:course=>begin(()=>timers.circuit(course),'The circuit starts in 3 seconds'),
  skip:()=>{timers.skip();const now=timers.getSnapshot();if(now)setSaid(stepWords(stepAt(now.course,timers.elapsed())?.step??null));},
  tryEnd:()=>{tone.ready();tone.play(settings.end);}
 };
}
export const PACE_WORDS={lower:'Lower',hold:'Hold',reset:'Go back',work:'Work',rest:'Rest',round:'Rest'} as const satisfies Readonly<Record<Part,string>>;
// `part` is how much of the ring is filled, from 0 to 1. The style sheet lets it glide for the second between two
// looks. Its glow is a layer of its own that stands still meanwhile, because blurring all the time is hard on a phone.
export function Ring({part,className='',children}:{part:number;className?:string;children:ReactNode}){
 const id='wk'+useId().replace(/\W/g,''),arc=<circle cx="100" cy="100" r="88" pathLength="1" stroke={'url(#'+id+')'} strokeDasharray="1 1" strokeDashoffset={1-Math.min(1,Math.max(0,part))} data-none={part<=0||undefined}/>;
 return <div className={'wk-ring '+className}><svg className="wk-ring-glow" aria-hidden="true" viewBox="0 0 200 200">{arc}</svg>
  <svg className="wk-ring-line" aria-hidden="true" viewBox="0 0 200 200"><defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0"/><stop offset=".5"/><stop offset="1"/></linearGradient></defs><circle className="wk-ring-way" cx="100" cy="100" r="88"/>{arc}</svg><div>{children}</div></div>;
}
// Where the ring will be a second from now, which is where it glides to.
const ahead=(timer:Timer,at:number)=>timer.since===null?at:at+1000;
const left=(length:number,at:number)=>(length-at)/length;
// The ring of a stopwatch fills up to the time of the set. That of slow reps empties with each part of a rep.
export function SetRing({timers}:{timers:Timers}){
 const [,draw]=useState(0),timer=useEverySecond(timers,()=>draw(n=>n+1));if(!timer)return null;
 const at=timers.elapsed(),{phase,seconds}=readTimer(timer,at),step=stepAt(timer.course,at),soon=ahead(timer,at),lead=phase==='lead';
 const reps=roundsOf(timer.course),word=timer.since===null?'Paused':lead?'Get ready':timer.kind==='hold'?'of '+clockText(timer.length!/1000):step?PACE_WORDS[step.step.part]:'';
 return <><Ring part={lead?0:step?left(step.to-step.from,soon-step.from):timer.length?soon/timer.length:0}><strong role="timer">{lead||timer.kind==='pace'?seconds:clockText(seconds)}</strong><small>{word}</small></Ring>
  {timer.kind==='pace'&&<p className="wk-under">{step&&!lead?'Rep '+(step.step.round+1)+' of '+reps:plural(reps,'rep')}</p>}</>;
}
// The rest between two sets, and the plain timer. `after` is what comes next.
export function TimerScreen({clock,after}:{clock:WorkoutTimer;after:ReactNode}){
 const {timers}=clock,[,draw]=useState(0),timer=useEverySecond(timers,()=>draw(n=>n+1));if(!timer)return null;
 const at=timers.elapsed(),{phase,seconds}=readTimer(timer,at),{length,since}=timer,rest=timer.kind==='rest',paused=since===null,over=phase==='over';
 return <><h2 tabIndex={-1}>{rest?'Rest':length===null?'Stopwatch':over?'Time is up':'Timer'}</h2>
  <Ring part={length===null||over?1:left(length,ahead(timer,at))}><strong role="timer">{clockText(seconds)}</strong></Ring>
  <div className="wk-two">{rest?<><button type="button" aria-label="15 seconds more" onClick={()=>timers.more(15)}>+15 s</button><button type="button" aria-label="Skip the rest" onClick={()=>timers.stop()}>Skip</button></>
   :<><button type="button" onClick={timers.reset}>Reset</button><button type="button" onClick={()=>timers.stop()}>Close</button></>}</div>
  <button type="button" className="wk-pause" onClick={()=>{if(!paused){timers.pause();return;}if(over)timers.reset();clock.resume();}}><span><PauseShape paused={paused}/></span>{!paused?'Pause':over?'Start again':at===0?'Start':'Resume'}</button>{after}</>;
}
const PauseShape=({paused,size=26}:{paused:boolean;size?:number})=><svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="currentColor"><path d={paused?'M8 5v14l11-7z':'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z'}/></svg>;
// A timer that goes on while something else is on the screen. A press leads back to it.
export function TimerChip({timers,name,onOpen}:{timers:Timers;name:string;onOpen:()=>void}){
 const [,draw]=useState(0),timer=useEverySecond(timers,()=>draw(n=>n+1));if(!timer)return null;
 return <button type="button" className="wk-chip" onClick={onOpen}><Icon name="timer" size={16}/><span>{name}</span><b role="timer">{clockText(readTimer(timer,timers.elapsed()).seconds)}</b></button>;
}
const ENDS={rest:'the rest',hold:'the stopwatch of your set',pace:'the rep guide',circuit:'the circuit',free:'the timer'} as const;
export function TimerSheet({clock:{settings,choose,free,timer,tryEnd},onClose}:{clock:WorkoutTimer;onClose:()=>void}){
 const [length,setLength]=useState<keyof typeof LENGTHS>('0');
 return <Sheet title="Timer" onClose={onClose}><div className="wellness-form">
  <Choices title="Usual rest" items={RESTS} value={String(settings.rest) as keyof typeof RESTS} onPick={value=>choose({rest:value==='90'?90:60})}/><Choices title="Sound" items={SOUND} value={settings.sound?'on':'off'} onPick={value=>choose({sound:value==='on'})}/>
  {settings.sound&&<><Choices title="End sound" items={END_SOUNDS} value={settings.end} onPick={value=>{if(value)choose({end:value});}}/>
   <div className="wk-try"><button type="button" onClick={tryEnd}><PauseShape paused size={20}/>Try it</button><p className="wellness-hint">As loud as the media volume of your phone.</p></div></>}
  {timer?.kind!=='circuit'&&<><Choices title="Time something else" items={LENGTHS} value={length} onPick={value=>{if(value)setLength(value);}}/>{timer&&<p className="wellness-hint">This ends {ENDS[timer.kind]}.</p>}
   <button type="button" className="wk-do" onClick={()=>{free(Number(length)||null);onClose();}}>Start</button></>}</div></Sheet>;
}
