// The large card at the top of Wellness: what today is, one action, and the marks of the week.
// Its name leads to today's exercises, or straight back into a workout that is open.
import React,{useEffect,useId,useLayoutEffect,useRef,useSyncExternalStore,type ReactNode} from 'react';
import {mondayOf,plannedOn,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import {monthOf,type WellnessDay} from '../../../../api/src/modules/health/wellness';
import {isExtra,usualMinutes} from '../../../../api/src/modules/health/workout-daily';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {plainWorkspaceClick,type WorkoutView} from '../workspace/workspace-navigation';
import {bodies} from './day-energy';
import {useReading,useSeenAgain} from './use-reading';
import {addDays} from './wellness-series';
import {bodyOn,kcalText,workoutKcal} from './workout-energy';
import {minutesOf,sessionChips,shortSets} from './workout-lines';
import {completeSession,extraOn,longDate,plannedTemplate,plural,sessionStatus,startSession,STATUS} from './workout-model';
import {keepSpace} from './workout-card-space';
import {useStarting,useToday,WeekMarks,workoutsData,type WorkoutsData} from './WorkoutParts';
import {newestRead,type WorkoutsClient,type WorkoutsRead} from './workouts-client';
type Face=Readonly<{state:'planned'|'started'|'done'|'rest';title:string;word?:string;chips:readonly string[];action:string;main?:boolean;wait?:boolean;to:string;same?:boolean;act:()=>void|Promise<void>}>;
// `to` is where the name leads. With `same` that needs what the button does, such as opening the one workout.
// `days` and `heightMm` are what Wellness knows of the person, for the calories of a planned workout.
type Props={days:readonly WellnessDay[]|null;heightMm:number|null;workouts:WorkoutsClient;profileId:string;version:number;attempt:number;ready:boolean;space:ReactNode;href:(tab?:WorkoutView)=>string};
function nextPlanned({plan,today}:WorkoutsData):string{
 for(let days=1;days<8;days++){const date=addDays(today,days),planned=plannedOn(plan,date);if(planned?.kind==='workout')return planned.name+' '+(days===1?'tomorrow':'on '+longDate(date).split(' ')[0]);}
 return '';
}
// Null without a plan, unless something was logged today: one small line is enough then. The workout for every day comes
// after the planned one, and never stands for it.
function face(data:WorkoutsData,starting:boolean,free:(templateId:string)=>Promise<boolean>,{workouts,profileId,href,days,heightMm}:Props):Face|null{
 const {plan,library,sessions,today,extras,grows}=data,beside=(session:Session)=>isExtra(extras,plan,session),here=sessions.filter(x=>x.data.date===today),open=here.filter(x=>x.data.status==='open').at(-1),saved=here.filter(x=>!beside(x.data)).at(-1),planned=plannedOn(plan,today),template=plannedTemplate(plan,today,grows),extra=here.some(x=>beside(x.data))?null:extraOn(plan,extras,today,grows);
 if(open)return {state:'started',title:open.data.name,word:STATUS.doing[0],chips:[shortSets(open.data)],action:'Continue',main:true,wait:workouts.deleting(open.id),to:href('log'),same:true,act:()=>{if(workouts.deleting(open.id))return;workouts.open(profileId,open,true);navigate(href('log'));}};
 const begun=workouts.begun(profileId).find(({date})=>date===today);
 if(begun)return {state:'started',title:begun.name,word:STATUS.doing[0],chips:[],action:'Continue',main:true,to:href('log'),same:true,act:()=>{workouts.reopen(begun);navigate(href('log'));}};
 const toDo=(template:Template,word?:string):Face=>{const kcal=workoutKcal(completeSession(template,today,library,usualMinutes(extras,template.id)),bodyOn(days??[],heightMm,today));return {state:'planned',title:template.name,...(word?{word}:{}),chips:[minutesOf(template,extras)+' min',plural(template.lines.length,'exercise'),...(kcal===null?[]:[kcalText(kcal)])],action:'Start',main:true,wait:starting,to:href(),act:async()=>{if(!await free(template.id))return;workouts.open(profileId,startSession(template,today,Date.now(),library),true);navigate(href('log'));}};};
 if(template&&!saved)return toDo(template);
 if(extra)return toDo(extra,'Every day');
 if(saved)return {state:'done',title:saved.data.name,word:STATUS[sessionStatus(saved.data)][0],chips:sessionChips(saved.data),action:'See it',to:href('history'),same:true,act:()=>{workouts.show(saved.id);navigate(href('history'));}};
 if(!plan?.templates.length)return null;
 const next=nextPlanned(data);
 return {state:'rest',title:planned?.kind==='rest'?'Recovery':'Nothing planned',chips:next?[next]:[],action:'Open Workouts',to:href(),act:()=>navigate(href())};
}
// Shows nothing when workouts are not set up or could not be read. Until it knows, `space` keeps
// its place, and the daily records below never wait for it.
export function WorkoutCard(props:Props){
 const {workouts,profileId,version,attempt,ready,space,href,days,heightMm}=props,title=useId(),box=useRef<HTMLElement>(null),[today,still]=useToday(),seen=useSeenAgain(useRouteFocus().active),{starting,free}=useStarting(workouts,profileId,still),from=monthOf(mondayOf(today)),to=monthOf(today);
 useSyncExternalStore(workouts.subscribe,workouts.getSnapshot,workouts.getSnapshot);
 // Before anything is seen, so that no number changes in front of the person.
 useLayoutEffect(()=>{if(!days)return;const bodyFor=bodies(days);workouts.weigh(profileId,date=>bodyFor(date,heightMm));},[workouts,profileId,days,heightMm]);
 const {data:found,failure}=useReading<WorkoutsRead>(signal=>workouts.load(profileId,from,to,signal),profileId,version,seen*1e11+attempt*1e8+Number(to.replace('-',''))),read=newestRead(found,workouts.latest(profileId),from,to);
 useEffect(()=>{const {current}=box;if(read&&!current&&ready)keepSpace(profileId,null);else if(current?.offsetHeight)keepSpace(profileId,Math.round(current.offsetHeight+parseFloat(getComputedStyle(current).marginBottom)));});
 if(!ready)return null;
 if(!read)return failure?null:space;
 if(read.state!=='ready')return null;
 const data=workoutsData(read,workouts,today),shown=face(data,starting!==null,templateId=>free(data,read.months,templateId),props);
 if(!shown)return <nav ref={box} className="workouts wk-setup" aria-label="Workouts"><a className="wellness-link wk-tap" href={href()}>{data.library.length?'See your exercises':'Set up workouts'}</a></nav>;
 const {state,title:name,word,chips,action,main,wait,to:way,same,act}=shown;
 return <section ref={box} className="wellness-panel workouts wk-look wk-card" data-state={state} aria-labelledby={title}><div className="wk-card-today">
   <a className="wk-card-title" href={way} onClick={event=>{if(same&&plainWorkspaceClick(event)){event.preventDefault();void act();}}}><span>{longDate(today)}{word&&<b>{word}</b>}</span><h3 id={title}>{name}</h3></a>
   {chips.length>0&&<ul className="wk-plain wk-chips">{chips.map(chip=><li key={chip}>{chip}</li>)}</ul>}</div>
  <button type="button" className={main?'wellness-primary':'wk-card-open'} disabled={wait} onClick={()=>void act()}>{action}</button>
  <a className="wk-card-week" href={href('week')}><WeekMarks data={data}/><span className="wellness-hidden">See the week</span></a></section>;
}
