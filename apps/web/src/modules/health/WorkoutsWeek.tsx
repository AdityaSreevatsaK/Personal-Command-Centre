import React,{useState} from 'react';
import {doneSets,mondayOf,plannedOn,summariseWeek,type PlannedDay,type StairDay} from '../../../../api/src/modules/health/workouts';
import {addDays} from './wellness-series';
import {dayMonth,DAYS,dayStatus,discomfortBetween,discomfortText,doneText,longDate,plural,setsText,shortDate} from './workout-model';
import {ArrowButton,Pill,type WorkoutsData} from './WorkoutParts';
import {Chooser,type OpenActions} from './WorkoutsToday';
const plannedText=(planned:PlannedDay|null)=>!planned?'No plan yet':planned.kind==='workout'?planned.name+', '+plural(planned.sets,'set'):planned.kind==='rest'?'Recovery':'Nothing';
const count=(value:number)=>value.toLocaleString('en-GB');
// `from` is the first day that has been read. An earlier week is asked for when it is opened.
export function WorkoutsWeek({data,stairs,from,failed,older,start,see}:Pick<OpenActions,'start'|'see'>&{data:WorkoutsData;stairs:readonly StairDay[];from:string;failed:boolean;older:(date:string)=>void}){
 const {plan,sessions,today}=data,[back,setBack]=useState(0),[choosing,setChoosing]=useState<string|null>(null),monday=addDays(mondayOf(today),-7*back),week=summariseWeek({plan,sessions,stairs,day:monday,today}),read=addDays(monday,-7)>=from;
 const move=(by:number)=>{setBack(back+by);setChoosing(null);older(addDays(monday,-7*by-7));};
 const discomfort=discomfortBetween(sessions,week.from,week.to),figure=(label:string,value:string,detail='')=><div className="wellness-figure"><dt>{label}</dt><dd>{value}{detail&&<small>{detail}</small>}</dd></div>;
 const climbsOn=(date:string)=>sessions.filter(x=>x.data.date===date).flatMap(x=>x.data.items).filter(item=>item.unit==='climbs').flatMap(doneSets).reduce((sum,set)=>sum+set.value,0)+(stairs.find(x=>x.date===date)?.climbs??0);
 return <><section className="wellness-panel" aria-label="Week"><div className="wk-week-nav"><ArrowButton to="before" label="Week before" onClick={()=>move(1)}/><h3 role="status">{back===0?'This week':back===1?'Last week':'Week of '+dayMonth(monday)}<small>{dayMonth(week.from)} to {dayMonth(week.to)}</small></h3><ArrowButton to="after" label="Week after" disabled={back===0} onClick={()=>move(-1)}/></div>
  {!read?!failed&&<p className="wellness-hint" role="status">Loading this week…</p>:<ol className="wk-plain wk-week">{DAYS.map((name,i)=>{
   const date=addDays(monday,i),held=sessions.filter(x=>x.data.date===date),climbs=climbsOn(date);
   return <li key={date} data-today={date===today||undefined}><div className="wk-day"><strong>{name}</strong><small>{dayMonth(date)}{date===today&&', today'}</small></div>
    <dl><div><dt>Planned</dt><dd>{plannedText(plannedOn(plan,date)??(date<today?null:{kind:'none'}))}</dd></div><div><dt>Done</dt><dd>{held.length?held.map(({id,data:session})=><div key={id}>{session.name}, {setsText(session)}</div>):date===today?'Not started':date<today?'Nothing recorded':'Still to come'}</dd></div>{climbs>0&&<div><dt>Stairs</dt><dd>{plural(climbs,'climb')}</dd></div>}</dl>
    <div className="wk-day-end"><Pill status={dayStatus(plan,sessions,date,today)}/>{held.map(({id,data:session})=><button key={id} type="button" aria-label={'Open '+session.name+', '+name} onClick={()=>see(id)}>Open</button>)}{date<today&&!held.length&&<button type="button" aria-label={'Add a workout for '+longDate(date)} aria-expanded={choosing===date} onClick={()=>setChoosing(choosing===date?null:date)}>Add</button>}</div>
    {choosing===date&&<Chooser templates={plan?.templates??[]} date={date} start={start}/>}</li>;})}</ol>}</section>
  {read&&<section className="wellness-panel" aria-label="Weekly review"><div className="wellness-heading"><h3>Weekly review</h3><small>{back===0&&'So far, '}worked out from your own records</small></div>
   {week.workouts||week.climbs||discomfort.length?<><dl className="wellness-figures">{figure('Workouts',count(week.workouts),week.full+' in full, '+(week.workouts-week.full)+' in part')}{figure('Planned',week.plannedSoFar===null?'Not known':count(week.plannedSoFar),week.plannedSoFar===null?'No plan yet':back?'Over the week':'Up to today')}{figure('Sets',count(week.sets),plural(week.exercises,'exercise'))}{figure('Stairs',count(week.climbs),week.climbs===1?'Climb':'Climbs')}{figure('Workout time',count(week.minutes)+' min')}</dl>
    <div className="wk-facts"><div><h4>More than the week before</h4>{week.more.length?<ul>{week.more.map(({now,before})=><li key={now.item.exerciseId}><strong>{now.item.name}</strong>: {doneText(now.item)}. Before: {doneText(before.item)}.</li>)}</ul>:<p className="wellness-hint">No change to show.</p>}</div>
    <div><h4>Discomfort you recorded</h4>{discomfort.length?<ul>{discomfort.map(({date,name,entry},i)=><li key={i}><strong>{name}</strong>, {shortDate(date)}: {discomfortText(entry)}</li>)}</ul>:<p className="wellness-hint">None recorded.</p>}</div></div></>:<p className="wellness-hint">Nothing recorded for this week.</p>}</section>}</>;
}
