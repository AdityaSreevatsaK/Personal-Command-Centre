import React,{useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {addDays} from '../../../../../packages/shared-core/bills';
import {EXPENSE_LIMITS} from '../../../../../packages/shared-core/expenses';
import {plannerCalendar} from '../productivity/planner-fields';
import {HomeIcon} from '../workspace/HomeIcon';
import {isDate,monthOf,monthYear,shiftMonth} from './expenses-model';
const WEEK=['Mo','Tu','We','Th','Fr','Sa','Su'],FIRST=EXPENSE_LIMITS.firstYear+'-01',LAST=EXPENSE_LIMITS.lastYear+'-12';
const named=new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}),dayName=(date:string)=>named.format(new Date(date+'T00:00:00Z'));
// The same day of another month, or its last one.
const inMonth=(date:string,month:string)=>plannerCalendar(month).days[Number(date.slice(8))-1]??plannerCalendar(month).days.at(-1)!;
// Today, yesterday and one month that is always there. One of its days is a tab stop, and the arrow keys move between them.
export function ExpenseCalendar({id,value,today,onPick}:{id:string;value:string;today:string;onPick:(date:string)=>void}){
 const [at,setAt]=useState(value),month=monthOf(at),{offset,days}=plannerCalendar(month),grid=useRef<HTMLDivElement>(null),moved=useRef(false);
 useEffect(()=>setAt(value),[value]);
 useEffect(()=>{if(!moved.current)return;moved.current=false;grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();},[at]);
 const turn=(by:number)=>setAt(inMonth(at,shiftMonth(month,by)));
 function key(event:KeyboardEvent){
  if(event.altKey||event.ctrlKey||event.metaKey)return;
  const weekday=(offset+Number(at.slice(8))-1)%7,by={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-weekday,End:6-weekday}[event.key],page={PageUp:-1,PageDown:1}[event.key];
  if(by===undefined&&page===undefined)return;
  event.preventDefault();const next=by!==undefined?addDays(at,by):inMonth(at,shiftMonth(month,page!));
  if(next!==at&&isDate(next)){moved.current=true;setAt(next);}
 }
 const pick=(date:string)=>{setAt(date);onPick(date);};
 return <div className="ex-calendar" id={id} role="group" aria-label="When" aria-describedby={id+'-keys'} tabIndex={-1}>
  <div className="ex-chips">{([[today,'Today'],[addDays(today,-1),'Yesterday']] as const).map(([date,name])=><button key={name} type="button" aria-pressed={date===value} onClick={()=>pick(date)}>{name}</button>)}</div>
  <div className="ex-cal-head"><button type="button" aria-label="Month before" disabled={month===FIRST} onClick={()=>turn(-1)}><HomeIcon name="arrow"/></button><strong aria-live="polite">{monthYear(month)}</strong><button type="button" aria-label="Month after" disabled={month===LAST} onClick={()=>turn(1)}><HomeIcon name="arrow"/></button></div>
  <div className="ex-cal-days" ref={grid} onKeyDown={key}>{WEEK.map(day=><span key={day} aria-hidden="true">{day}</span>)}{days.map((date,i)=><button key={date} type="button" style={i?undefined:{gridColumnStart:offset+1}} tabIndex={date===at?0:-1} aria-label={dayName(date)} aria-pressed={date===value} aria-current={date===today?'date':undefined} onClick={()=>pick(date)}>{i+1}</button>)}</div>
  <span className="ex-sr" id={id+'-keys'}>The arrow keys move between the days, Page Up and Page Down between the months.</span></div>;
}
