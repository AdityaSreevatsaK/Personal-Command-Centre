// Current and longest runs of days on the step target, over everything logged.
import React from 'react';
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays,formatDay,formatValue,stepStreaks,type Streaks} from './wellness-series';
import {Figure} from './WellnessVitals';
const count=(days:number)=>days.toLocaleString('en-GB')+(days===1?' day':' days');
const dates=(from:string,to:string)=>from===to?formatDay(to):formatDay(from,from.slice(0,4)!==to.slice(0,4))+' to '+formatDay(to);
function currentDetail({current,asOf}:Streaks,today:string):string{
 if(asOf<addDays(today,-1))return 'Up to '+formatDay(asOf)+', the last full day logged';
 if(!current)return 'Your next day on target starts one';
 return 'Since '+formatDay(current.from)+(asOf===today?', including today':', up to yesterday');
}
function Figures({streaks,today}:{streaks:Streaks;today:string}){
 const {current,longest}=streaks,best=current!==null&&current.days===longest?.days;
 return <dl className="wellness-figures">
  <Figure label="Current streak" value={count(current?.days??0)} rating={best?{level:'good',label:'Your best so far'}:null} detail={currentDetail(streaks,today)}/>
  <Figure label="Longest streak" value={longest?count(longest.days):'None yet'} detail={longest?dates(longest.from,longest.to):undefined}/>
 </dl>;
}
export function StepStreaks({days,target,today}:{days:readonly WellnessDay[];target:number|null;today:string}){
 if(!days.some(day=>day.steps!==null))return null;
 return <section className="wellness-panel wellness-targets" aria-label="Step streaks"><div className="wellness-heading"><h3>Step streaks</h3></div>
  {target===null?<p className="wellness-hint">Set a step target under Height and targets to see your streaks.</p>:<><Figures streaks={stepStreaks(days,target,today)} today={today}/><small>Looks at all your logged days, using your current target of {formatValue(target,'steps')}. A day with no steps logged ends a streak.</small></>}</section>;
}
