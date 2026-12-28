// Adds the exercises of a file to one profile, and with them a whole plan if the file has one: choose
// or paste it, see what it brings, confirm. The file is read here and forgotten. One request holds all
// of it, and the server stores all of it or nothing.
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {MAX_PLAN_FILE_BYTES,planExerciseImport,planImportFrom,WORKOUT_LIMITS,type PlanContent,type PlanInput} from '../../../../api/src/modules/health/workouts';
import type {WellnessReceipt} from '../../../../api/src/modules/health/wellness';
import {problemText,readWorkoutFile,refusedFile,TOO_LARGE,type WorkoutFile} from './exercise-import';
import {blocked,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {DAYS,listed,plural,targetText} from './workout-model';
import {StageList} from './WorkoutBuildUp';
import type {PlanProps} from './WorkoutsPlan';
const PROBLEMS=5;
const DAY_WORDS=(day:string|null,{templates}:Pick<PlanInput,'templates'>)=>day==='rest'?'Recovery':templates.find(x=>x.id===day)?.name??'Nothing planned';
function PlanPreview({plan,today}:{plan:PlanInput;today:string}){
 return <><div><h5>Workouts</h5><ul className="wk-plain wk-brief">{plan.templates.map(({id,name,lines,circuits})=><li key={id}><strong>{name}</strong><small>{plural(lines.length,'exercise')}{circuits.length>0&&', '+plural(circuits.length,'circuit')}</small></li>)}</ul></div>
  <div><h5>The week</h5><dl className="wk-week-list">{DAYS.map((name,i)=><div key={name}><dt>{name}</dt><dd>{DAY_WORDS(plan.week[i]??null,plan)}</dd></div>)}</dl></div>
  <div><h5>Build-up by week</h5>{plan.buildUp?<StageList buildUp={plan.buildUp} today={today}/>:<p className="wellness-hint">None in this file.</p>}</div></>;
}
// What a person agrees to lose. Their own exercises and saved workouts are not among it.
export function replaced({templates,week,buildUp}:PlanContent):string{
 return listed([templates.length?plural(templates.length,'workout')+' ('+listed(templates.map(x=>x.name))+')':'no workouts',...(week.some(day=>day!==null)?['the days of the week']:[]),...(buildUp?['the build-up']:[])]);
}
export function WorkoutImportPanel({profileId,person,data:{library,plan,planRevision,today},client,write,fresh,onDone}:PlanProps&{onDone:()=>void}){
 const [file,setFile]=useState<WorkoutFile|null>(null),[pasted,setPasted]=useState(''),[finished,setFinished]=useState(''),[asked,setAsked]=useState<number|null>(null),heading=useOpeningFocus<HTMLHeadingElement>(),turn=useRef(0),done=useRef<HTMLButtonElement>(null),busy=blocked(write)||!fresh;
 const end=(receipt?:WellnessReceipt)=>{const counts=receipt?.imported;setFinished('Import finished'+(counts?': '+plural(counts.added,'exercise')+' added, '+counts.duplicates+' already there.':'.')+(file?.plan?' The plan is saved.':''));setFile(null);setPasted('');};
 const save=useCheckedSave(client,write,end);
 // The button that was pressed is gone now.
 useEffect(()=>{if(finished)done.current?.focus();},[finished]);
 useEffect(()=>()=>{turn.current=-1;},[]);
 const show=(next:WorkoutFile|null)=>{setFile(next);setAsked(null);};
 async function choose(input:HTMLInputElement){
  const chosen=input.files?.[0],here=++turn.current;show(null);if(!chosen)return;
  // A file that is far too large is not read at all.
  const read=chosen.size>MAX_PLAN_FILE_BYTES?refusedFile(TOO_LARGE):await chosen.arrayBuffer().then(bytes=>readWorkoutFile(new Uint8Array(bytes)),()=>refusedFile('This file could not be read.'));
  if(turn.current===here){show(read);input.value='';}
 }
 // The ids are for this preview only: the server gives the real ones.
 const made=useMemo(()=>file?.plan?planImportFrom(library,{exercises:file.exercises,plan:file.plan},()=>crypto.randomUUID()):null,[file,library]);
 const wrong=made&&'wrong' in made?made.wrong:null,brings=made&&!('wrong' in made)?made:null,problems=[...(file?.problems??[]),...(wrong?[problemText(wrong)]:[])];
 const listedOnly=planExerciseImport(library.map(entry=>entry.data),file?.exercises??[]),add=brings?brings.add.map(({data})=>data):listedOnly.add,skipped=listedOnly.skipped,room=WORKOUT_LIMITS.exercises-library.length,full=add.length>room;
 // The question counts for the plan it named. When that one changes, it has to be asked again.
 const asking=asked!==null&&asked===planRevision&&!!plan;
 const send=()=>{if(!file)return;const {exercises}=file;void save(file.plan?{command:'import-workout-plan',profileId,exercises,plan:file.plan,expected:planRevision}:{command:'import-workout-exercises',profileId,rows:exercises});};
 const label=file?.plan?'Import the plan'+(add.length?' and '+plural(add.length,'exercise'):''):add.length?'Import '+plural(add.length,'exercise'):'Nothing new to import';
 return <section className="wellness-panel" aria-label="Import from a file"><div className="wellness-heading"><h3 ref={heading} tabIndex={-1}>Import from a file</h3></div>
  {finished?<div className="wellness-actions"><button ref={done} type="button" className="wellness-primary" onClick={onDone}>Done</button></div>:<div className="wellness-form">
   <p className="wellness-hint">Adds the exercises of a file to {person}, and its plan if it has one. Exercises already in the list stay as they are.</p>
   <label className="wellness-file"><span>JSON file, up to {MAX_PLAN_FILE_BYTES/1024} KB</span><input type="file" accept=".json,application/json" disabled={blocked(write)} onChange={event=>void choose(event.target)}/></label>
   {/* The browser neither keeps this text nor sends it to a spelling service. */}
   <details><summary>Paste it instead</summary><div className="wellness-form"><label>Text of the file<textarea rows={5} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} value={pasted} onChange={event=>{turn.current++;setPasted(event.target.value);show(null);}}/></label><div><button type="button" disabled={blocked(write)||!pasted.trim()} onClick={()=>{turn.current++;show(readWorkoutFile(new TextEncoder().encode(pasted)));}}>Check the text</button></div></div></details>
   {file&&!problems.length&&<div className="wk-preview" role="group" aria-label="What the file brings"><dl className="wellness-counts"><div><dt>New exercises</dt><dd>{add.length}</dd></div><div><dt>Already there, kept</dt><dd>{skipped.length}</dd></div>{brings&&<div><dt>Workouts</dt><dd>{brings.plan.templates.length}</dd></div>}</dl>
    {brings&&<PlanPreview plan={brings.plan} today={today}/>}
    {add.length>0&&<div><h5>New exercises</h5><div className="wk-file" tabIndex={0} role="region" aria-label="New exercises"><ul className="wk-plain">{add.map(row=><li key={row.name}><strong>{row.name}</strong><small>{targetText(row)}{row.muscles&&'. '+row.muscles}</small></li>)}</ul></div></div>}
    {skipped.length>0&&<p className="wellness-hint">Already there: {skipped.map(({name})=>name).join(', ')}.</p>}</div>}
   <div className="wellness-error" role="alert">{problems.length>0&&<><p>Nothing can be imported from this yet.</p><ul>{problems.slice(0,PROBLEMS).map((text,i)=><li key={i}>{text}</li>)}{problems.length>PROBLEMS&&<li>And {problems.length-PROBLEMS} more.</li>}</ul></>}{full&&<p>There is room for {plural(room,'more exercise','more exercises')}. A profile holds up to {WORKOUT_LIMITS.exercises}.</p>}</div>
   {asking?<ConfirmDelete label="Replace my plan" question={<>This replaces the plan of {person}: {replaced(plan)}. Workouts you have logged stay as they are, and so does one you have already started.</>} busy={busy||full||problems.length>0} onCancel={()=>setAsked(null)} onDelete={send}/>
    :<div className="wellness-actions">{file&&!problems.length&&<button type="button" className="wellness-primary" disabled={busy||full||!file.plan&&!add.length} onClick={()=>{if(file.plan&&plan)setAsked(planRevision);else send();}}>{label}</button>}<button type="button" onClick={onDone}>Cancel</button></div>}</div>}
  <p role="status">{finished}</p></section>;
}
