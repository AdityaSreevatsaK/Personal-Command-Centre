// The steps beside logging: what hurts, another exercise, and finishing.
import React,{useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {setCounts,WORKOUT_LIMITS,type Discomfort,type Effort,type Saved,type Session,type SessionItem} from '../../../../api/src/modules/health/workouts';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {ConfirmDelete} from './WellnessForms';
import {ExercisePicture} from './ExercisePicture';
import {figureWord,weekOf,workoutFigures} from './workout-brief';
import type {LibraryEntry} from './workout-library';
import {ACTIONS,CARE,confirmRest,doneText,FELT,finishSession,isWorrying,itemStatus,KINDS,placeText,PLACES,plural,readPlace,repeatedDiscomfort,RESOLVED,setsText,SEVERITIES,SIDES,wholeNumber} from './workout-model';
import {endWorkout,keepGoing} from './workout-complete';
import {clockIsShort} from './workout-energy';
import {clockIsLong,oddMinutes} from './workout-outliers';
import {Choices,Pill} from './WorkoutParts';
import {Icon,Sheet} from './WorkoutSheet';
import {Ring} from './WorkoutTimer';
import {worthStoring,type SessionKeeper} from './workouts-client';
type Typed={-readonly [K in keyof Omit<Discomfort,'place'>]:Discomfort[K]|''};
const NONE:Typed={kind:'',severity:'',resolved:'',action:'',lasted:''};
export function DiscomfortPanel({name,saved,onSave}:{name:string;saved:Discomfort|null;onSave:(entry:Discomfort)=>void}){
 const [entry,setEntry]=useState<Typed>(saved??NONE),[at,setAt]=useState(()=>saved?readPlace(saved.place):{place:'',side:''}),[error,setError]=useState(''),form=useRef<HTMLFormElement>(null);
 const pick=<K extends keyof Typed>(key:K)=>(value:Typed[K])=>{setEntry(old=>({...old,[key]:value}));setError('');};
 function submit(event:FormEvent){
  event.preventDefault();const {kind,severity,resolved,action,lasted}=entry;
  const missing=(text:string,title:string)=>{setError('Choose '+text+'.');form.current?.querySelector<HTMLElement>('[aria-label="'+title+'"] button,select[aria-label="'+title+'"]')?.focus();};
  if(!kind)return missing('what it is','What is it?');if(!at.place)return missing('where it is','Where?');if(!severity)return missing('how strong it is','How strong?');
  if(!resolved)return missing('whether it went away','After you stopped the movement');if(!action)return missing('what you did','What did you do?');
  onSave({kind,place:placeText(at.place,at.side),severity,resolved,action,lasted:lasted.trim()});
 }
 return <form ref={form} className="wellness-form" noValidate onSubmit={submit}><p className="wellness-hint">{name}. Only a record for you.</p>
  <Choices title="What is it?" items={KINDS} value={entry.kind} onPick={pick('kind')}/>
  <div className="wellness-fields"><label>Where?<select aria-label="Where?" value={at.place} onChange={event=>{setAt({...at,place:event.target.value});setError('');}}><option value="">Choose a place</option>{at.place&&!PLACES.some(place=>place===at.place)&&<option>{at.place}</option>}{PLACES.map(place=><option key={place}>{place}</option>)}</select></label><label>Which side?<select value={at.side} onChange={event=>setAt({...at,side:event.target.value})}><option value="">Middle or not sure</option>{SIDES.map(side=><option key={side}>{side}</option>)}</select></label></div>
  <Choices title="How strong?" items={SEVERITIES} value={entry.severity} onPick={pick('severity')}/><Choices title="After you stopped the movement" items={RESOLVED} value={entry.resolved} onPick={pick('resolved')}/>
  <label>How long did it last? (optional)<input value={entry.lasted} maxLength={40} autoComplete="off" placeholder="For example, 5 minutes" onChange={event=>pick('lasted')(event.target.value)}/></label>
  <Choices title="What did you do?" items={ACTIONS} value={entry.action} onPick={pick('action')}/>
  <div role="status">{isWorrying(entry)?<p className="wk-care"><strong>Stop this exercise.</strong> {CARE}</p>:<p className="wellness-hint">{CARE}</p>}</div>
  <p className="wellness-error" role="alert">{error}</p><button type="submit" className="wk-do">Save</button></form>;
}
// `library` is null until it is known: an empty one counts only once a new read confirms it. `retry` is there once the reading has failed.
export type Choice=Readonly<{library:readonly LibraryEntry[]|null;retry:(()=>void)|null;planHref:string}>;
export function PickPanel({swap,library,retry,planHref,sessions,today,onPick}:Choice&{swap:SessionItem|null;sessions:readonly Saved<Session>[];today:string;onPick:(entry:LibraryEntry)=>void}){
 const others=library?.filter(({id})=>id!==swap?.exerciseId)??[];
 return <div className="wellness-form">{swap&&<p className="wellness-hint">Only today changes. Logged sets stay.</p>}
  {library?!others.length&&<><p>{library.length?'There is no other exercise in your list yet.':'There are no exercises in your list yet.'} You can make or import them under Plan.</p><p><a className="wellness-link wk-tap" href={planHref}>Open Plan</a></p></>
   :<p role="status">{retry?'Your exercises could not be loaded just now.':'Loading your exercises…'}</p>}
  <ul className="wk-plain wk-rows">{others.map(entry=>{const seen=repeatedDiscomfort(sessions,entry.id,today);return <li key={entry.id}><button type="button" className="wk-item" onClick={()=>onPick(entry)}><ExercisePicture exerciseId={entry.id} name={entry.data.name} size="row"/><span><b>{entry.data.name}</b><small>{entry.data.muscles}{seen&&(entry.data.muscles?'. ':'')+'Discomfort lately: '+seen.places}</small></span></button></li>;})}</ul>
  {!library&&retry&&<button type="button" className="wk-ghost" onClick={retry}>Try again</button>}</div>;
}
// What marking the rest as done would record, exercise by exercise.
const restOf=(session:Session,marked:Session)=>session.items.flatMap((item,at)=>{const sets=marked.items[at]!.sets.filter((_,i)=>!item.ended&&item.sets[i]!.state==='open');return sets.length?[{at,name:item.name,sets:sets.length,text:doneText({...item,sets})}]:[];});
type Finish={keeper:SessionKeeper;session:Session;sessions:readonly Saved<Session>[];auto:boolean;clockMinutes:number|null;usual:number|null;sign:ReactNode;onBack:()=>void;onLeave:(notice:string)=>void};
// Finishing waits for a clear answer, so "Well done" is never said too early. A workout that is being logged is
// asked about once, and only while sets are open or its clock may be wrong. Marking sets never touches one that was
// logged or skipped. `sign` says how the saving goes, `usual` is what the person said that this workout takes, and
// `sessions` are the workouts that the marks of the week are about.
export function FinishPanel({keeper,session,sessions,auto,clockMinutes,usual,sign,onBack,onLeave}:Finish){
 const {phase,stored}=keeper.getSnapshot(),{done,extra}=setCounts(session),nothing=!worthStoring(session),closed=auto&&session.status==='finished',ended=closed&&stored.data?.status==='finished';
 // The clock says how long someone logged. Without a set logged it says nothing about the workout, and once that has
 // ended only what was saved counts, also when it is empty.
 const clocked=done+extra&&!closed?clockMinutes:null;
 // One that was forgotten has too many minutes, and one that was only for ticking off has too few. They stand at the top
 // then, instead of folded away. Too few are never filled in, and `asked` is set when only the sets marked at the end show it.
 const [long]=useState(()=>session.minutes===null&&clocked!==null&&clockIsLong(clocked)),[first]=useState(session.minutes),[hasty]=useState(()=>session.minutes===null&&clocked!==null&&clockIsShort(session,clocked)),[asked,setAsked]=useState(false),short=hasty||asked,check=(long||short)&&!ended,known=(auto&&!closed?usual:null)??'';
 const [minutes,setMinutes]=useState(()=>String(session.minutes??(hasty?null:clocked)??known)),[effort,setEffort]=useState<Effort>(session.effort),[note,setNote]=useState(session.note),[error,setError]=useState(''),[asking,setAsking]=useState(false),[ending,setEnding]=useState(false);
 const {odd,withdraw,asks}=useOddQuestion(),field=useRef<HTMLInputElement>(null),title=useRef<HTMLHeadingElement>(null),wanted=useRef(session);
 // A correction is over once it is stored. The page of a workout that ended stays until it is closed.
 const settled=!auto&&ending&&phase==='idle'&&!keeper.unsaved()&&stored.data?.status==='finished',busy=ending&&(phase==='saving'||phase==='waiting');
 useEffect(()=>{if(settled)onLeave('Workout saved.');},[settled]);
 // Another version may be chosen now, so this end no longer counts.
 useEffect(()=>{if(phase==='changed')setEnding(false);},[phase]);
 useEffect(()=>{if(asked)field.current?.focus();},[asked]);
 useEffect(()=>{if(closed){title.current?.focus({preventScroll:true});window.scrollTo(0,0);}},[closed,ended]);
 const oddOnes=(count:number|null)=>oddMinutes(count,first,'minutes');
 // Kept in the workout as it is typed, so that leaving with the phone's Back loses nothing. Minutes that are to be asked about wait.
 const keep=(typed:Partial<Pick<Session,'minutes'|'effort'|'note'>>)=>keeper.change({...session,...typed},800);
 // The minutes may be folded away when they are what is asked about.
 const unfold=()=>{const box=field.current?.closest('details');if(box)box.open=true;};
 // Gives the typed values once they can be saved, or shows what is wrong with them.
 function checked(sure:boolean):Pick<Session,'minutes'|'effort'|'note'>|null{
  const typed=minutes.trim(),count=typed?wholeNumber(typed,1,WORKOUT_LIMITS.minutes):null;
  if(typed&&count===null){unfold();setError('Enter the minutes as a whole number, or leave it empty.');field.current?.focus();return null;}
  setError('');if(!sure&&asks(oddOnes(count))){unfold();return null;}
  withdraw();return {minutes:count,effort,note};
 }
 function save(what:Session,sure:boolean){
  if(!short&&session.minutes===null&&clocked!==null&&minutes===String(clocked)&&clockIsShort(what,clocked)){setAsked(true);setMinutes(String(known));return;}
  wanted.current=what;const facts=checked(sure);if(!facts)return;
  endWorkout(keeper,session,finishSession(what,facts));setEnding(true);
 }
 // What was added after the end is saved on the way out.
 function close(sure:boolean){
  const facts=checked(sure);if(!facts)return;const last=finishSession(session,facts);
  if(last.minutes!==session.minutes||last.effort!==session.effort||last.note!==session.note)keeper.change(last);
  if(keeper.unsaved())keeper.save();onLeave('');
 }
 const remove=()=>{keeper.change(null);keeper.save();};
 // Until the end is saved, the person can still go back to an open workout, as it was before.
 const back=()=>{if(closed&&!ended)keepGoing(keeper);onBack();};
 const facts=<><div className="wellness-fields"><label>Minutes<input ref={field} data-field="minutes" inputMode="numeric" maxLength={4} autoComplete="off" value={minutes} onChange={event=>{setMinutes(event.target.value);const count=wholeNumber(event.target.value,1,WORKOUT_LIMITS.minutes);if(!oddOnes(count).length)keep({minutes:count});}}/>{check&&<small>{long?'From the clock, which may have kept running. Please check it.':'The clock says '+clocked+' min, which is shorter than these sets take. How long did the workout take? '+(known===''?'You can leave it empty.':'It starts with the usual length; change it or leave it empty.')}</small>}</label></div>
  <Choices title="How did it feel?" items={FELT} value={effort} optional onPick={value=>{setEffort(value);keep({effort:value});}}/><label>Note<textarea rows={2} maxLength={WORKOUT_LIMITS.note} value={note} onChange={event=>{setNote(event.target.value);keep({note:event.target.value.trim()});}}/></label></>;
 const folded=<details className="wk-fold" open={check}><summary>Feeling, minutes, note</summary><div className="wellness-form">{facts}</div></details>,wrong=<p className="wellness-error" role="alert">{error}</p>;
 if(closed&&!ended){
  const refused=phase==='refused';
  return <div className="wk-screen wk-end"><div className="wk-signs">{sign}</div><Ring className="wk-ring-end" part={.25}><Icon name={phase==='saving'?'timer':'unsaved'} size={56}/></Ring><h2 ref={title} tabIndex={-1}>{phase==='saving'?'Saving':refused?'Not saved':'Not saved yet'}</h2>
   {phase!=='saving'&&<p className="wk-then">{refused?'Your workout is still here.':'It is tried again by itself. Keep this page open.'}</p>}
   <div className="wk-foot">{phase!=='saving'&&<button type="button" className="wk-do" onClick={()=>keeper.retry()}>Try now</button>}<button type="button" className="wk-ghost" onClick={back}>Keep going</button></div></div>;
 }
 if(ended){
  const {exercises,sets}=workoutFigures(session),kcal=session.energy?.kcal,figures=[...(session.minutes===null?[]:[[String(session.minutes),'min']]),[String(exercises),figureWord(exercises,'exercise')],[String(sets),figureWord(sets,'set')],...(kcal===undefined?[]:[[kcal.toLocaleString('en-GB'),'kcal']])];
  return <form className="wk-screen wk-end" noValidate onSubmit={(event:FormEvent)=>{event.preventDefault();close(false);}} onChange={withdraw}><div className="wk-signs">{sign}</div><Ring className="wk-ring-end" part={1}><svg aria-hidden="true" viewBox="0 0 24 24" width="76" height="76" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 12.8 10.3 17 17.5 7"/></svg></Ring>
   <h2 ref={title} tabIndex={-1}>Well done</h2><dl className="wk-sums">{figures.map(([count,word])=><div key={word}><dt>{word}</dt><dd>{count}</dd></div>)}</dl>
   <ol className="wk-plain wk-ticks">{weekOf(session,sessions).map(({day,done:hit})=><li key={day} data-done={hit||undefined}><span aria-hidden="true">{hit?<Icon name="tick" size={20}/>:day.charAt(0)}</span><span className="wellness-hidden">{day}{hit&&': done'}</span></li>)}</ol>
   {folded}{wrong}{odd.length>0?<OddQuestion odd={odd} busy={false} onSave={()=>close(true)} onChange={withdraw}/>:<div className="wk-foot"><button type="submit" className="wk-do">Close</button></div>}</form>;
 }
 const marked=auto?confirmRest(session):session,rest=restOf(session,marked),open=rest.reduce((sum,{sets})=>sum+sets,0);
 if(nothing&&!open)return <Sheet title="Nothing logged yet" onClose={onBack}><button type="button" className="wk-do" onClick={onBack}>Go back</button><button type="button" className="wk-ghost" onClick={auto?remove:()=>{keeper.change(stored.data);onLeave('');}}>Close without saving</button></Sheet>;
 const question=odd.length>0&&<OddQuestion odd={odd} busy={busy} onSave={()=>save(wanted.current,true)} onChange={withdraw}/>;
 const discard=auto&&!nothing&&(asking?<ConfirmDelete label="Discard workout" question="Discard this workout? The sets you logged will not be kept." busy={busy} onCancel={()=>setAsking(false)} onDelete={remove}/>:<button type="button" className="wk-quiet" onClick={()=>setAsking(true)}>Discard this workout</button>);
 if(auto)return <Sheet title={!open?'Check the minutes':nothing?'Nothing logged yet':plural(open,'set')+' left'} onClose={back}><form className="wellness-form wk-finish" noValidate onSubmit={(event:FormEvent)=>event.preventDefault()} onChange={withdraw}>{check&&folded}
  {wrong}{question||(open?<><button type="button" className="wk-do" onClick={()=>save(marked,false)}>{nothing?'Mark all done':'Mark done'}</button><button type="button" className="wk-ghost" onClick={nothing?remove:()=>save(session,false)}>{nothing?'Close without saving':'Leave open'}</button></>:<button type="button" className="wk-do" onClick={()=>save(session,false)}>Finish</button>)}
  {open>0&&<details className="wk-fold"><summary>What “{nothing?'Mark all done':'Mark done'}” saves</summary><ul className="wk-plain wk-lines">{rest.map(({at,name,sets,text})=><li key={at}><b>{name}</b><span>{plural(sets,'set')}: {text}</span></li>)}</ul></details>}
  {!check&&!nothing&&folded}{discard}</form></Sheet>;
 return <Sheet title="Save the changes" onClose={back}><form className="wellness-form wk-finish" noValidate onSubmit={(event:FormEvent)=>{event.preventDefault();if(!busy)save(session,false);}} onChange={withdraw}><p>{setsText(session)}</p>{facts}
  <details className="wk-fold"><summary>All exercises</summary><ul className="wk-plain wk-lines">{session.items.map((item,at)=><li key={at}><b>{item.name}</b><span>{doneText(item)}</span><Pill status={itemStatus(session,at,false)}/></li>)}</ul></details>
  {wrong}<p className="wellness-hint" role="status">{!ending?'':phase==='waiting'?'Not saved yet. It is tried again by itself, so keep this page open.':phase==='saving'?'Saving…':''}</p>
  {question||<button type="submit" className="wk-do" aria-disabled={busy||undefined}>Save workout</button>}</form></Sheet>;
}
