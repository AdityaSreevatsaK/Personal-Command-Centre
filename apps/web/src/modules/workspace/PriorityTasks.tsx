import React,{useEffect,useId,useRef,useState,useSyncExternalStore,type KeyboardEvent,type ReactNode} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {beforeToday,indiaDateKey,type DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import {formatPlannerDeadline,formatPlannerTime,isDateOnlyDeadline} from '../productivity/planner-presentation';
import type {TaskActions,TaskActionState,TaskResult} from '../productivity/task-actions';
import {canTick} from '../productivity/task-moves';
import {describeSeries} from '../../../../../packages/shared-core/recurrence';
import {eventTime} from '../calendar/CalendarViews';
import {FestivalNames} from '../intelligence/FestivalNames';
import {closedGroups,firstInReply,type DayRow,type DayTotals,type DueGroup,type DueGroups,type EventRow,type FirstTask,type RepeatRow} from './home-day';
import {HomeIcon} from './HomeIcon';
import type {Reading} from './resilient-read';
import {workspaceHref} from './workspace-navigation';
import './home-tasks.css';
const idle=()=>()=>{},quiet:TaskActionState=Object.freeze({phase:'idle',changed:0,title:'',last:null,unknown:false,results:[]});
export const clockTime=(at:string)=>formatPlannerTime(at).replace(/ IST$/,'').replace(/^0/,'');
export const civil=(options:Intl.DateTimeFormatOptions)=>{const format=new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'});return (date:string)=>format.format(new Date(date+'T00:00:00Z')).replace(',','');};
const shortDay=civil({weekday:'short',day:'numeric',month:'short'});
export const dueDay=(due:string)=>shortDay(indiaDateKey(Date.parse(due)))+(isDateOnlyDeadline(due)?'':', '+clockTime(due));
export function useTaskActions(tasks:TaskActions|undefined,{data,pending,failure}:Reading<DailyPriorities>,reload:()=>void):TaskActionState{
 const state=useSyncExternalStore(tasks?.subscribe??idle,tasks?.getSnapshot??(()=>quiet)),seen=useRef(state.changed);
 useEffect(()=>{if(seen.current===state.changed)return;seen.current=state.changed;reload();},[state.changed,reload]);
 // A read still running when a change is confirmed is abandoned, so a new answer includes the change.
 useEffect(()=>{if(data&&!pending&&!failure)tasks?.reread();},[tasks,data]);
 return state;
}
// One warm light a day, when the last task is ticked here. Only the date is kept, on this device.
const lightKey='pcc.home.light.v1';
export function useClearedLight(cleared:boolean,last:TaskResult|null):boolean{
 const [lit,setLit]=useState(false);
 useEffect(()=>{
  if(!cleared){setLit(false);return;}
  const today=indiaDateKey(Date.now());if(last?.state!=='done'||indiaDateKey(last.at)!==today)return;
  // Without storage the day cannot be remembered, so the light is left out rather than repeated.
  try{if(localStorage.getItem(lightKey)===today)return;localStorage.setItem(lightKey,today);setLit(true);}catch{/* decoration only */}
 },[cleared,last]);
 return lit;
}
// Reads the chosen task only when the reply cannot tell whether it is still due.
export function useFirstTask(id:string|undefined,tasks:TaskActions|undefined,data:DailyPriorities|null):FirstTask|null{
 const [answer,setAnswer]=useState<FirstTask|null>(null),known=id&&data?firstInReply(data,id):null,ask=known===undefined;
 useEffect(()=>{
  if(!ask||!id||!tasks)return;
  const reading=new AbortController();
  void tasks.read(id,reading.signal).then(({due,status,title,priority,revision,repeat})=>{if(!reading.signal.aborted)setAnswer({id,item:status!=='open'||due===null||indiaDateKey(Date.parse(due))>indiaDateKey(Date.now())?null:{id,kind:'task',title,due,priority,revision,...(repeat?{repeat}:{})}});}).catch(()=>{/* the list stands without it */if(!reading.signal.aborted)setAnswer(kept=>kept?.id===id?kept:{id,item:null});});
  return()=>reading.abort();
 },[id,tasks,data,ask]);
 if(!id)return null;
 if(known!==undefined)return {id,item:known};
 return answer?.id===id?answer:{id,item:null};
}
function DayCounts({totals:{carried,open,done,cleared}}:{totals:DayTotals}){
 return <p className="home-priority-counts">{carried>0&&<span className="home-carried"><strong>{carried}</strong> carried over</span>}{cleared?<span className="home-all-done"><HomeIcon name="sun"/><strong>All done</strong></span>:done>0?<span><strong>{done} of {done+open}</strong> done</span>:<span><strong>{open-carried}</strong> due today</span>}</p>;
}
const Tick=()=><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>;
// The day goes without saying in Today and Tomorrow, so only a time is given there.
const whenDue=(due:string,now:number,named:boolean)=>beforeToday(due,now)?'Carried over · '+formatPlannerDeadline(due):named?dueDay(due):isDateOnlyDeadline(due)?null:clockTime(due);
type ListProps=Readonly<{tasks:TaskActions|undefined;state:TaskActionState;now:number}>;
// An event has no tick: only its calendar can change it.
function EventItem({row:{event,date},named}:{row:EventRow;named:boolean}){
 const time=eventTime(event,date);
 return <li className="home-priority-row home-hit home-task"><span className="home-event-mark"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16v14H4zM4 10.5h16M8.5 3.5V8M15.5 3.5V8"/></svg></span>
  <span><strong><a className="home-stretch" href={workspaceHref('google-calendar')!}>{event.title}</a></strong><small>{['Calendar event',...(event.location?[event.location]:[])].join(' · ')}</small></span>
  <time dateTime={event.start}>{named?shortDay(date)+', '+time.replace(/^All/,'all'):time}</time></li>;
}
// `tasks` is absent when this page cannot tick: an older reply carries no revisions.
function PriorityList({rows,named,tasks,state,now}:ListProps&Readonly<{rows:DueGroup['rows'];named:boolean}>){
 const busy=!['idle','refused','changed'].includes(state.phase);
 return <ul>{rows.map(row=>{
  if(row.kind==='event')return <EventItem key={'event:'+row.id} row={row} named={named}/>;
  const {doneAt,next,first,step,later,extra:_,revision,...item}:DayRow=row;
  const done=doneAt!==null,name=plainTitle(item.title),task=item.kind==='task'&&revision!==undefined?{...item,revision}:null,offered=tasks!==undefined&&task!==null&&!later&&(done||canTick(item,now)),when=whenDue(item.due,now,named);
  const change=()=>{if(tasks&&task&&!busy)void (done?tasks.undo(task):tasks.tick(task));};
  const notes=[first?'First today, chosen last night':item.kind==='task'?'Task':'Goal',...(item.priority==='high'?['High priority']:[]),...(item.repeat?['Repeats']:[]),...(step?['Next: '+plainTitle(step.title)+' ('+step.remaining+' unfinished)']:[]),...(tasks&&task&&!offered&&!later?['Finish it in the planner']:[])];
  // The date is part of the key: a ticked repeat and its next date can be in one group.
  return <li key={item.kind+':'+item.id+':'+item.due} className={'home-priority-row home-hit'+(tasks?' home-task':'')} data-done={done}>
   {offered?<button type="button" role="checkbox" className="home-tick" data-priority={item.priority} aria-checked={done} aria-disabled={busy} aria-label={name} onClick={change}><Tick/></button>:<span className="home-priority-mark" data-priority={item.priority}/>}
   <span><strong><a className="home-stretch" href={workspaceHref('productivity',{view:item.kind,id:item.id})!}>{name}</a></strong><small>{notes.join(' · ')}</small></span>
   {done?<span className="home-task-done"><time dateTime={doneAt}>Done {clockTime(doneAt)}{next&&', next '+formatPlannerDeadline(next).replace(/ IST$/,'')}</time><button type="button" className="home-undo" aria-disabled={busy} aria-label={'Undo: '+name} onClick={event=>{event.currentTarget.closest('li')?.querySelector<HTMLElement>('.home-tick')?.focus();change();}}>Undo</button></span>
   :when&&<time dateTime={item.due}>{when}</time>}
  </li>;})}</ul>;
}
// A repeating task's next date, in one short line without a tick, because it is not open yet.
function Repeats({rows,named}:{rows:readonly RepeatRow[];named:boolean}){
 return <ul className="home-due-repeats" aria-label="Coming up again">{rows.map(({id,title,due,repeat})=><li key={id}><a href={workspaceHref('productivity',{view:'task',id})!}><span aria-hidden="true">↻</span> <strong>{plainTitle(title)}</strong> <small>{[...(named?[shortDay(indiaDateKey(Date.parse(due)))]:[]),...(isDateOnlyDeadline(due)?[]:[clockTime(due)]),describeSeries(repeat).replace(/^R/,'r')].join(', ')}</small></a></li>)}</ul>;
}
const REPEATS=6;
type DueListProps=ListProps&Readonly<{href:string|undefined;reading:boolean;group:DueGroup;empty:string;children?:ReactNode}>;
function DueList({href,reading,group:{from,to,rows,unlisted,repeats,festivals,again},empty,children,...list}:DueListProps){
 const [all,setAll]=useState(false),held=rows.filter(row=>row.extra),events=held.filter(row=>row.kind==='event').length,shown=all?rows:rows.filter(row=>!row.extra);
 const few=repeats.length<=REPEATS+1?repeats:repeats.slice(0,REPEATS),extra=held.length+repeats.length-few.length;
 return <><div className="home-due-day">{href?<a className="home-due-date" href={href}>{shortDay(from)}<span className="home-hidden"> in your planner</span></a>:<span className="home-due-date">{from===to?shortDay(from):shortDay(from)+' to '+shortDay(to)}</span>}{festivals.map(({id,title,date})=><a key={id} className="home-due-festival" href={workspaceHref('calendar',{view:'day',date})!}>{from!==to&&shortDay(date)+': '}<FestivalNames names={[title]}/></a>)}{children}</div>
  {shown.length>0?<PriorityList rows={shown} named={from!==to} {...list}/>:unlisted===0&&repeats.length===0&&<p>{again&&!reading?'Nothing more here, apart from tasks that repeat.':empty}</p>}
  {repeats.length>0&&<Repeats rows={all?repeats:few} named={from!==to}/>}
  {extra>0&&<button type="button" className="home-due-more" aria-expanded={all} onClick={()=>setAll(!all)}>{all?'Show fewer':'Show '+extra+' more'+(events===0?'':events===extra?(events===1?' event':' events'):', '+events+' of them '+(events===1?'an event':'events'))}</button>}
  {unlisted>0&&<p><a href={workspaceHref('productivity')!}>{unlisted} more in your planner</a></p>}</>;
}
const DuePanel=({id,hidden,...list}:DueListProps&Readonly<{id:string;hidden:boolean}>)=><div className="home-due" role="tabpanel" id={id+'-panel'} aria-labelledby={id} tabIndex={0} hidden={hidden}><DueList {...list}/></div>;
export type DueDay=keyof DueGroups;
const TABS:readonly (readonly [DueDay,string,string])[]=[['today','Today','Nothing due today, and nothing carried over.'],['tomorrow','Tomorrow','Nothing due tomorrow.'],['week','Next 7 days','Nothing more due in the next 7 days.']];
// Open tasks and goals, like the other counts on this page. Events are counted only where nothing
// else is open, so that such a day does not look free. For the same reason "0 open" waits for a
// calendar that is still being read.
function tabCount({rows,unlisted,cut}:DueGroup,answered:boolean,reading:boolean,now:number):string|null{
 const listed=rows.filter(row=>row.kind!=='event'&&row.doneAt===null).length,open=listed+unlisted,events=rows.filter(row=>row.kind==='event'&&(row.event.allDay||Date.parse(row.event.end)>now)).length;
 if(events>0&&open===0)return events+(events===1?' event':' events');
 if(!answered||reading&&open===0||cut&&listed===0)return null;
 return cut?listed+'+ open':open+' open';
}
const dayLinks=(planner:boolean,groups:DueGroups):Partial<Record<DueDay,string>>=>planner?{today:workspaceHref('productivity',{view:'today'})!,tomorrow:workspaceHref('productivity',{view:'day',date:groups.tomorrow.from})!}:{};
const emptyText=(empty:string,totals:DayTotals|null,reading:boolean)=>!totals?'No calendar events here.':reading?'No open tasks or goals here.':empty;
type DueProps=ListProps&Readonly<{groups:DueGroups;totals:DayTotals|null;planner:boolean;reading:boolean}>;
// While the day is closed: tomorrow and the days after it, side by side. What today still holds is one quiet line.
export function DueTiles({groups,totals,planner,reading,...list}:DueProps){
 const base=useId(),{left,...ahead}=closedGroups(groups),links=dayLinks(planner,groups);
 return <><div className="home-due-tiles">{TABS.flatMap(([key,title,empty])=>{if(key==='today')return [];const count=tabCount(ahead[key],totals!==null,reading,list.now);
   return [<section key={key} className="home-due home-due-tile" aria-labelledby={base+key}><h4 id={base+key}>{title}{count&&<> <small>{count}</small></>}</h4>
    <DueList {...list} href={links[key]} reading={reading} group={ahead[key]} empty={emptyText(empty,totals,reading)}>{key==='week'&&<span className="home-due-after">After tomorrow</span>}</DueList></section>];})}</div>
  {totals&&left>0&&<p className="home-due-left"><a href={links.today}>{left} still open</a> from today{totals.carried>0?' or earlier':''}.</p>}</>;
}
// Without `totals` the planner has not answered. Its tasks are then neither counted nor said to be done.
// `reading`: the calendar has not answered yet, so no day is called free.
export function DueTabs({groups,totals,planner,reading,day,onDay,...list}:DueProps&Readonly<{day:DueDay;onDay:(day:DueDay)=>void}>){
 const base=useId(),links=dayLinks(planner,groups);
 const move=(event:KeyboardEvent<HTMLElement>,index:number)=>{
  const last=TABS.length-1,to=event.altKey||event.ctrlKey||event.metaKey?undefined:({ArrowRight:index===last?0:index+1,ArrowLeft:index===0?last:index-1,Home:0,End:last} as Partial<Record<string,number>>)[event.key];
  if(to===undefined)return;
  event.preventDefault();onDay(TABS[to]![0]);event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role=tab]')[to]?.focus();
 };
 return <><div className="home-due-tabs" role="tablist" aria-label="Days">{TABS.map(([key,title],index)=>{const count=tabCount(groups[key],totals!==null,reading,list.now);
   return <button key={key} type="button" role="tab" id={base+key} aria-selected={day===key} aria-controls={base+key+'-panel'} tabIndex={day===key?0:-1} onClick={()=>onDay(key)} onKeyDown={event=>move(event,index)}>{title}{count&&<> <small>{count}{key==='today'&&totals!==null&&totals.carried>0&&<> <span className="home-carried"><b>{totals.carried}</b><span> carried over</span></span></>}</small></>}</button>;})}</div>
  {TABS.map(([key,,empty])=><DuePanel key={key} {...list} id={base+key} hidden={day!==key} href={links[key]} reading={reading} group={groups[key]} empty={emptyText(empty,totals,reading)}>{key==='today'&&totals&&<DayCounts totals={totals}/>}</DuePanel>)}</>;
}
// Confirmed changes are only spoken, because the row already shows them. Anything else is said in words and stays.
export function TaskNotice({tasks,state:{phase,title:stored,last,unknown,unreached},cleared}:{tasks:TaskActions;state:TaskActionState;cleared:boolean}){
 const title=plainTitle(stored),unsure=phase==='unconfirmed'||phase==='checking';
 const spoken=phase!=='idle'||!last||last.state==='gone'?'':last.state==='open'?'Back on the list: '+plainTitle(last.task.title)+'.':'Done: '+plainTitle(last.task.title)+'.'+(cleared?' Everything on today’s list is done.':'');
 return <><p className="home-hidden" role="status">{spoken}</p>
  {unsure?<div className="home-task-notice" role="alert"><p>“{title}” was sent, but the planner hasn’t confirmed it. It won’t be sent twice.</p><button type="button" disabled={phase==='checking'} onClick={()=>void tasks.check()}>{phase==='checking'?'Checking…':'Check if it was saved'}</button></div>
  :phase==='refused'||phase==='changed'||unknown?<div className="home-task-notice" role="alert"><p>{phase==='changed'?'“'+title+'” was changed or deleted in another tab or device, so nothing was overwritten. Your list now shows what the planner has.':unknown&&phase==='refused'?'“'+title+'” may already be changed: an earlier try was never confirmed, and this one didn’t go through. Try again, or open it in your planner.':unknown?'“'+title+'” couldn’t be confirmed. Your list now shows what the planner has.':unreached?'The server could not be reached, so “'+title+'” wasn’t changed. Try again.':'“'+title+'” wasn’t changed, and nothing was saved. Try again, or open it in your planner.'}</p><button type="button" onClick={tasks.dismiss}>Dismiss</button></div>:null}</>;
}
