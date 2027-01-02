// The workout for every day: its own card on Today, beside the workout that the week plans, and its mark on the Plan tab.
import React,{useId,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {WORKOUT_LIMITS,type Circuit,type PlanLine,type Session,type SessionItem,type Template} from '../../../../api/src/modules/health/workouts';
import {dailyMark} from '../../../../api/src/modules/health/workout-daily';
import {blocked,useCheckedSave} from './WellnessForms';
import {plural,wholeNumber,type Status} from './workout-model';
import {LinePicture,Pill,Tiles,type WorkoutsData} from './WorkoutParts';
import type {PlanProps} from './WorkoutsPlan';
// What stands at the top of Today, and on this card: a picture, a name and a few numbers, with its exercises and its buttons.
// `quick` are the round buttons beside the name, and `saving` says that it is being stored as done.
export type Face=Readonly<{key:string;status?:Status;state?:string;title:string;chips:readonly string[];lines?:readonly (PlanLine|SessionItem)[];circuits?:readonly Circuit[];session?:Session;saving?:boolean;quick?:ReactNode;bar?:ReactNode}>;
export function DailyCard({at,face:{status,title,chips,lines=[],circuits=[],session,saving,quick,bar},data}:{at:React.Ref<HTMLElement>;face:Face;data:WorkoutsData}){
 const name=useId();
 return <section ref={at} tabIndex={-1} className="wellness-panel wk-extra" aria-labelledby={name}><div className="wk-extra-head"><LinePicture line={lines.find(({section})=>section==='main')??lines[0]}/>
   <div><p><span>{saving?'Saving…':'Every day'}</span>{status&&<Pill status={status}/>}</p><h4 id={name}>{title}</h4><small>{chips.map(chip=>chip.replaceAll(' ','\u00a0')).join(' · ')}</small></div>{quick&&<div className="wk-dos" role="group" aria-labelledby={name}>{quick}</div>}</div>
  {bar&&<div className="wellness-actions">{bar}</div>}
  {lines.length>0&&<details><summary>{plural(lines.length,'exercise')}</summary><Tiles lines={lines} circuits={circuits} data={data} {...(session?{session}:{})}/></details>}</section>;
}
// One workout of the plan can be the one for every day. The mark is saved by itself, so the plan and the week stay as they are.
// A workout that the week plans shows this only while it is marked, so that the mark can be taken off.
export function DailyForm({template:{id,name},profileId,data:{plan,extras,dailyRevision},client,write,fresh,toRow}:PlanProps&{template:Template;toRow:()=>void}){
 const mark=dailyMark(extras),other=mark&&mark.templateId!==id?plan?.templates.find(template=>template.id===mark.templateId):undefined,saved={on:mark?.templateId===id,minutes:mark?.templateId===id&&mark.minutes!==null?String(mark.minutes):''};
 const [typed,setTyped]=useState<typeof saved|null>(null),[error,setError]=useState(''),{on,minutes}=typed??saved,different=on!==saved.on||on&&minutes.trim()!==saved.minutes,box=useRef<HTMLInputElement>(null),length=useRef<HTMLInputElement>(null),busy=blocked(write)||!fresh,planned=!!plan?.week.includes(id);
 // The button that was pressed is gone then, and so is this form when a planned workout has lost its mark.
 const save=useCheckedSave(client,write,()=>{setTyped(null);if(planned&&!on)toRow();else box.current?.focus();}),change=(more:Partial<typeof saved>)=>{setTyped({on,minutes,...more});setError('');};
 function submit(event:FormEvent){
  event.preventDefault();if(busy||!different)return;
  const count=on&&minutes.trim()?wholeNumber(minutes,1,WORKOUT_LIMITS.minutes):null;
  if(on&&minutes.trim()&&count===null){setError('Enter the minutes as a whole number, or leave it empty.');length.current?.focus();return;}
  void save({command:'save-workout-daily',profileId,mark:on?{templateId:id,minutes:count}:null,expected:dailyRevision});
 }
 if(planned&&!saved.on)return null;
 return <form className="wellness-form wk-extra-form" noValidate aria-label={'Every day: '+name} onSubmit={submit}><label className="wk-check"><input ref={box} type="checkbox" checked={on} onChange={event=>change({on:event.target.checked})}/><span>Also do this whole workout every day</span></label>
  {on&&<><p className="wellness-hint">It has its own place on Today and on Wellness, beside the workout of the day.{planned&&' On a day that plans it already, it stands there once.'}{other&&' It takes the place of '+other.name+', which stays in your plan.'}</p>
   <label>Usual length in minutes<input ref={length} inputMode="numeric" maxLength={4} autoComplete="off" placeholder="Optional" value={minutes} onChange={event=>change({minutes:event.target.value})}/><small>The green tick saves this length, and the calories are counted with it.</small></label></>}
  <p className="wellness-error" role="alert">{error}</p>{different&&<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={busy}>Save</button><button type="button" onClick={()=>{setTyped(null);setError('');box.current?.focus();}}>Cancel</button></div>}</form>;
}
