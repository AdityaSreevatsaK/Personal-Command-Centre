import {indiaDateKey,type DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import type {LongWeekend} from '../../../../../packages/shared-core/long-weekends';
import {isDateOnlyDeadline} from '../productivity/planner-presentation';
// Calculations for the Today Board. Real records only: nothing is filled in.
const DAY=86400000,IST=330*60000;
export const TIMELINE_END=23*60;
export function istMinute(value:string|number):number{const at=new Date((typeof value==='string'?Date.parse(value):value)+IST);return at.getUTCHours()*60+at.getUTCMinutes();}
export function daysUntil(due:string,now:number):number{return Math.round((Date.parse(indiaDateKey(Date.parse(due)))-Date.parse(indiaDateKey(now)))/DAY);}
export type TimelineEntry=Readonly<{key:string;title:string;minute:number;done:boolean}>;
// Today's records that have a clock time, open and finished, in time order.
export function dayTimeline(data:Pick<DailyPriorities,'overdue'|'today'|'done'>,now:number):readonly TimelineEntry[]{
 const today=indiaDateKey(now);
 const timed=(items:readonly Readonly<{id:string;title:string;due:string|null}>[],done:boolean)=>items.flatMap(({id,title,due})=>due!==null&&!isDateOnlyDeadline(due)&&indiaDateKey(Date.parse(due))===today?[{key:id,title,minute:istMinute(due),done}]:[]);
 return [...timed(data.overdue.items,false),...timed(data.today.items,false),...timed(data.done.items,true)].sort((a,b)=>a.minute-b.minute||a.key.localeCompare(b.key));
}
// Position between sunrise and the end of the day, as a percentage.
export function timelinePlace(minute:number,sunrise:number):number{return Math.min(100,Math.max(0,Math.round((minute-sunrise)/(TIMELINE_END-sunrise)*1000)/10));}
export type WeekendDay=Readonly<{date:string;kind:'holiday'|'leave'|'off'}>;
export function weekendDays({start,days,leave,holidays}:LongWeekend):readonly WeekendDay[]{
 return Array.from({length:days},(_,i)=>{const date=new Date(Date.parse(start)+i*DAY).toISOString().slice(0,10);return {date,kind:date===leave?'leave' as const:holidays.some(h=>h.date===date)?'holiday' as const:'off' as const};});
}
export function moonName(phase:number):string{
 if(phase<0.02||phase>0.98)return 'New moon';
 if(Math.abs(phase-0.25)<0.02)return 'First quarter';
 if(Math.abs(phase-0.5)<0.02)return 'Full moon';
 if(Math.abs(phase-0.75)<0.02)return 'Last quarter';
 return phase<0.25?'Waxing crescent':phase<0.5?'Waxing gibbous':phase<0.75?'Waning gibbous':'Waning crescent';
}
export type PaletteCommand=Readonly<{key:string;label:string;kind:string;run:()=>void}>;
// Matches by label. Typed text can also become a task: listed first when the
// palette was opened to add, or when nothing matches, and last otherwise.
export function paletteResults(query:string,commands:readonly PaletteCommand[],add:PaletteCommand|null,addFirst:boolean,limit=8):readonly PaletteCommand[]{
 const needle=query.trim().toLocaleLowerCase('en-IN'),found=commands.filter(c=>c.label.toLocaleLowerCase('en-IN').includes(needle)).slice(0,limit);
 if(!add||!needle)return found;
 return addFirst||!found.length?[add,...found]:[...found,add];
}
