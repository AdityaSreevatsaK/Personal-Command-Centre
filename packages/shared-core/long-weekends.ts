// Long weekends from the reviewed calendar. Only rows marked as public holidays
// (Karnataka government notification) count; no date is ever assumed to be one.
export type HolidayRow=Readonly<{id:string;title:string;date:string;kind:string}>;
// 'second-fourth' is the Karnataka government pattern; 'every' suits a five-day week.
export type SaturdayRule='every'|'second-fourth';
export type LongWeekend=Readonly<{start:string;end:string;days:number;leave:string|null;holidays:readonly HolidayRow[]}>;
const DAY=86400000,IST=330*60000,SHORTEST=3;
const civil=(ms:number)=>new Date(ms).toISOString().slice(0,10);
function weekend(ms:number,saturdays:SaturdayRule):boolean{
 const date=new Date(ms),weekday=date.getUTCDay(),week=Math.ceil(date.getUTCDate()/7);
 return weekday===0||weekday===6&&(saturdays==='every'||week===2||week===4);
}
// Runs of days off, plus those joined by taking the single working day between them.
export function longWeekends(rows:readonly HolidayRow[],now:number,saturdays:SaturdayRule='every'):readonly LongWeekend[]{
 const holidays=rows.filter(r=>r.kind==='public_holiday').sort((a,b)=>a.date.localeCompare(b.date));
 if(!holidays.length)return [];
 const dates=holidays.map(h=>Date.parse(h.date)),listed=new Set(dates),blocks:{from:number;to:number}[]=[];
 for(let day=Math.min(...dates)-7*DAY;day<=Math.max(...dates)+7*DAY;day+=DAY){
  if(!listed.has(day)&&!weekend(day,saturdays))continue;
  const open=blocks.at(-1);
  if(open&&day-open.to===DAY)open.to=day;else blocks.push({from:day,to:day});
 }
 const today=civil(now+IST),found:LongWeekend[]=[];
 const add=(from:number,to:number,leave:string|null)=>{
  const start=civil(from),end=civil(to),days=(to-from)/DAY+1,within=holidays.filter(h=>h.date>=start&&h.date<=end);
  // Leave has to be for a later day; today is too late to ask for it.
  if(days>=SHORTEST&&within.length&&end>=today&&(leave===null||leave>today))found.push({start,end,days,leave,holidays:within});
 };
 blocks.forEach((block,i)=>{
  add(block.from,block.to,null);
  const next=blocks[i+1];
  if(next&&next.from-block.to===2*DAY)add(block.from,next.to,civil(block.to+DAY));
 });
 return found.sort((a,b)=>a.start.localeCompare(b.start)||a.days-b.days);
}
