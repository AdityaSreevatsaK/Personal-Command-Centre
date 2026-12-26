import React,{useRef,useState,type FormEvent} from 'react';
import {WORKOUT_LIMITS,type Exercise} from '../../../../api/src/modules/health/workouts';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {blocked,ChangedNotice,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {movementOf,type LibraryEntry} from './workout-library';
import {FELT,targetText,UNIT_NAMES} from './workout-model';
import {oddTarget} from './workout-outliers';
import {readTarget,TargetFields,targetInputs,type PlanProps} from './WorkoutsPlan';
const BLANK:Exercise={name:'',muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:{sets:2,low:8,high:10,loadG:null},level:'',how:'',safety:'',progression:''};
const FACTS=[['muscles','Muscles'],['equipment','Equipment'],['how','How to do it'],['safety','Safety'],['progression','To progress']] as const;
const SIDE_WORDS={'':'Both together',arm:'Each arm',leg:'Each leg',side:'Each side'},LOADS={body:'No weight',weight:'Weight in kg'},LEVELS={'':'Not noted',...FELT};
function ExerciseForm({profileId,client,write,fresh,id,entry,onDone}:PlanProps&{id:string;entry:LibraryEntry|null;onDone:()=>void}){
 const from=entry?.data??BLANK,revision=entry?.revision??0,[typed,setTyped]=useState(from),[target,setTarget]=useState(()=>targetInputs(from.target)),[base,setBase]=useState(revision),[error,setError]=useState(''),form=useRef<HTMLFormElement>(null),first=useOpeningFocus<HTMLInputElement>();
 const save=useCheckedSave(client,write,onDone),{odd,withdraw,asks}=useOddQuestion(),changed=base!==revision&&!blocked(write);
 const type=<K extends keyof Exercise>(key:K,value:Exercise[K])=>{setTyped({...typed,[key]:value});setError('');withdraw();};
 const fail=(text:string,field:string)=>{setError(text);form.current?.querySelector<HTMLElement>('[data-field='+field+']')?.focus();};
 function submit(sure:boolean){
  const text=(key:'name'|'muscles'|'equipment'|'how'|'safety'|'progression')=>typed[key].trim(),name=text('name');
  if(!name){fail('Give the exercise a name.','name');return;}
  const read=readTarget(target,'Usual target');if('wrong' in read){fail(read.text,read.wrong+'-usual');return;}
  setError('');if(!sure&&asks(oddTarget(name,typed,read,entry?.data.target??null,box=>box+'-usual')))return;
  void save({command:'save-workout-exercise',profileId,id,data:{...typed,name,muscles:text('muscles'),equipment:text('equipment'),how:text('how'),safety:text('safety'),progression:text('progression'),target:read},expected:base});
 }
 const line=(key:'muscles'|'equipment',label:string)=><label>{label}<input value={typed[key]} maxLength={WORKOUT_LIMITS.short} autoComplete="off" onChange={event=>type(key,event.target.value)}/></label>;
 const area=(key:'how'|'safety'|'progression',label:string)=><label>{label}<textarea rows={key==='how'?3:2} maxLength={WORKOUT_LIMITS.note} value={typed[key]} onChange={event=>type(key,event.target.value)}/></label>;
 const choice=<K extends 'unit'|'side'|'load'|'level'>(key:K,label:string,items:Readonly<Record<Exercise[K],string>>)=><label>{label}<select value={typed[key]} onChange={event=>type(key,event.target.value as Exercise[K])}>{(Object.keys(items) as Exercise[K][]).map(value=><option key={value} value={value}>{items[value]}</option>)}</select></label>;
 return <form ref={form} className="wellness-form wk-edit" noValidate onSubmit={(event:FormEvent)=>{event.preventDefault();submit(false);}}><h4>{entry?'Edit exercise':'New exercise'}</h4>
  <label>Name<input ref={first} data-field="name" value={typed.name} maxLength={60} autoComplete="off" onChange={event=>type('name',event.target.value)}/></label>
  <div className="wellness-fields">{line('muscles','Muscles')}{line('equipment','Equipment')}{choice('unit','Counted in',UNIT_NAMES)}{choice('side','Counted for',SIDE_WORDS)}{choice('load','Weight',LOADS)}{choice('level','Difficulty',LEVELS)}</div>
  <div role="group" aria-label="Usual target"><p className="wellness-hint">Usual target</p><TargetFields id="-usual" typed={target} unit={UNIT_NAMES[typed.unit]} weighted={typed.load==='weight'||target.load!==''} onChange={more=>{setTarget({...target,...more});setError('');withdraw();}}/></div>
  {area('how','How to do it')}{area('safety','Safety')}{area('progression','How to progress')}
  {changed&&<ChangedNotice saved={from.name+', '+targetText({...from,target:from.target})+'.'} onLoad={()=>{setTyped(from);setTarget(targetInputs(from.target));setBase(revision);setError('');withdraw();}} onKeep={()=>{setBase(revision);withdraw();}}/>}
  <p className="wellness-error" role="alert">{error}</p>{odd.length>0&&!changed?<OddQuestion odd={odd} busy={blocked(write)||!fresh} onSave={()=>submit(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||!fresh||changed}>Save exercise</button><button type="button" onClick={onDone}>Cancel</button></div>}</form>;
}
export function WorkoutExercises(props:PlanProps){
 const {profileId,data:{library},client,write,fresh}=props,[open,setOpen]=useState<string|null>(null),[form,setForm]=useState<string|null>(null),[asking,setAsking]=useState(false),busy=blocked(write)||!fresh,own=library.filter(x=>x.revision>0).length;
 const editing=(id:string,entry:LibraryEntry|null)=><ExerciseForm key={id} {...props} id={id} entry={entry} onDone={()=>{setOpen(id);setForm(null);}}/>;
 const remove=({id,revision}:LibraryEntry)=>void client.write({command:'delete-workout-exercise',profileId,id,expected:revision}).then(done=>{if(done)setAsking(false);});
 return <section className="wellness-panel" aria-label="Exercises"><div className="wellness-heading"><h3>Exercises</h3>{own<WORKOUT_LIMITS.exercises&&!form&&<button type="button" onClick={()=>setForm(crypto.randomUUID())}>New exercise</button>}</div>
  {form&&!library.some(x=>x.id===form)&&editing(form,null)}
  <ul className="wk-plain wk-list">{library.map(entry=>{const {id,revision,builtIn,data}=entry,here=open===id;return <li key={id}>{form===id?editing(id,entry):<><button type="button" className="wk-row" aria-expanded={here} onClick={()=>{setOpen(here?null:id);setAsking(false);}}><span><strong>{data.name}</strong><small>{data.muscles||'No muscles noted'}</small></span></button>
   {here&&<div className="wk-detail"><dl className="wk-about">{FACTS.filter(([key])=>data[key]).map(([key,word])=><div key={key}><dt>{word}</dt><dd>{data[key]}</dd></div>)}{data.level&&<div><dt>Difficulty</dt><dd>{FELT[data.level]}</dd></div>}<div><dt>Usual target</dt><dd>{targetText({...movementOf(entry),target:data.target})}</dd></div></dl>
    {asking?<ConfirmDelete label={builtIn?'Use the original':'Delete exercise'} question={builtIn?<>Use the original {data.name} again? Your changes to it are removed. Saved workouts stay as they are.</>:<>Delete {data.name}? Workouts that use it keep their own copy.</>} busy={busy} onCancel={()=>setAsking(false)} onDelete={()=>remove(entry)}/>
     :<div className="wellness-actions"><button type="button" aria-label={'Edit '+data.name} onClick={()=>setForm(id)}>Edit</button>{revision>0&&<button type="button" aria-label={(builtIn?'Use the original ':'Delete ')+data.name} disabled={busy} onClick={()=>setAsking(true)}>{builtIn?'Use the original':'Delete'}</button>}</div>}</div>}</>}</li>;})}</ul></section>;
}
