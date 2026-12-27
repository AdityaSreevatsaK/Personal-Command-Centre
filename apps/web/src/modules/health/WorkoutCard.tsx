// The large card at the top of Wellness: what today is, one action, and the marks of the week.
import React,{useEffect,useId,useRef,useSyncExternalStore,type ReactNode} from 'react';
import {mondayOf,plannedOn,type PlanLine} from '../../../../api/src/modules/health/workouts';
import {monthOf} from '../../../../api/src/modules/health/wellness';
import {HomeIcon} from '../workspace/HomeIcon';
import {navigate} from '../workspace/route-focus';
import type {WorkoutView} from '../workspace/workspace-navigation';
import {useReading} from './WellnessPage';
import {addDays} from './wellness-series';
import {currentLine} from './workout-library';
import {DAYS,dayStatus,longDate,minutesText,openSet,plural,sessionStatus,setsText,startSession,targetText,templateSets,type Status} from './workout-model';
import {keepSpace} from './workout-card-space';
import {Pill,useToday,WeekMarks,workoutsData,type WorkoutsData} from './WorkoutParts';
import {newestRead,type WorkoutsClient,type WorkoutsRead} from './workouts-client';
type Face=Readonly<{state:'planned'|'started'|'done'|'rest';title:string;status?:Status;word?:string;text:string;action:string;main?:boolean;lines?:readonly PlanLine[];act:()=>void}>;
type Props={workouts:WorkoutsClient;profileId:string;version:number;attempt:number;ready:boolean;space:ReactNode;href:(tab?:WorkoutView)=>string};
function nextPlanned({plan,today}:WorkoutsData):string{
 for(let days=1;days<8;days++){const date=addDays(today,days),planned=plannedOn(plan,date);if(planned?.kind==='workout')return ' Next: '+planned.name+', '+(days===1?'tomorrow':longDate(date).split(' ')[0])+'.';}
 return '';
}
// Null without a plan, unless something was logged today: one small line is enough then.
function face(data:WorkoutsData,still:()=>boolean,{workouts,profileId,href}:Props):Face|null{
 const {plan,library,sessions,today}=data,here=sessions.filter(x=>x.data.date===today),open=here.filter(x=>x.data.status==='open').at(-1),saved=here.at(-1),planned=plannedOn(plan,today),template=planned?.kind==='workout'?plan!.templates.find(x=>x.id===planned.templateId):undefined;
 if(open){const {data:session}=open,next=session.items.find(item=>openSet(item)>=0);return {state:'started',title:session.name,status:'doing',text:setsText(session)+' logged.'+(next?' Next: '+next.name+'.':''),action:'Continue workout',main:true,lines:session.items,act:()=>{workouts.open(profileId,open,true);navigate(href('log'));}};}
 if(saved)return {state:'done',title:saved.data.name,status:sessionStatus(saved.data),text:setsText(saved.data)+minutesText(saved.data)+'.',action:'See this workout',act:()=>{workouts.show(saved.id);navigate(href('history'));}};
 if(template)return {state:'planned',title:template.name,status:'planned',text:plural(template.lines.length,'exercise')+', '+plural(templateSets(template),'set')+'.',action:'Start workout',main:true,lines:template.lines.map(line=>currentLine(line,library)),act:()=>{if(!still())return;workouts.open(profileId,startSession(template,today,Date.now(),library),true);navigate(href('log'));}};
 if(!plan?.templates.length)return null;
 const rest=planned?.kind==='rest';
 return {state:'rest',title:rest?'Recovery day':'Nothing planned today',...(rest?{status:'rest'}:{}),text:(rest?'No workout is planned today.':'You can still log a workout.')+nextPlanned(data),action:'Open Workouts',act:()=>navigate(href())};
}
function Week({data,href}:{data:WorkoutsData;href:string}){
 const {plan,sessions,today}=data,monday=mondayOf(today),dates=DAYS.map((_,i)=>addDays(monday,i)),statuses=dates.map(date=>dayStatus(plan,sessions,date,today)),planned=dates.filter(date=>plannedOn(plan,date)?.kind==='workout').length,of=(status:Status)=>statuses.filter(x=>x===status).length,part=of('part');
 return <div className="wk-card-week"><div className="wk-card-row"><h4>This week</h4><a className="wk-card-link" href={href}>See the week</a></div><p className="wk-card-count"><strong>{planned} planned</strong>, {of('done')} done{part>0&&', '+part+' part done'}</p><WeekMarks data={data}/></div>;
}
// Shows nothing when workouts are not set up or could not be read. Until it knows, `space` keeps
// its place, and the daily records below never wait for it.
export function WorkoutCard(props:Props){
 const {workouts,profileId,version,attempt,ready,space,href}=props,title=useId(),box=useRef<HTMLElement>(null),[today,still]=useToday(),from=monthOf(mondayOf(today)),to=monthOf(today);
 useSyncExternalStore(workouts.subscribe,workouts.getSnapshot,workouts.getSnapshot);
 const {data:found,failure}=useReading<WorkoutsRead>(signal=>workouts.load(profileId,from,to,signal),profileId,version,attempt*1e8+Number(to.replace('-',''))),read=newestRead(found,workouts.latest(profileId),from,to);
 // The place kept next time is that of the card with its exercises closed.
 useEffect(()=>{const {current}=box;if(read&&!current&&ready)keepSpace(profileId,null);else if(current?.offsetHeight&&!current.querySelector('details[open]'))keepSpace(profileId,Math.round(current.offsetHeight+parseFloat(getComputedStyle(current).marginBottom)));});
 if(!ready)return null;
 if(!read)return failure?null:space;
 if(read.state!=='ready')return null;
 const data=workoutsData(read,workouts,today),shown=face(data,still,props);
 if(!shown)return <nav ref={box} className="workouts wk-setup" aria-label="Workouts"><a className="wellness-link wk-tap" href={href()}>Set up workouts</a></nav>;
 const {state,title:name,status,text,action,main,lines,act}=shown;
 return <section ref={box} className="wellness-panel workouts wk-card" data-state={state} aria-labelledby={title}><div className="wk-card-today"><div className="wk-card-row"><p>Today, {longDate(today)}</p>{status&&<Pill status={status}/>}</div>
   <div className="wk-card-title"><HomeIcon name="workouts"/><div><h3 id={title}>{name}</h3><p>{text}</p></div></div>
   <button type="button" className={main?'wellness-primary wk-card-go':'wk-card-open'} onClick={act}>{action}</button>
   {lines&&lines.length>0&&<details key={state}><summary>See the exercises</summary><ul className="wk-plain">{lines.map((line,i)=><li key={i}><strong>{line.name}</strong><span>{targetText(line)}</span></li>)}</ul></details>}</div>
  <Week data={data} href={href('week')}/></section>;
}
