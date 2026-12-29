// Minimal iCalendar (RFC 5545) reader for one Google feed. Everything in the feed
// is untrusted, since anyone can send an invitation: work is bounded, and an event
// this cannot place correctly is counted as skipped instead of being guessed.
import {CALENDAR_EVENT_LIMIT,CALENDAR_TEXT_LIMIT,type CalendarEvent} from '../../../../../packages/shared-core/calendar';
const DAY=86400000,IST_ZONE='Asia/Kolkata';
// Events that can touch the listed days; the others only count towards the size of the file.
const MAX_EVENTS=5000,MAX_EXCEPTIONS=2000,MAX_RULE=512;
// Days. No ordinary event of a series lasts longer.
const LONG_SPAN=366;
// The Workers free plan allows very little CPU, so repeating work is bounded twice:
// no series may walk far, and all of them share one total (a period is at most about a month).
const MAX_COUNT=5000,MAX_SERIES_PERIODS=1500,MAX_TOTAL_PERIODS=6000;
const WEEKDAYS=['SU','MO','TU','WE','TH','FR','SA'];
type Property=Readonly<{params:Readonly<Record<string,string>>;value:string}>;
// Lines are split into name, parameters and value only when an event needs them.
type Raw={lines:Map<string,string>;exdates:string[];overflow:boolean;dayOnly:boolean};
// A wall-clock value: days since 1970 and seconds into that day, in a named zone.
type When=Readonly<{allDay:boolean;day:number;seconds:number;zone:string}>;
type Ordinal=Readonly<{nth:number;weekday:number}>;
type Rule=Readonly<{frequency:'DAILY'|'WEEKLY'|'MONTHLY'|'YEARLY';interval:number;count:number|null;until:When|null;byDay:readonly Ordinal[];byMonthDay:readonly number[];byMonth:readonly number[];weekStart:number}>;
type Placed=Readonly<{event:CalendarEvent;at:number}>;
export type CalendarRead=Readonly<{events:readonly CalendarEvent[];skipped:number;truncated:boolean}>;
class Unsupported extends Error{}
const unsupported=():never=>{throw new Unsupported();};

const NAMES=new Set(['UID','SUMMARY','LOCATION','DTSTART','DTEND','DURATION','RRULE','RDATE','EXDATE','RECURRENCE-ID','STATUS']);
const LINE=/^[A-Za-z0-9-]+((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^";:,]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):(.*)$/;
const PARAM=/;([A-Za-z0-9-]+)=("[^"]*"|[^";:]*)/g;
function property(line:string):Property{
 const match=LINE.exec(line);if(!match)return {params:{},value:''};
 const params:Record<string,string>={};
 for(const [,name,value] of match[1]!.matchAll(PARAM))params[name!.toUpperCase()]=value!.replace(/^"|"$/g,'');
 return {params,value:match[2]!};
}
// Calls `each` for every line that is not a BEGIN or END, with the part it stands in.
function walk(text:string,open:string[],each:(line:string,name:string,inside:string|undefined)=>void){
 for(const line of text.replace(/\r?\n[ \t]/g,'').split(/\r?\n/)){
  if(line.startsWith('BEGIN:')){open.push(line.slice(6));continue;}
  if(line.startsWith('END:')){if(open.pop()!==line.slice(4))throw Error('CALENDAR_CONTENT');continue;}
  const end=line.search(/[;:]/);if(end>0)each(line,line.slice(0,end).toUpperCase(),open[open.length-1]);
 }
}
// The date on an event's own line as written, in whatever zone. Undefined when there is no such line, null when it is unusual.
const DATE=String.raw`(?:;[^\n:]*)?:(\d{4})(0\d|1[0-2])([0-3]\d)(?:T\d{6}Z?)?\r?(?:\n|$)`;
const WRITTEN={DTSTART:RegExp('\\nDTSTART'+DATE),DTEND:RegExp('\\nDTEND'+DATE),'RECURRENCE-ID':RegExp('\\nRECURRENCE-ID'+DATE)};
function written(event:string,name:keyof typeof WRITTEN):number|null|undefined{
 const m=WRITTEN[name].exec(event);if(!m)return event.includes('\n'+name)?null:undefined;
 // A line inside an alarm or another nested part is not the event's own.
 return event.lastIndexOf('\nBEGIN:',m.index)<0?Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]))/DAY:null;
}
// Anything beyond one plain event: repeats, exceptions, an open length, or a cancellation that ends its series.
const SPECIAL=/\n(?:RRULE|RDATE|DURATION|RECURRENCE-ID|STATUS[^\n]*CANCELLED)/i;
// What the dates written in one raw event show about it, so that most of a large feed is never taken
// apart. Written dates are within two days of India's. Unsure always means 'whole'.
// 'none': cannot touch the listed days. 'day': a changed single date of a series that cannot either, but
// may replace a listed day. 'change': such a date that replaces a day long past.
type Part='whole'|'day'|'change'|'none';
function needed(event:string,fromDay:number,toDay:number):Part{
 const start=written(event,'DTSTART'),end=written(event,'DTEND');
 if(start===undefined||start===null||end===null)return 'whole';
 const ahead=start>toDay+2;if(!ahead&&(end??start)>=fromDay-2)return 'whole';
 if(!SPECIAL.test(event))return 'none';
 if(/\nRDATE/i.test(event)||!ahead&&/\nDURATION/i.test(event))return 'whole';
 if(/\nRECURRENCE-ID/i.test(event)){
  const replaces=written(event,'RECURRENCE-ID');
  if(replaces===undefined||replaces===null||/\nRECURRENCE-ID[^\n]*RANGE=/i.test(event))return 'day';
  return replaces<fromDay-LONG_SPAN?'change':replaces<=toDay+2?'day':'none';
 }
 if(/\nSTATUS[^\n]*CANCELLED/i.test(event))return 'whole';
 if(ahead||!/\nRRULE/i.test(event))return 'none';
 // A series that ended over a year ago cannot reach today.
 const until=/\nRRULE[^\n]*[;:]UNTIL=(\d{4})(\d{2})(\d{2})/.exec(event);
 return until&&Date.UTC(Number(until[1]),Number(until[2])-1,Number(until[3]))/DAY<fromDay-LONG_SPAN?'none':'whole';
}
// Where the next whole line with exactly this text starts, at the line break before it, or -1.
function lineAt(source:string,line:'\nBEGIN:VEVENT'|'\nEND:VEVENT',from:number):number{
 for(let at=source.indexOf(line,from);at>=0;at=source.indexOf(line,at+1))if('\r\n'.includes(source.charAt(at+line.length)))return at;
 return -1;
}
// The whole file must be present, so a cut-off download is never read as fewer events.
function components(source:string,fromDay:number,toDay:number):{events:Raw[];zone:string|null;changesLeftOut:boolean}{
 const events:Raw[]=[],frame:string[]=[];
 let zone:string|null=null,changesLeftOut=false,done=source.startsWith('\uFEFF')?1:0,begin=lineAt(source,'\nBEGIN:VEVENT',done);
 const part=(from:number,to:number)=>source.slice(from,source.charAt(to-1)==='\r'?to-1:to);
 while(begin>=0){
  const from=begin+'\nBEGIN:VEVENT'.length,end=lineAt(source,'\nEND:VEVENT',from);
  frame.push(part(done,begin));begin=lineAt(source,'\nBEGIN:VEVENT',from);
  if(end<0||begin>=0&&begin<end)throw Error('CALENDAR_CONTENT');
  done=end+'\nEND:VEVENT'.length;
  const event=part(from,end),need=needed(event,fromDay,toDay);
  if(need==='change')changesLeftOut=true;if(need==='change'||need==='none')continue;
  if(events.length>=MAX_EVENTS)throw Error('CALENDAR_CONTENT');
  const raw:Raw={lines:new Map(),exdates:[],overflow:false,dayOnly:need==='day'},open=['VEVENT'];
  // Alarms and other nested parts carry their own summaries; only the event's own lines count.
  walk(event,open,(line,name,inside)=>{
   if(inside!=='VEVENT'||!NAMES.has(name))return;
   if(name!=='EXDATE'){if(!raw.lines.has(name))raw.lines.set(name,line);}
   else if(raw.exdates.length<MAX_EXCEPTIONS)raw.exdates.push(line);else raw.overflow=true;
  });
  if(open.length!==1)throw Error('CALENDAR_CONTENT');
  events.push(raw);
 }
 // What is left is the calendar around its events, such as the zone definitions.
 frame.push(source.slice(done));
 const calendar=frame.join('').trimEnd(),open:string[]=[];
 if(!/^BEGIN:VCALENDAR\r?\n/.test(calendar)||!/\nEND:VCALENDAR$/.test(calendar))throw Error('CALENDAR_CONTENT');
 walk(calendar,open,(line,name,inside)=>{if(inside==='VCALENDAR'&&name==='X-WR-TIMEZONE')zone=property(line).value;});
 if(open.length)throw Error('CALENDAR_CONTENT');
 return {events,zone,changesLeftOut};
}

// Plain single-line text: no markup is interpreted anywhere, and control and
// direction-override characters are removed.
function plain(value:string|undefined):string{
 const clean=(value??'').replace(/\\([\\;,nN])/g,(_,c:string)=>c==='n'||c==='N'?' ':c).replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim();
 return clean.slice(0,CALENDAR_TEXT_LIMIT).replace(/[\uD800-\uDBFF]$/,'').trim();
}

const formats=new Map<string,Intl.DateTimeFormat|null>();
function formatter(zone:string):Intl.DateTimeFormat|null{
 let format=formats.get(zone);
 if(format===undefined){
  try{format=new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'});}catch{format=null;}
  if(formats.size<64)formats.set(zone,format);
 }
 return format;
}
// Asking for an offset is by far the slowest step here, and it almost always holds for the whole UTC day.
const midnights=new Map<string,number>();
function midnight(zone:string,day:number):number{
 const key=zone+' '+day;let value=midnights.get(key);
 if(value===undefined){if(midnights.size>=5000)midnights.clear();midnights.set(key,value=exactOffset(zone,day*DAY));}
 return value;
}
function offset(zone:string,at:number):number{
 if(zone==='UTC')return 0;
 // India has had one fixed offset for every date this can list.
 if((zone===IST_ZONE||zone==='Asia/Calcutta')&&at>0)return 19800000;
 const day=Math.floor(at/DAY),value=midnight(zone,day);
 // Only a day on which the clocks change needs the exact moment.
 return value===midnight(zone,day+1)?value:exactOffset(zone,at);
}
function exactOffset(zone:string,at:number):number{
 const format=formatter(zone)??unsupported(),parts:Record<string,number>={};
 for(const part of format.formatToParts(at))if(part.type!=='literal')parts[part.type]=Number(part.value);
 return Date.UTC(parts.year!,parts.month!-1,parts.day!,parts.hour!,parts.minute!,parts.second!)-Math.floor(at/1000)*1000;
}
function instant(day:number,seconds:number,zone:string):number{
 const wall=day*DAY+seconds*1000,first=wall-offset(zone,wall);
 return wall-offset(zone,first);
}
const at=(when:When,day=when.day)=>instant(day,when.seconds,when.zone);

const VALUE=/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/;
function when(value:string,tzid:string|undefined,fallback:string):When{
 const m=VALUE.exec(value)??unsupported(),[year,month,date,hour,minute,second]=[1,2,3,4,5,6].map(i=>Number(m[i]??0)) as [number,number,number,number,number,number];
 const utc=Date.UTC(year,month-1,date);
 if(year<1900||year>2200||new Date(utc).getUTCMonth()!==month-1||new Date(utc).getUTCDate()!==date||hour>23||minute>59||second>60)unsupported();
 const allDay=m[4]===undefined,zone=m[7]?'UTC':tzid??fallback;
 if(!allDay&&zone!=='UTC'&&!formatter(zone))unsupported();
 return {allDay,day:utc/DAY,seconds:hour*3600+minute*60+Math.min(second,59),zone:allDay?IST_ZONE:zone};
}
const whenOf=(p:Property,fallback:string)=>when(p.value,p.params.TZID,fallback);
function duration(value:string):number{
 const m=/^\+?P(?:(\d{1,4})W)?(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,4})M)?(?:(\d{1,6})S)?)?$/.exec(value)??unsupported();
 const [w,d,h,min,s]=[1,2,3,4,5].map(i=>Number(m[i]??0)) as [number,number,number,number,number];
 return (((w*7+d)*24+h)*60+min)*60000+s*1000;
}
// Whole days for an all-day event, otherwise milliseconds.
function length(end:Property|undefined,span:Property|undefined,start:When,fallback:string):number{
 if(end){
  const stop=whenOf(end,fallback);if(stop.allDay!==start.allDay)unsupported();
  const value=start.allDay?stop.day-start.day:at(stop)-at(start);
  if(value<0)unsupported();return start.allDay?Math.max(1,value):value;
 }
 if(!span)return start.allDay?1:0;
 const value=duration(span.value);return start.allDay?Math.max(1,Math.ceil(value/DAY)):value;
}

// Repeated values are dropped: they would repeat the work and the events.
function numbers(value:string|undefined,limit:number):number[]{
 return value===undefined?[]:[...new Set(value.split(',').map(item=>{const n=Number(item);if(!/^[+-]?\d{1,3}$/.test(item)||n===0||Math.abs(n)>limit)unsupported();return n;}))];
}
function rule(value:string,start:When):Rule{
 if(value.length>MAX_RULE)unsupported();
 const parts=new Map(value.split(';').filter(Boolean).map(part=>{const i=part.indexOf('=');return [part.slice(0,i).toUpperCase(),part.slice(i+1).toUpperCase()] as const;}));
 for(const key of parts.keys())if(!['FREQ','INTERVAL','COUNT','UNTIL','BYDAY','BYMONTHDAY','BYMONTH','WKST'].includes(key))unsupported();
 const frequency=parts.get('FREQ'),interval=Number(parts.get('INTERVAL')??1),count=parts.has('COUNT')?Number(parts.get('COUNT')):null;
 if(frequency!=='DAILY'&&frequency!=='WEEKLY'&&frequency!=='MONTHLY'&&frequency!=='YEARLY')return unsupported();
 if(!Number.isInteger(interval)||interval<1||interval>1000||count!==null&&(!Number.isInteger(count)||count<1||count>MAX_COUNT))unsupported();
 // A month holds no more than five of any weekday.
 const byDay=[...new Map((parts.get('BYDAY')?.split(',')??[]).map(item=>{const m=/^([+-]?[1-5])?(SU|MO|TU|WE|TH|FR|SA)$/.exec(item)??unsupported(),day={nth:Number(m[1]??0),weekday:WEEKDAYS.indexOf(m[2]!)};return [day.nth*7+day.weekday,day] as const;})).values()];
 const byMonthDay=numbers(parts.get('BYMONTHDAY'),31),byMonth=numbers(parts.get('BYMONTH'),12),weekStart=WEEKDAYS.indexOf(parts.get('WKST')??'MO');
 const ordinal=byDay.some(d=>d.nth!==0);
 if(weekStart<0||byMonth.some(m=>m<0)||ordinal&&(frequency==='DAILY'||frequency==='WEEKLY'||byMonthDay.length>0)||frequency==='WEEKLY'&&byMonthDay.length>0||frequency==='YEARLY'&&byMonth.length===0&&(byDay.length>0||byMonthDay.length>0))unsupported();
 const until=parts.has('UNTIL')?when(parts.get('UNTIL')!,undefined,start.zone):null;
 return {frequency,interval,count,until,byDay,byMonthDay,byMonth,weekStart};
}

const weekdayOf=(day:number)=>(day+4)%7;
const monthOf=(day:number)=>new Date(day*DAY).getUTCMonth()+1;
const monthDayOf=(day:number)=>new Date(day*DAY).getUTCDate();
const monthStart=(year:number,month:number)=>Date.UTC(year,month,1)/DAY;
// Length of the month that holds this day.
const monthLength=(day:number)=>{const d=new Date(day*DAY);return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();};
// Days of one month (counted from January 1970) that the rule selects.
function inMonth(r:Rule,index:number,startDate:number):number[]{
 const year=1970+Math.floor(index/12),month=((index%12)+12)%12,first=monthStart(year,month),size=monthStart(year,month+1)-first;
 const all=Array.from({length:size},(_,i)=>first+i);
 const monthDays=(wanted:readonly number[])=>all.filter(day=>wanted.some(n=>(n>0?n:size+n+1)===day-first+1));
 if(r.byMonthDay.length)return monthDays(r.byMonthDay).filter(day=>!r.byDay.length||r.byDay.some(d=>d.weekday===weekdayOf(day)));
 if(!r.byDay.length)return monthDays([startDate]);
 return all.filter(day=>r.byDay.some(({nth,weekday})=>weekday===weekdayOf(day)&&(nth===0||(nth>0?Math.floor((day-first)/7)+1===nth:-(Math.floor((first+size-1-day)/7)+1)===nth))));
}
// One interval of the rule: its first possible day and the days it selects.
function period(r:Rule,start:When,k:number):{from:number;days:number[]}{
 const step=k*r.interval;
 if(r.frequency==='DAILY'){
  const day=start.day+step,keep=(!r.byDay.length||r.byDay.some(d=>d.weekday===weekdayOf(day)))&&(!r.byMonth.length||r.byMonth.includes(monthOf(day)))&&(!r.byMonthDay.length||r.byMonthDay.some(n=>(n>0?n:monthLength(day)+n+1)===monthDayOf(day)));
  return {from:day,days:keep?[day]:[]};
 }
 if(r.frequency==='WEEKLY'){
  const from=start.day-(weekdayOf(start.day)-r.weekStart+7)%7+step*7,wanted=r.byDay.length?r.byDay.map(d=>d.weekday):[weekdayOf(start.day)];
  return {from,days:Array.from({length:7},(_,i)=>from+i).filter(day=>wanted.includes(weekdayOf(day))&&(!r.byMonth.length||r.byMonth.includes(monthOf(day))))};
 }
 const began=new Date(start.day*DAY),year=began.getUTCFullYear(),date=began.getUTCDate();
 if(r.frequency==='MONTHLY'){
  const index=(year-1970)*12+began.getUTCMonth()+step;
  return {from:monthStart(1970,index),days:!r.byMonth.length||r.byMonth.includes(((index%12)+12)%12+1)?inMonth(r,index,date):[]};
 }
 const months=(r.byMonth.length?[...r.byMonth]:[began.getUTCMonth()+1]).sort((a,b)=>a-b);
 return {from:monthStart(year+step,0),days:months.flatMap(m=>inMonth(r,(year+step-1970)*12+m-1,date))};
}
// Occurrences each later interval holds, where that never varies; otherwise null.
function perPeriod(r:Rule):number|null{
 if(r.byMonth.length||r.byMonthDay.length)return null;
 if(r.frequency==='DAILY')return r.byDay.length?null:1;
 return r.frequency==='WEEKLY'?r.byDay.length||1:null;
}
// Intervals long before the window are passed over, along with the occurrences
// they hold. With COUNT this needs to know how many that is.
function skipTo(r:Rule,start:When,day:number):{k:number;n:number}{
 const size={DAILY:1,WEEKLY:7,MONTHLY:31,YEARLY:366}[r.frequency],k=Math.floor((day-start.day)/(size*r.interval))-1,each=perPeriod(r);
 if(k<1||r.count!==null&&each===null)return {k:0,n:1};
 const first=r.count===null?0:period(r,start,0).days.filter(d=>d>start.day).length;
 return {k,n:1+first+(k-1)*(each??0)};
}
// The most this series can draw from the shared total before it passes the window.
function cost(r:Rule,start:When,from:number,toDay:number):number{
 const size={DAILY:1,WEEKLY:7,MONTHLY:28,YEARLY:365}[r.frequency],periods=Math.ceil(Math.max(0,toDay-start.day)/(size*r.interval))+1-skipTo(r,start,from).k;
 return Math.min(periods,MAX_SERIES_PERIODS)*weight(r);
}
// A yearly interval expands each of its months.
const weight=(r:Rule)=>r.frequency==='YEARLY'?r.byMonth.length||1:1;

export function readCalendarFeed(source:string,fromDay:number,days:number):CalendarRead{
 const toDay=fromDay+days,{events:raws,zone,changesLeftOut}=components(source,fromDay,toDay),fallback=zone&&formatter(zone)?zone:IST_ZONE;
 const fromMs=instant(fromDay,0,IST_ZONE),toMs=instant(toDay,0,IST_ZONE);
 const placed:Placed[]=[];let skipped=0,budget=MAX_TOTAL_PERIODS;
 const get=(raw:Raw,name:string)=>{const line=raw.lines.get(name);return line===undefined?undefined:property(line);};
 const uid=(raw:Raw)=>get(raw,'UID')?.value??'';
 const cancelled=(raw:Raw)=>get(raw,'STATUS')?.value.toUpperCase()==='CANCELLED';
 const keyOf=(value:When)=>value.allDay?'d'+value.day:'t'+at(value);
 const place=(raw:Raw,start:When,span:number)=>{
  const title=plain(get(raw,'SUMMARY')?.value)||'(No title)',location=plain(get(raw,'LOCATION')?.value)||null;
  if(start.allDay){
   const end=start.day+span;if(start.day>=toDay||end<=fromDay)return;
   const date=(day:number)=>new Date(day*DAY).toISOString().slice(0,10);
   placed.push({at:instant(start.day,0,IST_ZONE),event:{title,start:date(start.day),end:date(end),allDay:true,location}});
  }else{
   const begin=at(start),end=begin+span;if(begin>=toMs||end<=fromMs&&begin<fromMs)return;
   placed.push({at:begin,event:{title,start:new Date(begin).toISOString(),end:new Date(end).toISOString(),allDay:false,location}});
  }
 };
 // Changed or cancelled single occurrences replace the one the rule would give.
 const replaced=new Map<string,When[]>(),ended=new Set<string>(),broken=new Set<string>();
 for(const raw of raws){
  const id=get(raw,'RECURRENCE-ID');
  if(!id){if(cancelled(raw))ended.add(uid(raw));continue;}
  try{
   if(id.params.RANGE!==undefined)unsupported();
   const day=whenOf(id,fallback),known=replaced.get(uid(raw));if(known)known.push(day);else replaced.set(uid(raw),[day]);
  }catch(error){if(!(error instanceof Unsupported))throw error;broken.add(uid(raw));}
 }
 // Each event is atomic: one that cannot be placed adds nothing and is counted.
 const attempt=(work:()=>void)=>{
  const before=placed.length;
  try{work();}catch(error){
   if(!(error instanceof Unsupported||error instanceof RangeError))throw error;
   placed.length=before;skipped++;
  }
 };
 const series:{cost:number;expand:()=>void}[]=[];
 for(const raw of raws){
  const override=raw.lines.has('RECURRENCE-ID');
  if(raw.dayOnly||cancelled(raw)||ended.size>0&&ended.has(uid(raw)))continue;
  attempt(()=>{
   // A series whose exceptions cannot be read would show wrong times, so none of it is shown.
   if(broken.has(uid(raw))||raw.overflow||raw.lines.has('RDATE'))unsupported();
   const first=get(raw,'DTSTART')??unsupported(),start=whenOf(first,fallback),span=length(get(raw,'DTEND'),get(raw,'DURATION'),start,fallback),recurrence=get(raw,'RRULE');
   if(override||!recurrence){place(raw,start,span);return;}
   const r=rule(recurrence.value,start),reach=start.allDay?span:Math.ceil(span/DAY),from=fromDay-reach-2;
   series.push({cost:cost(r,start,from,toDay),expand:()=>{
    // Changed dates left out above could still matter to an event that lasts longer than a year.
    if(changesLeftOut&&reach>LONG_SPAN-4)unsupported();
    // Only an exception near a day that is listed needs time zone work.
    const near=({day}:When)=>day>=from-2&&day<=toDay+2;
    const excluded=new Set((replaced.get(uid(raw))??[]).filter(near).map(keyOf)),excludedDays=new Set<number>();
    let exceptions=0;
    for(const line of raw.exdates.map(property))for(const value of line.value.split(',')){
     if(++exceptions>MAX_EXCEPTIONS)unsupported();const gone=when(value,line.params.TZID,fallback);if(gone.allDay)excludedDays.add(gone.day);else if(near(gone))excluded.add('t'+at(gone));}
    const emit=(day:number)=>{const next={...start,day};if(!excludedDays.has(day)&&!excluded.has(keyOf(next)))place(raw,next,span);};
    // Days clearly before UNTIL need no time zone work.
    const after=(day:number)=>r.until!==null&&day>=r.until.day-2&&(r.until.allDay||start.allDay?day>r.until.day:at(start,day)>at(r.until));
    if(after(start.day))return;
    emit(start.day);
    let {k,n}=skipTo(r,start,from);
    for(let steps=0;;k++,steps++){
     const {from:begins,days:selected}=period(r,start,k);
     if(begins>toDay||r.until!==null&&begins>r.until.day+1||r.count!==null&&n>=r.count)break;
     budget-=weight(r);
     if(steps>=MAX_SERIES_PERIODS||budget<0)unsupported();
     for(const day of selected){
      if(day<=start.day)continue;
      if(r.count!==null&&++n>r.count||after(day))break;
      if(day>=from&&day<=toDay)emit(day);
     }
    }
   }});
  });
 }
 // Cheapest first, so a costly series can only crowd out ones costlier than itself.
 for(const {expand} of series.sort((a,b)=>a.cost-b.cost))attempt(expand);
 placed.sort((a,b)=>a.at-b.at||(a.event.title<b.event.title?-1:a.event.title>b.event.title?1:0));
 return {events:placed.slice(0,CALENDAR_EVENT_LIMIT).map(p=>p.event),skipped,truncated:placed.length>CALENDAR_EVENT_LIMIT};
}
