// The line of facts under each Wellness graph, worked out from saved values. It states what is
// so, and never praises, blames or advises. A `link` fact leads to the page where a missing
// value is set. `from` is the first day the graph shows: a value from before it is
// not on the graph, so its date is named.
import {bmiOf} from '../../../../api/src/modules/health/domain';
import type {SugarRange,WellnessDay,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import {addDays,afterEating,formatDay,formatPressure,formatValue,kilograms,latestPressure,ratePressure,rateSugar,rateWeight,STEP_MARKS,stepStreaks,SUGAR,summarise,type Own,type Rating,type StreakRule} from './wellness-series';
export type Fact=Readonly<{text:string;link?:true}>;
const bmiFacts=(weightG:number,heightMm:number)=>({bmi:bmiOf(weightG,heightMm).toFixed(1),label:rateWeight(weightG,heightMm).label});
export function weightFacts(days:readonly WellnessDay[],{heightMm,targetWeightG}:Pick<WellnessProfile,'heightMm'|'targetWeightG'>,from:string,today:string):readonly Fact[]{
 const {latest}=summarise(days,'weightG','all',today),facts:Fact[]=[];
 if(latest&&latest.date<from)facts.push({text:'Last weighed on '+formatDay(latest.date)});
 if(heightMm===null)facts.push({text:'Set height to see BMI',link:true});
 else if(!latest)facts.push({text:'Add a weight to see BMI'});
 else{const {bmi,label}=bmiFacts(latest.value,heightMm);facts.push({text:'BMI '+bmi+', '+label});}
 if(targetWeightG===null)facts.push({text:'Set a target weight',link:true});
 else if(!latest)facts.push({text:'Target '+formatValue(targetWeightG,'weightG')});
 else{
  const gap=latest.value-targetWeightG,away=kilograms(Math.abs(gap));
  facts.push({text:away==='0'?'At target':away+' kg '+(gap>0?'above':'below')+' target'});
 }
 return facts;
}
const count=(days:number)=>days.toLocaleString('en-GB')+(days===1?' day':' days');
// What a streak counts, said wherever its number stands, so that nobody has to know its name.
const inARow=(steps:number,at='at ')=>'in a row '+at+steps.toLocaleString('en-GB')+'+ steps';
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
 return [{text:'Target streak'+(until?' up to '+formatDay(until):'')+': '+count(run)+' '+inARow(target)},{text:'Longest: '+(longest?count(longest.days):'none yet')}];
}
// The facts that stay in view beside the graphs. `detail` is the small text under a value: the
// BMI rating, or what a streak counts. `note` names the day a value is from when that is not
// today or, for a streak, not yesterday either, with its year only once the day and month alone
// could be mistaken, as there is little room. `short` and `brief` are what is seen of the value
// and the detail on a phone, and `unit` follows them where it fits. The Momentum streak is shown
// whatever the step target is.
export type SideFact=Readonly<{kind:'weight'|'bmi'|'target-weight'|StreakRule['kind'];value:string;short?:string;unit?:string;detail?:string;brief?:string;note?:string;link?:true}>;
// Never rounded, as 10,480 is not yet 10.5k.
const thousands=(steps:number)=>(steps<1000?String(steps):(steps/1000).toLocaleString('en-GB',{maximumFractionDigits:3})+'k')+'+';
export function sideFacts(days:readonly WellnessDay[],{heightMm,targetWeightG,targetSteps}:Pick<WellnessProfile,'heightMm'|'targetWeightG'|'targetSteps'>,today:string):readonly SideFact[]{
 const {latest}=summarise(days,'weightG','all',today),on=(date:string)=>formatDay(date,date<addDays(today,-330)),none={value:'None yet',short:'–'},walked=days.some(day=>day.steps!==null);
 const kilos=(grams:number)=>({value:formatValue(grams,'weightG'),short:kilograms(grams),unit:' kg'}),missing=(value:string)=>({value,short:'Set',link:true} as const);
 const streak=(kind:StreakRule['kind'],steps:number,at:string):SideFact=>{
  const rule=inARow(steps,at),brief=thousands(steps);
  if(!walked)return {kind,...none,detail:'days '+rule,brief};
  const {days:run,until}=streakFacts(days,steps,today);
  return {kind,value:count(run),short:run.toLocaleString('en-GB'),detail:rule,brief,...(until?{note:'to '+on(until)}:{})};
 };
 const bmi=():SideFact=>{
  if(heightMm===null)return {kind:'bmi',...missing('Set height')};
  if(!latest)return {kind:'bmi',...none};
  const {bmi:value,label}=bmiFacts(latest.value,heightMm);return {kind:'bmi',value,detail:label,brief:label};
 };
 return [
  latest?{kind:'weight',...kilos(latest.value),...(latest.date===today?{}:{note:on(latest.date)})}:{kind:'weight',...none},
  bmi(),
  targetWeightG===null?{kind:'target-weight',...missing('Set target')}:{kind:'target-weight',...kilos(targetWeightG)},
  targetSteps===null?{kind:'target',...missing('Set step target'),brief:'target'}:streak('target',targetSteps,'at your target, '),
  streak('momentum',STEP_MARKS[0],'of ')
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
