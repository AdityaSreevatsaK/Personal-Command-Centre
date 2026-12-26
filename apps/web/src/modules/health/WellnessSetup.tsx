// Height, targets, own ranges and the CSV import of one profile, on a screen of their own.
import React,{useState} from 'react';
import {bmiOf} from '../../../../api/src/modules/health/domain';
import type {WellnessDay,WellnessDays,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {formatDay,formatPressureRange,formatRange,kilograms,rateWeight} from './wellness-series';
import {PacerImportPanel} from './PacerImportPanel';
import {Figure} from './WellnessVitals';
import {blocked,TargetsForm} from './WellnessForms';
// Without what a figure needs, it says what to set.
function BodyFigures({profile,days,busy,onEdit}:{profile:WellnessProfile;days:readonly WellnessDay[];busy:boolean;onEdit:()=>void}){
 const {heightMm,targetWeightG,targetSteps,rbsRange,ranges}=profile,weighed=days.filter(day=>day.weightG!==null).at(-1);
 const bmi=heightMm!==null&&weighed?bmiOf(weighed.weightG!,heightMm):null;
 // Own ranges are optional, so only those that are set have a tile.
 const own=[...([['FBS',ranges?.fbs],['PP',ranges?.pp],['RBS',rbsRange]] as const).flatMap(([name,range])=>range?[{name,text:formatRange(range)}]:[]),...(ranges?.bp?[{name:'BP',text:formatPressureRange(ranges.bp)}]:[])];
 return <section className="wellness-panel wellness-targets" aria-label="Height and targets"><div className="wellness-heading"><h3>Height and targets</h3><button type="button" className="wellness-primary" disabled={busy} onClick={onEdit}>Edit height and targets</button></div>
  <dl className="wellness-figures">
   <Figure label="BMI" value={bmi===null?'Not available':bmi.toFixed(1)} rating={bmi===null?null:rateWeight(weighed!.weightG!,heightMm!)} detail={bmi!==null?'From the weight on '+formatDay(weighed!.date):heightMm===null?'Set your height to see BMI':'Add a weight to see BMI'}/>
   <Figure label="Height" value={heightMm===null?'Not set':heightMm/10+' cm'} detail={heightMm===null?'Set your height':undefined}/>
   <Figure label="Target weight" value={targetWeightG===null?'Not set':kilograms(targetWeightG)+' kg'} detail={targetWeightG===null?'Set a target weight':undefined}/>
   <Figure label="Target steps" value={targetSteps===null?'Not set':targetSteps.toLocaleString('en-GB')} detail={targetSteps===null?'Set a step target':undefined}/>
  </dl>
  {own.length>0&&<dl className="wellness-figures">{own.map(({name,text})=><Figure key={name} label={'Good '+name+' range'} value={text}/>)}</dl>}</section>;
}
export function WellnessSetup({client,write,profile,data,today,fresh}:{client:WellnessClient;write:WellnessWrite;profile:WellnessProfile;data:WellnessDays;today:string;fresh:boolean}){
 const [open,setOpen]=useState<'targets'|'import'|null>(null),close=()=>setOpen(null);
 if(open==='import')return <PacerImportPanel client={client} write={write} data={data} today={today} onClose={close}/>;
 return <>
  {open==='targets'?<TargetsForm client={client} write={write} profile={profile} days={data.days} onDone={close}/>:<BodyFigures profile={profile} days={data.days} busy={blocked(write)} onEdit={()=>setOpen('targets')}/>}
  <section className="wellness-panel" aria-label="Import"><div className="wellness-heading"><h3>Import</h3><button type="button" disabled={blocked(write)||!fresh} onClick={()=>setOpen('import')}>Import a CSV file</button></div><p className="wellness-hint">Adds your history of weight, steps, blood sugar and blood pressure from a file. Saved values are never replaced.</p></section>
 </>;
}
