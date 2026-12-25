// Blood sugar and blood pressure: the latest readings, their trends and their words.
import React from 'react';
import type {Vital,WellnessDay} from '../../../../api/src/modules/health/wellness';
import {afterEating,buildSeries,carriedIn,formatDay,formatPressure,formatValue,latestPressure,ratePressure,rateSugar,rangeStart,summarise,type Own,type Rating,type Sugar,type WellnessRange} from './wellness-series';
import {WellnessChart} from './WellnessChart';
export const SUGAR=[{metric:'fbs',name:'FBS',full:'Fasting (FBS)'},{metric:'pp',name:'PP',full:'Post meal (PP)'},{metric:'rbs',name:'RBS',full:'Random (RBS)'}] as const;
const PRESSURE=['systolic','diastolic'] as const;
export const hasSugar=(day:WellnessDay)=>SUGAR.some(({metric})=>day[metric]!==undefined);
export const hasPressure=(day:WellnessDay)=>day.systolic!==undefined;
export function Level({rating}:{rating:Rating}){return <span className="wellness-level" data-level={rating.level}>{rating.label}</span>;}
export function Figure({label,value,detail,note,rating=null}:{label:string;value:string;detail?:string|undefined;note?:string|undefined;rating?:Rating|null}){return <div className="wellness-figure"><dt>{label}</dt><dd>{value}{rating&&<Level rating={rating}/>}{detail&&<small>{detail}</small>}{note&&<small>{note}</small>}</dd></div>;}
// The readings of a day in words, for questions that must name what they change.
export const vitalsText=(day:WellnessDay)=>SUGAR.map(({metric,name})=>day[metric]===undefined?'':' '+name+': '+formatValue(day[metric]!,metric)+'.').join('')+(hasPressure(day)?' Blood pressure: '+formatPressure(day.systolic!,day.diastolic!)+'.':'')+(day.log?' Readings with a time or tags: '+day.log.length+'.':'');
// A dash for the eye, words for a screen reader.
export const Missing=()=><><span aria-hidden="true">–</span><span className="wellness-hidden">Not recorded</span></>;
export function SugarCell({value,metric,own}:{value:number|undefined;metric:Sugar;own:Own}){
 return value===undefined?<Missing/>:<span className="wellness-vital">{value}<Level rating={rateSugar(value,metric,own)}/></span>;
}
export function PressureCell({day,own}:{day:WellnessDay;own:Own}){
 if(!hasPressure(day))return <Missing/>;
 return <span className="wellness-vital">{day.systolic}/{day.diastolic}<Level rating={ratePressure(day.systolic!,day.diastolic!,own)}/></span>;
}
// Stays on the page, empty, so that a screen reader announces the text when a reading brings it up.
export function PressureNotice({days,today,own}:{days:readonly WellnessDay[];today:string;own:Own}){
 const latest=latestPressure(days,today,own);
 return <div className="wellness-again" role="status">{latest?.again&&<p><strong>Latest blood pressure: {formatPressure(latest.systolic,latest.diastolic)}, {formatDay(latest.date)}</strong>{' '}Rest for a few minutes and measure again. If it is still this high, contact a doctor promptly. Get emergency help at once for chest pain, breathlessness, weakness, or trouble seeing or speaking.</p>}</div>;
}
// Readings are taken now and then, so the latest one is shown whatever its age.
export function VitalFigures({days,today,own}:{days:readonly WellnessDay[];today:string;own:Own}){
 if(!days.some(day=>hasSugar(day)||hasPressure(day)))return null;
 const latest=(metric:Vital)=>summarise(days,metric,'all',today).latest,pressure=latestPressure(days,today,own);
 return <section className="wellness-panel wellness-targets" aria-label="Blood sugar and pressure"><h3>Blood sugar and pressure</h3>
  <dl className="wellness-figures">{SUGAR.map(({metric,name})=>{const last=latest(metric);return <Figure key={metric} label={'Latest '+name} value={last?formatValue(last.value,metric):'Not recorded'} rating={last?rateSugar(last.value,metric,own):null} detail={last?formatDay(last.date):'Add an entry to see it'} note={last&&metric==='rbs'?afterEating(last.value,own):undefined}/>;})}
   <Figure label="Latest blood pressure" value={pressure?formatPressure(pressure.systolic,pressure.diastolic):'Not recorded'} rating={pressure?.rating??null} detail={pressure?formatDay(pressure.date):'Add an entry to see it'} note={pressure?.alone?'One reading. A few over a week tell you more.':undefined}/>
  </dl></section>;
}
export function VitalCharts({days,range,today,period,own}:{days:readonly WellnessDay[];range:WellnessRange;today:string;period:string;own:Own}){
 const of=(metric:Vital,together:readonly Vital[])=>({series:buildSeries(days,metric,range,today,together),summary:summarise(days,metric,range,today),enters:carriedIn(days,metric,rangeStart(days,range,today,together),today)});
 const sugar=days.some(hasSugar),pressure=days.some(hasPressure),empty='No reading recorded '+period+'.';
 if(!sugar&&!pressure)return null;
 const level=(rating:Rating)=><Level rating={rating}/>;
 const sugars=SUGAR.map(({metric,name,full})=>{const line=of(metric,SUGAR.map(kind=>kind.metric)),{latest}=line.summary;return {name:full,short:name,level:latest&&level(rateSugar(latest.value,metric,own)),...line};});
 const systolic=of('systolic',PRESSURE),diastolic=of('diastolic',PRESSURE),upper=systolic.summary.latest,lower=diastolic.summary.latest;
 return <div className="wellness-charts">
  {sugar&&<section className="wellness-panel" aria-label="Blood sugar graph"><WellnessChart key={'sugar'+range} {...sugars[0]!} others={sugars.slice(1)} metric="fbs" title="Blood sugar" empty={empty}/></section>}
  {pressure&&<section className="wellness-panel" aria-label="Blood pressure graph"><WellnessChart key={'bp'+range} {...systolic} level={upper&&lower&&level(ratePressure(upper.value,lower.value,own))} metric="systolic" title="Blood pressure" name="Systolic (upper)" others={[{name:'Diastolic (lower)',...diastolic}]} empty={empty}/></section>}
 </div>;
}
