// What the doctor visit page prints: every recorded value in the chosen dates and a summary
// of them. Pure functions; nothing here is stored or sent.
import type {MedicalRecord,Medicine,WellnessDay,WellnessMetric} from '../../../../api/src/modules/health/wellness';
import {date} from '../../../../api/src/modules/health/domain';
import {formatDay,kilograms} from './wellness-series';
export type Topic='pressure'|'sugar'|'weight'|'steps';
export type SummaryRow=Readonly<{name:string;days:number;latest:string;average:string;lowest:string;highest:string}>;
export type Report=Readonly<{summary:readonly SummaryRow[];columns:readonly string[];rows:readonly Readonly<{date:string;cells:readonly string[]}>[]}>;
type Column=Readonly<{topic:Topic;title:string;cell:(day:WellnessDay)=>string;measures:readonly Readonly<{metric:WellnessMetric;name:string}>[]}>;
const plain=(value:number|null|undefined)=>value==null?'':value.toLocaleString('en-GB'),weight=(value:number|null|undefined)=>value==null?'':kilograms(value);
const sugar=(metric:'fbs'|'pp'|'rbs',short:string,name:string):Column=>({topic:'sugar',title:short+' (mg/dL)',cell:day=>plain(day[metric]),measures:[{metric,name:name+' (mg/dL)'}]});
const COLUMNS:readonly Column[]=[
 {topic:'pressure',title:'BP (mmHg)',cell:day=>day.systolic===undefined?'':day.systolic+'/'+day.diastolic,measures:[{metric:'systolic',name:'Blood pressure, upper (mmHg)'},{metric:'diastolic',name:'Blood pressure, lower (mmHg)'}]},
 sugar('fbs','FBS','Fasting sugar, FBS'),sugar('pp','PP','Post meal sugar, PP'),sugar('rbs','RBS','Random sugar, RBS'),
 {topic:'weight',title:'Weight (kg)',cell:day=>weight(day.weightG),measures:[{metric:'weightG',name:'Weight (kg)'}]},
 {topic:'steps',title:'Steps',cell:day=>plain(day.steps),measures:[{metric:'steps',name:'Steps a day'}]}];
function summaryRow(days:readonly WellnessDay[],metric:WellnessMetric,name:string):SummaryRow{
 const read=days.flatMap(day=>{const value=day[metric]??null;return value===null?[]:[{date:day.date,value}];}),values=read.map(x=>x.value),latest=read.at(-1)!,format=metric==='weightG'?weight:plain;
 // Weight is never averaged anywhere in Wellness, and one reading has no average.
 return {name,days:read.length,latest:format(latest.value)+' on '+formatDay(latest.date),average:read.length===1?'One reading':metric==='weightG'?'Not averaged':format(Math.round(values.reduce((a,b)=>a+b,0)/values.length)),lowest:format(Math.min(...values)),highest:format(Math.max(...values))};
}
// Both dates are included. A column is left out only when it has no value in these dates.
export function visitReport(days:readonly WellnessDay[],from:string,to:string,topics:ReadonlySet<Topic>):Report{
 const inside=days.filter(day=>day.date>=from&&day.date<=to),columns=COLUMNS.filter(({topic,cell})=>topics.has(topic)&&inside.some(day=>cell(day)!==''));
 const rows=inside.map(day=>({date:day.date,cells:columns.map(({cell})=>cell(day))})).filter(({cells})=>cells.some(Boolean));
 return {summary:columns.flatMap(({measures})=>measures.map(({metric,name})=>summaryRow(inside,metric,name))),columns:columns.map(({title})=>title),rows};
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
