// Blood sugar and blood pressure: the latest readings, their trends and their words.
import React,{type ReactNode} from 'react';
import type {Vital,WellnessDay} from '../../../../api/src/modules/health/wellness';
import {buildSeries,carriedIn,formatDay,formatPressure,formatValue,latestPressure,ratePressure,rateSugar,rangeStart,sugarAlert,summarise,type Own,type Rating,type WellnessRange} from './wellness-series';
import {WellnessChart} from './WellnessChart';
const SUGAR=[{metric:'fbs',name:'FBS',full:'Fasting (FBS)'},{metric:'pp',name:'PP',full:'Post meal (PP)'},{metric:'rbs',name:'RBS',full:'Random (RBS)'}] as const,PRESSURE=['systolic','diastolic'] as const;
export const hasSugar=(day:WellnessDay)=>SUGAR.some(({metric})=>day[metric]!==undefined);
export const hasPressure=(day:WellnessDay)=>day.systolic!==undefined;
export function Level({rating}:{rating:Rating}){return <span className="wellness-level" data-level={rating.level}>{rating.label}</span>;}
export function Figure({label,value,detail,note,rating=null}:{label:string;value:string;detail?:string|undefined;note?:string|undefined;rating?:Rating|null}){return <div className="wellness-figure"><dt>{label}</dt><dd>{value}{rating&&<Level rating={rating}/>}{detail&&<small>{detail}</small>}{note&&<small>{note}</small>}</dd></div>;}
// The readings of a day in words, for questions that must name what they change.
export const vitalsText=(day:WellnessDay)=>SUGAR.map(({metric,name})=>day[metric]===undefined?'':' '+name+': '+formatValue(day[metric]!,metric)+'.').join('')+(hasPressure(day)?' Blood pressure: '+formatPressure(day.systolic!,day.diastolic!)+'.':'')+(day.log?' Readings with a time or tags: '+day.log.length+'.':'');
export function SugarCell({day,own}:{day:WellnessDay;own:Own}){
 if(!hasSugar(day))return <>Not recorded</>;
 return <>{SUGAR.map(({metric,name})=>{const value=day[metric];if(value===undefined)return null;const rating=rateSugar(value,metric,own);return <span key={metric} className="wellness-vital">{name} {value}{rating&&<Level rating={rating}/>}</span>;})}</>;
}
export function PressureCell({day,own}:{day:WellnessDay;own:Own}){
 if(!hasPressure(day))return <>Not recorded</>;
 return <span className="wellness-vital">{day.systolic}/{day.diastolic}<Level rating={ratePressure(day.systolic!,day.diastolic!,own)}/></span>;
}
// Stays on the page, empty, so that a screen reader announces the text when a reading brings it up.
const Notice=({children}:{children:ReactNode})=><div className="wellness-again" role="status">{children}</div>;
const SUGAR_ADVICE={
 low:'If awake and able to swallow, have something sugary now, such as juice or glucose, and measure again in 15 minutes. Repeat if it is still below 70. If unconscious or not able to swallow safely, give nothing by mouth and get emergency help at once.',
 veryHigh:'Drink water and measure again. If it stays this high, contact a doctor today. If it stays above 300, get urgent medical care. Get emergency help at once for vomiting, confusion, fruity-smelling breath or trouble breathing.'
} as const;
// Not called the latest: of readings without a time, that cannot be known.
export function SugarNotice({days,today}:{days:readonly WellnessDay[];today:string}){
 const alert=sugarAlert(days,today),kind=SUGAR.find(({metric})=>metric===alert?.metric);
 return <Notice>{alert&&kind&&<p><strong>{kind.full} blood sugar: {formatValue(alert.value,alert.metric)}, {formatDay(alert.date)}</strong>{' '}{SUGAR_ADVICE[alert.kind]}</p>}</Notice>;
}
export function PressureNotice({days,today,own}:{days:readonly WellnessDay[];today:string;own:Own}){
 const latest=latestPressure(days,today,own);
 return <Notice>{latest?.again&&<p><strong>Latest blood pressure: {formatPressure(latest.systolic,latest.diastolic)}, {formatDay(latest.date)}</strong>{' '}Rest for a few minutes and measure again. If it is still this high, contact a doctor promptly. Get emergency help at once for chest pain, breathlessness, weakness, or trouble seeing or speaking.</p>}</Notice>;
}
// Readings are taken now and then, so the latest one is shown whatever its age.
export function VitalFigures({days,today,own}:{days:readonly WellnessDay[];today:string;own:Own}){
 if(!days.some(day=>hasSugar(day)||hasPressure(day)))return null;
 const latest=(metric:Vital)=>summarise(days,metric,'all',today).latest,pressure=latestPressure(days,today,own);
 return <section className="wellness-panel wellness-targets" aria-label="Blood sugar and pressure"><h3>Blood sugar and pressure</h3>
  <dl className="wellness-figures">{SUGAR.map(({metric,name})=>{const last=latest(metric);return <Figure key={metric} label={'Latest '+name} value={last?formatValue(last.value,metric):'Not recorded'} rating={last?rateSugar(last.value,metric,own):null} detail={last?formatDay(last.date):'Add an entry to see it'}/>;})}
   <Figure label="Latest blood pressure" value={pressure?formatPressure(pressure.systolic,pressure.diastolic):'Not recorded'} rating={pressure?.rating??null} detail={pressure?formatDay(pressure.date):'Add an entry to see it'} note={pressure?.alone?'One reading. A few over a week tell you more.':undefined}/>
  </dl></section>;
}
export function VitalCharts({days,range,today,period,own}:{days:readonly WellnessDay[];range:WellnessRange;today:string;period:string;own:Own}){
 const of=(metric:Vital,together:readonly Vital[])=>({series:buildSeries(days,metric,range,today,together),summary:summarise(days,metric,range,today),enters:carriedIn(days,metric,rangeStart(days,range,today,together),today)});
 const sugar=days.some(hasSugar),pressure=days.some(hasPressure),empty='No reading recorded '+period+'.';
 if(!sugar&&!pressure)return null;
 const level=(rating:Rating|null)=>rating&&<Level rating={rating}/>;
 const sugars=SUGAR.map(({metric,name,full})=>{const line=of(metric,SUGAR.map(kind=>kind.metric)),{latest}=line.summary;return {name:full,short:name,level:latest&&level(rateSugar(latest.value,metric,own)),...line};});
 const systolic=of('systolic',PRESSURE),diastolic=of('diastolic',PRESSURE),upper=systolic.summary.latest,lower=diastolic.summary.latest;
 return <div className="wellness-charts">
  {sugar&&<section className="wellness-panel" aria-label="Blood sugar graph"><WellnessChart key={'sugar'+range} {...sugars[0]!} others={sugars.slice(1)} metric="fbs" title="Blood sugar" empty={empty}/></section>}
  {pressure&&<section className="wellness-panel" aria-label="Blood pressure graph"><WellnessChart key={'bp'+range} {...systolic} level={upper&&lower&&level(ratePressure(upper.value,lower.value,own))} metric="systolic" title="Blood pressure" name="Systolic (upper)" others={[{name:'Diastolic (lower)',...diastolic}]} empty={empty}/></section>}
 </div>;
}
