// Runs of days at a number of steps: the streaks over everything logged, and the stretches of a period.
import React,{useId,useState} from 'react';
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays,formatDay,formatValue,parseSteps,STEP_MARKS,stepStreaks,stepStretches,streakRules,STRETCH_RULE,type StreakRule,type Streaks} from './wellness-series';
import {Figure} from './WellnessVitals';
// Rings for the target, steps going up for momentum.
const KINDS={
 target:{name:'Target streak',day:'day on target',sign:<><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/></>},
 momentum:{name:'Momentum streak',day:'day of '+formatValue(STEP_MARKS[0],'steps'),sign:<path d="M3 19h6v-5h6V9h6V4"/>}
} as const;
export function StreakSign({kind,size=20}:{kind:StreakRule['kind'];size?:number}){return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{KINDS[kind].sign}</svg>;}
const count=(days:number)=>days.toLocaleString('en-GB')+(days===1?' day':' days');
const dates=(from:string,to:string)=>from===to?formatDay(to):formatDay(from,from.slice(0,4)!==to.slice(0,4))+' to '+formatDay(to);
const ruleText=({kind,steps,share}:StreakRule)=>formatValue(steps,'steps')+' or more'+(kind==='target'?', your target':share===null?'':', '+share+'% of your target');
function currentDetail({current,asOf}:Streaks,today:string,day:string):string{
 if(asOf<addDays(today,-1))return 'Up to '+formatDay(asOf)+', the last full day logged';
 if(!current)return 'Your next '+day+' starts one';
 return 'Since '+formatDay(current.from)+(asOf===today?', including today':', up to yesterday');
}
function StreakTile({rule,days,today}:{rule:StreakRule;days:readonly WellnessDay[];today:string}){
 const id=useId(),{name,day}=KINDS[rule.kind],streaks=stepStreaks(days,rule.steps,today),{current,longest}=streaks,best=current!==null&&current.days===longest?.days;
 return <div className="wellness-streak" data-kind={rule.kind} role="group" aria-labelledby={id}>
  <h4 id={id}><StreakSign kind={rule.kind}/>{name}</h4>
  <small>{ruleText(rule)}</small>
  <dl className="wellness-figures">
   <Figure label="Current" value={count(current?.days??0)} rating={best?{level:'good',label:'Your best so far'}:null} detail={currentDetail(streaks,today,day)}/>
   <Figure label="Longest" value={longest?count(longest.days):'None yet'} detail={longest?dates(longest.from,longest.to):undefined}/>
  </dl></div>;
}
function StepStreaks({days,target,today}:{days:readonly WellnessDay[];target:number|null;today:string}){
 const rules=streakRules(target);
 return <section className="wellness-panel" aria-label="Step streaks"><div className="wellness-heading"><h3>Step streaks</h3></div>
  {target===null&&<p className="wellness-hint">Set a step target under Height, targets and import to see your Target streak.</p>}
  <div className="wellness-streaks">{rules.map(rule=><StreakTile key={rule.kind} rule={rule} days={days} today={today}/>)}</div>
  <small>Looks at all your logged days{target===null?'':', using your current target'}.{rules.length>1&&' A day on target counts in both.'} A streak is days in a row, so each day needs its steps logged.</small></section>;
}
// Lists the stretches of the period that reach a chosen value. Until one is typed, that is the step target.
function StepStretches({days,goal,from,today,period}:{days:readonly WellnessDay[];goal:number|null;from:string;today:string;period:string}){
 const [typed,setTyped]=useState<string|null>(null),target=typed??String(goal??''),threshold=parseSteps(target)||null,stretches=threshold===null?[]:stepStretches(days,threshold,from,today);
 return <section className="wellness-panel wellness-stretches" aria-label="Step stretches"><div className="wellness-heading"><h3>Step stretches</h3></div>
  <div className="wellness-actions"><label>Show stretches at or above<input inputMode="numeric" autoComplete="off" maxLength={7} value={target} placeholder="10000" onChange={event=>setTyped(event.target.value)}/></label><button type="button" aria-pressed={threshold===10000} onClick={()=>setTyped('10000')}>10,000</button>{goal!==null&&goal!==10000&&<button type="button" aria-pressed={threshold===goal} onClick={()=>setTyped(String(goal))}>My target</button>}{target!==''&&<button type="button" onClick={()=>setTyped('')}>Clear</button>}</div>
  <p role="status">{threshold===null?(target===''?'Type a number of steps.':'Enter a whole number of steps above zero.'):(stretches.length===0?'No stretch':stretches.length===1?'1 stretch':stretches.length+' stretches')+' at or above '+formatValue(threshold,'steps')+' '+period+'.'}</p>
  {stretches.length>0&&<ul tabIndex={0} aria-label="Stretches, newest first">{[...stretches].reverse().map(run=><li key={run.from}><strong>{formatDay(run.from)} to {formatDay(run.to)}</strong><span>{run.days} days{run.days>run.over?', '+(run.days-run.over)+' below or not recorded':''}</span></li>)}</ul>}
  {threshold!==null&&<small>A stretch starts and ends on a day at or above the value, with at least {STRETCH_RULE.minimum} such days. Any {STRETCH_RULE.window} days in it may hold up to {STRETCH_RULE.breaks} days below the value or not recorded.</small>}</section>;
}
export function StepRuns({days,goal,from,today,period}:{days:readonly WellnessDay[];goal:number|null;from:string;today:string;period:string}){
 return <div className="wellness-columns"><StepStreaks days={days} target={goal} today={today}/><StepStretches days={days} goal={goal} from={from} today={today} period={period}/></div>;
}
