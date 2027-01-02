// Turns recorded days into chart points. A point without a record is null, never zero.
import {bmiOf,date,validValue} from '../../../../api/src/modules/health/domain';
import {everyReading} from '../../../../api/src/modules/health/wellness-log';
import {HEIGHT_MM,METRICS,monthOf,RANGE_LIMITS,RBS_RANGE,validReading,type OwnRanges,type PressureRange,type SugarRange,type Tag,type Vital,type WellnessDay,type WellnessDays,type WellnessMetric} from '../../../../api/src/modules/health/wellness';
import {isDated,periodBounds,periodEnd,type WellnessRange} from './wellness-period';
export type {WellnessRange} from './wellness-period';
export type SeriesPoint=Readonly<{from:string;to:string;value:number|null;recorded:number}>;
export type Series=Readonly<{unit:'day'|'week'|'month';points:readonly SeriesPoint[];recorded:number;total:number}>;
export type Summary=Readonly<{latest:Readonly<{date:string;value:number}>|null;average:number|null;recorded:number}>;
export const sameDay=(a:WellnessDay|null,b:WellnessDay|null)=>METRICS.every(metric=>(a?.[metric]??null)===(b?.[metric]??null));
// The save a day form may send. `seen` is the saved day the person had in front
// of them; if it has changed since, nothing is sent until they have seen it.
export function planDaySave(data:WellnessDays,seen:WellnessDay|null,typed:WellnessDay,adding:boolean):Readonly<{day:WellnessDay;expected:number}>|null{
 const current=data.days.find(x=>x.date===typed.date)??null;
 if(!sameDay(seen,current))return null;
 // Adding to a recorded day fills or replaces only the values that were typed.
 // The day's log is never sent: the server keeps it.
 const {log:_log,...kept}:Partial<WellnessDay>=(adding?current:null)??{};
 return {day:{...kept,...typed,weightG:typed.weightG??kept.weightG??null,steps:typed.steps??kept.steps??null},expected:data.revisions[monthOf(typed.date)]??0};
}
export function addDays(day:string,offset:number):string{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);}
export const between=(a:string,b:string)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000);
const mean=(values:readonly number[])=>Math.round(values.reduce((a,b)=>a+b,0)/values.length);
// All time starts on the first day that holds one of `kinds`: a graph names what it draws, and
// a list of everything leaves it out.
export const rangeStart=(days:readonly WellnessDay[],range:WellnessRange,today:string,kinds:readonly WellnessMetric[]=METRICS)=>range==='all'?days.find(day=>kinds.some(kind=>(day[kind]??null)!==null))?.date??today:isDated(range)?periodBounds(range).from:addDays(today,1-range);
const inRange=(days:readonly WellnessDay[],metric:WellnessMetric,from:string,to:string)=>days.flatMap(day=>{const value=day[metric]??null;return value!==null&&day.date>=from&&day.date<=to?[{date:day.date,value}]:[];});
// A period day by day, or, with `grouped`, by week or month once it is too long for a bar a day.
export function slotsOf(start:string,end:string,grouped:boolean):Readonly<{unit:Series['unit'];total:number;slots:readonly Readonly<{from:string;to:string}>[]}>{
 const total=between(start,end)+1,unit=!grouped||total<=120?'day':total<=1100?'week':'month',slots:Readonly<{from:string;to:string}>[]=[];
 for(let from=start;from<=end;){
  const last=unit==='day'?from:unit==='week'?addDays(from,(7-new Date(from+'T00:00:00Z').getUTCDay())%7):addDays(new Date(Date.UTC(Number(from.slice(0,4)),Number(from.slice(5,7)),1)).toISOString().slice(0,10),-1);
  const to=last>end?end:last;slots.push({from,to});from=addDays(to,1);
 }
 return {unit,total,slots};
}
// Long step histories are averaged by week or month so each bar stays readable. Weight, blood
// sugar and blood pressure are readings: every recorded day keeps its own point. Lines that
// share a graph pass all their kinds as `together`, so that they share its first day.
export function buildSeries(days:readonly WellnessDay[],metric:WellnessMetric,range:WellnessRange,today:string,together:readonly WellnessMetric[]=[metric]):Series{
 const start=rangeStart(days,range,today,together),end=periodEnd(range,today),{unit,total,slots}=slotsOf(start,end,metric==='steps'),values=inRange(days,metric,start,end),points:SeriesPoint[]=[];
 let next=0;
 for(const {from,to} of slots){
  const inside:number[]=[];
  while(next<values.length&&values[next]!.date<=to)inside.push(values[next++]!.value);
  points.push(Object.freeze({from,to,value:inside.length?mean(inside):null,recorded:inside.length}));
 }
 return Object.freeze({unit,points:Object.freeze(points),recorded:values.length,total});
}
// Readings more than this many days apart are joined by a fainter line: little is known in between.
export const LONG_GAP_DAYS=7;
export const longGap=(from:string,to:string)=>between(from,to)>LONG_GAP_DAYS;
// The only point a series draws, which no line can show, or null.
export function lonePoint({points}:Series):number|null{const drawn=points.flatMap((p,i)=>p.value===null?[]:[i]);return drawn.length===1?drawn[0]!:null;}
// Where the line from the last reading before the period crosses the period's first day.
export type Entry=Readonly<{value:number;long:boolean}>;
export function carriedIn(days:readonly WellnessDay[],metric:WellnessMetric,start:string,end:string):Entry|null{
 const before=days.filter(day=>day.date<start&&(day[metric]??null)!==null).at(-1),first=inRange(days,metric,start,end)[0];
 if(!before||!first)return null;
 const from=before[metric]!;return {value:Math.round(from+(first.value-from)*between(before.date,start)/between(before.date,first.date)),long:longGap(before.date,first.date)};
}
// Days each trend value averages, ending on its point, for daily, weekly and monthly charts.
export const TREND_DAYS={day:7,week:28,month:91} as const;
export function trendLine(days:readonly WellnessDay[],metric:WellnessMetric,series:Series):readonly (number|null)[]{
 return series.points.map(point=>{const values=inRange(days,metric,addDays(point.to,1-TREND_DAYS[series.unit]),point.to);return values.length?mean(values.map(x=>x.value)):null;});
}
// The one rule for a day's steps meeting a value: at or above it.
const reaches=(steps:number,value:number)=>steps>=value;
// The marks across the steps graph, each with the single days in the period that reached
// it. Weekly and monthly bars are averages, so they are never counted.
export const STEP_MARKS=[10000,15000,20000] as const;
export type StepMark=Readonly<{steps:number;days:number}>;
export function stepMarks(days:readonly WellnessDay[],range:WellnessRange,today:string):readonly StepMark[]{
 const values=inRange(days,'steps',rangeStart(days,range,today),periodEnd(range,today));
 return STEP_MARKS.map(steps=>({steps,days:values.filter(({value})=>reaches(value,steps)).length}));
}
// A stretch starts and ends on a day at or above the value. Days below it, or not
// recorded, are allowed while no `window` days of the stretch hold more than `breaks` of them.
export const STRETCH_RULE={window:7,breaks:2,minimum:3} as const;
export type Stretch=Readonly<{from:string;to:string;days:number;over:number}>;
export function stepStretches(days:readonly WellnessDay[],threshold:number,from:string,to:string):readonly Stretch[]{
 const found:Stretch[]=[];let start='',end='',over=0,missed:string[]=[];
 const close=()=>{if(over>=STRETCH_RULE.minimum)found.push(Object.freeze({from:start,to:end,days:between(start,end)+1,over}));};
 for(const {date:day,value} of inRange(days,'steps',from,to)){
  if(!reaches(value,threshold))continue;
  let joins=over>0;
  for(let miss=joins?addDays(end,1):day;joins&&miss<day;miss=addDays(miss,1)){
   const earliest=missed.at(-STRETCH_RULE.breaks);
   if(earliest!==undefined&&between(earliest,miss)<STRETCH_RULE.window)joins=false;else missed.push(miss);
  }
  if(!joins){close();start=day;over=0;missed=[];}
  end=day;over++;
 }
 close();return Object.freeze(found);
}
// A streak is a run of days in a row whose logged steps reach a value; unlike a stretch,
// any other day ends it. Today is still open, so it is left out until it is met. Steps often
// arrive in batches, so the current streak is read at `asOf`, the newest day that counts.
export type Streak=Readonly<{from:string;to:string;days:number}>;
export type Streaks=Readonly<{current:Streak|null;longest:Streak|null;asOf:string}>;
export function stepStreaks(days:readonly WellnessDay[],atLeast:number,today:string):Streaks{
 const logged=inRange(days,'steps',rangeStart(days,'all',today),today).filter(({date:day,value})=>day<today||reaches(value,atLeast)),asOf=logged.at(-1)?.date??addDays(today,-1);
 let last:Streak|null=null,longest:Streak|null=null;
 for(const {date:day,value} of logged){
  if(!reaches(value,atLeast))continue;
  last=last!==null&&addDays(last.to,1)===day?{from:last.from,to:day,days:last.days+1}:{from:day,to:day,days:1};
  // The newer of two equal streaks is kept.
  if(longest===null||last.days>=longest.days)longest=last;
 }
 return Object.freeze({current:last?.to===asOf?last:null,longest,asOf});
}
// The streaks to show, the person's own target first. Momentum counts days from the lowest
// step mark, so it adds nothing to a target at or under that. `share` is its part of the target.
export type StreakRule=Readonly<{kind:'target'|'momentum';steps:number;share:number|null}>;
export function streakRules(target:number|null):readonly StreakRule[]{
 const own:readonly StreakRule[]=target===null?[]:[{kind:'target',steps:target,share:null}],steps=STEP_MARKS[0];
 if(target!==null&&target<=steps)return own;
 // Never 100%: a target just above the mark is not yet met by it.
 return [...own,{kind:'momentum',steps,share:target===null?null:Math.min(99,Math.round(100*steps/target))}];
}
// Colour coding: a general guide, not medical advice. The cut-offs are kept only
// here. BMI uses the Indian and Asian cut-offs.
export const BMI_LIMITS={healthy:18.5,overweight:23,obese:25} as const;
export type Rating=Readonly<{level:'good'|'caution'|'poor';label:string}>;
export function rateBmi(bmi:number):Rating{
 if(bmi<BMI_LIMITS.healthy)return {level:'caution',label:'Underweight'};
 if(bmi<BMI_LIMITS.overweight)return {level:'good',label:'Healthy'};
 return bmi<BMI_LIMITS.obese?{level:'caution',label:'Overweight'}:{level:'poor',label:'Obese'};
}
export const rateWeight=(weightG:number,heightMm:number)=>rateBmi(bmiOf(weightG,heightMm));
// Blood sugar in mg/dL: the value each band starts at. PP is two hours after a meal. RBS is
// taken at any time, whatever was eaten, and uses the same bands.
// Fasting allows 10% over the 100 mg/dL guide: up to 110 is normal.
const AFTER_MEAL={low:70,raised:140,slight:200,high:250,veryHigh:300} as const;
export const SUGAR_LIMITS={fbs:{low:70,raised:111,slight:126,high:180,veryHigh:250},pp:AFTER_MEAL,rbs:AFTER_MEAL} as const;
export type Sugar=keyof typeof SUGAR_LIMITS;
export const SUGAR=[{metric:'fbs',name:'FBS',full:'Fasting (FBS)'},{metric:'pp',name:'PP',full:'Post meal (PP)'},{metric:'rbs',name:'RBS',full:'Random (RBS)'}] as const;
// Blood pressure in mmHg. Low is under either number; the other bands start at either.
export const PRESSURE_LIMITS={low:{systolic:90,diastolic:60},raised:{systolic:130,diastolic:85},slight:{systolic:140,diastolic:90},high:{systolic:160,diastolic:100},veryHigh:{systolic:180,diastolic:110}} as const;
// The profile's own ranges, by the names it stores them under.
export type Own=Readonly<{rbsRange?:SugarRange;ranges?:OwnRanges}>;
const LOW:Rating={level:'caution',label:'Low'},RAISED:Rating={level:'caution',label:'A little raised'},HIGH:Rating={level:'poor',label:'High'},VERY_HIGH:Rating={level:'poor',label:'Very high'};
// The general words, highest first, so a raised number outweighs a low one. `inside` is the
// word against an own range: it takes the place of only "A little raised" and "Normal".
function grade(from:(band:'raised'|'slight'|'high'|'veryHigh')=>boolean,low:boolean,inside:Rating|null):Rating{
 if(from('veryHigh'))return VERY_HIGH;
 if(from('high'))return HIGH;
 if(from('slight'))return {level:'caution',label:'Slightly high'};
 if(!inside&&from('raised'))return RAISED;
 return low?LOW:inside??{level:'good',label:'Normal'};
}
function rateInside(above:boolean,below:boolean):Rating{
 if(above)return {level:'caution',label:'Above range'};
 return below?{level:'caution',label:'Below range'}:{level:'good',label:'Good'};
}
export function rateSugar(value:number,metric:Sugar,own:Own={}):Rating{
 const range=metric==='rbs'?own.rbsRange:own.ranges?.[metric],inside=range?rateInside(value>range.high,value<range.low):null;
 const limit=SUGAR_LIMITS[metric];
 return grade(band=>value>=limit[band],value<limit.low,inside);
}
// A random reading that is a little raised may only follow a meal, so it says so.
export const afterEating=(value:number,own:Own):string|undefined=>rateSugar(value,'rbs',own)===RAISED?SUGAR_LIMITS.rbs.raised+' to '+(SUGAR_LIMITS.rbs.slight-1)+' can be normal soon after eating.':undefined;
// The higher band of the two numbers counts.
export function ratePressure(systolic:number,diastolic:number,own:Own={}):Rating{
 const limits=PRESSURE_LIMITS,range=own.ranges?.bp,inside=range?rateInside(systolic>range.systolic.high||diastolic>range.diastolic.high,systolic<range.systolic.low||diastolic<range.diastolic.low):null;
 return grade(band=>systolic>=limits[band].systolic||diastolic>=limits[band].diastolic,systolic<limits.low.systolic||diastolic<limits.low.diastolic,inside);
}
// The newest pressure, whatever its age. `alone`: it is outside the good band and nothing else
// was read in the 7 days ending on its date; two readings taken together are not alone.
// `again`: it is very high and from today or yesterday, so measuring again is still useful.
export type LatestPressure=Readonly<{date:string;systolic:number;diastolic:number;alone:boolean;again:boolean}>;
export function latestPressure(days:readonly WellnessDay[],today:string,own:Own={}):LatestPressure|null{
 const day=days.filter(({systolic})=>systolic!==undefined).at(-1);if(!day)return null;
 const {date,systolic,diastolic}=day,rating=ratePressure(systolic!,diastolic!,own),read=days.filter(x=>x.date>=addDays(date,-6)&&x.date<=date).flatMap(everyReading).flatMap(({bp})=>bp??[]).length;
 return Object.freeze({date,systolic:systolic!,diastolic:diastolic!,alone:rating.level!=='good'&&rating!==VERY_HIGH&&read===1,again:rating===VERY_HIGH&&date>=addDays(today,-1)});
}
// Centimetres with at most one decimal, stored as millimetres.
export function parseHeight(text:string):number|null{const s=text.trim();if(!/^\d{2,3}(?:\.\d)?$/.test(s))return null;const mm=Math.round(Number(s)*10);return mm>=HEIGHT_MM.min&&mm<=HEIGHT_MM.max?mm:null;}
// The two typed ends of a person's own range: both, or neither for no range.
export type TypedRange=Readonly<{range:SugarRange|null;error:string}>;
export function parseRange(low:string,high:string,{min,max}:Readonly<{min:number;max:number}>,name:string):TypedRange{
 const typed=[low.trim(),high.trim()],refuse=(error:string)=>({range:null,error});
 if(typed.every(end=>!end))return {range:null,error:''};
 if(typed.some(end=>!end))return refuse('Enter both the lowest and the highest good '+name+', or neither.');
 if(!typed.every(end=>/^\d{2,3}$/.test(end)&&Number(end)>=min&&Number(end)<=max))return refuse('Enter the good '+name+' values as whole numbers from '+min+' to '+max+'.');
 const range={low:Number(typed[0]),high:Number(typed[1])};
 return range.low<range.high?{range,error:''}:refuse('The lowest good '+name+' must be lower than the highest.');
}
export const parseSugarRange=(low:string,high:string)=>parseRange(low,high,RBS_RANGE,'RBS');
// Blood pressure is one reading, so its range needs all four numbers, or none.
export function parsePressureRange(systolic:readonly [string,string],diastolic:readonly [string,string]):Readonly<{range:PressureRange|null;error:string}>{
 const upper=parseRange(...systolic,RANGE_LIMITS.systolic,'upper blood pressure'),lower=parseRange(...diastolic,RANGE_LIMITS.diastolic,'lower blood pressure'),error=upper.error||lower.error;
 if(error)return {range:null,error};
 if(upper.range&&lower.range)return {range:{systolic:upper.range,diastolic:lower.range},error:''};
 return {range:null,error:upper.range||lower.range?'Enter the good range for both blood pressure numbers, or for neither.':''};
}
export const formatRange=({low,high}:SugarRange)=>low+' to '+high+' mg/dL';
export const formatPressureRange=({systolic,diastolic}:PressureRange)=>systolic.low+'/'+diastolic.low+' to '+systolic.high+'/'+diastolic.high+' mmHg';
// Plain arithmetic over recorded days only.
export function summarise(days:readonly WellnessDay[],metric:WellnessMetric,range:WellnessRange,today:string):Summary{
 const values=inRange(days,metric,rangeStart(days,range,today),periodEnd(range,today)),latest=values.at(-1)??null;
 return Object.freeze({latest,average:values.length?mean(values.map(x=>x.value)):null,recorded:values.length});
}
// Even, round axis marks. Steps start at zero; weight frames the recorded values.
export function axisTicks(points:readonly SeriesPoint[],metric:WellnessMetric,include:readonly number[]=[]):readonly number[]{
 const values=points.flatMap(p=>p.value===null?[]:[p.value]);if(!values.length)return [];
 const low=metric==='steps'?0:Math.min(...values,...include),high=Math.max(...values,...include,metric==='steps'?100:0),rough=Math.max((high-low)/3,metric==='steps'?25:metric==='weightG'?200:5),power=10**Math.floor(Math.log10(rough)),step=[1,2,2.5,5,10].map(n=>n*power).find(n=>n>=rough)!;
 const ticks:number[]=[];for(let at=Math.floor(low/step)*step;;at+=step){ticks.push(at);if(at>=high)break;}
 return ticks.length>1?ticks:[...ticks,ticks[0]!+step];
}
// Centre of point i of `count`, as a percentage of the plot width. Bars, points,
// guides and dates all use it, so a date always sits under what it names.
export const chartX=(i:number,count:number)=>100*(i+.5)/count;
// Every date up to a week; longer views name the first, the last and a few between.
export function dateMarks(count:number):readonly number[]{if(count<=7)return Array.from({length:count},(_,i)=>i);return Array.from({length:5},(_,i)=>Math.round(i*(count-1)/4));}
// Two short lines, so that a week of dates fits on a phone.
export function axisDate(day:string,unit:Series['unit'],withYear:boolean):readonly [string,string]{
 const part=(options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
 if(unit==='month')return [part({month:'short'}),part({year:'numeric'})];
 return withYear?[part({day:'numeric',month:'short'}),part({year:'numeric'})]:[part({day:'numeric'}),part({month:'short'})];
}
// The value above a chart: the last reading of the period, with its date. Averages stand together above the charts.
export const headline=({latest}:Summary):Readonly<{value:number;note:string}>|null=>latest&&{value:latest.value,note:formatDay(latest.date)};
// What was recorded in the period, each measure averaged over its own recorded days. Always over the
// days themselves, never over the weekly or monthly averages that a long graph draws.
export type PeriodAverage=Readonly<{name:string;value:string;recorded:number}>;
export function periodAverages(days:readonly WellnessDay[],range:WellnessRange,today:string):readonly PeriodAverage[]{
 const one=(name:string,metric:WellnessMetric,show:(average:number)=>string):readonly PeriodAverage[]=>{const {average,recorded}=summarise(days,metric,range,today);return average===null?[]:[{name,value:show(average),recorded}];};
 const lower=summarise(days,'diastolic',range,today).average;
 return [...one('Steps a day','steps',steps=>steps.toLocaleString('en-GB')),...one('Weight','weightG',grams=>formatValue(grams,'weightG')),...SUGAR.flatMap(({metric,full})=>one(full,metric,value=>formatValue(value,metric))),...one('Blood pressure','systolic',upper=>formatPressure(upper,lower!))];
}
export function parseWeight(text:string):number|null{const s=text.trim();if(!/^\d{1,3}(?:\.\d{1,3})?$/.test(s))return null;const grams=Math.round(Number(s)*1000);return validValue('weightG',grams)?grams:null;}
export function parseSteps(text:string):number|null{const s=text.trim();if(!/^\d{1,7}$/.test(s))return null;const steps=Number(s);return validValue('steps',steps)?steps:null;}
export const kilograms=(grams:number)=>(grams/1000).toLocaleString('en-GB',{maximumFractionDigits:2});
export function parseReading(text:string,metric:Vital):number|null{const s=text.trim();if(!/^\d{1,4}$/.test(s))return null;const value=Number(s);return validReading(metric,value)?value:null;}
const UNITS_OF:Readonly<Record<Vital,string>>={fbs:'mg/dL',pp:'mg/dL',rbs:'mg/dL',systolic:'mmHg',diastolic:'mmHg'};
export const formatValue=(value:number,metric:WellnessMetric)=>metric==='weightG'?kilograms(value)+' kg':metric==='steps'?value.toLocaleString('en-GB')+(value===1?' step':' steps'):value.toLocaleString('en-GB')+' '+UNITS_OF[metric];
export const TAG_NAMES:Readonly<Record<Tag,string>>={fasting:'Fasting','after-meal':'After meal','poor-sleep':'Poor sleep',medicine:'Medicine taken',unwell:'Unwell',exercise:'Exercise'};
export const formatPressure=(systolic:number,diastolic:number)=>systolic+'/'+diastolic+' mmHg';
export const formatDay=(day:string,year=true)=>date(day)?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',...(year?{year:'numeric' as const}:{}),timeZone:'UTC'}).format(new Date(day+'T00:00:00Z')):'';
// Two days and all between them. The first has its year only when that is another one.
export const formatSpan=(from:string,to:string)=>from===to?formatDay(to):formatDay(from,from.slice(0,4)!==to.slice(0,4))+' to '+formatDay(to);
export const formatPoint=(point:Pick<SeriesPoint,'from'|'to'>,unit:Series['unit'])=>unit==='month'?new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(point.from+'T00:00:00Z')):unit==='week'&&point.from!==point.to?formatDay(point.from,false)+' to '+formatDay(point.to):formatDay(point.from);
