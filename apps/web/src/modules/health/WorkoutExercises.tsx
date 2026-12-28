import React,{useRef,useState,type FormEvent,type Ref} from 'react';
import {videoAddress,WORKOUT_LIMITS,type Exercise} from '../../../../api/src/modules/health/workouts';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {PaceFields,RestField,TargetFields} from './PlanFields';
import {blocked,ChangedNotice,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {movementOf,type LibraryEntry} from './workout-library';
import {FELT,plainText,targetText,UNIT_NAMES} from './workout-model';
import {oddTarget} from './workout-outliers';
import {paceText} from './workout-lines';
import {paceInputs,readPace,readRest,readTarget,restInput,secondsText,targetInputs} from './workout-plan-edit';
import {LinePicture} from './WorkoutParts';
import type {PlanProps} from './WorkoutsPlan';
const BLANK:Exercise={name:'',muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:{sets:1,low:8,high:12,loadG:null},pace:null,restS:null,video:'',level:'',how:'',safety:'',progression:''};
// The page explains a refused address before anything is sent.
const VIDEO='Use the https address of one YouTube video, for example one that starts with https://youtu.be/ or https://www.youtube.com/watch. Playlists, channels and other sites are not accepted.';
const FACTS=[['muscles','Muscles'],['equipment','Equipment'],['how','How to do it'],['safety','Safety'],['progression','To progress']] as const;
const SIDE_WORDS={'':'Both together',arm:'Each arm',leg:'Each leg',side:'Each side'},LOADS={body:'No weight',weight:'Weight in kg'},LEVELS={'':'Not noted',...FELT};
function ExerciseForm({profileId,client,write,fresh,id,entry,onDone}:PlanProps&{id:string;entry:LibraryEntry|null;onDone:(id:string)=>void}){
 const from=entry?.data??BLANK,revision=entry?.revision??0,[typed,setTyped]=useState(from),[target,setTarget]=useState(()=>targetInputs(from.target)),[pace,setPace]=useState(()=>paceInputs(from.pace)),[rest,setRest]=useState(()=>restInput(from.restS)),[base,setBase]=useState(revision),[existing]=useState(entry!==null),[key,setKey]=useState(id),[error,setError]=useState(''),form=useRef<HTMLFormElement>(null),first=useOpeningFocus<HTMLInputElement>();
 const save=useCheckedSave(client,write,()=>onDone(key)),{odd,withdraw,asks}=useOddQuestion(),changed=base!==revision&&!blocked(write);
 const touched=()=>{setError('');withdraw();};
 const type=<K extends keyof Exercise>(key:K,value:Exercise[K])=>{setTyped({...typed,[key]:value});touched();};
 const fail=(text:string,field:string)=>{setError(text);form.current?.querySelector<HTMLElement>('[data-field='+field+']')?.focus();};
 function submit(sure:boolean){
  const text=(key:'name'|'muscles'|'equipment')=>plainText(typed[key]),long=(key:'how'|'safety'|'progression')=>plainText(typed[key],true),name=text('name');
  if(!name){fail('Give the exercise a name.','name');return;}
  const read=readTarget(target,'Usual target');if('wrong' in read){fail(read.text,read.wrong+'-usual');return;}
  const paced=readPace(pace,'Pace'),restS=readRest(rest,'Rest'),video=videoAddress(typed.video.trim());
  if(paced&&'wrong' in paced){fail(paced.text,paced.wrong+'-usual');return;}
  if(restS!==null&&typeof restS==='object'){fail(restS.text,'rest-usual');return;}
  if(video===null){fail('Video: this address cannot be used. '+VIDEO,'video');return;}
  setError('');if(!sure&&asks(oddTarget(name,typed,read,entry?.data.target??null,box=>box+'-usual')))return;
  void save({command:'save-workout-exercise',profileId,id:key,data:{...typed,name,muscles:text('muscles'),equipment:text('equipment'),how:long('how'),safety:long('safety'),progression:long('progression'),target:read,pace:paced,restS,video},expected:base});
 }
 const line=(key:'muscles'|'equipment',label:string)=><label>{label}<input value={typed[key]} maxLength={WORKOUT_LIMITS.short} autoComplete="off" onChange={event=>type(key,event.target.value)}/></label>;
 const area=(key:'how'|'safety'|'progression',label:string)=><label>{label}<textarea rows={key==='how'?3:2} maxLength={WORKOUT_LIMITS.note} value={typed[key]} onChange={event=>type(key,event.target.value)}/></label>;
 const choice=<K extends 'unit'|'side'|'load'|'level'>(key:K,label:string,items:Readonly<Record<Exercise[K],string>>)=><label>{label}<select value={typed[key]} onChange={event=>type(key,event.target.value as Exercise[K])}>{(Object.keys(items) as Exercise[K][]).map(value=><option key={value} value={value}>{items[value]}</option>)}</select></label>;
 return <form ref={form} className="wellness-form wk-edit" noValidate onSubmit={(event:FormEvent)=>{event.preventDefault();submit(false);}}><h4>{existing?'Edit exercise':'New exercise'}</h4>
  <label>Name<input ref={first} data-field="name" value={typed.name} maxLength={60} autoComplete="off" onChange={event=>type('name',event.target.value)}/></label>
  <div className="wellness-fields">{line('muscles','Muscles')}{line('equipment','Equipment')}{choice('unit','Counted in',UNIT_NAMES)}{choice('side','Counted for',SIDE_WORDS)}{choice('load','Weight',LOADS)}{choice('level','Difficulty',LEVELS)}</div>
  <div role="group" aria-label="Usual target"><p className="wellness-hint">Usual target</p><TargetFields id="-usual" typed={target} unit={UNIT_NAMES[typed.unit]} weighted={typed.load==='weight'||target.load!==''} onChange={more=>{setTarget({...target,...more});touched();}}/></div>
  <PaceFields id="-usual" typed={pace} onChange={more=>{setPace({...pace,...more});touched();}}/>
  <RestField id="-usual" value={rest} onType={value=>{setRest(value);touched();}}/>
  <label>YouTube video, optional<input data-field="video" inputMode="url" maxLength={300} autoComplete="off" spellCheck={false} placeholder="https://youtu.be/…" value={typed.video} onChange={event=>type('video',event.target.value)}/><small>Shown as a link. Nothing is loaded from YouTube here.</small></label>
  {area('how','How to do it')}{area('safety','Safety')}{area('progression','How to progress')}
  {/* An exercise that was deleted meanwhile is put back under a new id. */}
  {changed&&<ChangedNotice saved={entry?from.name+', '+targetText(from)+'.':'deleted.'} onLoad={()=>{if(!entry){onDone(key);return;}setTyped(from);setTarget(targetInputs(from.target));setPace(paceInputs(from.pace));setRest(restInput(from.restS));setBase(revision);touched();}} onKeep={()=>{setBase(revision);if(!entry)setKey(crypto.randomUUID());withdraw();}}/>}
  <p className="wellness-error" role="alert">{error}</p>{odd.length>0&&!changed?<OddQuestion odd={odd} busy={blocked(write)||!fresh} onSave={()=>submit(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||!fresh||changed}>Save exercise</button><button type="button" onClick={()=>onDone(key)}>Cancel</button></div>}</form>;
}
export function WorkoutExercises({top,onImport,...props}:PlanProps&{top:Ref<HTMLHeadingElement>;onImport:(()=>void)|null}){
 const {profileId,data:{library},client,write,fresh}=props,[open,setOpen]=useState<string|null>(null),[form,setForm]=useState<Readonly<{id:string;from:LibraryEntry|null}>|null>(null),[asking,setAsking]=useState(false),busy=blocked(write)||!fresh,entryOf=(id:string)=>library.find(x=>x.id===id)??null;
 // An exercise deleted elsewhere keeps its place while it is being edited, so nothing typed is lost.
 const rows=form?.from&&!entryOf(form.id)?[...library,form.from].sort((a,b)=>a.data.name.localeCompare(b.data.name,'en-GB')):library;
 const editing=(id:string)=><ExerciseForm key={id} {...props} id={id} entry={entryOf(id)} onDone={saved=>{setOpen(saved);setForm(null);}}/>;
 const remove=({id,revision}:LibraryEntry)=>void client.write({command:'delete-workout-exercise',profileId,id,expected:revision}).then(done=>{if(done)setAsking(false);});
 const add=library.length<WORKOUT_LIMITS.exercises&&!form&&<button type="button" onClick={()=>setForm({id:crypto.randomUUID(),from:null})}>New exercise</button>;
 return <section className="wellness-panel" aria-label="Exercises"><div className="wellness-heading"><h3 ref={top} tabIndex={-1}>Exercises</h3>{rows.length>0&&add}</div>
  {form&&!form.from&&!entryOf(form.id)&&editing(form.id)}
  {!rows.length&&add&&(fresh?<><p>No exercises yet. Make one, or import a list.</p><div className="wellness-actions">{add}{onImport&&<button type="button" onClick={onImport}>Import exercises</button>}</div></>:<p role="status">Your exercises are not loaded yet.</p>)}
  <ul className="wk-plain wk-list">{rows.map(entry=>{const {id,data}=entry,here=open===id;return <li key={id}>{form?.id===id?editing(id):<><button type="button" className="wk-row" aria-expanded={here} onClick={()=>{setOpen(here?null:id);setAsking(false);}}><LinePicture line={{exerciseId:id,name:data.name}}/><span className="wk-row-words"><strong>{data.name}</strong> <small>{data.muscles||UNIT_NAMES[data.unit]}</small></span></button>
   {here&&<div className="wk-detail"><dl className="wk-about">{FACTS.filter(([key])=>data[key]).map(([key,word])=><div key={key}><dt>{word}</dt><dd>{data[key]}</dd></div>)}{data.level&&<div><dt>Difficulty</dt><dd>{FELT[data.level]}</dd></div>}<div><dt>Usual target</dt><dd>{targetText({...movementOf(entry),target:data.target})}</dd></div>{data.pace&&<div><dt>Pace</dt><dd>{paceText(data.pace)}</dd></div>}{data.restS!==null&&<div><dt>Rest after a set</dt><dd>{secondsText(data.restS)}</dd></div>}</dl>
    {data.video&&<p><a className="wellness-link wk-tap" href={data.video} target="_blank" rel="noopener noreferrer">Video on YouTube (new tab)</a></p>}
    {asking?<ConfirmDelete label="Delete exercise" question={<>Delete {data.name}? Workouts that use it keep their own copy.</>} busy={busy} onCancel={()=>setAsking(false)} onDelete={()=>remove(entry)}/>
     :<div className="wellness-actions"><button type="button" aria-label={'Edit '+data.name} onClick={()=>setForm({id,from:entry})}>Edit</button><button type="button" aria-label={'Delete '+data.name} disabled={busy} onClick={()=>setAsking(true)}>Delete</button></div>}</div>}</>}</li>;})}</ul></section>;
}
