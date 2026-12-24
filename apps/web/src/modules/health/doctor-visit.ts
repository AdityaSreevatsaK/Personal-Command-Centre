// What the doctor visit page prints: every reading in the chosen dates and a summary
// of them. Pure functions; nothing here is stored or sent.
import {averagePressure,everyReading} from '../../../../api/src/modules/health/wellness-log';
import type {MedicalRecord,Medicine,Sitting,WellnessDay,WellnessMetric} from '../../../../api/src/modules/health/wellness';
import {date} from '../../../../api/src/modules/health/domain';
import {formatDay,formatPressureRange,kilograms,TAG_NAMES,type Own} from './wellness-series';
export type Topic='pressure'|'sugar'|'weight'|'steps';
export type SummaryRow=Readonly<{name:string;readings:number;days:number;latest:string;average:string;lowest:string;highest:string}>;
export type Report=Readonly<{summary:readonly SummaryRow[];twice:boolean;columns:readonly string[];rows:readonly Readonly<{date:string;cells:readonly string[]}>[]}>;
// One printed line: a reading, or steps, which are the total of a day.
type Line=Sitting&Readonly<{steps?:number|null}>;
type Dated=Readonly<{date:string;line:Line}>;
type Column=Readonly<{topic:Topic;title:string;cell:(line:Line)=>string;measures:readonly Readonly<{metric:WellnessMetric;name:string}>[]}>;
const plain=(value:number|null|undefined)=>value==null?'':value.toLocaleString('en-GB'),weight=(value:number|null|undefined)=>value==null?'':kilograms(value);
const sugar=(metric:'fbs'|'pp'|'rbs',short:string,name:string):Column=>({topic:'sugar',title:short+' (mg/dL)',cell:line=>plain(line[metric]),measures:[{metric,name:name+' (mg/dL)'}]});
const COLUMNS:readonly Column[]=[
 {topic:'pressure',title:'BP (mmHg)',cell:({bp})=>bp?bp.map(pair=>pair.join('/')).join(', ')+(bp.length>1?' (average '+averagePressure(bp).join('/')+')':''):'',measures:[{metric:'systolic',name:'Blood pressure, upper (mmHg)'},{metric:'diastolic',name:'Blood pressure, lower (mmHg)'}]},
 sugar('fbs','FBS','Fasting sugar, FBS'),sugar('pp','PP','Post meal sugar, PP'),sugar('rbs','RBS','Random sugar, RBS'),
 {topic:'weight',title:'Weight (kg)',cell:line=>weight(line.weightG),measures:[{metric:'weightG',name:'Weight (kg)'}]},
 {topic:'steps',title:'Steps a day',cell:line=>plain(line.steps),measures:[{metric:'steps',name:'Steps a day'}]}];
const mean=(values:readonly number[])=>Math.round(values.reduce((a,b)=>a+b,0)/values.length);
function valuesOf(line:Line,metric:WellnessMetric):readonly number[]{
 if(metric==='systolic'||metric==='diastolic')return (line.bp??[]).map(([upper,lower])=>metric==='systolic'?upper:lower);
 const value=line[metric]??null;return value===null?[]:[value];
}
// Every number read counts, so lowest and highest cover them all. The latest is the last line
// of the table, with a pressure taken twice as its average.
function summaryRow(lines:readonly Dated[],metric:WellnessMetric,name:string):SummaryRow{
 const read=lines.flatMap(({date,line})=>{const values=valuesOf(line,metric);return values.length?[{date,values}]:[];}),values=read.flatMap(x=>x.values),latest=read.at(-1)!,format=metric==='weightG'?weight:plain;
 // Weight is never averaged anywhere in Wellness, and one reading has no average.
 return {name,readings:values.length,days:new Set(read.map(x=>x.date)).size,latest:format(mean(latest.values))+' on '+formatDay(latest.date),average:values.length===1?'One reading':metric==='weightG'?'Not averaged':format(mean(values)),lowest:format(Math.min(...values)),highest:format(Math.max(...values))};
}
// Different things read at one time under the same tags share a line.
function shared(readings:readonly Sitting[]):readonly Sitting[]{
 const lines:Sitting[]=[];
 for(const reading of readings){
  const last=lines.at(-1),{at,tags,...values}=reading;
  if(last&&last.at===at&&last.tags.join()===tags.join()&&!Object.keys(values).some(key=>key in last))lines[lines.length-1]={...last,...values};else lines.push(reading);
 }
 return lines;
}
// Both dates are included. A column is left out only when it has no value in these dates. The
// steps of a day stand on its first line.
export function visitReport(days:readonly WellnessDay[],from:string,to:string,topics:ReadonlySet<Topic>):Report{
 const chosen=COLUMNS.filter(({topic})=>topics.has(topic)),printed=(line:Line)=>chosen.some(({cell})=>cell(line)!=='');
 const lines=days.filter(({date})=>date>=from&&date<=to).flatMap((day):readonly Dated[]=>{
  const [first={at:null,tags:[]},...others]=shared(everyReading(day)).filter(printed);
  return [{...first,steps:day.steps},...others].filter(printed).map(line=>({date:day.date,line}));
 });
 const columns=chosen.filter(({cell})=>lines.some(({line})=>cell(line)!=='')),timed=lines.some(({line})=>line.at!==null),tagged=lines.some(({line})=>line.tags.length>0);
 return {summary:columns.flatMap(({measures})=>measures.map(({metric,name})=>summaryRow(lines,metric,name))),twice:columns.some(({topic})=>topic==='pressure')&&lines.some(({line})=>(line.bp?.length??0)>1),
  columns:[...(timed?['Time']:[]),...columns.map(({title})=>title),...(tagged?['Tags']:[])],
  rows:lines.map(({date,line})=>({date,cells:[...(timed?[line.at??'']:[]),...columns.map(({cell})=>cell(line)),...(tagged?[line.tags.map(tag=>TAG_NAMES[tag]).join(', ')]:[])]}))};
}
// The person's own ranges for what is printed, in one line, or nothing when none is set.
export function ownRangesLine({rbsRange,ranges}:Own,topics:ReadonlySet<Topic>):string{
 const sugars=topics.has('sugar')?([['FBS',ranges?.fbs],['PP',ranges?.pp],['RBS',rbsRange]] as const).flatMap(([name,range])=>range?[name+' '+range.low+' to '+range.high]:[]):[];
 const parts=[...(sugars.length?[sugars.join(', ')+' mg/dL']:[]),...(ranges?.bp&&topics.has('pressure')?['BP '+formatPressureRange(ranges.bp)]:[])];
 return parts.length?'Own ranges, set by the person: '+parts.join('; ')+'.':'';
}
// Active medicines, and those that were stopped on or after the first of these dates.
export const visitMedicines=(records:readonly MedicalRecord<Medicine>[],from:string,to:string):readonly Medicine[]=>
 records.map(({data})=>data).filter(({status,start,end})=>(start===null||start<=to)&&(status==='active'||end!==null&&end>=from)).sort((a,b)=>a.name.localeCompare(b.name));
export const visitDatesError=(from:string,to:string,today:string)=>!date(from)||!date(to)?'Choose both dates.':from>to?'“From” must be on or before “To”.':to>today?'“To” cannot be in the future.':'';
// The printed area of an A4 page inside 12 mm margins, in CSS pixels at 96 to the inch.
export const PAGE={width:703,height:1031} as const;
// A piece of the sheet that is never split across pages. `keep` ties it to the next piece, as
// for a heading. `repeat` is the height of the table header printed again above it on a new page.
export type Piece=Readonly<{top:number;bottom:number;keep:boolean;repeat:number}>;
export function countPages(pieces:readonly Piece[],height:number=PAGE.height):number{
 let pages=1,end=height,start:number|null=null;
 for(const {top,bottom,keep,repeat} of pieces){
  start??=top;
  if(keep)continue;
  if(bottom>end){pages++;end=start+height-repeat;}
  start=null;
 }
 return pages;
}
