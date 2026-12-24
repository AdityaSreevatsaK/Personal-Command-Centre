// A few plain sentences about seven days of records, from fixed rules. They count, name the
// latest readings and compare. They never praise, blame, explain or advise.
import {averagePressure,everyReading} from '../../../../api/src/modules/health/wellness-log';
import type {SugarRange,WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays,formatDay,formatPressure,formatValue,kilograms,summarise,type Own} from './wellness-series';
// Fewer logged days than this in either week are too few to compare step averages.
const COMPARABLE_DAYS=4;
// Step averages closer than this are called about the same.
const SAME_STEPS=150;
const SUGARS=[['fbs','fasting (FBS)'],['pp','post meal (PP)'],['rbs','random (RBS)']] as const;
export type Recap=Readonly<{from:string;to:string;logged:number;sentences:readonly string[]}>;
const steps=(value:number)=>value.toLocaleString('en-GB');
const joined=(parts:readonly string[])=>parts.length<2?parts.join(''):parts.slice(0,-1).join(', ')+' and '+parts.at(-1);
function stepSentence(days:readonly WellnessDay[],from:string,to:string):string{
 const now=summarise(days,'steps',7,to),before=summarise(days,'steps',7,addDays(from,-1));
 const said=now.recorded===1?'Steps were '+steps(now.latest!.value)+' on '+formatDay(now.latest!.date,false):'Steps averaged '+steps(now.average!)+' a day over '+now.recorded+' logged days';
 if(now.recorded<COMPARABLE_DAYS||before.recorded<COMPARABLE_DAYS)return said+'. There are too few logged days to compare with the 7 days before.';
 const gap=now.average!-before.average!;
 return said+(Math.abs(gap)<SAME_STEPS?', about the same as in the 7 days before.':', '+steps(Math.abs(gap))+(gap>0?' more':' fewer')+' than in the 7 days before.');
}
// Weight is never averaged: the change is between two real readings, each with its date.
function weightSentence(days:readonly WellnessDay[],from:string,to:string):string{
 const weighed=days.filter(day=>day.weightG!==null&&day.date<=to),latest=weighed.at(-1)!,earlier=weighed.filter(day=>day.date<from).at(-1)??weighed.find(day=>day.date<latest.date);
 const said='The latest weight was '+kilograms(latest.weightG!)+' kg on '+formatDay(latest.date,false);
 if(!earlier)return said+'. There is no earlier weight to compare it with.';
 const change=latest.weightG!-earlier.weightG!,when=formatDay(earlier.date,earlier.date.slice(0,4)!==latest.date.slice(0,4));
 return said+(change===0?', the same as on '+when+'.':', '+kilograms(Math.abs(change))+' kg '+(change>0?'more':'less')+' than on '+when+'.');
}
function pressureSentence(days:readonly WellnessDay[],to:string):string{
 const upper=summarise(days,'systolic',7,to),lower=summarise(days,'diastolic',7,to);
 return 'The latest blood pressure was '+formatPressure(upper.latest!.value,lower.latest!.value)+' on '+formatDay(upper.latest!.date,false)+(upper.recorded>1?'; the average over '+upper.recorded+' logged days was '+formatPressure(upper.average!,lower.average!):'')+'.';
}
function sugarSentence(days:readonly WellnessDay[],to:string):string{
 const read=SUGARS.flatMap(([metric,name])=>{const {latest}=summarise(days,metric,7,to);return latest?[name+' '+formatValue(latest.value,metric)+' on '+formatDay(latest.date,false)]:[];});
 return 'The latest blood sugar was '+joined(read)+'.';
}
// Counts the readings outside each range the person has set, with a pressure taken twice as
// one reading, its average. Kinds without a range or a reading are left out.
function rangeSentences(week:readonly WellnessDay[],{rbsRange,ranges}:Own):readonly string[]{
 const readings=week.flatMap(everyReading),outside=(value:number,{low,high}:SugarRange)=>value<low||value>high,bp=ranges?.bp;
 const sugar=(metric:'fbs'|'pp'|'rbs',range:SugarRange|undefined)=>range?readings.flatMap(reading=>{const value=reading[metric];return value===undefined?[]:[outside(value,range)];}):[];
 const pressure=bp?readings.flatMap(({bp:pairs})=>{if(!pairs)return [];const [upper,lower]=averagePressure(pairs);return [outside(upper,bp.systolic)||outside(lower,bp.diastolic)];}):[];
 const kinds=([['fasting',sugar('fbs',ranges?.fbs)],['post meal',sugar('pp',ranges?.pp)],['random',sugar('rbs',rbsRange)],['blood pressure',pressure]] as const).filter(([,read])=>read.length>0);
 return kinds.length?[joined(kinds.map(([name,read])=>read.filter(Boolean).length+' of '+read.length+' '+name))+' readings were outside your '+(kinds.length===1?'range.':'ranges.')]:[];
}
// The seven days ending on `to`.
export function weekRecap(days:readonly WellnessDay[],to:string,own:Own={}):Recap{
 const from=addDays(to,-6),week=days.filter(day=>day.date>=from&&day.date<=to),count=(has:(day:WellnessDay)=>boolean)=>week.filter(has).length;
 if(!week.length)return Object.freeze({from,to,logged:0,sentences:['You logged something on 0 of 7 days, so there is nothing to sum up.']});
 const stepped=count(day=>day.steps!==null),weighed=count(day=>day.weightG!==null),pressed=count(day=>day.systolic!==undefined),sugared=count(day=>SUGARS.some(([metric])=>day[metric]!==undefined));
 const kinds=[['steps',stepped],['weight',weighed],['blood pressure',pressed],['blood sugar',sugared]] as const;
 return Object.freeze({from,to,logged:week.length,sentences:[
  'You logged something on '+week.length+' of 7 days: '+joined(kinds.filter(([,n])=>n>0).map(([name,n])=>name+' on '+n))+'.',
  ...(stepped?[stepSentence(days,from,to)]:[]),...(weighed?[weightSentence(days,from,to)]:[]),...(pressed?[pressureSentence(days,to)]:[]),...(sugared?[sugarSentence(days,to)]:[]),...rangeSentences(week,own)]});
}
