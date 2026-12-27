import {DAILY_PRIORITIES_HORIZON,comparePriorities,indiaDateKey,type DailyPriorities,type DeadlinePriority,type DoneTask} from '../../../../../packages/shared-core/daily-overview';
import {repeatsOn} from '../productivity/planner-focus';
import type {TaskResult} from '../productivity/task-actions';
// What is open, and what was finished today, each in its own place. `next` is the date a ticked
// repeating task has already moved to, `step` a goal's first unfinished milestone, and `extra`
// marks a row that a long group holds back until it is asked for.
export type DayRow=DeadlinePriority&Readonly<{doneAt:string|null;next:string|null;first?:true;extra?:true;step?:Readonly<{title:string;remaining:number}>}>;
// The task chosen last night to lead today. `item` is it, when a reply that is cut short may leave it out.
export type FirstTask=Readonly<{id:string;item:DeadlinePriority|null}>;
export type DayTotals=Readonly<{carried:number;open:number;done:number;cleared:boolean}>;
type Summary=Pick<DailyPriorities,'overdue'|'today'|'done'|'carried'>;
const DAY=86400000,SHOWN=5;
const dayOf=(due:string)=>indiaDateKey(Date.parse(due)),keyOf=(item:Readonly<{kind:string;id:string}>)=>item.kind+':'+item.id;
// A ticked repeating task is open again on its next date, so the reply never lists it as
// finished. This page knows of it until it is reloaded.
export function finishedToday(data:Pick<DailyPriorities,'done'>,results:readonly TaskResult[],now:number):readonly DoneTask[]{
 const repeats=results.filter(x=>x.settled&&indiaDateKey(x.at)===indiaDateKey(now)).map(({task:{id,title,due,priority,revision},at}):DoneTask=>({id,kind:'task',title,due,priority,revision,doneAt:new Date(at).toISOString()}));
 return [...(data.done?.items??[]),...repeats];
}
// The first task while it is still due today, null when it is not, and undefined when the
// reply, which an older server cuts to a few of each group, cannot tell.
export function firstInReply(data:DailyPriorities,id:string):DeadlinePriority|null|undefined{
 const its=(item:Readonly<{kind:string;id:string}>)=>item.kind==='task'&&item.id===id,held=[...data.overdue.items,...data.today.items];
 if([...data.upcoming.items,...(data.done?.items??[])].some(its))return null;
 return held.find(its)??(data.overdue.total+data.today.total===held.length?null:undefined);
}
// `rows` holds every row. `unlisted` counts what the reply left out, and `repeats` says that an
// empty group still has later repeats of listed tasks, which only Week ahead shows.
export type DueGroup=Readonly<{from:string;to:string;rows:readonly DayRow[];unlisted:number;repeats:boolean}>;
// Keeps the earliest rows of a long group. Carried-over work never takes every place from what is due today.
function shownRows(open:readonly DayRow[],today:string):ReadonlySet<DayRow>{
 // One more is no longer than the button that would offer it.
 if(open.length<=SHOWN+1)return new Set(open);
 const late=open.filter(row=>dayOf(row.due)<today),own=open.filter(row=>dayOf(row.due)>=today),carried=late.slice(0,Math.max(SHOWN-own.length,Math.floor(SHOWN/2)));
 return new Set([...open.filter(row=>row.first),...carried,...own.slice(0,SHOWN-carried.length)]);
}
// Three groups by the day in India: today with whatever is carried over, tomorrow, and the days
// after it up to seven days from today. An open item has one date, so it is in one group only. A
// repeating task ticked today is there twice, as finished and as open on its next date.
export function dueGroups(data:Summary&Pick<DailyPriorities,'upcoming'|'milestones'>,results:readonly TaskResult[],now:number,first:FirstTask|null=null):Readonly<{today:DueGroup;tomorrow:DueGroup;week:DueGroup}>{
 const day=(offset:number)=>indiaDateKey(now+offset*DAY),today=day(0),held=[...data.overdue.items,...data.today.items];
 const steps=new Map(data.milestones.items.map(({goalId,title,remaining})=>[goalId,{title,remaining}])),open=new Map<string,DayRow>(),done=new Map<string,DayRow>();
 for(const item of [...(first?.item?[first.item]:[]),...held,...data.upcoming.items]){
  const step=item.kind==='goal'?steps.get(item.id):undefined;
  open.set(keyOf(item),{...item,doneAt:null,next:null,...(step?{step}:{})});
 }
 for(const {doneAt,due,...item} of data.done?.items??[])if(due!==null)done.set(keyOf(item),{...item,due,doneAt,next:null});
 // A confirmed change shows at once, before the summary that includes it has been read.
 for(const {task:{due,...task},state,at,next,settled} of results){
  const key='task:'+task.id;
  if(state==='gone'){open.delete(key);done.delete(key);}
  else if(due!==null&&indiaDateKey(at)===today){
   const row={...task,kind:'task' as const,due,next};
   if(state==='open'){done.delete(key);open.set(key,{...row,doneAt:null});}
   // Once read again, the open item is the next one of the repeat.
   else{if(!settled)open.delete(key);done.set(key,{...row,doneAt:new Date(at).toISOString()});}
  }
 }
 // It leads only while it is still on today's list, ticked or not.
 const leads=(row:DayRow)=>row.kind==='task'&&row.id===first?.id&&dayOf(row.due)<=today;
 const all=[...open.values(),...done.values()].map((row):DayRow=>leads(row)?{...row,first:true}:row).sort((a,b)=>Number(b.first??false)-Number(a.first??false)||comparePriorities(a,b));
 const group=(start:number,end:number,unlisted:number):DueGroup=>{
  const from=day(start),to=day(end),rows=all.filter(row=>dayOf(row.due)<=to&&(start===0||dayOf(row.due)>=from)),shown=shownRows(rows.filter(row=>row.doneAt===null),today);
  const dates=Array.from({length:end-start+1},(_,i)=>day(start+i));
  return {from,to,unlisted,rows:rows.map(row=>row.doneAt!==null||shown.has(row)?row:{...row,extra:true}),repeats:rows.length===0&&[...open.values()].some(row=>dates.some(date=>repeatsOn(row,date,now)))};
 };
 const added=first?.item&&!held.some(item=>keyOf(item)===keyOf(first.item!))?1:0;
 return {today:group(0,0,data.overdue.total+data.today.total-held.length-added),tomorrow:group(1,1,0),week:group(2,DAILY_PRIORITIES_HORIZON,data.upcoming.total-data.upcoming.items.length)};
}
// Totals cover the items the reply leaves out, goals included, so nothing hidden is ever
// "All done". Only a reply that lists finished tasks can say so.
export function dayTotals(data:Summary,results:readonly TaskResult[],now:number):DayTotals{
 const today=indiaDateKey(now),open=data.overdue.total+data.today.total;
 const done=finishedToday(data,results,now).filter(x=>x.due!==null&&dayOf(x.due)<=today).length;
 return {carried:data.carried??data.overdue.total,open,done,cleared:data.done!==undefined&&open===0&&done>0};
}
