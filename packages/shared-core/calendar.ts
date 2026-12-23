// Google Calendar wire contract shared by the Worker and the pages. Read only:
// a title, the times and a location, never guests, descriptions or links.
export const CALENDAR_PATH='/api/v1/google-calendar';
// Days listed, starting today in India.
export const CALENDAR_DAYS=31;
export const CALENDAR_EVENT_LIMIT=200;
export const CALENDAR_TEXT_LIMIT=200;
// All-day events carry IST calendar dates and timed events UTC instants. The end
// is exclusive for both.
export type CalendarEvent=Readonly<{title:string;start:string;end:string;allDay:boolean;location:string|null}>;
export type CalendarData=Readonly<{connected:false}>|Readonly<{connected:true;observedAt:string;events:readonly CalendarEvent[];skipped:number;truncated:boolean}>;
const DAY=86400000,IST=330*60000;
const istDay=(ms:number)=>new Date(ms+IST).toISOString().slice(0,10);
export function eventCoversDay(event:CalendarEvent,date:string):boolean{
 if(event.allDay)return date>=event.start&&date<event.end;
 const start=Date.parse(event.start);
 return date>=istDay(start)&&date<=istDay(Math.max(start,Date.parse(event.end)-1));
}
export const calendarDates=(now:number,count:number)=>Array.from({length:count},(_,offset)=>istDay(now+offset*DAY));
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,names:readonly string[]):x is Record<string,unknown>=>record(x)&&Object.keys(x).length===names.length&&names.every(k=>Object.hasOwn(x,k));
const text=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=CALENDAR_TEXT_LIMIT&&!/[\x00-\x1f\x7f]/.test(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&x.length===24&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const date=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&instant(x+'T00:00:00.000Z');
function decodeEvent(x:unknown):CalendarEvent|null{
 if(!exact(x,['title','start','end','allDay','location'])||!text(x.title)||x.location!==null&&!text(x.location)||typeof x.allDay!=='boolean')return null;
 const {title,start,end,allDay,location}=x,valid:(v:unknown)=>v is string=allDay?date:instant;
 if(!valid(start)||!valid(end)||(allDay?end<=start:end<start))return null;
 return {title,start,end,allDay,location:location as string|null};
}
export function decodeCalendar(x:unknown):CalendarData|null{
 if(exact(x,['connected'])&&x.connected===false)return {connected:false};
 if(!exact(x,['connected','observedAt','events','skipped','truncated'])||x.connected!==true||!instant(x.observedAt)||!Array.isArray(x.events)||x.events.length>CALENDAR_EVENT_LIMIT||typeof x.skipped!=='number'||!Number.isSafeInteger(x.skipped)||x.skipped<0||typeof x.truncated!=='boolean')return null;
 const events:CalendarEvent[]=[];
 for(const row of x.events){const event=decodeEvent(row);if(!event)return null;events.push(event);}
 return {connected:true,observedAt:x.observedAt,events,skipped:x.skipped,truncated:x.truncated};
}
