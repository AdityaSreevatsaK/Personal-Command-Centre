// The large card at the top of Wellness: what today is, one action, and the marks of the week.
// Its name leads to today's exercises, or straight back into a workout that is open.
import React,{useEffect,useId,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {mondayOf,plannedOn,type Saved,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import {monthOf,type WellnessDay} from '../../../../api/src/modules/health/wellness';
import {usualMinutes} from '../../../../api/src/modules/health/workout-daily';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {plainWorkspaceClick,type WorkoutView} from '../workspace/workspace-navigation';
import {bodies} from './day-energy';
import {useReading,useSeenAgain} from './use-reading';
import {addDays} from './wellness-series';
import {bodyOn,kcalText,workoutKcal} from './workout-energy';
import {minutesOf,sessionChips,shortSets} from './workout-lines';
import {completeSession,longDate,plural,sessionStatus,startSession,STATUS,type Mark as MarkName} from './workout-model';
import {keepSpace} from './workout-card-space';
import {tileParts,type OpenPart,type TilePart} from './workout-tile';
import {Part,WorkoutCardParts} from './WorkoutCardParts';
import {useStarting,useToday,WeekMarks,workoutsData,type WorkoutsData} from './WorkoutParts';
import {newestRead,type WorkoutsClient,type WorkoutsRead} from './workouts-client';
// `word` and `mark` say how far it is.
type Face=Readonly<{state:'planned'|'started'|'done'|'rest';title:string;word:string;mark:MarkName;chips:readonly string[];action:string;main?:boolean;wait?:boolean;to:string;same?:boolean;act:()=>void|Promise<void>}>;
// What a press does. The workout for every day uses the same.
type Acts=Readonly<{starting:boolean;start:(template:Template)=>Promise<void>;resume:(part:OpenPart)=>void;see:(entry:Saved<Session>)=>void;kcalOf:(template:Template)=>number|null}>;
// `to` is where the name leads. With `same` that needs what the button does, such as opening the one workout.
// `days` and `heightMm` are what Wellness knows of the person, for the calories of a planned workout.
type Props={days:readonly WellnessDay[]|null;heightMm:number|null;workouts:WorkoutsClient;profileId:string;version:number;attempt:number;ready:boolean;space:ReactNode;href:(tab?:WorkoutView)=>string};
function nextPlanned({plan,today}:WorkoutsData):string{
 for(let days=1;days<8;days++){const date=addDays(today,days),planned=plannedOn(plan,date);if(planned?.kind==='workout')return planned.name+' '+(days===1?'tomorrow':'on '+longDate(date).split(' ')[0]);}
 return '';
}
// The workout that the week plans. Null without a plan, unless something was logged today: one small line is enough then.
function face(data:WorkoutsData,home:TilePart,{starting,start,resume,see,kcalOf}:Acts,{workouts,href}:Props):Face|null{
 const {plan,today,extras}=data;
 if(home.state==='open'){const {id,data:{name},data:session}=home.entry;return {state:'started',title:name,word:STATUS.doing[0],mark:'part',chips:[shortSets(session)],action:'Continue',main:true,wait:workouts.deleting(id),to:href('log'),same:true,act:()=>resume(home)};}
 if(home.state==='begun')return {state:'started',title:home.keeper.name,word:STATUS.doing[0],mark:'part',chips:[],action:'Continue',main:true,to:href('log'),same:true,act:()=>resume(home)};
 if(home.state==='todo'){const {template}=home,kcal=kcalOf(template);return {state:'planned',title:template.name,word:'To do',mark:'plan',chips:[minutesOf(template,extras)+' min',plural(template.lines.length,'exercise'),...(kcal===null?[]:[kcalText(kcal)])],action:'Start',main:true,wait:starting,to:href(),act:()=>start(template)};}
 if(home.state==='saved'){const {entry}=home,[word,mark]=STATUS[sessionStatus(entry.data)];return {state:'done',title:entry.data.name,word,mark,chips:sessionChips(entry.data),action:'See it',to:href('history'),same:true,act:()=>see(entry)};}
 if(!plan?.templates.length)return null;
 const next=nextPlanned(data),rest=plannedOn(plan,today)?.kind==='rest';
 return {state:'rest',title:rest?'Recovery':'Nothing planned',word:rest?'Rest day':'Nothing planned',mark:'rest',chips:next?[next]:[],action:'Open Workouts',to:href(),act:()=>navigate(href())};
}
// Shows nothing when workouts are not set up or could not be read. Until it knows, `space` keeps
// its place, and the daily records below never wait for it.
export function WorkoutCard(props:Props){
 const {workouts,profileId,version,attempt,ready,space,href,days,heightMm}=props,title=useId(),box=useRef<HTMLElement>(null),[today,still]=useToday(),seen=useSeenAgain(useRouteFocus().active),{starting,free}=useStarting(workouts,profileId,still),[again,setAgain]=useState(0),from=monthOf(mondayOf(today)),to=monthOf(today);
 useSyncExternalStore(workouts.subscribe,workouts.getSnapshot,workouts.getSnapshot);
 // Before anything is seen, so that no number changes in front of the person.
 useLayoutEffect(()=>{if(!days)return;const bodyFor=bodies(days);workouts.weigh(profileId,date=>bodyFor(date,heightMm));},[workouts,profileId,days,heightMm]);
 const {data:found,failure}=useReading<WorkoutsRead>(signal=>workouts.load(profileId,from,to,signal),profileId,version,seen*1e11+(attempt+again)*1e8+Number(to.replace('-',''))),read=newestRead(found,workouts.latest(profileId),from,to);
 // A notice in it comes and goes, so its height is not the one to keep.
 useEffect(()=>{const {current}=box;if(read&&!current&&ready)keepSpace(profileId,null);else if(current?.offsetHeight&&!current.querySelector('.wk-care'))keepSpace(profileId,Math.round(current.offsetHeight+parseFloat(getComputedStyle(current).marginBottom)));});
 if(!ready)return null;
 if(!read)return failure?null:space;
 if(read.state!=='ready')return null;
 const data=workoutsData(read,workouts,today),{months}=read,{home,extra}=tileParts(data,workouts.begun(profileId)),log=()=>navigate(href('log'));
 const acts:Acts={starting:starting!==null,kcalOf:template=>workoutKcal(completeSession(template,today,data.library,usualMinutes(data.extras,template.id)),bodyOn(days??[],heightMm,today)),
  start:async template=>{if(!await free(data,months,template.id))return;workouts.open(profileId,startSession(template,today,Date.now(),data.library),true);log();},
  resume:part=>{if(part.state==='begun')workouts.reopen(part.keeper);else if(workouts.deleting(part.entry.id))return;else workouts.open(profileId,part.entry,true);log();},
  see:({id})=>{workouts.show(id);navigate(href('history'));}},shown=face(data,home,acts,props);
 if(!shown)return <nav ref={box} className="workouts wk-setup" aria-label="Workouts"><a className="wellness-link wk-tap" href={href()}>{data.library.length?'See your exercises':'Set up workouts'}</a></nav>;
 const {state,title:name,word,mark,chips,action,main,wait,to:way,same,act}=shown,week=<a className="wk-card-week" href={href('week')}><WeekMarks data={data}/><span className="wellness-hidden">See the week</span></a>;
 const button=<button type="button" className={main?'wellness-primary':'wk-card-open'} disabled={wait} onClick={()=>void act()}>{action}</button>;
 // TEMPORARY, for the choice of a look: C puts everything of a workout on its own card, below the day and its week.
 if(document.documentElement.dataset.look==='c'){
  const own=<a className="wk-card-name" href={way} onClick={event=>{if(same&&plainWorkspaceClick(event)){event.preventDefault();void act();}}}>{name}</a>,facts=chips.filter((_,i)=>state!=='planned'||i!==1),part={mark,word,button,chips:facts,title:own};
  return <section ref={box} className="wellness-panel workouts wk-look wk-card" data-state={state} data-two={extra?true:undefined} aria-labelledby={title}><div className="wk-card-today"><h3 id={title}>{extra?'Today’s workouts':'Today’s workout'}</h3><p>{longDate(today)}</p></div>{week}
   {extra?<WorkoutCardParts data={data} home={part} extra={extra} {...acts} starting={starting} href={href} profileId={profileId} workouts={workouts} months={months} still={still} retry={()=>setAgain(n=>n+1)}/>:<div className="wk-card-side"><div className="wk-card-parts"><Part of="home" name="Home workout" title={own} kind={mark} facts={[word,...facts]}>{button}</Part></div></div>}</section>;
 }
 // With two workouts the state stands beside each of them.
 return <section ref={box} className="wellness-panel workouts wk-look wk-card" data-state={state} data-two={extra?true:undefined} aria-labelledby={title}><div className="wk-card-today">
   <a className="wk-card-title" href={way} onClick={event=>{if(same&&plainWorkspaceClick(event)){event.preventDefault();void act();}}}><span>{longDate(today)}{!extra&&(state==='started'||state==='done')&&<b>{word}</b>}</span><h3 id={title}>{name}</h3></a>
   {chips.length>0&&<ul className="wk-plain wk-chips">{chips.map(chip=><li key={chip}>{chip}</li>)}</ul>}</div>
  {extra?<WorkoutCardParts data={data} home={{mark,word,button,chips}} extra={extra} {...acts} starting={starting} href={href} profileId={profileId} workouts={workouts} months={months} still={still} retry={()=>setAgain(n=>n+1)}/>:button}
  {week}</section>;
}
