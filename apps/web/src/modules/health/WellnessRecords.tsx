// The main Wellness screen for one profile: the period, logging a reading, and four graphs.
import React,{useState} from 'react';
import type {WellnessDays,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {buildSeries,carriedIn,parseSteps,rangeStart,stepMarks,stepStretches,summarise,trendLine,type WellnessRange} from './wellness-series';
import {stepFacts,weightFacts} from './wellness-facts';
import {StretchPanel,WellnessChart} from './WellnessChart';
import {StepStreaks} from './StepStreaks';
import {LogReading} from './WellnessLog';
import {FactLine,PeriodSwitch,periodText,VitalCharts} from './WellnessVitals';
import {blocked} from './WellnessForms';
type Props={client:WellnessClient;write:WellnessWrite;profile:WellnessProfile;data:WellnessDays;today:string;fresh:boolean;range:WellnessRange;rangeHref:(range:WellnessRange)=>string;setupHref:string};
export function WellnessRecords({client,write,profile,data,today,fresh,range,rangeHref,setupHref}:Props){
 const [logging,setLogging]=useState(false),[typed,setTarget]=useState<string|null>(null);
 // Until a value is picked, the steps highlight follows the profile's step target.
 const target=typed??String(profile.targetSteps??''),threshold=parseSteps(target)||null;
 const {days}=data,from=rangeStart(days,range,today),period=periodText(range),weight=summarise(days,'weightG',range,today),steps=summarise(days,'steps',range,today);
 const stepSeries=buildSeries(days,'steps',range,today),weightSeries=buildSeries(days,'weightG',range,today),stretches=threshold===null?[]:stepStretches(days,threshold,from,today);
 return <>
  <div className="wellness-toolbar"><PeriodSwitch range={range} rangeHref={rangeHref}/><button type="button" className="wellness-primary" disabled={blocked(write)||!fresh} onClick={()=>setLogging(true)}>Log a reading</button></div>
  {logging&&<LogReading client={client} write={write} data={data} today={today} onDone={()=>setLogging(false)}/>}
  {days.length===0?!logging&&<div className="wellness-panel wellness-empty"><h3>No entries yet</h3><p>Log today’s weight, steps, blood sugar or blood pressure, or <a href={setupHref}>import your history from a CSV file</a>.</p></div>:<>
   <div className="wellness-charts">
    <section className="wellness-panel" aria-label="Weight graph"><WellnessChart key={'w'+range} series={weightSeries} metric="weightG" name="Weight" title="Weight" goal={profile.targetWeightG} summary={weight} enters={carriedIn(days,'weightG',rangeStart(days,range,today,['weightG']),today)} empty={'No weight recorded '+period+'.'}/><FactLine facts={weightFacts(days,profile,from,today)} setupHref={setupHref}/></section>
    <section className="wellness-panel" aria-label="Steps graph"><WellnessChart key={'s'+range} series={stepSeries} metric="steps" name="Steps" title="Daily steps" goal={profile.targetSteps} summary={steps} empty={'No steps recorded '+period+'.'} trend={trendLine(days,'steps',stepSeries)} marks={stepMarks(days,range,today)} threshold={threshold} stretches={stretches} onThreshold={value=>setTarget(value===threshold?'':String(value))}/><FactLine facts={stepFacts(days,profile.targetSteps,today)} setupHref={setupHref}/>
     {days.some(day=>day.steps!==null)&&<details className="wellness-more"><summary>Details</summary><StepStreaks days={days} target={profile.targetSteps} today={today}/>{stepSeries.recorded>0&&<StretchPanel goal={profile.targetSteps} target={target} threshold={threshold} stretches={stretches} onTarget={setTarget}/>}</details>}</section>
   </div>
   <VitalCharts days={days} range={range} today={today} period={period} own={profile} setupHref={setupHref}/></>}
 </>;
}
