// Finds values that look like a typing slip: the wrong box, another unit or a misplaced point.
// It only decides what to ask about. It says nothing about health, and every value can still be
// saved. Pure functions: no storage, network or logging.
import {METRICS,type BodyTargets,type ImportConflict,type ImportRow,type WellnessDay,type WellnessMetric} from '../../../../api/src/modules/health/wellness';
import type {PacerIssue} from './pacer-import';
import {between,formatDay,formatValue} from './wellness-series';
export type OddField=WellnessMetric|keyof BodyTargets;
export type Odd=Readonly<{field:OddField;text:string}>;
type Past=Readonly<{date:string;value:number}>;
type Span=Readonly<{low:number;high:number}>;
// A value is quiet when it is like any of the three saved values nearest to its date, so one
// earlier slip does not make the next true value look odd. Weight is alike within 10%, plus 10%
// for every further 60 days, and always within 2 kg, which leaves room for a growing child.
// Otherwise the wide bounds in USUAL decide. Sugar is also odd at under half the lowest or over
// twice the highest of the ten nearest, once there are five. Ordinary days never come close.
const USUAL:Readonly<Record<WellnessMetric,Span>>={weightG:{low:15000,high:200000},steps:{low:0,high:50000},fbs:{low:40,high:400},pp:{low:40,high:400},rbs:{low:40,high:400},systolic:{low:70,high:220},diastolic:{low:40,high:130}};
const ALIKE={steps:1.5,fbs:1.5,pp:1.5,rbs:1.5,systolic:1.15,diastolic:1.15} as const;
const HEIGHT:Span={low:900,high:2100},FEW_STEPS=300,FEWEST_TARGET_STEPS=100,CLOSEST=3,NEAREST=10,GRAMS_PER_POUND=453.59237;
const NAMES:Readonly<Record<WellnessMetric,string>>={weightG:'weight',steps:'step count',fbs:'fasting sugar',pp:'after-meal sugar',rbs:'random sugar',systolic:'upper blood pressure',diastolic:'lower blood pressure'};
const outside=(value:number,{low,high}:Span)=>value<low||value>high;
const within=(value:number,past:number,ratio:number)=>value<=past*ratio&&value*ratio>=past;
const likeWeight=(grams:number,past:Past,day:string)=>Math.abs(grams-past.value)<=2000||within(grams,past.value,1+.1*Math.max(1,Math.abs(between(past.date,day))/60));
const pastOf=(days:readonly WellnessDay[],metric:WellnessMetric):readonly Past[]=>days.flatMap(day=>{const value=day[metric]??null;return value===null?[]:[{date:day.date,value}];});
// The saved values closest to a day, closest first; of two equally close, the earlier one.
function nearest(past:readonly Past[],day:string,count:number):readonly Past[]{
 let low=0,high=past.length;
 while(low<high){const middle=(low+high)>>1;if(past[middle]!.date<=day)low=middle+1;else high=middle;}
 const found:Past[]=[];
 for(let before=low-1,after=low;found.length<count;){
  const earlier=past[before],later=past[after];
  if(earlier&&(!later||between(earlier.date,day)<=between(day,later.date))){found.push(earlier);before--;}
  else if(later){found.push(later);after++;}
  else break;
 }
 return found;
}
// The saved weight that a number of steps, or centimetres, repeats, if any.
const repeats=(value:number,below:number,weights:readonly Past[])=>value>0&&value<below?weights.find(weight=>likeWeight(value*1000,weight,weight.date)):undefined;
// `near` holds the nearest saved values of the same kind, and `weights` the nearest saved weights.
function isOdd(metric:WellnessMetric,value:number,day:string,near:readonly Past[],weights:readonly Past[]):boolean{
 const closest=near.slice(0,CLOSEST);
 if(metric==='weightG')return closest.length?!closest.some(past=>likeWeight(value,past,day)):outside(value,USUAL.weightG);
 if(closest.some(past=>within(value,past.value,ALIKE[metric])))return false;
 if(outside(value,USUAL[metric]))return true;
 if(metric==='steps')return repeats(value,FEW_STEPS,weights)!==undefined;
 if(metric==='systolic'||metric==='diastolic'||near.length<5)return false;
 const values=near.map(past=>past.value);
 return value*2<Math.min(...values)||value>2*Math.max(...values);
}
function savedText(metric:WellnessMetric,{date,value}:Past,day:string){
 const shown=formatValue(value,metric)+' on '+formatDay(date)+'.';
 return date>day?'The nearest saved '+NAMES[metric]+' is '+shown:'The last saved '+NAMES[metric]+' was '+shown;
}
const closeToWeight=(weight:Past)=>'It is close to the saved weight of '+formatValue(weight.value,'weightG')+' on '+formatDay(weight.date)+'.';
function usualText(metric:WellnessMetric){
 const {low,high}=USUAL[metric];
 if(metric==='weightG')return 'Most weights are between '+low/1000+' and '+formatValue(high,metric)+'.';
 return metric==='steps'?'Most days have fewer than '+formatValue(high,metric)+'.':'Most readings are between '+low+' and '+formatValue(high,metric)+'.';
}
// What the number would fit instead, when that is clear.
function weightFits(grams:number,like:(grams:number)=>boolean):string{
 if(like(grams/10)||like(grams*10))return ' Is the decimal point in the right place?';
 if(like(grams*GRAMS_PER_POUND/1000))return ' It may be in pounds.';
 return grams>USUAL.weightG.high&&grams%1000===0?' It may be a step count.':'';
}
function question(metric:WellnessMetric,value:number,day:string,near:readonly Past[],weights:readonly Past[]):string{
 const [closest]=near,reason=closest?savedText(metric,closest,day):usualText(metric);
 if(metric==='steps'){const repeated=repeats(value,FEW_STEPS,weights);return 'Steps '+value.toLocaleString('en-GB')+'? '+(repeated?closeToWeight(repeated):reason);}
 const fits=metric==='weightG'?weightFits(value,grams=>near.slice(0,CLOSEST).some(past=>likeWeight(grams,past,day))):metric!=='systolic'&&metric!=='diastolic'&&value<USUAL[metric].low?' It may be in mmol/L; this box takes mg/dL.':'';
 return NAMES[metric].charAt(0).toUpperCase()+NAMES[metric].slice(1)+' '+formatValue(value,metric)+'? '+reason+fits;
}
// `replacing`: the values take the place of that day's own, as in the day form. Those are then
// not compared with, and a value that is already saved is not asked about.
export function oddValues(days:readonly WellnessDay[],day:string,values:Readonly<Partial<Record<WellnessMetric,number|null>>>,replacing:boolean):readonly Odd[]{
 const saved=replacing?days.find(x=>x.date===day):undefined,others=saved?days.filter(x=>x!==saved):days,weights=nearest(pastOf(days,'weightG'),day,CLOSEST);
 return METRICS.flatMap(metric=>{
  const value=values[metric]??null;if(value===null||value===(saved?.[metric]??null))return [];
  const near=nearest(pastOf(others,metric),day,NEAREST);
  return isOdd(metric,value,day,near,weights)?[{field:metric,text:question(metric,value,day,near,weights)}]:[];
 });
}
// Height and targets. A target weight may be far from today's weight, but not half or 1.5 times it.
export function oddTargets(days:readonly WellnessDay[],saved:BodyTargets,typed:BodyTargets):readonly Odd[]{
 const odd:Odd[]=[],weights=pastOf(days,'weightG').slice(-1),[weight]=weights,{heightMm,targetWeightG,targetSteps}=typed;
 if(heightMm!==null&&heightMm!==saved.heightMm){
  const repeated=repeats(heightMm/10,120,weights);
  if(repeated||(saved.heightMm===null?outside(heightMm,HEIGHT):!within(heightMm,saved.heightMm,1.15)))
   odd.push({field:'heightMm',text:'Height '+heightMm/10+' cm? '+(repeated?closeToWeight(repeated):(saved.heightMm===null?'Most heights are between '+HEIGHT.low/10+' and '+HEIGHT.high/10+' cm.':'The saved height is '+saved.heightMm/10+' cm.')+(heightMm<HEIGHT.low?' It may be in inches.':''))});
 }
 if(targetWeightG!==null&&targetWeightG!==saved.targetWeightG){
  const fits=(grams:number)=>!!weight&&grams*2>=weight.value&&grams<=weight.value*1.5;
  if(weight?!fits(targetWeightG):outside(targetWeightG,USUAL.weightG))
   odd.push({field:'targetWeightG',text:'Target weight '+formatValue(targetWeightG,'weightG')+'? '+(weight?savedText('weightG',weight,weight.date):usualText('weightG'))+weightFits(targetWeightG,fits)});
 }
 if(targetSteps!==null&&targetSteps!==saved.targetSteps){
  const repeated=repeats(targetSteps,FEW_STEPS,weights);
  if(repeated||targetSteps<FEWEST_TARGET_STEPS||targetSteps>USUAL.steps.high)
   odd.push({field:'targetSteps',text:'Target steps '+targetSteps.toLocaleString('en-GB')+'? '+(repeated?closeToWeight(repeated):'Most targets are between '+FEWEST_TARGET_STEPS+' and '+formatValue(USUAL.steps.high,'steps')+' a day.')});
 }
 return odd;
}
// Added to the message for a value that cannot be saved, when it clearly fits another box or unit.
export function slipHint(field:OddField,typed:string):string{
 const text=typed.trim(),plain=text.replaceAll(',',''),number=/^\d+(?:\.\d+)?$/.test(plain)?Number(plain):null,says=(what:string)=>' '+text+' looks like '+what;
 if(field==='heightMm'){
  if(/^[3-7](?:\.\d{1,2}|['’]\d{0,2}["”]?)?$/.test(text))return says('feet.');
  return number!==null&&number>=.5&&number<3?says('metres, which is '+Math.round(number*100)+' cm.'):'';
 }
 if(number===null)return '';
 if(field==='steps'||field==='targetSteps')return /^\d{2,3}\.\d{1,2}$/.test(text)?says('a weight.'):'';
 if(Number.isInteger(number)&&number>1000)return says('a step count.');
 return (field==='fbs'||field==='pp'||field==='rbs')&&number>=1&&number<40?says('mmol/L. This box takes mg/dL.'):'';
}
// Values of a file that look like slips, for its preview. Rows are compared with the saved days and
// with the rest of the file. When most of a column is odd beside what is saved, or could not be
// read, the unit or the column is the likely cause, so it is named once and its rows are not listed.
export type OddColumn=Readonly<{metric:WellnessMetric;odd:number;of:number;example:number|null}>;
export type OddImport=Readonly<{columns:readonly OddColumn[];rows:readonly ImportRow[]}>;
const UNREAD:Readonly<Partial<Record<PacerIssue['code'],WellnessMetric>>>={INVALID_WEIGHT:'weightG',INVALID_STEPS:'steps',INVALID_FBS:'fbs',INVALID_PP:'pp',INVALID_RBS:'rbs',INVALID_PRESSURE:'systolic'};
export function oddImport(saved:readonly WellnessDay[],rows:readonly ImportRow[],plan:Readonly<{days:readonly WellnessDay[];add:readonly ImportRow[];conflicts:readonly ImportConflict[]}>,issues:readonly PacerIssue[]):OddImport{
 const columns:OddColumn[]=[],odd:ImportRow[]=[],of=(list:readonly ImportRow[],metric:WellnessMetric)=>list.filter(row=>row.metric===metric);
 const check=(days:readonly WellnessDay[],metric:WellnessMetric)=>{
  const past=pastOf(days,metric),weights=pastOf(days,'weightG');
  // The row itself is among the days once the file is added to them.
  return ({date,value}:ImportRow)=>isOdd(metric,value,date,nearest(past,date,NEAREST+1).filter(x=>x.date!==date).slice(0,NEAREST),nearest(weights,date,CLOSEST));
 };
 for(const metric of METRICS){
  const added=of(plan.add,metric),unread=issues.filter(({code})=>UNREAD[code]===metric).length,alone=added.filter(check(saved,metric));
  const count=alone.length+unread,total=of(rows,metric).length-of(plan.conflicts,metric).length+unread;
  if(count>=3&&count*2>total)columns.push({metric,odd:count,of:total,example:alone[0]?.value??null});
  else odd.push(...added.filter(check(plan.days,metric)));
 }
 return {columns,rows:odd.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)};
}
