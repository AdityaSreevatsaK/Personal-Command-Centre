// The line of facts under each Wellness graph, worked out from saved values. It states what is
// so or what is not set, and never praises, blames or advises. A `link` offers the page where
// a missing value is set. `from` is the first day the graph shows: a value from before it is
// not on the graph, so its date is named.
import {bmiOf} from '../../../../api/src/modules/health/domain';
import type {SugarRange,WellnessDay,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import {addDays,formatDay,formatValue,kilograms,latestPressure,rateWeight,stepStreaks,SUGAR,summarise,type Own} from './wellness-series';
export type Fact=Readonly<{text:string;link?:string}>;
export function weightFacts(days:readonly WellnessDay[],{heightMm,targetWeightG}:Pick<WellnessProfile,'heightMm'|'targetWeightG'>,from:string,today:string):readonly Fact[]{
 const {latest}=summarise(days,'weightG','all',today),facts:Fact[]=[];
 if(latest&&latest.date<from)facts.push({text:'Last weighed on '+formatDay(latest.date)});
 if(heightMm===null)facts.push({text:'No height set',link:'Set height to see BMI'});
 else facts.push({text:latest?'BMI '+bmiOf(latest.value,heightMm).toFixed(1)+', '+rateWeight(latest.value,heightMm).label:'Add a weight to see BMI'});
 if(targetWeightG===null)facts.push({text:'No target weight set',link:'Set target weight'});
 else if(!latest)facts.push({text:'Target '+formatValue(targetWeightG,'weightG')});
 else{
  const gap=latest.value-targetWeightG,away=kilograms(Math.abs(gap));
  facts.push({text:away==='0'?'At target':away+' kg '+(gap>0?'above':'below')+' target'});
 }
 return facts;
}
const count=(days:number)=>days.toLocaleString('en-GB')+(days===1?' day':' days');
// Streaks cover everything logged. After days without a record the current one is given up to
// the last full day logged, with its date.
export function stepFacts(days:readonly WellnessDay[],target:number|null,today:string):readonly Fact[]{
 if(target===null)return [{text:'No step target set',link:'Set step target'}];
 if(!days.some(day=>day.steps!==null))return [{text:'Target '+formatValue(target,'steps')+' a day'}];
 const {current,longest,asOf}=stepStreaks(days,target,today);
 return [{text:'Target streak'+(asOf<addDays(today,-1)?' up to '+formatDay(asOf):'')+': '+count(current?.days??0)},{text:'Longest: '+(longest?count(longest.days):'none yet')}];
}
type Place='in'|'above'|'below';
const placeIn=(value:number,{low,high}:SugarRange):Place=>value>high?'above':value<low?'below':'in';
const words=(place:Place)=>place+' your range';
export function sugarFacts(days:readonly WellnessDay[],own:Own,from:string,today:string):readonly Fact[]{
 const read=SUGAR.flatMap(({metric,name,full})=>{const {latest}=summarise(days,metric,'all',today),range=metric==='rbs'?own.rbsRange:own.ranges?.[metric];return latest?[{name,full,date:latest.date,place:range?placeIn(latest.value,range):null}]:[];});
 if(read.length===0)return [];
 if(read.every(({place})=>place===null))return [{text:'No range of your own set',link:'Set your range'}];
 if(read.every(({place,date})=>place==='in'&&date>=from))return [{text:read.length===1?'Latest reading in your range':'All latest readings in your range'}];
 return read.map(({name,full,date,place})=>place===null?{text:full+': no range of your own set',link:'Set '+name+' range'}:{text:full+(date<from?' on '+formatDay(date):'')+': '+words(place)});
}
// As in its rating, a number above the range outweighs one below it.
export function pressureFacts(days:readonly WellnessDay[],own:Own,from:string,today:string):readonly Fact[]{
 const latest=latestPressure(days,today,own),range=own.ranges?.bp;
 if(!latest)return [];
 if(!range)return [{text:'No range of your own set',link:'Set your range'}];
 const places=[placeIn(latest.systolic,range.systolic),placeIn(latest.diastolic,range.diastolic)],place=places.find(at=>at==='above')??places.find(at=>at==='below')??'in';
 return [{text:'Latest reading'+(latest.date<from?', '+formatDay(latest.date)+',':'')+' '+words(place)}];
}
