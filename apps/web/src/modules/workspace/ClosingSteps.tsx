// The last question before the day closes: the steps that Wellness does not have yet.
import React,{useEffect,useId,useRef,useState,useSyncExternalStore,type FormEvent,type KeyboardEvent} from 'react';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {OddQuestion,useOddQuestion} from '../health/OddQuestion';
import {slipHint} from '../health/wellness-outliers';
import {formatValue,parseSteps} from '../health/wellness-series';
import type {ClosingSteps} from './closing-steps';
type Texts=Readonly<Record<string,string>>;
const without=(texts:Texts,id:string):Texts=>Object.fromEntries(Object.entries(texts).filter(([key])=>key!==id));
// `finish` closes the day. It is offered in every state, so Wellness can never keep the day open.
export function ClosingStepsForm({steps,dayName,finish}:{steps:ClosingSteps;dayName:string;finish:()=>void}){
 const {phase,missing,kept,notice}=useSyncExternalStore(steps.subscribe,steps.getSnapshot),form=useRef<HTMLFormElement>(null),hint=useId();
 const [typed,setTyped]=useState<Texts>(steps.typed),[errors,setErrors]=useState<Texts>({}),{odd,withdraw,asks}=useOddQuestion(),[asked,setAsked]=useState<string|null>(null);
 // Numbers the owner said are right although they look unusual.
 const sure=useRef(new Map<string,number>()),here=useRef(true);
 useEffect(()=>{here.current=true;return()=>{here.current=false;};},[]);
 useUnsavedText(missing.some(({id})=>(typed[id]??'').trim()!==''),false);
 const busy=phase==='saving'||phase==='checking',arrived=kept.some(person=>person.arrived),listed=missing.length>0,asking=odd.length>0&&asked!==null&&phase==='ready';
 // Nothing is missing any more. A number from another device is shown first, because the typed one was not used.
 const done=phase==='ready'&&!listed&&!arrived;
 useEffect(()=>{if(done)finish();},[done]);
 const shown=listed&&!['reading','failed'].includes(phase);
 useEffect(()=>{(shown?form.current?.querySelector('input'):form.current?.closest('dialog')?.querySelector('h2'))?.focus();},[shown]);
 const change=(id:string,text:string)=>{const texts={...typed,[id]:text};setTyped(texts);steps.type(texts);setErrors(without(errors,id));withdraw();};
 async function submit(){
  if(phase!=='ready')return;
  const wrong:Record<string,string>={},numbers:Record<string,number>={};
  for(const {id} of missing){
   const text=typed[id]??'';if(!text.trim())continue;
   const value=parseSteps(text);if(value===null)wrong[id]='Enter a whole number, for example 8200.'+slipHint('steps',text);else numbers[id]=value;
  }
  if(!Object.keys(wrong).length&&!Object.keys(numbers).length)wrong[missing[0]!.id]='Enter a number, or choose “Not now”.';
  setErrors(wrong);const [first]=Object.keys(wrong);
  if(first!==undefined){form.current?.querySelector<HTMLInputElement>('input[name="'+first+'"]')?.focus();return;}
  for(const [id,value] of Object.entries(numbers))if(sure.current.get(id)!==value&&asks(steps.odd(id,value))){setAsked(id);return;}
  withdraw();if(await steps.save(numbers)&&here.current)finish();
 }
 // Enter goes on to the next person, and saves after the last one.
 const onKey=(event:KeyboardEvent,index:number)=>{if(event.key!=='Enter'||event.nativeEvent.isComposing||index===missing.length-1)return;event.preventDefault();form.current?.querySelectorAll<HTMLInputElement>('input')[index+1]?.focus();};
 return <form ref={form} className="evening-steps" noValidate onSubmit={(event:FormEvent)=>{event.preventDefault();if(!asking)void submit();}}>
  <div className="evening-body">
   {phase==='reading'?<p role="status">Checking Wellness for the day’s steps…</p>
   :phase==='failed'?<p role="alert">Wellness couldn’t be read, so the steps can’t be asked for right now. You can try again, or close the day without them.</p>
   :<>{listed&&<p id={hint}>Not in Wellness yet for {dayName}.{missing.length>1?' Leave one empty to skip it.':''} “Not now” closes the day without {missing.length>1?'them':'it'}.</p>}
    {kept.length>0&&<ul className="evening-done">{kept.map(({id,name,steps:saved,arrived:other})=><li key={id}><span>{name}</span><small>{other?'Already there: '+formatValue(saved,'steps')+', from another device. Not changed.':'Saved: '+formatValue(saved,'steps')}</small></li>)}</ul>}
    {missing.map(({id,name},index)=><div key={id} className="evening-person"><label><span>Steps for {name}</span><input name={id} data-field={asked===id?'steps':undefined} type="text" inputMode="numeric" enterKeyHint={index===missing.length-1?'done':'next'} autoComplete="off" maxLength={7} value={typed[id]??''} readOnly={phase!=='ready'} aria-invalid={errors[id]!==undefined} aria-describedby={errors[id]===undefined?hint:hint+'-'+index} onChange={event=>change(id,event.target.value)} onKeyDown={event=>onKey(event,index)}/></label>
     {errors[id]!==undefined&&<p id={hint+'-'+index} className="evening-wrong" role="alert">{errors[id]}</p>}
     {asking&&asked===id&&<OddQuestion odd={odd} busy={false} onSave={()=>{const value=parseSteps(typed[id]??'');if(value!==null)sure.current.set(id,value);void submit();}} onChange={withdraw}/>}</div>)}</>}
  </div>
  {notice&&<div className="evening-problem" role="alert"><p>{notice}</p>{(phase==='unsure'||phase==='checking')&&<button type="button" aria-disabled={busy} onClick={()=>{if(!busy)void steps.check();}}>{phase==='checking'?'Checking…':'Check if it was saved'}</button>}</div>}
  <p className="home-hidden" role="status">{phase==='saving'?'Saving…':''}</p>
  <div className="evening-foot"><span/>{shown||phase==='reading'?<button type="button" onClick={finish}>Not now</button>:<button type="button" className={phase==='failed'?undefined:'evening-primary'} onClick={finish}>Close the day</button>}
   {phase==='failed'&&<button type="button" className="evening-primary" onClick={()=>void steps.read()}>Try again</button>}
   {shown&&!asking&&(phase==='ready'||phase==='saving')&&<button type="submit" className="evening-primary" aria-disabled={busy}>{busy?'Saving…':'Save and close'}</button>}</div>
 </form>;
}
