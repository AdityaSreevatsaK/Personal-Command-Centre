// Current and longest runs of days at the step target, and at 10,000 steps, over everything logged.
import React,{useId} from 'react';
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays,formatDay,formatValue,STEP_MARKS,stepStreaks,streakRules,type StreakRule,type Streaks} from './wellness-series';
import {Figure} from './WellnessVitals';
// Rings for the target, steps going up for momentum.
const KINDS={
 target:{name:'Target streak',day:'day on target',sign:<><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/></>},
 momentum:{name:'Momentum streak',day:'day of '+formatValue(STEP_MARKS[0],'steps'),sign:<path d="M3 19h6v-5h6V9h6V4"/>}
} as const;
const count=(days:number)=>days.toLocaleString('en-GB')+(days===1?' day':' days');
const dates=(from:string,to:string)=>from===to?formatDay(to):formatDay(from,from.slice(0,4)!==to.slice(0,4))+' to '+formatDay(to);
const ruleText=({kind,steps,share}:StreakRule)=>formatValue(steps,'steps')+' or more'+(kind==='target'?', your target':share===null?'':', '+share+'% of your target');
function currentDetail({current,asOf}:Streaks,today:string,day:string):string{
 if(asOf<addDays(today,-1))return 'Up to '+formatDay(asOf)+', the last full day logged';
 if(!current)return 'Your next '+day+' starts one';
 return 'Since '+formatDay(current.from)+(asOf===today?', including today':', up to yesterday');
}
function StreakTile({rule,days,today}:{rule:StreakRule;days:readonly WellnessDay[];today:string}){
 const id=useId(),{name,day,sign}=KINDS[rule.kind],streaks=stepStreaks(days,rule.steps,today),{current,longest}=streaks,best=current!==null&&current.days===longest?.days;
 return <div className="wellness-streak" data-kind={rule.kind} role="group" aria-labelledby={id}>
  <h4 id={id}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{sign}</svg>{name}</h4>
  <small>{ruleText(rule)}</small>
  <dl className="wellness-figures">
   <Figure label="Current" value={count(current?.days??0)} rating={best?{level:'good',label:'Your best so far'}:null} detail={currentDetail(streaks,today,day)}/>
   <Figure label="Longest" value={longest?count(longest.days):'None yet'} detail={longest?dates(longest.from,longest.to):undefined}/>
  </dl></div>;
}
export function StepStreaks({days,target,today}:{days:readonly WellnessDay[];target:number|null;today:string}){
 if(!days.some(day=>day.steps!==null))return null;
 const rules=streakRules(target);
 return <section className="wellness-panel wellness-targets" aria-label="Step streaks"><div className="wellness-heading"><h3>Step streaks</h3></div>
  {target===null&&<p className="wellness-hint">Set a step target under Height and targets to see your Target streak.</p>}
  <div className="wellness-streaks">{rules.map(rule=><StreakTile key={rule.kind} rule={rule} days={days} today={today}/>)}</div>
  <small>Looks at all your logged days{target===null?'':', using your current target'}.{rules.length>1&&' A day on target counts in both.'} A streak is days in a row, so each day needs its steps logged.</small></section>;
}
