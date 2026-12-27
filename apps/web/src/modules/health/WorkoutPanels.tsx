// The steps beside logging: what hurts, another exercise, and finishing.
import React,{useEffect,useRef,useState,type FormEvent} from 'react';
import {setCounts,WORKOUT_LIMITS,type Discomfort,type Effort,type Saved,type Session,type SessionItem} from '../../../../api/src/modules/health/workouts';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {ConfirmDelete} from './WellnessForms';
import type {LibraryEntry} from './workout-library';
import {ACTIONS,CARE,doneText,FELT,finishSession,isWorrying,itemStatus,KINDS,placeText,PLACES,readPlace,repeatedDiscomfort,RESOLVED,setsText,SEVERITIES,SIDES,wholeNumber} from './workout-model';
import {oddMinutes} from './workout-outliers';
import {Choices,Pill} from './WorkoutParts';
import type {SessionKeeper} from './workouts-client';
type Typed={-readonly [K in keyof Omit<Discomfort,'place'>]:Discomfort[K]|''};
const NONE:Typed={kind:'',severity:'',resolved:'',action:'',lasted:''};
export function DiscomfortPanel({name,saved,onSave,onCancel}:{name:string;saved:Discomfort|null;onSave:(entry:Discomfort)=>void;onCancel:()=>void}){
 const [entry,setEntry]=useState<Typed>(saved??NONE),[at,setAt]=useState(()=>saved?readPlace(saved.place):{place:'',side:''}),[error,setError]=useState(''),form=useRef<HTMLFormElement>(null);
 const pick=<K extends keyof Typed>(key:K)=>(value:Typed[K])=>{setEntry(old=>({...old,[key]:value}));setError('');};
 function submit(event:FormEvent){
  event.preventDefault();const {kind,severity,resolved,action,lasted}=entry;
  const missing=(text:string,title:string)=>{setError('Choose '+text+'.');form.current?.querySelector<HTMLElement>('[aria-label="'+title+'"] button,select[aria-label="'+title+'"]')?.focus();};
  if(!kind)return missing('what it is','What is it?');if(!at.place)return missing('where it is','Where?');if(!severity)return missing('how strong it is','How strong?');
  if(!resolved)return missing('whether it went away','After you stopped the movement');if(!action)return missing('what you did','What did you do?');
  onSave({kind,place:placeText(at.place,at.side),severity,resolved,action,lasted:lasted.trim()});
 }
 return <form ref={form} className="wellness-form" noValidate onSubmit={submit}><h3 tabIndex={-1}>Something hurts</h3><p className="wellness-hint">{name}. This is only a record for you.</p>
  <Choices title="What is it?" items={KINDS} value={entry.kind} onPick={pick('kind')}/>
  <div className="wellness-fields"><label>Where?<select aria-label="Where?" value={at.place} onChange={event=>{setAt({...at,place:event.target.value});setError('');}}><option value="">Choose a place</option>{at.place&&!PLACES.some(place=>place===at.place)&&<option>{at.place}</option>}{PLACES.map(place=><option key={place}>{place}</option>)}</select></label><label>Which side?<select value={at.side} onChange={event=>setAt({...at,side:event.target.value})}><option value="">Middle or not sure</option>{SIDES.map(side=><option key={side}>{side}</option>)}</select></label></div>
  <Choices title="How strong?" items={SEVERITIES} value={entry.severity} onPick={pick('severity')}/><Choices title="After you stopped the movement" items={RESOLVED} value={entry.resolved} onPick={pick('resolved')}/>
  <label>How long did it last? (optional)<input value={entry.lasted} maxLength={40} autoComplete="off" placeholder="For example, 5 minutes" onChange={event=>pick('lasted')(event.target.value)}/></label>
  <Choices title="What did you do?" items={ACTIONS} value={entry.action} onPick={pick('action')}/>
  <div role="status">{isWorrying(entry)?<p className="wk-care"><strong>Stop this exercise.</strong> {CARE}</p>:<p className="wellness-hint">{CARE}</p>}</div>
  <p className="wellness-error" role="alert">{error}</p><div className="wellness-actions"><button type="submit" className="wellness-primary">Save</button><button type="button" onClick={onCancel}>Cancel</button></div></form>;
}
// `library` is null until it is known: an empty one counts only once a new read confirms it. `retry` is there once the reading has failed.
export type Choice=Readonly<{library:readonly LibraryEntry[]|null;retry:(()=>void)|null;planHref:string}>;
export function PickPanel({swap,library,retry,planHref,sessions,today,onPick,onCancel}:Choice&{swap:SessionItem|null;sessions:readonly Saved<Session>[];today:string;onPick:(entry:LibraryEntry)=>void;onCancel:()=>void}){
 const others=library?.filter(({id})=>id!==swap?.exerciseId)??[];
 return <div className="wellness-form"><h3 tabIndex={-1}>{swap?'Swap '+swap.name:'Add an exercise'}</h3>{swap&&<p className="wellness-hint">Only this workout changes. Sets you have logged are kept.</p>}
  {library?!others.length&&<><p>{library.length?'There is no other exercise in your list yet.':'There are no exercises in your list yet.'} You can make or import them under Plan.</p><p><a className="wellness-link wk-tap" href={planHref}>Open Plan</a></p></>
   :<p role="status">{retry?'Your exercises could not be loaded just now.':'Loading your exercises…'}</p>}
  <ul className="wk-plain wk-list">{others.map(entry=>{const seen=repeatedDiscomfort(sessions,entry.id,today);return <li key={entry.id}><button type="button" className="wk-row" onClick={()=>onPick(entry)}><span><strong>{entry.data.name}</strong><small>{entry.data.muscles||'No muscles noted'}{seen&&'. Discomfort recorded lately: '+seen.places}</small></span></button></li>;})}</ul>
  <div className="wellness-actions">{!library&&retry&&<button type="button" onClick={retry}>Try again</button>}<button type="button" onClick={onCancel}>Cancel</button></div></div>;
}
// Finishing waits for a clear answer, so "saved" is never said too early.
export function FinishPanel({keeper,session,auto,clockMinutes,onBack,onLeave}:{keeper:SessionKeeper;session:Session;auto:boolean;clockMinutes:number|null;onBack:()=>void;onLeave:(notice:string)=>void}){
 const [minutes,setMinutes]=useState(()=>String(session.minutes??clockMinutes??'')),[effort,setEffort]=useState<Effort>(session.effort),[note,setNote]=useState(session.note),[error,setError]=useState(''),[asking,setAsking]=useState(false),[ending,setEnding]=useState(auto&&session.status==='finished');
 const {odd,withdraw,asks}=useOddQuestion(),field=useRef<HTMLInputElement>(null),{phase,data,stored}=keeper.getSnapshot(),{done,planned,extra}=setCounts(session),left=planned-done,nothing=done+extra===0&&session.items.every(item=>item.discomfort.length===0);
 // The log itself leads out of a workout that ended.
 const settled=!auto&&ending&&phase==='idle'&&!keeper.unsaved()&&stored.data?.status==='finished';
 useEffect(()=>{if(settled)onLeave('Workout saved.');},[settled]);
 // Another version may be chosen now, so this end no longer counts.
 useEffect(()=>{if(phase==='changed')setEnding(false);},[phase]);
 function save(sure:boolean){
  const typed=minutes.trim(),count=typed?wholeNumber(typed,1,WORKOUT_LIMITS.minutes):null;
  if(typed&&count===null){setError('Enter the minutes as a whole number, or leave it empty.');field.current?.focus();return;}
  setError('');if(!sure&&asks(oddMinutes(count,stored.data?.minutes??null,'minutes')))return;
  withdraw();keeper.change(finishSession(session,{minutes:count,effort,note}));keeper.save();setEnding(true);
 }
 const remove=()=>{keeper.change(null);keeper.save();};
 // Until the end is saved, the person can still go back to an open workout.
 const back=()=>{if(auto&&session.status==='finished')keeper.change({...session,status:'open'});onBack();};
 if(nothing)return <div className="wellness-form"><h3 tabIndex={-1}>Nothing is logged yet</h3><p>There is nothing to save. No exercise will be marked as done.</p><div className="wellness-actions"><button type="button" className="wellness-primary" onClick={onBack}>Go back to the workout</button>{auto?<button type="button" onClick={remove}>Close without saving</button>:<button type="button" onClick={()=>{keeper.change(stored.data);onLeave('');}}>Leave without saving</button>}</div></div>;
 const busy=ending&&(phase==='saving'||phase==='waiting');
 return <form className="wellness-form" noValidate onSubmit={(event:FormEvent)=>{event.preventDefault();if(!busy)save(false);}} onChange={withdraw}><h3 tabIndex={-1}>{auto?'Finish workout':'Review and save'}</h3><p>{setsText(session)} logged.{left>0&&' '+(left===1?'The other one':'The other '+left)+' will be saved as not done or skipped. You can finish at any point.'}</p>
  <ul className="wk-plain wk-items wk-short">{session.items.map((item,at)=><li key={at}><div className="wk-item-head"><h5>{item.name}</h5><Pill status={itemStatus(session,at,false)}/></div><p>{doneText(item)}</p></li>)}</ul>
  <div className="wellness-fields"><label>Minutes<input ref={field} data-field="minutes" inputMode="numeric" maxLength={4} autoComplete="off" value={minutes} onChange={event=>setMinutes(event.target.value)}/>{clockMinutes!==null&&<small>From the clock. Change it if it is wrong.</small>}</label></div>
  <Choices title="How did it feel? (optional)" items={FELT} value={effort} optional onPick={setEffort}/><label>Note (optional)<textarea rows={2} maxLength={WORKOUT_LIMITS.note} value={note} onChange={event=>setNote(event.target.value)}/></label>
  <p className="wellness-error" role="alert">{error}</p><p className="wellness-hint" role="status">{!ending?'':phase==='waiting'?'Not saved yet. It is tried again by itself, so keep this page open.':phase==='saving'?'Saving…':''}</p>
  {odd.length>0?<OddQuestion odd={odd} busy={busy} onSave={()=>save(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary wk-big" aria-disabled={busy||undefined}>Save workout</button><button type="button" onClick={back}>Keep going</button></div>}
  {auto&&(asking?<ConfirmDelete label="Discard workout" question="Discard this workout? The sets you logged will not be kept." busy={busy} onCancel={()=>setAsking(false)} onDelete={remove}/>:<div><button type="button" className="wellness-quiet" onClick={()=>setAsking(true)}>Discard this workout</button></div>)}</form>;
}
