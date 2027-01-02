// The main Wellness screen for one profile: the period, logging a reading, the averages, and five graphs.
import React,{useState} from 'react';
import type {WellnessDays,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {buildSeries,carriedIn,rangeStart,stepMarks,stepStretches,summarise,trendLine,type WellnessRange} from './wellness-series';
import {stepFacts,weightFacts} from './wellness-facts';
import {WellnessChart} from './WellnessChart';
import {CaloriesPanel} from './CaloriesChart';
import type {WorkoutsEntry} from './workouts-entry';
import {LogReading} from './WellnessLog';
import {periodEnd} from './wellness-period';
import {PeriodAverages,PeriodSwitch,periodText} from './WellnessPeriod';
import {FactLine,VitalCharts} from './WellnessVitals';
import {blocked} from './WellnessForms';
type Props={client:WellnessClient;write:WellnessWrite;profile:WellnessProfile;data:WellnessDays;today:string;fresh:boolean;range:WellnessRange;rangeHref:(range:WellnessRange)=>string;setupHref:string;workouts:WorkoutsEntry|undefined;version:number;attempt:number};
export function WellnessRecords({client,write,profile,data,today,fresh,range,rangeHref,setupHref,workouts,version,attempt}:Props){
 const [logging,setLogging]=useState(false),[picked,setPicked]=useState<number|null>();
 // Until a value is picked on the graph's scale, the steps highlight follows the profile's step target.
 const threshold=picked===undefined?profile.targetSteps:picked;
 // Letting go of a value returns to the target, which need not be on the scale. The target itself can be turned off.
 const pick=(value:number)=>setPicked(value===profile.targetSteps?value===threshold?null:undefined:value===threshold?undefined:value);
 const {days}=data,from=rangeStart(days,range,today),to=periodEnd(range,today),period=range==='all'?'yet':periodText(range),weight=summarise(days,'weightG',range,today),steps=summarise(days,'steps',range,today);
 const stepSeries=buildSeries(days,'steps',range,today),weightSeries=buildSeries(days,'weightG',range,today),stretches=threshold===null?[]:stepStretches(days,threshold,from,to);
 return <>
  <div className="wellness-toolbar"><PeriodSwitch days={days} today={today} range={range} rangeHref={rangeHref}/><button type="button" className="wellness-primary" disabled={blocked(write)||!fresh} onClick={()=>setLogging(true)}>Log a reading</button></div>
  {logging&&<LogReading client={client} write={write} data={data} today={today} onDone={()=>setLogging(false)}/>}
  {days.length===0?!logging&&<div className="wellness-panel wellness-empty"><h3>No entries yet</h3><p>Log today’s weight, steps, blood sugar or blood pressure, or <a href={setupHref}>import your history from a CSV file</a>.</p></div>:<>
   {!days.some(day=>day.date>=from&&day.date<=to)&&<div className="wellness-panel wellness-empty"><p>No reading recorded {period}.</p><a className="wellness-link" href={rangeHref('all')}>Show all time</a></div>}
   <PeriodAverages days={days} today={today} range={range}/>
   <div className="wellness-charts">
   <section className="wellness-panel" aria-label="Weight graph"><WellnessChart key={'w'+range} series={weightSeries} metric="weightG" name="Weight" title="Weight" goal={profile.targetWeightG} summary={weight} enters={carriedIn(days,'weightG',rangeStart(days,range,today,['weightG']),to)} empty={'No weight recorded '+period+'.'}/><FactLine facts={weightFacts(days,profile,from,to)} setupHref={setupHref}/></section>
   <section className="wellness-panel" aria-label="Steps graph"><WellnessChart key={'s'+range} series={stepSeries} metric="steps" name="Steps" title="Daily steps" goal={profile.targetSteps} summary={steps} empty={'No steps recorded '+period+'.'} trend={trendLine(days,'steps',stepSeries)} marks={stepMarks(days,range,today)} threshold={threshold} stretches={stretches} onThreshold={pick}/><FactLine facts={stepFacts(days,profile.targetSteps,today,to)} setupHref={setupHref}/></section>
   <CaloriesPanel entry={workouts} profileId={profile.id} days={days} heightMm={profile.heightMm} range={range} today={today} period={period} version={version} attempt={attempt}/>
   <VitalCharts days={days} range={range} today={today} period={period} own={profile} setupHref={setupHref}/>
  </div></>}
 </>;
}
