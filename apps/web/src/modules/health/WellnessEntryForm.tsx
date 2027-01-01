// The values of one day in one form: weight, steps, blood sugar and blood pressure.
import React,{useState,type FormEvent,type ReactNode} from 'react';
import {fromLog} from '../../../../api/src/modules/health/wellness-log';
import {VITAL_KEYS,type Vital,type WellnessDay,type WellnessDays} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {formatDay,formatValue,parseReading,parseSteps,parseWeight,planDaySave,sameDay} from './wellness-series';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {oddValues,slipHint} from './wellness-outliers';
import {vitalsText} from './WellnessVitals';
import {blocked,ChangedNotice,useCheckedSave,useOpeningFocus} from './WellnessForms';
export const amount=(day:WellnessDay,metric:'weightG'|'steps')=>day[metric]===null?'Not recorded':formatValue(day[metric],metric);
const typedVitals=(day:WellnessDay|null)=>Object.fromEntries(VITAL_KEYS.map(key=>[key,day?.[key]===undefined?'':String(day[key])])) as Record<Vital,string>;
const READINGS:readonly Readonly<{key:Vital;label:string}>[]=[{key:'fbs',label:'Fasting sugar (FBS), mg/dL'},{key:'pp',label:'After-meal sugar (PP), mg/dL'},{key:'rbs',label:'Random sugar (RBS), mg/dL'},{key:'systolic',label:'BP systolic (upper)'},{key:'diastolic',label:'BP diastolic (lower)'}];
// Edits a saved day, or adds values to any day. `kinds` is the choice of what to log, shown when adding,
// with the day to `start` on.
export function EntryForm({client,write,data,today,day,kinds,start=today,onDate,onDone}:{client:WellnessClient;write:WellnessWrite;data:WellnessDays;today:string;day:WellnessDay|null;kinds?:ReactNode;start?:string;onDate?:(date:string)=>void;onDone:()=>void}){
 const [date,setDate]=useState(day?.date??start),[weight,setWeight]=useState(day?.weightG==null?'':String(day.weightG/1000)),[steps,setSteps]=useState(day?.steps==null?'':String(day.steps)),[error,setError]=useState(''),[vitals,setVitals]=useState(()=>typedVitals(day));
 const first=useOpeningFocus<HTMLInputElement>(),save=useCheckedSave(client,write,onDone),current=data.days.find(x=>x.date===date)??null,saved=day?null:current;
 // A value that comes from a logged reading changes only with that reading.
 const locked=fromLog(current),savedText=(key:'weightG'|Vital)=>{const value=current?.[key]??null;return value===null?'':String(key==='weightG'?value/1000:value);};
 const typedText=(key:'weightG'|Vital,typed:string)=>!locked.has(key)?typed:day?savedText(key):'';
 // The saved day the typed values are based on, taken when the form opened or the day was picked.
 const [seen,setSeen]=useState<WellnessDay|null>(()=>day??current),changed=!sameDay(seen,current);
 // What the boxes would show from the saved day. A box left empty while adding, or one with the saved value, holds nothing new.
 const savedBoxes:Record<string,string>={weightG:seen?.weightG==null?'':String(seen.weightG/1000),steps:seen?.steps==null?'':String(seen.steps),...typedVitals(seen)};
 useUnsavedText(Object.entries({weightG:weight,steps,...vitals}).some(([key,typed])=>!locked.has(key as Vital)&&typed.trim()!==savedBoxes[key]&&(day!==null||typed.trim()!=='')),false);
 const {odd,withdraw,asks}=useOddQuestion(),asking=odd.length>0&&!changed;
 const pick=(next:string)=>{setDate(next);onDate?.(next);setSeen(data.days.find(x=>x.date===next)??null);};
 const load=()=>{setWeight(current?.weightG==null?'':String(current.weightG/1000));setSteps(current?.steps==null?'':String(current.steps));setVitals(typedVitals(current));setError('');setSeen(current);withdraw();};
 // `sure` is the answer to the question about odd values.
 async function send(sure:boolean){
  const weightText=typedText('weightG',weight),typedWeight=weightText.trim()?parseWeight(weightText):null,typedSteps=steps.trim()?parseSteps(steps):null;
  if(weightText.trim()&&typedWeight===null){setError('Enter the weight in kilograms, for example 72.4.'+slipHint('weightG',weightText));return;}
  if(steps.trim()&&typedSteps===null){setError('Enter the steps as a whole number, for example 8200.'+slipHint('steps',steps));return;}
  if(!date||date>today){setError('Choose a day that is not in the future.');return;}
  const readings:Partial<Record<Vital,number>>={};
  for(const {key,label} of READINGS){
   const text=typedText(key,vitals[key]);if(!text.trim())continue;
   const value=parseReading(text,key);
   if(value===null){setError(label+': enter a whole number, for example '+(key==='systolic'?'120':key==='diastolic'?'80':'95')+'.'+slipHint(key,text));return;}
   readings[key]=value;
  }
  if((readings.systolic===undefined)!==(readings.diastolic===undefined)){setError('Enter both blood pressure numbers, or neither.');return;}
  if(readings.systolic!==undefined&&readings.systolic<=readings.diastolic!){setError('The upper blood pressure number must be higher than the lower one.');return;}
  if(typedWeight===null&&typedSteps===null&&Object.keys(readings).length===0){setError(day?'Enter at least one value. To remove the day, use Delete.':'Enter at least one value.');return;}
  setError('');
  if(!sure&&asks(oddValues(data.days,date,{weightG:typedWeight,steps:typedSteps,...readings},true)))return;
  const plan=planDaySave(data,seen,{date,weightG:typedWeight,steps:typedSteps,...readings},!day);
  if(plan)await save({command:'save-day',profileId:data.profileId,...plan});
 }
 return <form className="wellness-panel wellness-form" onSubmit={(event:FormEvent)=>{event.preventDefault();void send(false);}} onChange={withdraw} aria-label={day?'Edit '+formatDay(day.date):'Log a reading'} noValidate><h3>{day?'Edit '+formatDay(day.date):'Log a reading'}</h3>
  {kinds}
  <div className="wellness-fields"><label>Day<input ref={day?undefined:first} type="date" value={date} max={today} disabled={!!day} required onChange={event=>pick(event.target.value)}/></label><label>Weight in kg<input data-field="weightG" ref={day&&!locked.has('weightG')?first:undefined} inputMode="decimal" autoComplete="off" value={locked.has('weightG')?savedText('weightG'):weight} disabled={locked.has('weightG')} maxLength={7} placeholder="Optional" onChange={event=>setWeight(event.target.value)}/></label><label>Steps<input data-field="steps" ref={day&&locked.has('weightG')?first:undefined} inputMode="numeric" autoComplete="off" value={steps} maxLength={7} placeholder="Optional" onChange={event=>setSteps(event.target.value)}/></label></div>
  <div className="wellness-fields">{READINGS.map(({key,label})=><label key={key}>{label}<input data-field={key} inputMode="numeric" autoComplete="off" value={locked.has(key)?savedText(key):vitals[key]} disabled={locked.has(key)} maxLength={4} placeholder="Optional" onChange={event=>setVitals({...vitals,[key]:event.target.value})}/></label>)}</div>
  {saved&&<p className="wellness-hint">This day already has {amount(saved,'weightG').toLowerCase().replace('not recorded','no weight')} and {amount(saved,'steps').toLowerCase().replace('not recorded','no steps')}.{vitalsText(saved)} A value you type replaces the saved one. A value you leave empty stays as it is.</p>}
  {locked.size>0&&<p className="wellness-hint">A value you cannot change here comes from a logged reading. To change it, remove that reading under Logged readings in All entries, and log it again.</p>}
  {day&&<p className="wellness-hint">Clearing a value removes it, so the day shows a gap.</p>}
  {changed&&<ChangedNotice saved={current?'Weight: '+amount(current,'weightG')+'. Steps: '+amount(current,'steps')+'.'+vitalsText(current):'nothing recorded for this day'} onLoad={load} onKeep={()=>{setSeen(current);withdraw();}}/>}
  <p className="wellness-error" role="alert">{error}</p>{asking?<OddQuestion odd={odd} busy={blocked(write)} onSave={()=>void send(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||changed}>Save entry</button><button type="button" onClick={onDone}>Cancel</button></div>}</form>;
}
