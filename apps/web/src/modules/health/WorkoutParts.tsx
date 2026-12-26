// Small pieces that the Workouts tabs share: marks, status words, choices and lists of facts.
import React,{useEffect,useSyncExternalStore,type ReactNode} from 'react';
import {mondayOf,type PlanContent,type PlanLine,type Saved,type Session} from '../../../../api/src/modules/health/workouts';
import {showToast} from '../../core/toast-store';
import {useRouteFocus} from '../workspace/route-focus';
import {createDay} from './workout-day';
import {currentLine,libraryOf,type LibraryEntry} from './workout-library';
import type {WorkoutsClient,WorkoutsRead} from './workouts-client';
import {addDays} from './wellness-series';
import {DAYS,dayStatus,discomfortText,doneText,FELT,itemStatus,repeatedDiscomfort,replacement,STATUS,targetText,type Mark as MarkName,type Status} from './workout-model';
// What was read of one profile. Sessions are oldest first.
export type WorkoutsData=Readonly<{plan:PlanContent|null;planRevision:number;library:readonly LibraryEntry[];sessions:readonly Saved<Session>[];today:string}>;
export const workoutsData=({plan,exercises,months}:Extract<WorkoutsRead,{state:'ready'}>,workouts:WorkoutsClient,today:string):WorkoutsData=>({plan:plan?.data??null,planRevision:plan?.revision??0,library:libraryOf(exercises),sessions:workouts.current(months).sessions,today});
const day=createDay();
// Moves on by itself while the page stays open, and at once when it is seen again.
export function useToday():readonly [today:string,still:()=>boolean]{
 const {active}=useRouteFocus(),today=useSyncExternalStore(day.subscribe,day.getSnapshot,day.getSnapshot);
 useEffect(()=>{
  if(!active)return;day.refresh();
  const timer=setInterval(day.refresh,30000);document.addEventListener('visibilitychange',day.refresh);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',day.refresh);};
 },[active]);
 return [today,()=>{const same=day.still(today);if(!same)showToast('A new day has started, so nothing was saved. Check the page and press again.');return same;}];
}
const SHAPES:Readonly<Record<MarkName,ReactNode>>={
 plan:<circle cx="12" cy="12" r="8" strokeDasharray="3.2 3.1"/>,
 done:<><circle cx="12" cy="12" r="9" fill="currentColor"/><path d="m8 12.4 2.8 2.8L16 9.6" className="wk-cut"/></>,
 part:<><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></>,
 skip:<><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/></>,
 stop:<><rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M9.5 9.5h5v5h-5z" fill="currentColor"/></>,
 swap:<path d="M5 9h13l-3.5-3.5M19 15H6l3.5 3.5"/>,
 none:<path d="M7 12h10"/>,
 rest:<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z"/>
};
export function Shape({name,size=20}:{name:MarkName;size?:number}){return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{SHAPES[name]}</svg>;}
export function Mark({name}:{name:MarkName}){return <span className="wk-mark" data-kind={name}><Shape name={name}/></span>;}
export function Pill({status,word}:{status:Status;word?:string}){const [name,mark]=STATUS[status];return <span className="wk-pill" data-kind={mark}><Shape name={mark} size={16}/>{word??name}</span>;}
// The seven days of this week, each with its own mark, and what the marks mean.
export function WeekMarks({data:{plan,sessions,today}}:{data:WorkoutsData}){
 const monday=mondayOf(today),days=DAYS.map((name,i)=>{const date=addDays(monday,i);return {name,now:date===today,status:dayStatus(plan,sessions,date,today)};}),kinds=[...new Set(days.map(({status})=>status))].filter((status,i,all)=>all.findIndex(x=>STATUS[x][1]===STATUS[status][1])===i);
 return <><ol className="wk-plain wk-strip">{days.map(({name,now,status})=><li key={name} data-today={now||undefined}><span aria-hidden="true">{name.slice(0,3)}</span><Mark name={STATUS[status][1]}/><span className="wellness-hidden">{name}: {STATUS[status][0]}{now&&', today'}</span></li>)}</ol>
  <p className="wk-key" aria-hidden="true">{kinds.map(status=><span key={status}><Shape name={STATUS[status][1]} size={16}/>{STATUS[status][0]}</span>)}</p></>;
}
const ARROWS={up:'M12 19V5m-6 6 6-6 6 6',down:'M12 5v14m-6-6 6 6 6-6',before:'M19 12H5m6-6-6 6 6 6',after:'M5 12h14m-6-6 6 6-6 6'} as const;
export function ArrowButton({to,label,disabled=false,onClick}:{to:keyof typeof ARROWS;label:string;disabled?:boolean;onClick:()=>void}){
 // Not `disabled`, which would drop the keyboard focus at the last step.
 return <button type="button" className="wk-square" aria-label={label} aria-disabled={disabled||undefined} onClick={()=>{if(!disabled)onClick();}}><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={ARROWS[to]}/></svg></button>;
}
// One choice out of a few. With `optional`, pressing the chosen one clears it.
export function Choices<T extends string>({title,items,value,optional=false,onPick}:{title:string;items:Readonly<Record<T,string>>;value:T|'';optional?:boolean;onPick:(value:T|'')=>void}){
 return <div className="wellness-tags" role="group" aria-label={title}><span aria-hidden="true">{title}</span>{(Object.keys(items) as T[]).map(key=><button key={key} type="button" aria-pressed={key===value} onClick={()=>onPick(optional&&key===value?'':key)}>{items[key]}</button>)}</div>;
}
export function PlannedLines({lines,data:{library,sessions,today}}:{lines:readonly PlanLine[];data:WorkoutsData}){
 return <ul className="wk-plain wk-planned">{lines.map(line=>currentLine(line,library)).map((line,i)=>{const seen=repeatedDiscomfort(sessions,line.exerciseId,today);return <li key={i}><Mark name="plan"/><div><strong>{line.name}</strong><span>{targetText(line)}</span>{seen&&<small>You recorded {seen.places} discomfort here twice or more lately. You can swap or skip it.</small>}</div></li>;})}</ul>;
}
// Everything one workout holds, each exercise with what was planned beside what was done.
export function SessionFacts({session}:{session:Session}){
 const fact=(name:string,text:string,key=name)=><div key={key}><dt>{name}</dt><dd>{text}</dd></div>;
 return <ul className="wk-plain wk-items">{session.items.map((item,at)=>{const instead=replacement(session,at);return <li key={at}><div className="wk-item-head"><h5>{item.name}</h5><Pill status={itemStatus(session,at,session.status==='open')}/></div>
  <dl>{fact(item.added?'Target':'Planned',targetText(item))}{fact('Done',doneText(item))}{item.swappedFrom&&fact('In place of',item.swappedFrom)}{instead&&fact('Instead',instead.name)}{item.effort&&fact('Felt',FELT[item.effort])}{item.note&&fact('Note',item.note)}{item.discomfort.map((entry,i)=>fact('Discomfort',discomfortText(entry),'d'+i))}</dl></li>;})}</ul>;
}
