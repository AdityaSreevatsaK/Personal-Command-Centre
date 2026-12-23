const IST_MS=330*60_000;
const canonical=(value:string):boolean=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
export function validPlannerDate(date:string):boolean{return /^\d{4}-\d{2}-\d{2}$/.test(date)&&canonical(date+'T00:00:00.000Z');}
export type PlannerDue=Readonly<{date:string;time:string|null}>;
// Date-only uses the final millisecond of the IST day. No schema change;
// existing canonical instants are never rewritten unless the user edits due.
export function plannerDue(date:string,time:string|null):string|null{
 if(!validPlannerDate(date)||time!==null&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
 const instant=new Date(date+'T'+(time===null?'23:59:59.999':time+':00.000')+'+05:30').toISOString();
 return canonical(instant)?instant:null;
}
export function splitPlannerDue(value:string|null):PlannerDue|null{
 if(value===null||!canonical(value))return null;
 const shifted=new Date(Date.parse(value)+IST_MS).toISOString(),date=shifted.slice(0,10);
 if(!validPlannerDate(date))return null;
 return {date,time:shifted.slice(11)==='23:59:59.999Z'?null:shifted.slice(11,16)};
}
export function plannerToday(now:number):string{return new Date(now+IST_MS).toISOString().slice(0,10);}
export function shiftPlannerMonth(month:string,delta:-1|1):string{
 const [year,m]=month.split('-').map(Number);if(year===undefined||m===undefined)return month;
 const index=year*12+m-1+delta;if(index<0||index>=120000)return month;
 return String(Math.floor(index/12)).padStart(4,'0')+'-'+String(index%12+1).padStart(2,'0');
}
export function plannerCalendar(month:string):Readonly<{offset:number;days:readonly string[]}>{
 const first=month+'-01';if(!validPlannerDate(first))return {offset:0,days:[]};
 const offset=(new Date(first+'T00:00:00.000Z').getUTCDay()+6)%7,days:string[]=[];
 for(let i=1;i<=31;i++){const day=month+'-'+String(i).padStart(2,'0');if(validPlannerDate(day))days.push(day);}
 return {offset,days};
}
export const validPlannerCategory=(value:string):boolean=>value.trim().length>0&&value.trim().length<=64&&!/[\x00-\x1f\x7f]/.test(value);
export function plannerCategories(values:readonly (string|null)[],current:string|null):readonly string[]{
 return [...new Set([...values,current].filter((v):v is string=>v!==null&&validPlannerCategory(v)))].sort((a,b)=>a.localeCompare(b,'en-IN'));
}
export type PlannerClock=Readonly<{hour:string;minute:string;period:'AM'|'PM'}>;
// Only the UI uses 12-hour components. Canonical conversion still takes
// validated HH:mm in IST and supplies an explicit +05:30 offset.
export function splitPlannerClock(time:string):PlannerClock|null{
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
 const h=Number(time.slice(0,2));
 return {hour:String(h%12||12).padStart(2,'0'),minute:time.slice(3),period:h<12?'AM':'PM'};
}
export function combinePlannerClock(hour:string,minute:string,period:string):string|null{
 if(!/^(0[1-9]|1[0-2])$/.test(hour)||!/^[0-5]\d$/.test(minute)||(period!=='AM'&&period!=='PM'))return null;
 return String(Number(hour)%12+(period==='PM'?12:0)).padStart(2,'0')+':'+minute;
}
// An empty hour means no time. Choosing an hour starts at :00 AM.
export function changePlannerClock(time:string|null,part:keyof PlannerClock,chosen:string):string|null{
 if(part==='hour'&&chosen==='')return null;
 const clock=splitPlannerClock(time??'09:00');
 if(!clock)return null;
 const next={...clock,[part]:chosen};
 return combinePlannerClock(next.hour,next.minute,next.period);
}
// Selecting the already displayed date/time is not an edit: preserve legacy
// seconds and fractions as well as canonical UTC and date-only semantics.
export function updatePlannerDue(current:string|null,date:string,time:string|null):string|null{
 const previous=splitPlannerDue(current);
 if(previous&&previous.date===date&&previous.time===time)return current;
 return plannerDue(date,time);
}
