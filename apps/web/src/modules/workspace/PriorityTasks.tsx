import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {beforeToday,indiaDateKey,type DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import {formatPlannerDeadline,formatPlannerTime} from '../productivity/planner-presentation';
import type {TaskActions,TaskActionState,TaskResult} from '../productivity/task-actions';
import {canTick} from '../productivity/task-moves';
import {firstInReply,type DayRow,type DayTotals,type FirstTask} from './home-day';
import {HomeIcon} from './HomeIcon';
import type {Reading} from './resilient-read';
import {workspaceHref} from './workspace-navigation';
import './home-tasks.css';
const idle=()=>()=>{},quiet:TaskActionState=Object.freeze({phase:'idle',changed:0,title:'',last:null,unknown:false,results:[]});
export const clockTime=(at:string)=>formatPlannerTime(at).replace(/ IST$/,'').replace(/^0/,'');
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
 return answer?.id===id?answer:tasks?{id,item:null,asking:true}:{id,item:null};
}
export function DayCounts({totals:{carried,open,done,cleared}}:{totals:DayTotals}){
 return <p className="home-priority-counts">{carried>0&&<span><strong>{carried}</strong> carried over</span>}{cleared?<span className="home-all-done"><HomeIcon name="sun"/><strong>All done</strong></span>:done>0?<span><strong>{done} of {done+open}</strong> done</span>:<span><strong>{open-carried}</strong> due today</span>}</p>;
}
const Tick=()=><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>;
// `tasks` is absent when this page cannot tick: an older reply carries no revisions.
export function PriorityList({rows,tasks,state,now}:{rows:readonly DayRow[];tasks:TaskActions|undefined;state:TaskActionState;now:number}){
 const busy=!['idle','refused','changed'].includes(state.phase);
 return <ul>{rows.map(({doneAt,next,first,revision,...item})=>{
  const done=doneAt!==null,name=plainTitle(item.title),task=item.kind==='task'&&revision!==undefined?{...item,revision}:null,offered=tasks!==undefined&&task!==null&&(done||canTick(item,now));
  const change=()=>{if(tasks&&task&&!busy)void (done?tasks.undo(task):tasks.tick(task));};
  const notes=[first?'First today, chosen last night':item.kind==='task'?'Task':'Goal',...(item.priority==='high'?['High priority']:[]),...(item.repeat?['Repeats']:[]),...(tasks&&task&&!offered?['Finish it in the planner']:[])];
  return <li key={item.kind+':'+item.id} className={'home-priority-row home-hit'+(tasks?' home-task':'')} data-done={done}>
   {offered?<button type="button" role="checkbox" className="home-tick" data-priority={item.priority} aria-checked={done} aria-disabled={busy} aria-label={name} onClick={change}><Tick/></button>:<span className="home-priority-mark" data-priority={item.priority}/>}
   <span><strong><a className="home-stretch" href={workspaceHref('productivity',{view:item.kind,id:item.id})!}>{name}</a></strong><small>{notes.join(' · ')}</small></span>
   {done?<span className="home-task-done"><time dateTime={doneAt}>Done {clockTime(doneAt)}{next&&', next '+formatPlannerDeadline(next).replace(/ IST$/,'')}</time><button type="button" className="home-undo" aria-disabled={busy} aria-label={'Undo: '+name} onClick={event=>{event.currentTarget.closest('li')?.querySelector<HTMLElement>('.home-tick')?.focus();change();}}>Undo</button></span>
   :<time dateTime={item.due}>{beforeToday(item.due,now)?'Carried over · ':''}{formatPlannerDeadline(item.due)}</time>}
  </li>;})}</ul>;
}
// Confirmed changes are only spoken, because the row already shows them. Anything else is said in words and stays.
export function TaskNotice({tasks,state:{phase,title:stored,last,unknown,unreached},cleared}:{tasks:TaskActions;state:TaskActionState;cleared:boolean}){
 const title=plainTitle(stored),unsure=phase==='unconfirmed'||phase==='checking';
 const spoken=phase!=='idle'||!last||last.state==='gone'?'':last.state==='open'?'Back on the list: '+plainTitle(last.task.title)+'.':'Done: '+plainTitle(last.task.title)+'.'+(cleared?' Everything on today’s list is done.':'');
 return <><p className="home-hidden" role="status">{spoken}</p>
  {unsure?<div className="home-task-notice" role="alert"><p>“{title}” was sent, but the planner hasn’t confirmed it. It won’t be sent twice.</p><button type="button" disabled={phase==='checking'} onClick={()=>void tasks.check()}>{phase==='checking'?'Checking…':'Check if it was saved'}</button></div>
  :phase==='refused'||phase==='changed'||unknown?<div className="home-task-notice" role="alert"><p>{phase==='changed'?'“'+title+'” was changed or deleted in another tab or device, so nothing was overwritten. Your list now shows what the planner has.':unknown?'“'+title+'” couldn’t be confirmed. Your list now shows what the planner has.':unreached?'The server could not be reached, so “'+title+'” wasn’t changed. Try again.':'“'+title+'” wasn’t changed, and nothing was saved. Try again, or open it in your planner.'}</p><button type="button" onClick={tasks.dismiss}>Dismiss</button></div>:null}</>;
}
