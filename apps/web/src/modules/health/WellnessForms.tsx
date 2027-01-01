import React,{useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {RANGE_LIMITS,type OwnRanges,type WellnessCommand,type WellnessDay,type WellnessProfile,type WellnessReceipt} from '../../../../api/src/modules/health/wellness';
import type {WorkoutCommand} from '../../../../api/src/modules/health/workouts';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {oddTargets,slipHint} from './wellness-outliers';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {formatPressureRange,formatRange,kilograms,parseHeight,parsePressureRange,parseRange,parseSteps,parseSugarRange,parseWeight} from './wellness-series';
type RangeKey='fbs'|'pp'|'rbs'|'bp';
const ranged=(profile:WellnessProfile)=>!!(profile.rbsRange||profile.ranges);
// Moves focus to a form or question when it opens, so keyboard users land in it.
export function useOpeningFocus<T extends HTMLElement>(){const target=useRef<T>(null);useEffect(()=>{target.current?.focus();},[]);return target;}
export const blocked=(write:WellnessWrite)=>write.phase!=='idle'&&write.phase!=='refused';
// A save whose reply was lost leaves its form open. This closes it once a check
// finds the change was saved, so the same entry cannot be sent a second time. A check gives no receipt.
export function useCheckedSave(client:WellnessClient,write:WellnessWrite,onDone:(receipt?:WellnessReceipt)=>void){
 const waiting=useRef(false);
 useEffect(()=>{if(!waiting.current)return;if(write.phase==='idle')onDone();else if(write.phase==='refused')waiting.current=false;},[write.phase]);
 return async(command:WellnessCommand|WorkoutCommand)=>{const receipt=await client.write(command);if(receipt)onDone(receipt);else waiting.current=client.getSnapshot().write.phase==='unconfirmed';};
}
// Shown when the record behind an open form changed. The typed text stays until
// the person chooses, and Save waits for that choice.
export function ChangedNotice({saved,onLoad,onKeep}:{saved:string;onLoad:()=>void;onKeep:()=>void}){
 return <div className="wellness-confirm" role="alert"><p>This changed after you opened it. Saved now: {saved}</p><div className="wellness-actions"><button type="button" onClick={onLoad}>Use the saved values</button><button type="button" onClick={onKeep}>Keep what I typed</button></div></div>;
}
export function WriteNotice({client,write}:{client:WellnessClient;write:WellnessWrite}){
 // A success is shown as a toast. Everything else stays here until it changes.
 const notice=write.phase==='idle'?'':write.notice;
 return <div className="wellness-notice" data-phase={write.phase} data-empty={!notice}><p role="status">{notice}</p>{write.phase==='unconfirmed'&&<button type="button" className="wellness-primary" onClick={()=>void client.check()}>Check whether it was saved</button>}</div>;
}
export function ConfirmDelete({question,label,busy,onDelete,onCancel}:{question:ReactNode;label:string;busy:boolean;onDelete:()=>void;onCancel:()=>void}){
 const keep=useOpeningFocus<HTMLButtonElement>();
 return <div className="wellness-confirm" role="group" aria-label={label}><p>{question}</p><div className="wellness-actions"><button type="button" className="wellness-danger" disabled={busy} onClick={onDelete}>{label}</button><button ref={keep} type="button" onClick={onCancel}>Keep it</button></div></div>;
}
export function ProfileForm({slot,busy,onSave,onCancel}:{slot:1|2;busy:boolean;onSave:(name:string)=>void;onCancel?:(()=>void)|undefined}){
 const [value,setValue]=useState(''),field=useOpeningFocus<HTMLInputElement>();
 useUnsavedText(value,'');
 const submit=(event:FormEvent)=>{event.preventDefault();if(value.trim())onSave(value.trim());};
 return <form className="wellness-form wellness-profile-form" onSubmit={submit}><label>Name for profile {slot}<input ref={field} value={value} maxLength={60} required placeholder={'Profile '+slot} autoComplete="off" onChange={event=>setValue(event.target.value)}/></label><div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={busy||!value.trim()}>Save name</button>{onCancel&&<button type="button" onClick={onCancel}>Cancel</button>}</div></form>;
}
export function TargetsForm({client,write,profile,days,onDone}:{client:WellnessClient;write:WellnessWrite;profile:WellnessProfile;days:readonly WellnessDay[];onDone:()=>void}){
 const typedFrom=(p:WellnessProfile)=>({height:p.heightMm===null?'':String(p.heightMm/10),weight:p.targetWeightG===null?'':String(p.targetWeightG/1000),steps:p.targetSteps===null?'':String(p.targetSteps),rbsLow:String(p.rbsRange?.low??''),rbsHigh:String(p.rbsRange?.high??''),
  fbsLow:String(p.ranges?.fbs?.low??''),fbsHigh:String(p.ranges?.fbs?.high??''),ppLow:String(p.ranges?.pp?.low??''),ppHigh:String(p.ranges?.pp?.high??''),
  systolicLow:String(p.ranges?.bp?.systolic.low??''),systolicHigh:String(p.ranges?.bp?.systolic.high??''),diastolicLow:String(p.ranges?.bp?.diastolic.low??''),diastolicHigh:String(p.ranges?.bp?.diastolic.high??'')});
 const [values,setValues]=useState(()=>typedFrom(profile)),[base,setBase]=useState(profile.revision),[error,setError]=useState(''),[wrong,setWrong]=useState<RangeKey|null>(null);
 const [shown,setShown]=useState(values);useUnsavedText(values,shown);
 // Read once, so that no later render closes or opens the section under the person.
 const [opened]=useState(()=>ranged(profile)),section=useRef<HTMLDetailsElement>(null);
 const first=useOpeningFocus<HTMLInputElement>(),save=useCheckedSave(client,write,onDone),changed=base!==profile.revision;
 const {odd,withdraw,asks}=useOddQuestion(),asking=odd.length>0&&!changed;
 const type=(key:keyof typeof values)=>(event:{target:{value:string}})=>setValues({...values,[key]:event.target.value});
 // `sure` is the answer to the question about odd values. Own ranges need none: their limits are narrow.
 function send(sure:boolean){
  setWrong(null);
  const heightMm=values.height.trim()?parseHeight(values.height):null,targetWeightG=values.weight.trim()?parseWeight(values.weight):null,targetSteps=values.steps.trim()?parseSteps(values.steps):null;
  if(values.height.trim()&&heightMm===null){setError('Enter the height in centimetres, for example 172.'+slipHint('heightMm',values.height));return;}
  if(values.weight.trim()&&targetWeightG===null){setError('Enter the target weight in kilograms, for example 68.'+slipHint('targetWeightG',values.weight));return;}
  if(values.steps.trim()&&!targetSteps){setError('Enter the target steps as a whole number above zero, for example 8000.'+slipHint('targetSteps',values.steps));return;}
  const {range,error:wrongRbs}=parseSugarRange(values.rbsLow,values.rbsHigh),fbs=parseRange(values.fbsLow,values.fbsHigh,RANGE_LIMITS.fbs,'FBS'),pp=parseRange(values.ppLow,values.ppHigh,RANGE_LIMITS.pp,'PP');
  const bp=parsePressureRange([values.systolicLow,values.systolicHigh],[values.diastolicLow,values.diastolicHigh]);
  const mistake=([['fbs',fbs.error],['pp',pp.error],['rbs',wrongRbs],['bp',bp.error]] as const).find(([,text])=>text);
  if(mistake){
   const [key,text]=mistake,box=section.current;setWrong(key);setError(text);
   // The section may be closed: open it and go to the range, where the message is shown.
   if(box){box.open=true;box.querySelector<HTMLInputElement>('[data-range='+key+'] input')?.focus();}
   return;
  }
  setError('');
  const targets={heightMm,targetWeightG,targetSteps};
  if(!sure&&asks(oddTargets(days,profile,targets)))return;
  const ranges:OwnRanges={...(fbs.range?{fbs:fbs.range}:{}),...(pp.range?{pp:pp.range}:{}),...(bp.range?{bp:bp.range}:{})};
  void save({command:'save-targets',profileId:profile.id,targets,rbsRange:range,ranges:Object.keys(ranges).length?ranges:null,expected:base});
 }
 const saved='Height: '+(profile.heightMm===null?'not set':profile.heightMm/10+' cm')+'. Target weight: '+(profile.targetWeightG===null?'not set':kilograms(profile.targetWeightG)+' kg')+'. Target steps: '+(profile.targetSteps===null?'not set':profile.targetSteps.toLocaleString('en-GB'))+'. '+([['FBS',profile.ranges?.fbs],['PP',profile.ranges?.pp],['RBS',profile.rbsRange]] as const).map(([name,own])=>'Good '+name+' range: '+(own?formatRange(own):'not set')+'. ').join('')+'Good BP range: '+(profile.ranges?.bp?formatPressureRange(profile.ranges.bp):'not set')+'.';
 const box=(key:keyof typeof values,label:string)=><label key={key}>{label}<input inputMode="numeric" autoComplete="off" maxLength={4} value={values[key]} placeholder="Optional" onChange={type(key)}/></label>;
 const problem=(key:RangeKey)=>wrong===key&&<p className="wellness-error" role="alert">{error}</p>;
 return <form className="wellness-panel wellness-form" onSubmit={(event:FormEvent)=>{event.preventDefault();send(false);}} onChange={withdraw} noValidate><h3>Height and targets for {profile.name}</h3>
  <div className="wellness-fields"><label>Height in cm<input data-field="heightMm" ref={first} inputMode="decimal" autoComplete="off" maxLength={5} value={values.height} placeholder="Optional" onChange={type('height')}/></label><label>Target weight in kg<input data-field="targetWeightG" inputMode="decimal" autoComplete="off" maxLength={7} value={values.weight} placeholder="Optional" onChange={type('weight')}/></label><label>Target steps a day<input data-field="targetSteps" inputMode="numeric" autoComplete="off" maxLength={7} value={values.steps} placeholder="Optional" onChange={type('steps')}/></label></div>
  <details ref={section} className="wellness-own" open={opened}><summary>My doctor gave me a target</summary>
  <p className="wellness-hint">Fill these in only if a doctor gave you a range of your own. A reading inside it is then labelled Good, and others Above range or Below range, in place of only Normal and A little raised. Low, Slightly high, High and Very high still come first. Fill in every number of a range, or none. Without a range, readings get the general labels, which are a general adult guide and not medical advice.</p>
  <div className="wellness-ranges">
   {([['fbs','Fasting sugar (FBS), mg/dL'],['pp','After-meal sugar (PP), mg/dL'],['rbs','Random sugar (RBS), mg/dL']] as const).map(([key,title])=><fieldset key={key} data-range={key}><legend>{title}</legend>{problem(key)}{box(`${key}Low`,'Lowest good')}{box(`${key}High`,'Highest good')}</fieldset>)}
   <fieldset data-range="bp"><legend>Blood pressure, mmHg</legend>{problem('bp')}{box('systolicLow','Lowest good upper')}{box('systolicHigh','Highest good upper')}{box('diastolicLow','Lowest good lower')}{box('diastolicHigh','Highest good lower')}</fieldset>
  </div></details>
  <p className="wellness-hint">Leave a box empty to remove that value.</p>
  {changed&&<ChangedNotice saved={saved} onLoad={()=>{const saved=typedFrom(profile);setValues(saved);setShown(saved);setBase(profile.revision);setWrong(null);setError('');withdraw();if(ranged(profile)&&section.current)section.current.open=true;}} onKeep={()=>{setBase(profile.revision);withdraw();}}/>}
  <p className="wellness-error" role="alert">{wrong===null?error:''}</p>{asking?<OddQuestion odd={odd} busy={blocked(write)} onSave={()=>send(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||changed}>Save height and targets</button><button type="button" onClick={onDone}>Cancel</button></div>}</form>;
}
