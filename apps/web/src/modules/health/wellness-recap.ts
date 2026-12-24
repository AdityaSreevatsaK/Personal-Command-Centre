// Seven days of records against what came before, one block per kind, from fixed rules. The
// blocks name real values and compare them. They never praise, blame, explain or advise.
import {averagePressure,everyReading} from '../../../../api/src/modules/health/wellness-log';
import type {SugarRange,WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays,formatDay,formatPressure,formatValue,summarise,type Own} from './wellness-series';
// Fewer logged days than this in either week are too few to compare step averages.
const COMPARABLE_DAYS=4;
// Step averages closer than this are called about the same.
const SAME_STEPS=150;
const SUGARS=[{metric:'fbs',name:'Fasting (FBS)',word:'fasting'},{metric:'pp',name:'Post meal (PP)',word:'post meal'},{metric:'rbs',name:'Random (RBS)',word:'random'}] as const;
// `label` says what the value is, `change` compares it, and `notes` hold what else is worth a line.
export type RecapBlock=Readonly<{name:string;label:string;value:string;change:string;notes:readonly string[]}>;
export type Recap=Readonly<{from:string;to:string;blocks:readonly RecapBlock[]}>;
const steps=(value:number)=>value.toLocaleString('en-GB');
const joined=(parts:readonly string[])=>parts.length<2?parts.join(''):parts.slice(0,-1).join(', ')+' and '+parts.at(-1);
const outside=(value:number,{low,high}:SugarRange)=>value<low||value>high;
const missed=(read:readonly boolean[])=>read.filter(Boolean).length+' of '+read.length;
// The last reading before the seven days, whatever its age, or else the first one in them.
function earlierDay(days:readonly WellnessDay[],has:(day:WellnessDay)=>boolean,from:string,latest:string):WellnessDay|undefined{
 const read=days.filter(day=>day.date<latest&&has(day));
 return read.filter(day=>day.date<from).at(-1)??read[0];
}
// The date of an earlier reading, with its year only when that differs.
const since=(earlier:string,latest:string)=>formatDay(earlier,earlier.slice(0,4)!==latest.slice(0,4));
function difference(now:number,before:number,metric:'weightG'|'fbs'|'pp'|'rbs',when:string):string{
 const gap=now-before;
 return gap===0?'The same as on '+when:formatValue(Math.abs(gap),metric)+(gap>0?' more':' less')+' than on '+when;
}
function stepsBlock(days:readonly WellnessDay[],from:string,to:string):RecapBlock|null{
 const now=summarise(days,'steps',7,to),before=summarise(days,'steps',7,addDays(from,-1));
 if(!now.latest)return null;
 const gap=now.average!-before.average!,logged=now.recorded+' of 7 days logged';
 const change=now.recorded<COMPARABLE_DAYS?'Too few days logged to compare':before.recorded<COMPARABLE_DAYS?'Too few days logged the week before to compare':Math.abs(gap)<SAME_STEPS?'About the same as the week before':steps(Math.abs(gap))+(gap>0?' more':' fewer')+' a day than the week before';
 return {name:'Steps',label:now.recorded===1?formatDay(now.latest.date,false):'Daily average',value:steps(now.average!),change,notes:now.recorded<7?[logged]:[]};
}
// Weight is never averaged: the change is between two real readings.
function weightBlock(days:readonly WellnessDay[],from:string,to:string):RecapBlock|null{
 const {latest}=summarise(days,'weightG',7,to);
 if(!latest)return null;
 const earlier=earlierDay(days,day=>day.weightG!==null,from,latest.date);
 return {name:'Weight',label:formatDay(latest.date,false),value:formatValue(latest.value,'weightG'),change:earlier?difference(latest.value,earlier.weightG!,'weightG',since(earlier.date,latest.date)):'No earlier weight to compare',notes:[]};
}
// A pressure taken twice counts once against the range, by its average.
function pressureBlock(days:readonly WellnessDay[],week:readonly WellnessDay[],from:string,to:string,{ranges}:Own):RecapBlock|null{
 const upper=summarise(days,'systolic',7,to),lower=summarise(days,'diastolic',7,to),bp=ranges?.bp;
 if(!upper.latest||!lower.latest)return null;
 const {date}=upper.latest,earlier=earlierDay(days,day=>day.systolic!==undefined,from,date);
 const read=bp?week.flatMap(everyReading).flatMap(({bp:pairs})=>{if(!pairs)return [];const [high,low]=averagePressure(pairs);return [outside(high,bp.systolic)||outside(low,bp.diastolic)];}):[];
 return {name:'Blood pressure',label:formatDay(date,false),value:formatPressure(upper.latest.value,lower.latest.value),change:earlier?'Was '+earlier.systolic+'/'+earlier.diastolic+' on '+since(earlier.date,date):'No earlier reading to compare',notes:[
  ...(upper.recorded>1?['Average '+upper.average+'/'+lower.average+' over '+upper.recorded+' logged days']:[]),
  ...(read.length?[missed(read)+(read.length===1?' reading':' readings')+' outside your range']:[])]};
}
// The kinds of blood sugar cannot be compared with each other, so the newest one leads the
// block, fasting first on the same day, and each of the others has a line of its own.
function sugarBlock(days:readonly WellnessDay[],week:readonly WellnessDay[],from:string,to:string,{rbsRange,ranges}:Own):RecapBlock|null{
 const kinds=SUGARS.flatMap(({metric,name,word})=>{const {latest,average,recorded}=summarise(days,metric,7,to);return latest?[{metric,name,word,latest,average,recorded}]:[];}).sort((x,y)=>x.latest.date<y.latest.date?1:x.latest.date>y.latest.date?-1:0),lead=kinds[0];
 if(!lead)return null;
 const {metric,latest}=lead,earlier=earlierDay(days,day=>day[metric]!==undefined,from,latest.date),readings=week.flatMap(everyReading);
 const counted=SUGARS.flatMap(({metric:kind,word})=>{const range=kind==='rbs'?rbsRange:ranges?.[kind],read=range?readings.flatMap(reading=>{const value=reading[kind];return value===undefined?[]:[outside(value,range)];}):[];return read.length?[{word,read}]:[];});
 return {name:'Blood sugar',label:lead.name+', '+formatDay(latest.date,false),value:formatValue(latest.value,metric),change:earlier?difference(latest.value,earlier[metric]!,metric,since(earlier.date,latest.date)):'No earlier '+lead.word+' reading to compare',notes:[
  ...(lead.recorded>1?['Average '+lead.average+' over '+lead.recorded+' logged days']:[]),
  ...kinds.slice(1).map(kind=>kind.name+' '+kind.latest.value+' on '+formatDay(kind.latest.date,false)),
  ...(counted.length?[joined(counted.map(({word,read})=>missed(read)+' '+word))+(counted.length===1&&counted[0]!.read.length===1?' reading':' readings')+' outside your '+(counted.length===1?'range':'ranges')]:[])]};
}
// The seven days ending on `to`. A kind with nothing recorded in them has no block.
export function weekRecap(days:readonly WellnessDay[],to:string,own:Own={}):Recap{
 const from=addDays(to,-6),week=days.filter(day=>day.date>=from&&day.date<=to);
 const blocks=[stepsBlock(days,from,to),weightBlock(days,from,to),pressureBlock(days,week,from,to,own),sugarBlock(days,week,from,to,own)].filter(block=>block!==null);
 return Object.freeze({from,to,blocks});
}
