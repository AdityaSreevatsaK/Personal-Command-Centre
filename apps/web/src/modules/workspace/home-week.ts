import {eventCoversDay,type CalendarEvent} from '../../../../../packages/shared-core/calendar';
import {indiaDateKey,type DailyPriorities,type DeadlinePriority} from '../../../../../packages/shared-core/daily-overview';
import {istDate,nextDate,occurrenceOn,parseSeries} from '../../../../../packages/shared-core/recurrence';
import {festivalTitle} from '../intelligence/festival-year-model';
// Seven IST days from today, built from the summary and calendars already on the page.
// Every reviewed calendar date in those days is listed, not only major festivals.
const DAY=86400000;
export type WeekFestival=Readonly<{id:string;title:string;date:string}>;
// `upcoming` marks a later repeat of a listed task, not yet its current one.
export type WeekItem=DeadlinePriority&Readonly<{upcoming?:true}>;
export type WeekDay=Readonly<{date:string;items:readonly WeekItem[];festivals:readonly WeekFestival[];events:readonly CalendarEvent[]}>;
// The summary lists only the first few deadlines, so whatever the strip cannot
// place on a day is counted as beyond, never silently dropped.
export type Week=Readonly<{days:readonly WeekDay[];beyond:number;empty:boolean}>;
// Only dates after both today and the current occurrence, as completing it would.
function repeatsOn(item:DeadlinePriority,date:string,now:number):boolean{
 const series=parseSeries(item.repeat),current=istDate(Date.parse(item.due)),today=istDate(now);
 return !!series&&date>today&&date>current&&nextDate(series,istDate(Date.parse(date+'T00:00:00.000Z')-86400000))===date;
}
export function weekAhead(data:Pick<DailyPriorities,'today'|'upcoming'>|null,festivals:readonly WeekFestival[],now:number,events:readonly CalendarEvent[]=[]):Week{
 const known=data?[...data.today.items,...data.upcoming.items]:[],total=data?data.today.total+data.upcoming.total:0;
 const days=Array.from({length:7},(_,offset):WeekDay=>{const date=indiaDateKey(now+offset*DAY);return {date,items:[...known.filter(item=>indiaDateKey(Date.parse(item.due))===date),...known.filter(item=>repeatsOn(item,date,now)).map(item=>({...item,due:occurrenceOn(item.due,date),upcoming:true as const}))],festivals:festivals.filter(festival=>festival.date===date).map(({id,title,date})=>({id,title:festivalTitle({id,title}),date})),events:events.filter(event=>eventCoversDay(event,date))};});
 const placed=days.reduce((sum,day)=>sum+day.items.filter(item=>!item.upcoming).length,0);
 return {days,beyond:total-placed,empty:total===0&&days.every(day=>day.festivals.length+day.events.length===0)};
}
