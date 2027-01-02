// The screens of a whole circuit. It leads through every work and rest. Once it ends, `WorkoutLog` logs what was finished
// without a question, and the last screen here shows that and leads on.
import React,{useLayoutEffect,useState,type ReactNode,type Ref,type RefObject} from 'react';
import type {Session,SessionItem} from '../../../../api/src/modules/health/workouts';
import {ExercisePicture,PictureAhead} from './ExercisePicture';
import {finishedItems,finishedWork,roundsOf,stepAt,turnAt} from './workout-course';
import {amountText,kilos,plural,usualLoad} from './workout-model';
import {clockText,type Timer} from './workout-timer';
import {Moves} from './WorkoutMoves';
import {Shape} from './WorkoutParts';
import {Ring,useEverySecond,type WorkoutTimer} from './WorkoutTimer';
// `stage` draws the large picture of an exercise, and `onHow` opens how to do it. `onTurn` hears that another step is
// on the screen, where the same buttons now mean something else. `onOpen` leaves the circuit for an exercise, and `onward`
// is the main button of the last screen.
type Props={page:RefObject<HTMLElement|null>;clock:WorkoutTimer;session:Session;main:Ref<HTMLButtonElement>;stage:(at:number)=>ReactNode;onHow:(at:number)=>void;onTurn:()=>void;onOpen:(at:number)=>void;onward:Readonly<{word:string;act:()=>void}>};
export function CircuitScreen(props:Props){
 const [,draw]=useState(0),timer=useEverySecond(props.clock.timers,()=>draw(n=>n+1));
 return timer?.kind!=='circuit'?null:timer.ended?<Finished {...props} timer={timer}/>:<Running {...props} timer={timer}/>;
}
function Running({page,clock,session,timer,stage,onHow,onTurn}:Props&{timer:Timer}){
 const {timers}=clock,{course,since}=timer,at=timers.elapsed(),here=stepAt(course,at);
 useLayoutEffect(onTurn,[turnAt(course,at)]);
 if(!here)return null;
 const lead=at<0,{step,index}=here,working=!lead&&step.work!==null,shown=(working?step.work:course.slice(lead?0:index+1).find(({work})=>work!==null)?.work)!,item:SessionItem|undefined=session.items[shown.item],paused=since===null,rounds=roundsOf(course);
 const load=item&&usualLoad(item),facts=item?[...(load?[kilos(load)]:[]),...(item.side?['each '+item.side]:[])]:[],soon=paused?at:at+1000,after=course.slice(index+1).find(({work})=>work!==null&&work.item!==shown.item)?.work;
 return <>{stage(shown.item)}<div className="wk-body wk-low"><h2 tabIndex={-1}>{working?<button type="button" className="wk-name" onClick={()=>onHow(shown.item)}><span>{shown.name}</span></button>:lead?'Get ready':'Rest'}</h2>
   {!working&&<p className="wk-then">Next: <b>{shown.name}</b></p>}
   <p className="wk-dots"><span aria-hidden="true">{rounds<9&&Array.from({length:rounds},(_,i)=><i key={i} data-on={i<=step.round||undefined}/>)}</span>Round {step.round+1} of {rounds}{facts.length>0&&' · '+facts.join(' · ')}</p>
   <Ring className={working?'':'wk-ring-calm'} part={lead?0:(here.to-soon)/(here.to-here.from)}><strong role="timer">{clockText(Math.ceil((lead?-at:here.to-at)/1000))}</strong>{paused&&<small>Paused</small>}</Ring>
   <div className="wk-two"><button type="button" data-main={paused||undefined} onClick={()=>{if(paused)clock.resume();else timers.pause();}}>{paused?'Resume':'Pause'}</button><button type="button" aria-label={working?'Skip '+shown.name:lead?'Start now':'Skip the rest'} onClick={clock.skip}>Skip</button></div>
   {paused&&<button type="button" className="wk-quiet" onClick={timers.end}>End circuit</button>}</div>{after&&<PictureAhead key={after.exerciseId} exerciseId={after.exerciseId}/>}<Moves page={page} screen={'item '+shown.item} at={index}/></>;
}
function Finished({clock,session,timer:{course,missed,kept},main,onOpen,onward}:Props&{timer:Timer}){
 const done=finishedWork(course,kept,missed),rows=finishedItems(session,done),logged=rows.reduce((sum,{sets})=>sum+sets.length,0),unfinished=stepAt(course,kept)!==null;
 return <div className="wk-screen-in"><h2 tabIndex={-1}>{unfinished||!done.length?'Circuit ended':'Circuit completed'}</h2>
  <p className="wk-then">{!done.length?'Nothing ran to its end.':logged?plural(logged,'set')+' logged':'No sets logged'}</p>
  {rows.length>0&&<ul className="wk-plain wk-rows">{rows.map(({at,sets})=>{const {name,exerciseId,...item}=session.items[at]!,[first]=sets;return <li key={at}><button type="button" className="wk-item" onClick={()=>onOpen(at)}><ExercisePicture exerciseId={exerciseId} name={name} size="row"/><span><b>{name}</b><small>{first?sets.length+' × '+amountText(first.value!,first.loadG,item):'Log this one yourself'}</small></span>{first&&<span className="wk-mark" data-kind="done"><Shape name="done" size={24}/></span>}</button></li>;})}</ul>}
  <div className="wk-foot">{unfinished&&<button type="button" className="wk-ghost" onClick={clock.resume}>Resume</button>}<button ref={main} type="button" className="wk-do" onClick={onward.act}>{onward.word}</button></div></div>;
}
