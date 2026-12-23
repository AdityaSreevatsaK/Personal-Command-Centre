// Blood sugar and blood pressure: the latest readings, their trends and their words.
import React from 'react';
import type {Vital,WellnessDay} from '../../../../api/src/modules/health/wellness';
import {buildSeries,carriedIn,formatDay,formatPressure,formatValue,ratePressure,rateSugar,rangeStart,summarise,type Rating,type WellnessRange} from './wellness-series';
import {WellnessChart} from './WellnessChart';
const SUGAR=[{metric:'fbs',name:'FBS',title:'Fasting blood sugar (FBS)'},{metric:'pp',name:'PP',title:'Post prandial blood sugar (PP)'}] as const;
export const hasSugar=(day:WellnessDay)=>day.fbs!==undefined||day.pp!==undefined;
export const hasPressure=(day:WellnessDay)=>day.systolic!==undefined;
export function Level({rating}:{rating:Rating}){return <span className="wellness-level" data-level={rating.level}>{rating.label}</span>;}
export function Figure({label,value,detail,rating=null}:{label:string;value:string;detail:string;rating?:Rating|null}){return <div className="wellness-figure"><dt>{label}</dt><dd>{value}{rating&&<Level rating={rating}/>}<small>{detail}</small></dd></div>;}
// The readings of a day in words, for questions that must name what they change.
export const vitalsText=(day:WellnessDay)=>SUGAR.map(({metric,name})=>day[metric]===undefined?'':' '+name+': '+formatValue(day[metric]!,metric)+'.').join('')+(hasPressure(day)?' Blood pressure: '+formatPressure(day.systolic!,day.diastolic!)+'.':'');
export function SugarCell({day}:{day:WellnessDay}){
 if(!hasSugar(day))return <>Not recorded</>;
 return <>{SUGAR.map(({metric,name})=>day[metric]===undefined?null:<span key={metric} className="wellness-vital">{name} {day[metric]}<Level rating={rateSugar(day[metric]!,metric)}/></span>)}</>;
}
export function PressureCell({day}:{day:WellnessDay}){
 if(!hasPressure(day))return <>Not recorded</>;
 return <span className="wellness-vital">{day.systolic}/{day.diastolic}<Level rating={ratePressure(day.systolic!,day.diastolic!)}/></span>;
}
// Readings are taken now and then, so the latest one is shown whatever its age.
export function VitalFigures({days,today}:{days:readonly WellnessDay[];today:string}){
 if(!days.some(day=>hasSugar(day)||hasPressure(day)))return null;
 const latest=(metric:Vital)=>summarise(days,metric,'all',today).latest,pressure=days.filter(hasPressure).at(-1);
 return <section className="wellness-panel" aria-label="Blood sugar and pressure"><h3>Blood sugar and pressure</h3>
  <dl className="wellness-figures">{SUGAR.map(({metric,name})=>{const last=latest(metric);return <Figure key={metric} label={'Latest '+name} value={last?formatValue(last.value,metric):'Not recorded'} rating={last?rateSugar(last.value,metric):null} detail={last?formatDay(last.date):'Add an entry to see it'}/>;})}
   <Figure label="Latest blood pressure" value={pressure?formatPressure(pressure.systolic!,pressure.diastolic!):'Not recorded'} rating={pressure?ratePressure(pressure.systolic!,pressure.diastolic!):null} detail={pressure?formatDay(pressure.date):'Add an entry to see it'}/>
  </dl>
  <small>General guide only, not medical advice. Ranges are for adults; PP means two hours after a meal. A doctor may set other targets.</small></section>;
}
export function VitalCharts({days,range,today,period}:{days:readonly WellnessDay[];range:WellnessRange;today:string;period:string}){
 const start=rangeStart(days,range,today),of=(metric:Vital)=>({series:buildSeries(days,metric,range,today),latest:summarise(days,metric,range,today).latest,enters:carriedIn(days,metric,start,today)});
 const sugar=SUGAR.filter(({metric})=>days.some(day=>day[metric]!==undefined)),pressure=days.some(hasPressure);
 if(!sugar.length&&!pressure)return null;
 const upper=pressure?of('systolic'):null,lower=pressure?of('diastolic'):null;
 return <div className="wellness-charts">
  {sugar.map(({metric,title})=>{const {series,latest,enters}=of(metric);return <section key={metric} className="wellness-panel" aria-label={title+' graph'}><WellnessChart key={metric+range} series={series} metric={metric} title={title} latest={latest} enters={enters} empty={'No reading recorded '+period+'.'}/></section>;})}
  {upper&&lower&&<section className="wellness-panel" aria-label="Blood pressure graph"><WellnessChart key={'bp'+range} series={upper.series} metric="systolic" title="Blood pressure" latest={upper.latest} enters={upper.enters} pair={lower.latest?{series:lower.series,latest:lower.latest.value,enters:lower.enters}:undefined} empty={'No reading recorded '+period+'.'}/></section>}
 </div>;
}
