// Blood sugar and blood pressure: the latest readings, their trends and their words.
import React from 'react';
import type {SugarRange,Vital,WellnessDay} from '../../../../api/src/modules/health/wellness';
import {buildSeries,carriedIn,formatDay,formatPressure,formatValue,ratePressure,rateSugar,rangeStart,summarise,type Rating,type WellnessRange} from './wellness-series';
import {WellnessChart} from './WellnessChart';
const SUGAR=[{metric:'fbs',name:'FBS',full:'Fasting (FBS)'},{metric:'pp',name:'PP',full:'Post meal (PP)'},{metric:'rbs',name:'RBS',full:'Random (RBS)'}] as const;
export const hasSugar=(day:WellnessDay)=>SUGAR.some(({metric})=>day[metric]!==undefined);
export const hasPressure=(day:WellnessDay)=>day.systolic!==undefined;
export function Level({rating}:{rating:Rating}){return <span className="wellness-level" data-level={rating.level}>{rating.label}</span>;}
export function Figure({label,value,detail,rating=null}:{label:string;value:string;detail?:string|undefined;rating?:Rating|null}){return <div className="wellness-figure"><dt>{label}</dt><dd>{value}{rating&&<Level rating={rating}/>}{detail&&<small>{detail}</small>}</dd></div>;}
// The readings of a day in words, for questions that must name what they change.
export const vitalsText=(day:WellnessDay)=>SUGAR.map(({metric,name})=>day[metric]===undefined?'':' '+name+': '+formatValue(day[metric]!,metric)+'.').join('')+(hasPressure(day)?' Blood pressure: '+formatPressure(day.systolic!,day.diastolic!)+'.':'');
export function SugarCell({day,rbsRange}:{day:WellnessDay;rbsRange:SugarRange|undefined}){
 if(!hasSugar(day))return <>Not recorded</>;
 return <>{SUGAR.map(({metric,name})=>{const value=day[metric];if(value===undefined)return null;const rating=rateSugar(value,metric,rbsRange);return <span key={metric} className="wellness-vital">{name} {value}{rating&&<Level rating={rating}/>}</span>;})}</>;
}
export function PressureCell({day}:{day:WellnessDay}){
 if(!hasPressure(day))return <>Not recorded</>;
 return <span className="wellness-vital">{day.systolic}/{day.diastolic}<Level rating={ratePressure(day.systolic!,day.diastolic!)}/></span>;
}
// Readings are taken now and then, so the latest one is shown whatever its age.
export function VitalFigures({days,today,rbsRange}:{days:readonly WellnessDay[];today:string;rbsRange:SugarRange|undefined}){
 if(!days.some(day=>hasSugar(day)||hasPressure(day)))return null;
 const latest=(metric:Vital)=>summarise(days,metric,'all',today).latest,pressure=days.filter(hasPressure).at(-1);
 return <section className="wellness-panel wellness-targets" aria-label="Blood sugar and pressure"><h3>Blood sugar and pressure</h3>
  <dl className="wellness-figures">{SUGAR.map(({metric,name})=>{const last=latest(metric);return <Figure key={metric} label={'Latest '+name} value={last?formatValue(last.value,metric):'Not recorded'} rating={last?rateSugar(last.value,metric,rbsRange):null} detail={last?formatDay(last.date):'Add an entry to see it'}/>;})}
   <Figure label="Latest blood pressure" value={pressure?formatPressure(pressure.systolic!,pressure.diastolic!):'Not recorded'} rating={pressure?ratePressure(pressure.systolic!,pressure.diastolic!):null} detail={pressure?formatDay(pressure.date):'Add an entry to see it'}/>
  </dl></section>;
}
export function VitalCharts({days,range,today,period,rbsRange}:{days:readonly WellnessDay[];range:WellnessRange;today:string;period:string;rbsRange:SugarRange|undefined}){
 const start=rangeStart(days,range,today),of=(metric:Vital)=>({series:buildSeries(days,metric,range,today),summary:summarise(days,metric,range,today),enters:carriedIn(days,metric,start,today)});
 const sugar=days.some(hasSugar),pressure=days.some(hasPressure),empty='No reading recorded '+period+'.';
 if(!sugar&&!pressure)return null;
 const level=(rating:Rating|null)=>rating&&<Level rating={rating}/>;
 const sugars=SUGAR.map(({metric,name,full})=>{const line=of(metric),{latest}=line.summary;return {name:full,short:name,level:latest&&level(rateSugar(latest.value,metric,rbsRange)),...line};});
 const systolic=of('systolic'),diastolic=of('diastolic'),upper=systolic.summary.latest,lower=diastolic.summary.latest;
 return <div className="wellness-charts">
  {sugar&&<section className="wellness-panel" aria-label="Blood sugar graph"><WellnessChart key={'sugar'+range} {...sugars[0]!} others={sugars.slice(1)} metric="fbs" title="Blood sugar" empty={empty}/></section>}
  {pressure&&<section className="wellness-panel" aria-label="Blood pressure graph"><WellnessChart key={'bp'+range} {...systolic} level={upper&&lower&&level(ratePressure(upper.value,lower.value))} metric="systolic" title="Blood pressure" name="Systolic (upper)" others={[{name:'Diastolic (lower)',...diastolic}]} empty={empty}/></section>}
 </div>;
}
