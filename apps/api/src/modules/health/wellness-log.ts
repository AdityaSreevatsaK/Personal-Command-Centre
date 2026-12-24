// How the logged readings of a day and the day's own values fit together. Pure functions,
// like wellness.ts. For each measure the day shows its newest reading, and a blood pressure
// taken twice counts as the average of the two. Every reading stays in the log.
import {MAX_SITTINGS,type Pressure,type Sitting,type Tag,type Vital,type WellnessDay} from './wellness';
type Logged='weightG'|Vital;
type Values=Partial<Record<Logged,number>>;
// Values that are only ever read, kept or replaced together.
const GROUPS:readonly (readonly Logged[])[]=[['weightG'],['fbs'],['pp'],['rbs'],['systolic','diastolic']];
const mean=(values:readonly number[])=>Math.round(values.reduce((a,b)=>a+b,0)/values.length);
export const averagePressure=(readings:readonly Pressure[]):Pressure=>[mean(readings.map(([upper])=>upper)),mean(readings.map(([,lower])=>lower))];
export const timeInIndia=(now:number)=>new Date(now+19800000).toISOString().slice(11,16);
function sittingValues({at:_at,tags:_tags,bp,...values}:Sitting):Values{
 if(!bp)return values;
 const [systolic,diastolic]=averagePressure(bp);return {...values,systolic,diastolic};
}
const newestValues=(log:readonly Sitting[]):Values=>Object.assign({},...log.map(sittingValues));
// The day's values that no logged reading explains: typed, imported, or changed by a
// release that keeps the log without using it.
function ownValues(day:WellnessDay):Values{
 const logged=newestValues(day.log??[]),own:Values={};
 for(const group of GROUPS)if(group.some(key=>(day[key]??null)!==null&&day[key]!==logged[key]))for(const key of group){const value=day[key]??null;if(value!==null)own[key]=value;}
 return own;
}
// The measures whose value on the day is that of a logged reading.
export function fromLog(day:WellnessDay|null):ReadonlySet<Logged>{
 if(!day?.log)return new Set();
 const own=ownValues(day);return new Set(GROUPS.flat().filter(key=>(day[key]??null)!==null&&own[key]===undefined));
}
// A value without a known time, as a reading.
function untimed({systolic,diastolic,...others}:Values):readonly Sitting[]{
 const bp:readonly Pressure[]|null=systolic!==undefined&&diastolic!==undefined?[[systolic,diastolic]]:null;
 return bp||Object.keys(others).length?[{at:null,tags:[],...others,...(bp?{bp}:{})}]:[];
}
// Everything read on a day, oldest first: any value its log does not hold, then the log.
export const everyReading=(day:WellnessDay):readonly Sitting[]=>[...untimed(ownValues(day)),...(day.log??[])];
export type DayPlan=Readonly<{day:WellnessDay;log:readonly Sitting[]|null}>;
function withLog({date,steps}:WellnessDay,own:Values,log:readonly Sitting[]):DayPlan{
 const {weightG,...vitals}:Values={...newestValues(log),...own};
 return {day:{date,weightG:weightG??null,steps,...vitals},log:log.length?log:null};
}
// Null when the day holds as many readings as it can. A value that the day already had
// without a time is moved into the log first, so the new reading never replaces it.
export function addSitting(saved:WellnessDay|null,date:string,sitting:Sitting):DayPlan|null{
 const day=saved??{date,weightG:null,steps:null},own=ownValues(day),moved:Values={};
 for(const key of Object.keys(sittingValues(sitting)) as Logged[]){const value=own[key];if(value!==undefined){moved[key]=value;delete own[key];}}
 const log=[...untimed(moved),...(day.log??[]),sitting].sort((a,b)=>(a.at??'')<(b.at??'')?-1:(a.at??'')>(b.at??'')?1:0);
 return log.length>MAX_SITTINGS?null:withLog(day,own,log);
}
// Null when nothing is left on the day, which is then deleted.
export function removeSitting(day:WellnessDay,sitting:Sitting):DayPlan|null{
 const plan=withLog(day,ownValues(day),(day.log??[]).filter(x=>x!==sitting)),{date:_date,...values}=plan.day;
 return Object.values(values).some(value=>value!==null)?plan:null;
}
export type LoggedReading=Readonly<{day:WellnessDay;sitting:Sitting}>;
// Newest first.
export const readingsIn=(days:readonly WellnessDay[],from:string,to:string,tag:Tag|null):readonly LoggedReading[]=>days.filter(day=>day.date>=from&&day.date<=to).flatMap(day=>(day.log??[]).filter(({tags})=>tag===null||tags.includes(tag)).map(sitting=>({day,sitting}))).reverse();
