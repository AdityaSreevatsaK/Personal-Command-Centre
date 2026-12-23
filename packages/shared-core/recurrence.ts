// Repeating tasks. All calendar arithmetic is on IST dates (YYYY-MM-DD).
// A rule is "every/interval/days/until": days are ISO weekdays (1 is Monday) for
// weekly rules only, and until is an optional last date. A stored series is the
// rule followed by "/start", the date the schedule is counted from, so that a
// month end clamped to a shorter month returns to its own day afterwards.
import {isUtcInstant} from './contracts';

export type Every='day'|'week'|'month'|'year';
export type Rule=Readonly<{every:Every;interval:number;days:readonly number[];until:string|null}>;
export type Series=Rule&Readonly<{start:string}>;
const DAY=86400000,IST=330*60000;
const validDate=(x:string)=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00.000Z'))&&new Date(x+'T00:00:00.000Z').toISOString().startsWith(x);
const dayNumber=(date:string)=>Date.parse(date+'T00:00:00.000Z')/DAY;
const dateOf=(day:number)=>new Date(day*DAY).toISOString().slice(0,10);
const weekday=(day:number)=>(new Date(day*DAY).getUTCDay()+6)%7+1;
export const istDate=(ms:number)=>new Date(ms+IST).toISOString().slice(0,10);
export const istWeekday=(date:string)=>weekday(dayNumber(date));

export const formatRule=(r:Rule):string=>[r.every,r.interval,r.days.join(''),r.until??''].join('/');
export function parseRule(x:unknown):Rule|null{
 if(typeof x!=='string'||x.length>40)return null;
 const m=/^(day|week|month|year)\/([1-9]\d?)\/(1?2?3?4?5?6?7?)\/(\d{4}-\d{2}-\d{2})?$/.exec(x);
 if(!m||(m[1]==='week')!==(m[3]!=='')||m[4]!==undefined&&!validDate(m[4]))return null;
 return {every:m[1] as Every,interval:Number(m[2]),days:[...m[3]!].map(Number),until:m[4]??null};
}
export function parseSeries(x:unknown):Series|null{
 if(typeof x!=='string')return null;
 const cut=x.lastIndexOf('/'),rule=parseRule(x.slice(0,cut)),start=x.slice(cut+1);
 return rule&&validDate(start)&&(rule.until===null||rule.until>=start)?{...rule,start}:null;
}
export const ruleOf=(series:string):string=>series.slice(0,series.lastIndexOf('/'));

// The series to store for a requested rule. The schedule keeps its start unless
// the pattern or the IST date of the current occurrence changes.
export function seriesFor(requested:unknown,due:string,previous?:Readonly<{repeat?:string;due:string|null}>):string|null{
 const rule=parseRule(requested);if(!rule||!isUtcInstant(due))return null;
 const old=parseSeries(previous?.repeat),date=istDate(Date.parse(due));
 const keep=old&&previous?.due&&istDate(Date.parse(previous.due))===date&&old.every===rule.every&&old.interval===rule.interval&&old.days.join('')===rule.days.join('');
 const series=formatRule(rule)+'/'+(keep?old.start:date);
 // An until date before the current occurrence would end the series at once.
 return parseSeries(series)&&(rule.until===null||rule.until>=date)?series:null;
}

// The first scheduled date strictly after `after`, or null once the series ends.
export function nextDate(s:Series,after:string):string|null{
 const start=dayNumber(s.start),from=Math.max(dayNumber(after)+1,start);
 let date:string|null=null;
 if(s.every==='day')date=dateOf(start+Math.ceil((from-start)/s.interval)*s.interval);
 else if(s.every==='week'){
  const monday=start-weekday(start)+1;
  for(let day=from;day<=from+7*(s.interval+1);day++)if(Math.floor((day-monday)/7)%s.interval===0&&s.days.includes(weekday(day))){date=dateOf(day);break;}
 }else{
  const step=s.every==='year'?12*s.interval:s.interval,[year,month,day]=s.start.split('-').map(Number) as [number,number,number],low=dateOf(from);
  const passed=(Number(low.slice(0,4))-year)*12+Number(low.slice(5,7))-month;
  for(let n=Math.max(0,Math.floor(passed/step));date===null;n++){
   const first=new Date(Date.UTC(year,month-1+n*step,1));if(first.getUTCFullYear()>9999)return null;
   const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
   const candidate=first.toISOString().slice(0,8)+String(Math.min(day,last)).padStart(2,'0');
   if(candidate>=low)date=candidate;
  }
 }
 return date!==null&&validDate(date)&&(s.until===null||date<=s.until)?date:null;
}

// The same IST time of day as the current occurrence, on another date.
export function occurrenceOn(due:string,date:string):string{
 const ms=Date.parse(due),timeOfDay=(ms+IST)-dayNumber(istDate(ms))*DAY;
 return new Date(dayNumber(date)*DAY+timeOfDay-IST).toISOString();
}
// The occurrence after completing the current one: the first scheduled date
// after both today and the current date, so missed dates never pile up.
export function nextDue(series:string,due:string,now:number):string|null{
 const s=parseSeries(series);if(!s)return null;
 const today=istDate(now),current=istDate(Date.parse(due)),date=nextDate(s,current>today?current:today);
 return date===null?null:occurrenceOn(due,date);
}

const WEEKDAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
export function describeSeries(series:string):string{
 const s=parseSeries(series);if(!s)return 'Repeats';
 const often=s.interval===1?{day:'daily',week:'weekly',month:'monthly',year:'yearly'}[s.every]:`every ${s.interval} ${s.every}s`;
 const until=s.until===null?'':' until '+new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(s.until+'T00:00:00.000Z'));
 return 'Repeats '+often+(s.days.length?' on '+s.days.map(d=>WEEKDAYS[d-1]).join(', '):'')+until;
}
