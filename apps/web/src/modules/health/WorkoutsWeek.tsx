import React,{useState} from 'react';
import {doneSets,mondayOf,plannedOn,summariseWeek,type StairDay} from '../../../../api/src/modules/health/workouts';
import {isExtra} from '../../../../api/src/modules/health/workout-daily';
import {addDays} from './wellness-series';
import {sessionLine,stageText} from './workout-lines';
import {dueToday,movedText} from './workout-missed';
import {dayMonth,DAYS,dayStatus,discomfortBetween,discomfortText,doneText,longDate,plural,shortDate,STATUS} from './workout-model';
import {ArrowButton,DayMark,type WorkoutsData} from './WorkoutParts';
import {Chooser,type OpenActions} from './WorkoutsToday';
const count=(value:number)=>value.toLocaleString('en-GB');
// `from` is the first day that has been read. An earlier week is asked for when it is opened.
export function WorkoutsWeek({data,stairs,from,failed,older,start,see}:Pick<OpenActions,'start'|'see'>&{data:WorkoutsData;stairs:readonly StairDay[];from:string;failed:boolean;older:(date:string)=>void}){
 const {plan,sessions,today,extras}=data,[back,setBack]=useState(0),[choosing,setChoosing]=useState<string|null>(null),stage=back===0&&plan?stageText(plan.buildUp,today):null,monday=addDays(mondayOf(today),-7*back),week=summariseWeek({plan,sessions,stairs,day:monday,today,extra:session=>isExtra(extras,plan,session)}),read=addDays(monday,-7)>=from;
 const move=(by:number)=>{setBack(back+by);setChoosing(null);older(addDays(monday,-7*by-7));};
 const discomfort=discomfortBetween(sessions,week.from,week.to),figure=(label:string,value:string,detail='')=><div className="wk-figure"><dt>{label}</dt><dd>{value}{detail&&<small>{detail}</small>}</dd></div>;
 const climbsOn=(date:string)=>sessions.filter(x=>x.data.date===date).flatMap(x=>x.data.items).filter(item=>item.unit==='climbs').flatMap(doneSets).reduce((sum,set)=>sum+set.value,0)+(stairs.find(x=>x.date===date)?.climbs??0);
 return <><section className="wellness-panel" aria-label="Week"><div className="wk-week-nav"><ArrowButton to="before" label="Week before" onClick={()=>move(1)}/><h3 role="status">{back===0?'This week':back===1?'Last week':'Week of '+dayMonth(monday)}<small>{dayMonth(week.from)} to {dayMonth(week.to)}{stage&&<><br/>{stage}</>}</small></h3><ArrowButton to="after" label="Week after" disabled={back===0} onClick={()=>move(-1)}/></div>
  {!read?!failed&&<p className="wellness-hint" role="status">Loading this week…</p>:<ol className="wk-plain wk-week">{DAYS.map((name,i)=>{
   const date=addDays(monday,i),held=sessions.filter(x=>x.data.date===date),beside=held.filter(x=>isExtra(extras,plan,x.data)),own=held.filter(x=>!beside.includes(x)),climbs=climbsOn(date),status=dayStatus(plan,sessions,date,today,extras),planned=plannedOn(plan,date),{template:due,moved}=date===today?dueToday(data):{template:null,moved:null};
   return <li key={date} data-today={date===today||undefined}><DayMark letter={name[0]!} kind={STATUS[status][1]}/><div className="wk-week-day"><small>{shortDate(date)}<span className="wellness-hidden">{date===today&&', today'}: {STATUS[status][0]}</span></small>
     {own.map(({id,data:session})=><p key={id}><strong>{session.name}</strong><span>{sessionLine(session)}</span></p>)}{!own.length&&(!beside.length||planned?.kind==='workout'||planned?.kind==='rest')&&<p data-quiet={planned?.kind!=='workout'||date<today||undefined}><strong>{moved&&due?due.name:planned?.kind==='workout'?planned.name:planned?.kind==='rest'?'Recovery':date<today?'Nothing recorded':'Nothing planned'}</strong>{moved&&<span>{movedText(moved)}</span>}</p>}
     {beside.map(({id,data:session})=><p key={id}><strong>{session.name}</strong><span>Every day · {sessionLine(session)}</span></p>)}
     {climbs>0&&<p><span>{plural(climbs,'climb')}</span></p>}</div>
    <div className="wk-day-end">{held.map(({id,data:session})=><button key={id} type="button" aria-label={'Open '+session.name+', '+name} onClick={()=>see(id)}>Open</button>)}{date<today&&!own.length&&<button type="button" aria-label={'Add a workout for '+longDate(date)} aria-expanded={choosing===date} onClick={()=>setChoosing(choosing===date?null:date)}>Add</button>}</div>
    {choosing===date&&<Chooser templates={plan?.templates??[]} week={plan?.week??[]} date={date} start={start}/>}</li>;})}</ol>}</section>
  {read&&(week.workouts+week.extras>0||week.climbs>0)&&<section aria-label="Total of the week"><dl className="wk-figures">{figure('Workouts',count(week.workouts),week.plannedSoFar&&week.plannedSoFar>=week.workouts?'of '+week.plannedSoFar:'')}{week.extras>0&&figure('Every day',count(week.extras))}{figure('Minutes',count(week.minutes))}{figure('Sets',count(week.sets))}{week.climbs>0&&figure('Climbs',count(week.climbs))}{week.kcal!==null&&figure('kcal',count(week.kcal))}</dl></section>}
  {read&&week.more.length>0&&<section className="wellness-panel" aria-label="More than the week before"><h3>More than last time</h3><ul className="wk-plain wk-more-list">{week.more.map(({now,before})=><li key={now.item.exerciseId}><strong>{now.item.name}</strong><span>{doneText(before.item)}</span><span aria-hidden="true">→</span><span className="wellness-hidden">, now </span><b>{doneText(now.item)}</b></li>)}</ul></section>}
  {read&&discomfort.length>0&&<section className="wellness-panel" aria-label="Discomfort you recorded"><h3>Discomfort</h3><ul className="wk-plain wk-more-list">{discomfort.map(({date,name,entry},i)=><li key={i}><strong>{name}</strong><span>{shortDate(date)}</span><span>{discomfortText(entry)}</span></li>)}</ul></section>}</>;
}
