// The line of facts under each Wellness graph, worked out from saved values. It states what is
// so, and never praises, blames or advises. A `link` fact leads to the page where a missing
// value is set. `from` is the first day the graph shows: a value from before it is
// not on the graph, so its date is named.
import {bmiOf} from '../../../../api/src/modules/health/domain';
import type {SugarRange,WellnessDay,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import {addDays,afterEating,formatDay,formatPressure,formatValue,kilograms,latestPressure,ratePressure,rateSugar,rateWeight,STEP_MARKS,stepStreaks,SUGAR,summarise,type Own,type Rating,type StreakRule} from './wellness-series';
export type Fact=Readonly<{text:string;link?:true}>;
export function weightFacts(days:readonly WellnessDay[],{heightMm,targetWeightG}:Pick<WellnessProfile,'heightMm'|'targetWeightG'>,from:string,today:string):readonly Fact[]{
 const {latest}=summarise(days,'weightG','all',today),facts:Fact[]=[];
 if(latest&&latest.date<from)facts.push({text:'Last weighed on '+formatDay(latest.date)});
 if(heightMm===null)facts.push({text:'Set height to see BMI',link:true});
 else facts.push({text:latest?'BMI '+bmiOf(latest.value,heightMm).toFixed(1)+', '+rateWeight(latest.value,heightMm).label:'Add a weight to see BMI'});
 if(targetWeightG===null)facts.push({text:'Set a target weight',link:true});
 else if(!latest)facts.push({text:'Target '+formatValue(targetWeightG,'weightG')});
 else{
  const gap=latest.value-targetWeightG,away=kilograms(Math.abs(gap));
  facts.push({text:away==='0'?'At target':away+' kg '+(gap>0?'above':'below')+' target'});
 }
 return facts;
}
const count=(days:number)=>days.toLocaleString('en-GB')+(days===1?' day':' days');
// Streaks cover everything logged. After days without a record the current one is given up to
// the last full day logged, which is then `until`.
function streakFacts(days:readonly WellnessDay[],steps:number,today:string){
 const {current,longest,asOf}=stepStreaks(days,steps,today);
 return {days:current?.days??0,longest,until:asOf<addDays(today,-1)?asOf:null};
}
export function stepFacts(days:readonly WellnessDay[],target:number|null,today:string):readonly Fact[]{
 if(target===null)return [{text:'Set a step target to see your streak',link:true}];
 if(!days.some(day=>day.steps!==null))return [{text:'Target '+formatValue(target,'steps')+' a day'}];
 const {days:run,longest,until}=streakFacts(days,target,today);
 return [{text:'Target streak'+(until?' up to '+formatDay(until):'')+': '+count(run)},{text:'Longest: '+(longest?count(longest.days):'none yet')}];
}
// The facts that stay in view beside the graphs. `note` names the day a value is from when that
// is not today or, for a streak, not yesterday either, with its year only once the day and month
// alone could be mistaken, as there is little room. `short` is what is seen of the value on a
// phone. The Momentum streak is shown whatever the step target is.
export type SideFact=Readonly<{kind:'weight'|'target-weight'|StreakRule['kind'];value:string;short?:string;note?:string;link?:true}>;
export function sideFacts(days:readonly WellnessDay[],{targetWeightG,targetSteps}:Pick<WellnessProfile,'targetWeightG'|'targetSteps'>,today:string):readonly SideFact[]{
 const {latest}=summarise(days,'weightG','all',today),on=(date:string)=>formatDay(date,date<addDays(today,-330)),none={value:'None yet',short:'–'},walked=days.some(day=>day.steps!==null);
 const streak=(kind:StreakRule['kind'],steps:number):SideFact=>{
  if(!walked)return {kind,...none};
  const {days:run,until}=streakFacts(days,steps,today);
  return {kind,value:count(run),short:run.toLocaleString('en-GB'),...(until?{note:'to '+on(until)}:{})};
 };
 return [
  latest?{kind:'weight',value:formatValue(latest.value,'weightG'),...(latest.date===today?{}:{note:on(latest.date)})}:{kind:'weight',...none},
  targetWeightG===null?{kind:'target-weight',value:'Set target',link:true}:{kind:'target-weight',value:formatValue(targetWeightG,'weightG')},
  targetSteps===null?{kind:'target',value:'Set step target',short:'Set',link:true}:streak('target',targetSteps),
  streak('momentum',STEP_MARKS[0])
 ];
}
type Place='in'|'above'|'below';
const placeIn=(value:number,{low,high}:SugarRange):Place=>value>high?'above':value<low?'below':'in';
const words=(place:Place)=>place+' your range';
// A latest reading from before the period is not on the graph, so the line states it in full.
const stated=(name:string,date:string,value:string,{label}:Rating)=>'Latest '+name+', '+formatDay(date)+': '+value+', '+label;
const latestSugars=(days:readonly WellnessDay[],own:Own,from:string,today:string)=>SUGAR.flatMap(({metric,full})=>{
 const {latest}=summarise(days,metric,'all',today),range=metric==='rbs'?own.rbsRange:own.ranges?.[metric];
 return latest?[{full,place:range?placeIn(latest.value,range):null,older:latest.date<from?stated(full,latest.date,formatValue(latest.value,metric),rateSugar(latest.value,metric,own)):null}]:[];
});
export function sugarFacts(days:readonly WellnessDay[],own:Own,from:string,today:string):readonly Fact[]{
 const read=latestSugars(days,own,from,today),older=read.flatMap(({older})=>older?[{text:older}]:[]);
 // Own ranges are for people whose doctor gave them one, so nobody is asked to set them here.
 if(read.every(({place})=>place===null))return older;
 if(read.every(({place})=>place==='in'))return [...older,{text:read.length===1?'Latest reading in your range':'All latest readings in your range'}];
 return read.map(({full,older,place})=>({text:(older?older+', ':full+': ')+(place===null?'by the general guide':words(place))}));
}
// As in its rating, a number above the range outweighs one below it.
export function pressureFacts(days:readonly WellnessDay[],own:Own,from:string,today:string):readonly Fact[]{
 const latest=latestPressure(days,today,own),range=own.ranges?.bp;
 if(!latest)return [];
 const {date,systolic,diastolic}=latest,older=date<from?[{text:stated('blood pressure',date,formatPressure(systolic,diastolic),ratePressure(systolic,diastolic,own))}]:[];
 if(!range)return older;
 const places=[placeIn(systolic,range.systolic),placeIn(diastolic,range.diastolic)],place=places.find(at=>at==='above')??places.find(at=>at==='below')??'in';
 return [...older,{text:'Latest reading '+words(place)}];
}
// A note names the reading it is about, which the graph or the line above always shows.
const about=(name:string,date:string,from:string)=>name+(date<from?' on '+formatDay(date):'')+': ';
export function sugarNote(days:readonly WellnessDay[],own:Own,from:string,today:string):string|undefined{
 const {latest}=summarise(days,'rbs','all',today),note=latest&&afterEating(latest.value,own);
 return note?about('Random (RBS)',latest.date,from)+note:undefined;
}
export function pressureNote(days:readonly WellnessDay[],own:Own,from:string,today:string):string|undefined{
 const latest=latestPressure(days,today,own);
 return latest?.alone?about('Blood pressure',latest.date,from)+'one reading. A few over a week tell you more.':undefined;
}
