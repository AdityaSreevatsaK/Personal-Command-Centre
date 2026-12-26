// Blood sugar and blood pressure graphs, and the small parts that the Wellness screens share.
import React from 'react';
import {ViewLink} from '../workspace/ViewLink';
import type {Vital,WellnessDay} from '../../../../api/src/modules/health/wellness';
import {afterEating,buildSeries,carriedIn,formatDay,formatPressure,formatValue,latestPressure,ratePressure,rateSugar,rangeStart,SUGAR,summarise,type Own,type Rating,type Sugar,type WellnessRange} from './wellness-series';
import {pressureFacts,sugarFacts,type Fact} from './wellness-facts';
import {WellnessChart} from './WellnessChart';
const RANGES:readonly Readonly<{value:WellnessRange;label:string}>[]=[{value:7,label:'7 days'},{value:30,label:'30 days'},{value:90,label:'90 days'},{value:'all',label:'All time'}];
export const periodText=(range:WellnessRange)=>range==='all'?'since the first record':'in the last '+range+' days';
export function PeriodSwitch({range,rangeHref}:{range:WellnessRange;rangeHref:(range:WellnessRange)=>string}){return <div className="wellness-segment" role="group" aria-label="Period">{RANGES.map(({value,label})=><ViewLink key={label} href={rangeHref(value)} selected={range===value}>{label}</ViewLink>)}</div>;}
// The line under a graph. A note is a longer remark that applies only now and then.
export function FactLine({facts,note,setupHref}:{facts:readonly Fact[];note?:string|undefined;setupHref:string}){
 return <div className="wellness-facts"><p>{facts.map(({text,link},i)=><span key={text}>{i>0&&' · '}{text}{link&&<>. <a href={setupHref}>{link}</a></>}</span>)}</p>{note&&<small>{note}</small>}</div>;
}
const PRESSURE=['systolic','diastolic'] as const;
const hasSugar=(day:WellnessDay)=>SUGAR.some(({metric})=>day[metric]!==undefined);
export const hasPressure=(day:WellnessDay)=>day.systolic!==undefined;
export function Level({rating}:{rating:Rating}){return <span className="wellness-level" data-level={rating.level}>{rating.label}</span>;}
export function Figure({label,value,detail,rating=null}:{label:string;value:string;detail?:string|undefined;rating?:Rating|null}){return <div className="wellness-figure"><dt>{label}</dt><dd>{value}{rating&&<Level rating={rating}/>}{detail&&<small>{detail}</small>}</dd></div>;}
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
export function VitalCharts({days,range,today,period,own,setupHref}:{days:readonly WellnessDay[];range:WellnessRange;today:string;period:string;own:Own;setupHref:string}){
 const of=(metric:Vital,together:readonly Vital[])=>({series:buildSeries(days,metric,range,today,together),summary:summarise(days,metric,range,today),enters:carriedIn(days,metric,rangeStart(days,range,today,together),today)});
 const sugar=days.some(hasSugar),pressure=days.some(hasPressure),empty='No reading recorded '+period+'.';
 if(!sugar&&!pressure)return null;
 const level=(rating:Rating)=><Level rating={rating}/>;
 const sugars=SUGAR.map(({metric,name,full})=>{const line=of(metric,SUGAR.map(kind=>kind.metric)),{latest}=line.summary;return {name:full,short:name,level:latest&&level(rateSugar(latest.value,metric,own)),...line};});
 const systolic=of('systolic',PRESSURE),diastolic=of('diastolic',PRESSURE),upper=systolic.summary.latest,lower=diastolic.summary.latest;
 const from=rangeStart(days,range,today),random=summarise(days,'rbs','all',today).latest,alone=latestPressure(days,today,own)?.alone;
 return <div className="wellness-charts">
  {sugar&&<section className="wellness-panel" aria-label="Blood sugar graph"><WellnessChart key={'sugar'+range} {...sugars[0]!} others={sugars.slice(1)} metric="fbs" title="Blood sugar" empty={empty}/><FactLine facts={sugarFacts(days,own,from,today)} note={random?afterEating(random.value,own):undefined} setupHref={setupHref}/></section>}
  {pressure&&<section className="wellness-panel" aria-label="Blood pressure graph"><WellnessChart key={'bp'+range} {...systolic} level={upper&&lower&&level(ratePressure(upper.value,lower.value,own))} metric="systolic" title="Blood pressure" name="Systolic (upper)" others={[{name:'Diastolic (lower)',...diastolic}]} empty={empty}/><FactLine facts={pressureFacts(days,own,from,today)} note={alone?'One reading. A few over a week tell you more.':undefined} setupHref={setupHref}/></section>}
 </div>;
}
