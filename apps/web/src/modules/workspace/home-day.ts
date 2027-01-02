import {calendarDates,eventCoversDay,type CalendarEvent} from '../../../../../packages/shared-core/calendar';
import {DAILY_PRIORITIES_HORIZON,comparePriorities,indiaDateKey,type DailyPriorities,type DeadlinePriority,type DoneTask} from '../../../../../packages/shared-core/daily-overview';
import {occurrenceOn} from '../../../../../packages/shared-core/recurrence';
import {festivalTitle} from '../intelligence/festival-year-model';
import {repeatsOn} from '../productivity/planner-focus';
import type {TaskResult} from '../productivity/task-actions';
// What is open, and what was finished today, each in its own place. `next` is the date a ticked
// repeating task has already moved to, `step` the first unfinished step of its checklist, and `extra`
// marks a row that a long group holds back until it is asked for. `later` marks the next date of a
// repeat ticked here today: a second tick would take the finished row, its Undo and its count away.
export type DayRow=DeadlinePriority&Readonly<{doneAt:string|null;next:string|null;first?:true;extra?:true;later?:true;step?:Readonly<{title:string;remaining:number}>}>;
// The task chosen last night to lead today. `item` is it, when a reply that is cut short may leave it out.
export type FirstTask=Readonly<{id:string;item:DeadlinePriority|null}>;
export type DayTotals=Readonly<{carried:number;open:number;done:number;cleared:boolean}>;
type Summary=Pick<DailyPriorities,'overdue'|'today'|'done'|'carried'>;
const SHOWN=5,EVENTS=4;
const dayOf=(due:string)=>indiaDateKey(Date.parse(due)),keyOf=(item:Readonly<{kind:string;id:string}>)=>item.kind+':'+item.id;
// A ticked repeating task is open again on its next date, so the reply never lists it as
// finished. The same goes for one that is stored as a goal. This page knows of both until it is reloaded.
type Lists=Partial<Pick<DailyPriorities,'overdue'|'today'|'upcoming'>>;
// Once the reply lists a finished goal as open, it was reopened in the planner.
const reopened=({task}:TaskResult,{overdue,today,upcoming}:Lists)=>task.kind==='goal'&&[overdue,today,upcoming].some(group=>group?.items.some(item=>keyOf(item)==='goal:'+task.id));
export function finishedToday(data:Pick<DailyPriorities,'done'>&Lists,results:readonly TaskResult[],now:number):readonly DoneTask[]{
 const known=results.filter(x=>x.settled&&indiaDateKey(x.at)===indiaDateKey(now)&&!reopened(x,data)).map(({task:{id,title,due,priority,revision},at}):DoneTask=>({id,kind:'task',title,due,priority,revision,doneAt:new Date(at).toISOString()}));
 return [...(data.done?.items??[]),...known];
}
// The first task while it is still due today, null when it is not, and undefined when the
// reply, which an older server cuts to a few of each group, cannot tell.
export function firstInReply(data:DailyPriorities,id:string):DeadlinePriority|null|undefined{
 const its=(item:Readonly<{id:string}>)=>item.id===id,held=[...data.overdue.items,...data.today.items];
 if([...data.upcoming.items,...(data.done?.items??[])].some(its))return null;
 return held.find(its)??(data.overdue.total+data.today.total===held.length?null:undefined);
}
// A calendar event stands once, on its first day still ahead (`date`). `at` places it among the
// tasks: its start, or the beginning of that day when it lasts all day or began earlier.
export type EventRow=Readonly<{kind:'event';id:string;date:string;at:string;event:CalendarEvent;extra?:true}>;
// The next later date of a listed repeating task. It is not open yet, so it cannot be ticked.
export type RepeatRow=Readonly<{id:string;title:string;due:string;repeat:string}>;
export type DueFestival=Readonly<{id:string;title:string;date:string}>;
// `rows` holds every row, and `unlisted` counts what the planner's reply left out. `again` says that
// a repeat named in an earlier group comes round here too. `cut` says that the reply ended inside
// Tomorrow, so what it left out may be due then or later, and neither group can be counted.
export type DueGroup=Readonly<{from:string;to:string;rows:readonly (DayRow|EventRow)[];repeats:readonly RepeatRow[];festivals:readonly DueFestival[];again:boolean;unlisted:number;cut:boolean}>;
export type DueGroups=Readonly<{today:DueGroup;tomorrow:DueGroup;week:DueGroup}>;
const startOf=(date:string)=>new Date(date+'T00:00:00+05:30').toISOString();
function eventRows(events:readonly CalendarEvent[],dates:readonly string[]):readonly EventRow[]{
 return events.flatMap((event,index):EventRow[]=>{
  const date=dates.find(day=>eventCoversDay(event,day));if(date===undefined)return [];
  const start=startOf(date);
  return [{kind:'event',id:String(index),date,at:event.allDay||event.start<start?start:event.start,event}];
 });
}
// Events have places of their own, so a busy calendar never hides a task. The first to have ended give way first.
function shownEvents(events:readonly EventRow[],now:number):ReadonlySet<EventRow>{
 if(events.length<=EVENTS+1)return new Set(events);
 const over=events.filter(({event})=>!event.allDay&&Date.parse(event.end)<=now);
 return new Set([...events.filter(row=>!over.includes(row)),...over.reverse()].slice(0,EVENTS));
}
const placeOf=(row:DayRow|EventRow)=>row.kind==='event'?row.at:row.due;
// In order of time, with last night's first task leading. A task without a time is due at the
// end of its day, so it follows that day's events.
function inOrder(a:DayRow|EventRow,b:DayRow|EventRow):number{
 const leads=(row:DayRow|EventRow)=>Number(row.kind!=='event'&&row.first===true),x=placeOf(a),y=placeOf(b);
 return leads(b)-leads(a)||(x<y?-1:x>y?1:a.kind==='event'?(b.kind==='event'?0:-1):b.kind==='event'?1:comparePriorities(a,b));
}
// Keeps the earliest rows of a long group. Carried-over work never takes every place from what is due today.
function shownRows(open:readonly DayRow[],today:string):ReadonlySet<DayRow>{
 // One more is no longer than the button that would offer it.
 if(open.length<=SHOWN+1)return new Set(open);
 const late=open.filter(row=>dayOf(row.due)<today),own=open.filter(row=>dayOf(row.due)>=today),carried=late.slice(0,Math.max(SHOWN-own.length,Math.floor(SHOWN/2)));
 return new Set([...open.filter(row=>row.first),...carried,...own.slice(0,SHOWN-carried.length)]);
}
// Three groups by the day in India: today with whatever is carried over, tomorrow, and the days
// after it up to seven days from today. An open item has one date, so it is in one group only. A
// repeating task ticked today is there twice, as finished and as open on its next date. Without
// a planner reply only the events and festivals are placed.
const noReply:Summary&Pick<DailyPriorities,'upcoming'|'milestones'>={overdue:{total:0,items:[]},today:{total:0,items:[]},upcoming:{total:0,items:[]},milestones:{total:0,items:[]}};
export function dueGroups(reply:typeof noReply|null,results:readonly TaskResult[],now:number,first:FirstTask|null=null,{events=[],festivals=[]}:Readonly<{events?:readonly CalendarEvent[]|undefined;festivals?:readonly DueFestival[]|undefined}>={}):DueGroups{
 const data=reply??noReply,dates=calendarDates(now,DAILY_PRIORITIES_HORIZON+1),today=dates[0]!,held=[...data.overdue.items,...data.today.items];
 const steps=new Map(data.milestones.items.map(({goalId,title,remaining})=>[goalId,{title,remaining}])),open=new Map<string,DayRow>(),done=new Map<string,DayRow>();
 for(const item of [...(first?.item?[first.item]:[]),...held,...data.upcoming.items]){
  const step=steps.get(item.id);
  open.set(keyOf(item),{...item,doneAt:null,next:null,...(step?{step}:{})});
 }
 for(const {doneAt,due,...item} of data.done?.items??[])if(due!==null)done.set(keyOf(item),{...item,due,doneAt,next:null});
 // A confirmed change shows at once, before the summary that includes it has been read.
 for(const result of results){
  const {task:{due,kind='task',...task},state,at,next,settled}=result,key=keyOf({kind,id:task.id});
  if(settled&&reopened(result,data))continue;
  if(state==='gone'){open.delete(key);done.delete(key);}
  else if(due!==null&&indiaDateKey(at)===today){
   const row={...task,kind,due,next};
   if(state==='open'){done.delete(key);open.set(key,{...row,doneAt:null});}
   // Once read again, the open item is the next one of the repeat.
   else{if(!settled)open.delete(key);done.set(key,{...row,doneAt:new Date(at).toISOString()});}
  }
 }
 // It leads only while it is still on today's list, ticked or not.
 const leads=(row:DayRow)=>row.id===first?.id&&dayOf(row.due)<=today;
 for(const [key,row] of open)if(done.has(key))open.set(key,{...row,later:true});
 const all=[...eventRows(events,dates),...[...open.values(),...done.values()].map((row):DayRow=>leads(row)?{...row,first:true}:row)].sort(inOrder);
 // Once each, however often the task comes round in these days; the row says how often that is.
 const repeats=[...open.values()].flatMap((row):RepeatRow[]=>{const date=dates.find(day=>repeatsOn(row,day,now));return date&&row.repeat?[{id:row.id,title:row.title,due:occurrenceOn(row.due,date),repeat:row.repeat}]:[];}).sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:0);
 const named=festivals.map(({id,title,date})=>({id,title:festivalTitle({id,title}),date})).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
 const group=(start:number,end:number,unlisted:number,cut=false):DueGroup=>{
  const from=dates[start]!,to=dates[end]!,within=(date:string)=>date<=to&&(start===0||date>=from),rows=all.filter(row=>within(dayOf(placeOf(row))));
  const shown=shownRows(rows.filter(row=>row.kind!=='event').filter(row=>row.doneAt===null),today),listed=shownEvents(rows.filter(row=>row.kind==='event'),now);
  return {from,to,unlisted,cut,rows:rows.map(row=>(row.kind==='event'?listed.has(row):row.doneAt!==null||shown.has(row))?row:{...row,extra:true}),
   repeats:repeats.filter(row=>within(dayOf(row.due))),again:repeats.some(row=>dayOf(row.due)<from&&dates.slice(start,end+1).some(date=>repeatsOn(row,date,now))),festivals:named.filter(({title,date},index)=>date>=from&&date<=to&&named.findIndex(x=>x.date===date&&x.title===title)===index)};
 };
 const added=first?.item&&!held.some(item=>keyOf(item)===keyOf(first.item!))?1:0;
 // Only an older server cuts the reply. Its items are in order, so Tomorrow is complete once a later one is listed.
 const left=data.upcoming.total-data.upcoming.items.length,last=data.upcoming.items.at(-1),cut=left>0&&last!==undefined&&dayOf(last.due)<=dates[1]!;
 return {today:group(0,0,data.overdue.total+data.today.total-held.length-added),tomorrow:group(1,1,cut?left:0,cut),week:group(2,DAILY_PRIORITIES_HORIZON,left,cut)};
}
// Once the day is closed only the days ahead are listed. A task of Tomorrow that repeats is not named a
// second time in the days after it. `left` counts what today still holds, so that it is not lost.
export function closedGroups({today,tomorrow,week}:DueGroups):Readonly<{tomorrow:DueGroup;week:DueGroup;left:number}>{
 const listed=new Set(tomorrow.rows.map(row=>row.id)),repeats=week.repeats.filter(({id})=>!listed.has(id));
 return {tomorrow,week:{...week,repeats,again:week.again||repeats.length<week.repeats.length},left:openItems(today)};
}
const openItems=({rows,unlisted}:DueGroup)=>rows.filter(row=>row.kind!=='event'&&row.doneAt===null).length+unlisted;
// Totals cover the items the reply leaves out, so nothing hidden is ever
// "All done". Only a reply that lists finished tasks can say so.
export function dayTotals(data:Summary,results:readonly TaskResult[],now:number):DayTotals{
 const today=indiaDateKey(now),open=data.overdue.total+data.today.total;
 const done=finishedToday(data,results,now).filter(x=>x.due!==null&&dayOf(x.due)<=today).length;
 return {carried:data.carried??data.overdue.total,open,done,cleared:data.done!==undefined&&open===0&&done>0};
}
