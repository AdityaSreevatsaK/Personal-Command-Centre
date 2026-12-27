import {eventCoversDay,type CalendarEvent} from '../../../../../packages/shared-core/calendar';
import {comparePriorities,indiaDateKey,type DailyPriorities,type DeadlinePriority,type DoneTask} from '../../../../../packages/shared-core/daily-overview';
import {occurrenceOn} from '../../../../../packages/shared-core/recurrence';
import {repeatsOn} from '../productivity/planner-focus';
import {festivalTitle} from '../intelligence/festival-year-model';
// Seven IST days from today, built from the summary and calendars already on the page.
// Every reviewed calendar date in those days is listed, not only major festivals.
const DAY=86400000,SHOWN=8;
export type WeekFestival=Readonly<{id:string;title:string;date:string}>;
// `upcoming` marks a later repeat of a listed task, not yet its current one. `done` marks a
// task finished today, which keeps its place for the rest of the day.
export type WeekItem=DeadlinePriority&Readonly<{upcoming?:true;done?:true}>;
export type WeekDay=Readonly<{date:string;items:readonly WeekItem[];festivals:readonly WeekFestival[];events:readonly CalendarEvent[]}>;
// A day lists the first few, so whatever the strip does not place on one, or an older
// server left out, is counted as beyond, never silently dropped.
export type Week=Readonly<{days:readonly WeekDay[];beyond:number;empty:boolean}>;
// The strip's one line. Empty while waiting, and "nothing is due" only once every source has answered.
export function weekLine({beyond,empty}:Pick<Week,'beyond'|'empty'>,{waiting,known,pending,complete}:Readonly<{waiting:boolean;known:boolean;pending:boolean;complete:boolean}>):string{
 if(waiting)return '';
 if(!known)return pending?'Still trying to check deadlines…':'Deadlines can’t be checked right now';
 if(beyond>0)return beyond+' more in your planner';
 return empty&&complete?'Nothing is due in the next seven days':'Times in IST';
}
// What the open day says when it shows nothing. "Nothing planned" needs every source, and an older
// server lists only the first few deadlines in date order, so a day after the last one may hold more.
export function emptyDayLine(data:Pick<DailyPriorities,'overdue'|'upcoming'|'carried'>|null,date:string,now:number,complete:boolean):string{
 if(!data||!complete)return 'Nothing listed here';
 // One due earlier today is counted as overdue and has left the strip, though the day did hold it.
 if(date===indiaDateKey(now))return data.overdue.total>(data.carried??0)?'Nothing more today':'Nothing planned';
 const {total,items}=data.upcoming,last=items.at(-1);
 return total>items.length&&last&&date>indiaDateKey(Date.parse(last.due))?'Nothing listed here':'Nothing planned';
}
export function weekAhead(data:Pick<DailyPriorities,'today'|'upcoming'>|null,festivals:readonly WeekFestival[],now:number,events:readonly CalendarEvent[]=[],finished:readonly DoneTask[]=[]):Week{
 const known=data?[...data.today.items,...data.upcoming.items]:[],total=data?data.today.total+data.upcoming.total:0;
 // One already overdue when it was finished had left the strip by then.
 const done=finished.flatMap(({doneAt,due,...item}):WeekItem[]=>due!==null&&due>=doneAt?[{...item,due,done:true}]:[]);
 let beyond=total;
 const days=Array.from({length:7},(_,offset):WeekDay=>{const date=indiaDateKey(now+offset*DAY),all:readonly WeekItem[]=[...[...known,...done].filter(item=>indiaDateKey(Date.parse(item.due))===date).sort(comparePriorities),...known.filter(item=>repeatsOn(item,date,now)).map(item=>({...item,due:occurrenceOn(item.due,date),upcoming:true as const}))],items=all.slice(0,SHOWN);
  beyond+=all.slice(SHOWN).filter(item=>item.upcoming).length-items.filter(item=>!item.upcoming&&!item.done).length;
  return {date,items,festivals:festivals.filter(festival=>festival.date===date).map(({id,title,date})=>({id,title:festivalTitle({id,title}),date})),events:events.filter(event=>eventCoversDay(event,date))};});
 return {days,beyond,empty:total===0&&days.every(day=>day.festivals.length+day.events.length===0)};
}
