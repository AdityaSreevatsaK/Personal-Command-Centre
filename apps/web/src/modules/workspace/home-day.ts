import {comparePriorities,indiaDateKey,type DailyPriorities,type DeadlinePriority} from '../../../../../packages/shared-core/daily-overview';
import type {TaskResult} from '../productivity/task-actions';
import {todayPrioritySummary} from './home-priorities';
// Today's list: what is open, and what was finished today, each in its own place.
// `next` is the date a ticked repeating task has already moved to.
export type DayRow=DeadlinePriority&Readonly<{doneAt:string|null;next:string|null}>;
export type DayTotals=Readonly<{carried:number;open:number;done:number;cleared:boolean}>;
type Summary=Pick<DailyPriorities,'overdue'|'today'|'done'|'carried'>;
const dayOf=(due:string)=>indiaDateKey(Date.parse(due)),keyOf=(item:Readonly<{kind:string;id:string}>)=>item.kind+':'+item.id;
const repeated=(results:readonly TaskResult[],now:number)=>results.filter(x=>x.state==='done'&&x.task.repeat&&indiaDateKey(x.at)===indiaDateKey(now));
export function dayRows(data:Summary,results:readonly TaskResult[],now:number):readonly DayRow[]{
 const today=indiaDateKey(now),rows=new Map<string,DayRow>();
 const put=(item:DeadlinePriority,doneAt:string|null=null,next:string|null=null)=>{if(dayOf(item.due)<=today)rows.set(keyOf(item),{...item,doneAt,next});};
 for(const item of todayPrioritySummary(data)?.items??[])put(item);
 for(const {doneAt,due,...item} of data.done?.items??[])if(due!==null)put({...item,due},doneAt);
 // A confirmed change shows at once, before the summary that includes it has been read.
 for(const {task:{due,...task},state,at,next} of results){
  if(state==='gone')rows.delete('task:'+task.id);
  else if(due!==null&&indiaDateKey(at)===today)put({...task,kind:'task',due},state==='done'?new Date(at).toISOString():null,next);
 }
 return [...rows.values()].sort(comparePriorities);
}
// Totals cover the items the reply leaves out, goals included, so nothing hidden is ever
// "All done". Only a reply that lists finished tasks can say so.
export function dayTotals(data:Summary,results:readonly TaskResult[],now:number):DayTotals{
 const today=indiaDateKey(now),open=data.overdue.total+data.today.total;
 const done=(data.done?.items??[]).filter(x=>x.due!==null&&dayOf(x.due)<=today).length+repeated(results,now).filter(x=>x.settled).length;
 return {carried:data.carried??data.overdue.total,open,done,cleared:data.done!==undefined&&open===0&&done>0};
}
