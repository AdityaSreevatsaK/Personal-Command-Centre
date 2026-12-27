import React,{useRef,useState,type FormEvent} from 'react';
import {WORKOUT_LIMITS,type PlanInput,type PlanLine,type Target,type Template} from '../../../../api/src/modules/health/workouts';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {OddQuestion,useOddQuestion,type Odd} from './OddQuestion';
import {blocked,ChangedNotice,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {movementOf,type LibraryEntry} from './workout-library';
import {DAYS,listed,loadInput,plural,targetText,templateSets,typedLoad,UNIT_NAMES,wholeNumber} from './workout-model';
import {oddTarget} from './workout-outliers';
import {WorkoutExercises} from './WorkoutExercises';
import {ArrowButton,PlannedLines,type WorkoutsData} from './WorkoutParts';
export type PlanProps={profileId:string;person:string;data:WorkoutsData;client:WellnessClient;write:WellnessWrite;fresh:boolean};
type TargetText=Readonly<{sets:string;low:string;high:string;load:string}>;
export const targetInputs=({sets,low,high,loadG}:Target):TargetText=>({sets:String(sets),low:String(low),high:String(high),load:loadInput(loadG)});
// What is wrong with typed numbers names its box, so the form can go there.
export function readTarget(typed:TargetText,name:string):Target|Readonly<{wrong:keyof TargetText;text:string}>{
 const sets=wholeNumber(typed.sets,1,WORKOUT_LIMITS.targetSets),low=wholeNumber(typed.low,1,WORKOUT_LIMITS.amount),high=typed.high.trim()?wholeNumber(typed.high,1,WORKOUT_LIMITS.amount):low,loadG=typedLoad(typed.load,WORKOUT_LIMITS.loadG);
 if(sets===null)return {wrong:'sets',text:name+': enter the sets as a whole number from 1 to '+WORKOUT_LIMITS.targetSets+'.'};
 if(low===null)return {wrong:'low',text:name+': enter a whole number of 1 or more.'};
 if(high===null||high<low)return {wrong:'high',text:name+': the second number must be '+low+' or more.'};
 if(loadG===undefined)return {wrong:'load',text:name+': enter the weight in kg, for example 7.5 or 12, or leave it empty.'};
 return {sets,low,high,loadG};
}
export function TargetFields({id,typed,unit,weighted,onChange}:{id:string;typed:TargetText;unit:string;weighted:boolean;onChange:(change:Partial<TargetText>)=>void}){
 const box=(key:keyof TargetText,label:string,spoken=label)=><label>{label}<input data-field={key+id} aria-label={spoken} inputMode={key==='load'?'decimal':'numeric'} maxLength={key==='load'?7:4} autoComplete="off" value={typed[key]} onChange={event=>onChange({[key]:event.target.value})}/></label>;
 return <div className="wk-numbers">{box('sets','Sets')}{box('low',unit+' from')}{box('high','to',unit+' to')}{weighted&&box('load','kg','Weight in kg, optional')}</div>;
}
type Line=Readonly<{key:number;from:PlanLine;typed:TargetText}>;
const describe=({name,lines}:Template)=>name+', '+plural(lines.length,'exercise')+(lines.length?': '+listed(lines.map(line=>line.name+' ('+targetText(line)+')')):'');
function TemplateForm({profileId,data:{plan,planRevision,library},client,write,fresh,id,onDone,toExercises}:PlanProps&{id:string;onDone:()=>void;toExercises:()=>void}){
 const saved=plan?.templates.find(x=>x.id===id)??null,typedFrom=(template:Template|null):Line[]=>(template?.lines??[]).map((from,key)=>({key,from,typed:targetInputs(from.target)}));
 const [name,setName]=useState(saved?.name??''),[lines,setLines]=useState(()=>typedFrom(saved)),[was,setWas]=useState(()=>JSON.stringify(saved)),[error,setError]=useState(''),form=useRef<HTMLFormElement>(null),first=useOpeningFocus<HTMLInputElement>(),serial=useRef(lines.length);
 const save=useCheckedSave(client,write,onDone),{odd,withdraw,asks}=useOddQuestion(),busy=blocked(write)||!fresh,changed=JSON.stringify(saved)!==was&&!blocked(write);
 const go=(field:string)=>form.current?.querySelector<HTMLElement>('[data-field='+field+']')?.focus(),fail=(text:string,field:string)=>{setError(text);go(field);};
 const edit=(next:readonly Line[])=>{setLines([...next]);setError('');withdraw();},change=(key:number,more:Partial<Line>)=>edit(lines.map(line=>line.key===key?{...line,...more}:line));
 // Moving keeps the focus on the same arrow of the same line.
 const move=(at:number,by:-1|1)=>{const next=[...lines],[line]=next.splice(at,1);next.splice(at+by,0,line!);edit(next);};
 const add=()=>{const entry=library.find(x=>!lines.some(line=>line.from.exerciseId===x.id))??library[0];if(!entry)return;const key=serial.current++;edit([...lines,{key,from:{...movementOf(entry),target:entry.data.target},typed:targetInputs(entry.data.target)}]);requestAnimationFrame(()=>go('exercise-'+key));};
 const pick=(line:Line,entry:LibraryEntry|undefined)=>{if(entry)change(line.key,{from:{...movementOf(entry),target:entry.data.target},typed:targetInputs(entry.data.target)});};
 function submit(sure:boolean){
  if(!name.trim()){fail('Give the workout a name.','name');return;}
  if(!lines.length){setError('Add at least one exercise.');return;}
  const read:PlanLine[]=[],found:Odd[]=[];
  for(const {key,from,typed} of lines){
   const target=readTarget(typed,from.name);if('wrong' in target){fail(target.text,target.wrong+'-'+key);return;}
   read.push({...from,target});found.push(...oddTarget(from.name,from,target,saved?.lines.find(x=>x.exerciseId===from.exerciseId)?.target??null,box=>box+'-'+key));
  }
  setError('');if(!sure&&asks(found))return;
  const template:Template={id,name:name.trim(),lines:read},templates=plan?.templates??[];
  void save({command:'save-workout-plan',profileId,plan:{templates:saved?templates.map(x=>x.id===id?template:x):[...templates,template],week:plan?.week??DAYS.map(()=>null)},expected:planRevision});
 }
 return <form ref={form} className="wellness-form wk-edit" noValidate onSubmit={(event:FormEvent)=>{event.preventDefault();submit(false);}}><h4>{saved?'Edit workout':'New workout'}</h4>
  <label>Name<input ref={first} data-field="name" value={name} maxLength={60} autoComplete="off" onChange={event=>{setName(event.target.value);setError('');withdraw();}}/></label>
  <ol className="wk-plain wk-lines">{lines.map((line,at)=>{const {key,from,typed}=line;return <li key={key}><label>Exercise {at+1}<select data-field={'exercise-'+key} value={from.exerciseId} onChange={event=>pick(line,library.find(x=>x.id===event.target.value))}>{!library.some(x=>x.id===from.exerciseId)&&<option value={from.exerciseId}>{from.name}</option>}{library.map(entry=><option key={entry.id} value={entry.id}>{entry.data.name}</option>)}</select></label>
   <TargetFields id={'-'+key} typed={typed} unit={UNIT_NAMES[from.unit]} weighted={from.load==='weight'||typed.load!==''} onChange={more=>change(key,{typed:{...typed,...more}})}/>{from.side&&<small>Counted for each {from.side}.</small>}
   <div className="wellness-actions"><ArrowButton to="up" label={'Move '+from.name+' up'} disabled={at===0} onClick={()=>move(at,-1)}/><ArrowButton to="down" label={'Move '+from.name+' down'} disabled={at===lines.length-1} onClick={()=>move(at,1)}/><button type="button" aria-label={'Remove '+from.name} onClick={()=>{edit(lines.filter(x=>x.key!==key));requestAnimationFrame(()=>go('add'));}}>Remove</button></div></li>;})}</ol>
  {!library.length?<><p className="wellness-hint">{fresh?'There are no exercises to choose yet. Add some to the list first. What you typed here stays.':'Your exercises are not loaded yet.'}</p><div className="wellness-actions"><button type="button" onClick={toExercises}>Go to Exercises</button></div></>:lines.length<WORKOUT_LIMITS.lines&&<div><button type="button" data-field="add" onClick={add}>Add an exercise</button></div>}
  {changed&&<ChangedNotice saved={saved?describe(saved)+'.':'deleted.'} onLoad={()=>{setWas(JSON.stringify(saved));setError('');withdraw();if(!saved){onDone();return;}setName(saved.name);setLines(typedFrom(saved));serial.current=saved.lines.length;}} onKeep={()=>{setWas(JSON.stringify(saved));withdraw();}}/>}
  <p className="wellness-error" role="alert">{error}</p>{odd.length>0&&!changed?<OddQuestion odd={odd} busy={busy} onSave={()=>submit(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={busy||changed}>Save workout</button><button type="button" onClick={onDone}>Cancel</button></div>}</form>;
}
// The seven days are chosen first and saved together, so one change of plan is one save.
function Week({profileId,data:{plan,planRevision},client,write,fresh}:PlanProps){
 const templates=plan?.templates??[],saved=plan?.week??DAYS.map(()=>null),[draft,setDraft]=useState<Readonly<{week:PlanInput['week'];was:string}>|null>(null),now=JSON.stringify(saved);
 const week=(draft?.week??saved).map(day=>day==='rest'||templates.some(x=>x.id===day)?day:null),different=JSON.stringify(week)!==now,changed=!!draft&&different&&draft.was!==now&&!blocked(write);
 const word=(day:string|null|undefined)=>day==='rest'?'recovery':templates.find(x=>x.id===day)?.name??'nothing';
 return <section className="wellness-panel" aria-label="Your week"><div className="wellness-heading"><h3>Your week</h3></div>
  <form className="wellness-form" onSubmit={event=>{event.preventDefault();void client.write({command:'save-workout-plan',profileId,plan:{templates,week},expected:planRevision});}}>
   <ul className="wk-plain wk-days">{DAYS.map((name,i)=><li key={name}><label htmlFor={'wk-day-'+i}>{name}</label><select id={'wk-day-'+i} value={week[i]??''} onChange={event=>setDraft({week:week.map((day,x)=>x===i?event.target.value||null:day),was:draft?.was??now})}><option value="">Nothing planned</option><option value="rest">Recovery day</option>{templates.map(template=><option key={template.id} value={template.id}>{template.name}</option>)}</select></li>)}</ul>
   {changed&&<ChangedNotice saved={DAYS.map((name,i)=>name+' '+word(saved[i])).join(', ')+'.'} onLoad={()=>setDraft(null)} onKeep={()=>setDraft({week,was:now})}/>}
   {different&&<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||!fresh||changed}>Save week</button><button type="button" onClick={()=>setDraft(null)}>Cancel</button></div>}</form></section>;
}
export function WorkoutsPlan({first,...props}:PlanProps&{first:boolean}){
 const {profileId,data,client,write,fresh}=props,{plan,planRevision}=data,templates=plan?.templates??[],[open,setOpen]=useState<string|null>(null),[form,setForm]=useState<Readonly<{id:string;from:Template|null}>|null>(()=>first?{id:crypto.randomUUID(),from:null}:null),[asking,setAsking]=useState(false),exercises=useRef<HTMLHeadingElement>(null),busy=blocked(write)||!fresh;
 // A workout deleted elsewhere keeps its place while it is being edited, so nothing typed is lost.
 const rows=form?.from&&!templates.some(x=>x.id===form.id)?[...templates,form.from]:templates;
 const close=()=>setForm(null),editing=(id:string)=><TemplateForm key={id} {...props} id={id} onDone={()=>{setOpen(id);close();}} toExercises={()=>exercises.current?.focus()}/>;
 const remove=(id:string)=>void client.write({command:'save-workout-plan',profileId,plan:{templates:templates.filter(x=>x.id!==id),week:plan!.week.map(day=>day===id?null:day)},expected:planRevision}).then(done=>{if(done)setAsking(false);});
 return <><p className="wellness-notice">Changes here affect only future workouts. Workouts you have saved, and one you have already started, stay as they are.</p>
  <div className="wk-columns"><div className="wk-stack"><Week {...props}/>
   <section className="wellness-panel" aria-label="Workouts"><div className="wellness-heading"><h3>Workouts</h3>{templates.length<WORKOUT_LIMITS.templates?!form&&<button type="button" onClick={()=>setForm({id:crypto.randomUUID(),from:null})}>New workout</button>:<small>{WORKOUT_LIMITS.templates} is the most</small>}</div>
    {form&&!form.from&&!templates.some(x=>x.id===form.id)&&editing(form.id)}
    {rows.length>0?<ul className="wk-plain wk-list">{rows.map(template=>{const {id,name,lines}=template,here=open===id;return <li key={id}>{form?.id===id?editing(id):<><button type="button" className="wk-row" aria-expanded={here} onClick={()=>{setOpen(here?null:id);setAsking(false);}}><span><strong>{name}</strong><small>{plural(lines.length,'exercise')}, {plural(templateSets(template),'set')}</small></span></button>
     {here&&<div className="wk-detail"><PlannedLines lines={lines} data={data}/>{asking?<ConfirmDelete label="Delete workout" question={<>Delete {name} from your plan? Its days become free. Workouts you have saved stay.</>} busy={busy} onCancel={()=>setAsking(false)} onDelete={()=>remove(id)}/>:<div className="wellness-actions"><button type="button" aria-label={'Edit '+name} onClick={()=>setForm({id,from:template})}>Edit</button><button type="button" aria-label={'Delete '+name} disabled={busy} onClick={()=>setAsking(true)}>Delete</button></div>}</div>}</>}</li>;})}</ul>:!form&&<p className="wellness-hint">No workouts yet. Make one, then choose its days above.</p>}</section></div>
  <WorkoutExercises {...props} top={exercises}/></div></>;
}
