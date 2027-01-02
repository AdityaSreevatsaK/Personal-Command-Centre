// The period the Wellness screens cover, and how an address names it: so many days up to today, all
// time, one month as 2026-12, or the person's own dates as 2026-12-05-to-2026-12-20. The workspace
// reads addresses before Wellness is loaded, so nothing of Wellness is imported here.
export type DatedPeriod=`${string}-${string}`;
export type WellnessRange=7|30|90|'all'|DatedPeriod;
// An older year is a slip, and would make a graph of very many empty days.
const MONTH=/^20\d{2}-(?:0[1-9]|1[0-2])$/,OWN=/^(20\d{2}-\d{2}-\d{2})-to-(20\d{2}-\d{2}-\d{2})$/;
export const FIRST_DAY='2000-01-01';
const realDay=(day:string)=>Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
export const isDated=(range:WellnessRange):range is DatedPeriod=>typeof range==='string'&&range!=='all';
// In either order, since both can only mean the days between them.
export const ownDates=(a:string,b:string):DatedPeriod=>a<=b?`${a}-to-${b}`:`${b}-to-${a}`;
export const monthOnly=(range:WellnessRange):string|null=>typeof range==='string'&&MONTH.test(range)?range:null;
// Null when the text names no month and no two real days.
export function readDated(text:string):DatedPeriod|null{
 if(MONTH.test(text))return text as DatedPeriod;
 const [,from,to]=OWN.exec(text)??[];
 return from&&to&&realDay(from)&&realDay(to)?ownDates(from,to):null;
}
export function periodBounds(range:DatedPeriod):Readonly<{from:string;to:string}>{
 const month=monthOnly(range),[from='',to='']=range.split('-to-');
 return month?{from:month+'-01',to:new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10)}:{from,to};
}
// The last day a period shows. A month that is still running ends today.
export function periodEnd(range:WellnessRange,today:string):string{
 if(!isDated(range))return today;
 const {to}=periodBounds(range);return to<today?to:today;
}
// Nothing is recorded after today: dates stop there, and a period that has not begun gives way to `opening`.
export function settledPeriod(range:WellnessRange,today:string,opening:WellnessRange):WellnessRange{
 if(!isDated(range))return range;
 const {from,to}=periodBounds(range);
 if(from>today)return opening;
 return to>today&&!monthOnly(range)?ownDates(from,today):range;
}
// Newest first, from today's month back to that of the first recorded day. A chosen month from
// before it, which only an address can name, is listed too.
export function monthChoices(first:string,today:string,chosen:string|null):readonly string[]{
 const all:string[]=[],last=first.slice(0,7);
 for(let at=Number(today.slice(0,4))*12+Number(today.slice(5,7))-1;;at--){
  const month=Math.floor(at/12)+'-'+String(at%12+1).padStart(2,'0');
  if(month<last&&all.length>0)break;
  all.push(month);
 }
 return chosen&&!all.includes(chosen)?[...all,chosen]:all;
}
