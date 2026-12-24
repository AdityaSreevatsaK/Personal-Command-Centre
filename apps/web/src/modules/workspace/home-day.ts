import {comparePriorities,indiaDateKey,type DailyPriorities,type DeadlinePriority,type DoneTask} from '../../../../../packages/shared-core/daily-overview';
import type {TaskResult} from '../productivity/task-actions';
import {todayPrioritySummary} from './home-priorities';
// Today's list: what is open, and what was finished today, each in its own place.
// `next` is the date a ticked repeating task has already moved to.
export type DayRow=DeadlinePriority&Readonly<{doneAt:string|null;next:string|null;first?:true}>;
// The task chosen last night to lead today. `item` is it, when the list would leave it out.
// `asking` is set until the planner has said whether it is still due.
export type FirstTask=Readonly<{id:string;item:DeadlinePriority|null;asking?:true}>;
export type DayTotals=Readonly<{carried:number;open:number;done:number;cleared:boolean}>;
type Summary=Pick<DailyPriorities,'overdue'|'today'|'done'|'carried'>;
const dayOf=(due:string)=>indiaDateKey(Date.parse(due)),keyOf=(item:Readonly<{kind:string;id:string}>)=>item.kind+':'+item.id;
// A ticked repeating task is open again on its next date, so the reply never lists it as
// finished. This page knows of it until it is reloaded.
export function finishedToday(data:Pick<DailyPriorities,'done'>,results:readonly TaskResult[],now:number):readonly DoneTask[]{
 const repeats=results.filter(x=>x.settled&&indiaDateKey(x.at)===indiaDateKey(now)).map(({task:{id,title,due,priority,revision},at}):DoneTask=>({id,kind:'task',title,due,priority,revision,doneAt:new Date(at).toISOString()}));
 return [...(data.done?.items??[]),...repeats];
}
// The first task when the list would leave it out, null when there is nothing to add, and
// undefined when the reply, which holds a few of each group, cannot tell.
export function firstInReply(data:DailyPriorities,id:string):DeadlinePriority|null|undefined{
 const its=(item:Readonly<{kind:string;id:string}>)=>item.kind==='task'&&item.id===id,held=[...data.overdue.items,...data.today.items];
 if([...(todayPrioritySummary(data)?.items??[]),...data.upcoming.items,...(data.done?.items??[])].some(its))return null;
 return held.find(its)??(data.overdue.total+data.today.total===held.length?null:undefined);
}
export function dayRows(data:Summary,results:readonly TaskResult[],now:number,first:FirstTask|null=null):readonly DayRow[]{
 const today=indiaDateKey(now),rows=new Map<string,DayRow>();
 const put=(item:DeadlinePriority,doneAt:string|null=null,next:string|null=null)=>{if(dayOf(item.due)<=today)rows.set(keyOf(item),{...item,doneAt,next});};
 for(const item of [...(first?.item?[first.item]:[]),...(todayPrioritySummary(data)?.items??[])])put(item);
 for(const {doneAt,due,...item} of data.done?.items??[])if(due!==null)put({...item,due},doneAt);
 // A confirmed change shows at once, before the summary that includes it has been read.
 for(const {task:{due,...task},state,at,next} of results){
  if(state==='gone')rows.delete('task:'+task.id);
  else if(due!==null&&indiaDateKey(at)===today)put({...task,kind:'task',due},state==='done'?new Date(at).toISOString():null,next);
 }
 const leads=(row:DayRow)=>row.kind==='task'&&row.id===first?.id;
 return [...rows.values()].sort((a,b)=>Number(leads(b))-Number(leads(a))||comparePriorities(a,b)).map(row=>leads(row)?{...row,first:true}:row);
}
// Totals cover the items the reply leaves out, goals included, so nothing hidden is ever
// "All done". Only a reply that lists finished tasks can say so.
export function dayTotals(data:Summary,results:readonly TaskResult[],now:number):DayTotals{
 const today=indiaDateKey(now),open=data.overdue.total+data.today.total;
 const done=finishedToday(data,results,now).filter(x=>x.due!==null&&dayOf(x.due)<=today).length;
 return {carried:data.carried??data.overdue.total,open,done,cleared:data.done!==undefined&&open===0&&done>0};
}
