// The large card at the top of Wellness: what today is, one action, and the marks of the week.
import React,{useId,useSyncExternalStore} from 'react';
import {mondayOf,plannedOn,type PlanLine} from '../../../../api/src/modules/health/workouts';
import {monthOf,wellnessToday} from '../../../../api/src/modules/health/wellness';
import {HomeIcon} from '../workspace/HomeIcon';
import {navigate} from '../workspace/route-focus';
import type {WorkoutView} from '../workspace/workspace-navigation';
import {useReading} from './WellnessPage';
import {addDays} from './wellness-series';
import {currentLine} from './workout-library';
import {DAYS,dayStatus,longDate,minutesText,openSet,plural,sessionStatus,setsText,startSession,targetText,templateSets,type Status} from './workout-model';
import {Pill,WeekMarks,workoutsData,type WorkoutsData} from './WorkoutParts';
import type {WorkoutsClient,WorkoutsRead} from './workouts-client';
type Face=Readonly<{state:'planned'|'started'|'done'|'rest'|'none';title:string;status?:Status;word?:string;text:string;action:string;main?:boolean;lines?:readonly PlanLine[];act:()=>void}>;
type Props={workouts:WorkoutsClient;profileId:string;version:number;attempt:number;href:(tab?:WorkoutView)=>string};
function nextPlanned({plan,today}:WorkoutsData):string{
 for(let days=1;days<8;days++){const date=addDays(today,days),planned=plannedOn(plan,date);if(planned?.kind==='workout')return ' Next: '+planned.name+', '+(days===1?'tomorrow':longDate(date).split(' ')[0])+'.';}
 return '';
}
function face(data:WorkoutsData,{workouts,profileId,href}:Props):Face{
 const {plan,library,sessions,today}=data,here=sessions.filter(x=>x.data.date===today),open=here.filter(x=>x.data.status==='open').at(-1),saved=here.at(-1),planned=plannedOn(plan,today),template=planned?.kind==='workout'?plan!.templates.find(x=>x.id===planned.templateId):undefined;
 if(open){const {data:session}=open,next=session.items.find(item=>openSet(item)>=0);return {state:'started',title:session.name,status:'doing',text:setsText(session)+' logged.'+(next?' Next: '+next.name+'.':''),action:'Continue workout',main:true,lines:session.items,act:()=>{workouts.open(profileId,open,true);navigate(href('log'));}};}
 if(saved)return {state:'done',title:saved.data.name,status:sessionStatus(saved.data),text:setsText(saved.data)+minutesText(saved.data)+'.',action:'See this workout',act:()=>{workouts.show(saved.id);navigate(href('history'));}};
 if(template)return {state:'planned',title:template.name,status:'planned',text:plural(template.lines.length,'exercise')+', '+plural(templateSets(template),'set')+'.',action:'Start workout',main:true,lines:template.lines.map(line=>currentLine(line,library)),act:()=>{workouts.open(profileId,startSession(template,today,Date.now(),library),true);navigate(href('log'));}};
 if(!plan?.templates.length&&!sessions.length)return {state:'none',title:'No workout plan yet',text:'Make a workout once and choose its days. It will be ready here each time.',action:'Make a plan',act:()=>navigate(href('plan'))};
 const rest=planned?.kind==='rest';
 return {state:'rest',title:rest?'Recovery day':'Nothing planned today',...(rest?{status:'rest'}:{}),text:(rest?'No workout is planned today.':'You can still log a workout.')+nextPlanned(data),action:'Open Workouts',act:()=>navigate(href())};
}
function Week({data,href}:{data:WorkoutsData;href:string}){
 const {plan,sessions,today}=data,monday=mondayOf(today),dates=DAYS.map((_,i)=>addDays(monday,i)),statuses=dates.map(date=>dayStatus(plan,sessions,date,today)),planned=dates.filter(date=>plannedOn(plan,date)?.kind==='workout').length,of=(status:Status)=>statuses.filter(x=>x===status).length,part=of('part');
 return <div className="wk-card-week"><div className="wk-card-row"><h4>This week</h4><a className="wk-card-link" href={href}>See the week</a></div><p className="wk-card-count"><strong>{planned} planned</strong>, {of('done')} done{part>0&&', '+part+' part done'}</p><WeekMarks data={data}/></div>;
}
// Shows nothing until it knows, and nothing when workouts are not set up or could not be read:
// the daily records below never wait for it.
export function WorkoutCard(props:Props){
 const {workouts,profileId,version,attempt,href}=props,title=useId(),today=wellnessToday(Date.now());
 useSyncExternalStore(workouts.subscribe,workouts.getSnapshot,workouts.getSnapshot);
 const {data:found}=useReading<WorkoutsRead>(signal=>workouts.load(profileId,monthOf(mondayOf(today)),monthOf(today),signal),profileId,version,attempt),read=found??workouts.latest(profileId);
 if(read?.state!=='ready')return null;
 const data=workoutsData(read,workouts,today),{state,title:name,status,text,action,main,lines,act}=face(data,props);
 return <section className="wellness-panel workouts wk-card" data-state={state} aria-labelledby={title}><div className="wk-card-today"><div className="wk-card-row"><p>Today, {longDate(today)}</p>{status&&<Pill status={status}/>}</div>
   <div className="wk-card-title"><HomeIcon name="workouts"/><div><h3 id={title}>{name}</h3><p>{text}</p></div></div>
   <button type="button" className={main?'wellness-primary wk-card-go':'wk-card-open'} onClick={act}>{action}</button>
   {lines&&lines.length>0&&<details key={state}><summary>See the exercises</summary><ul className="wk-plain">{lines.map((line,i)=><li key={i}><strong>{line.name}</strong><span>{targetText(line)}</span></li>)}</ul></details>}</div>
  {state!=='none'&&<Week data={data} href={href('week')}/>}</section>;
}
