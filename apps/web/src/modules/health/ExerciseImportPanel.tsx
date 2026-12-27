// Adds the exercises of a file to one profile: choose it, see what is new, confirm. The file is read
// here and forgotten. One request holds the whole list, and the server adds all of it or nothing.
import React,{useEffect,useRef,useState} from 'react';
import {planExerciseImport,WORKOUT_LIMITS} from '../../../../api/src/modules/health/workouts';
import type {WellnessReceipt} from '../../../../api/src/modules/health/wellness';
import {MAX_FILE_BYTES,readExerciseFile,type ExerciseFile} from './exercise-import';
import {blocked,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {plural,targetText} from './workout-model';
import type {PlanProps} from './WorkoutsPlan';
const PROBLEMS=5;
export function ExerciseImportPanel({profileId,person,data:{library},client,write,fresh,onDone}:PlanProps&{onDone:()=>void}){
 const [file,setFile]=useState<ExerciseFile|null>(null),[finished,setFinished]=useState(''),heading=useOpeningFocus<HTMLHeadingElement>(),turn=useRef(0),done=useRef<HTMLButtonElement>(null),busy=blocked(write)||!fresh;
 const end=(receipt?:WellnessReceipt)=>{const counts=receipt?.imported;setFile(null);setFinished('Import finished'+(counts?': '+plural(counts.added,'exercise')+' added, '+counts.duplicates+' skipped.':'.'));};
 const save=useCheckedSave(client,write,end);
 // The button that was pressed is gone now.
 useEffect(()=>{if(finished)done.current?.focus();},[finished]);
 useEffect(()=>()=>{turn.current=-1;},[]);
 async function choose(input:HTMLInputElement){
  const chosen=input.files?.[0],here=++turn.current;setFile(null);setFinished('');if(!chosen)return;
  // A file that is far too large is not read at all.
  const read=chosen.size>MAX_FILE_BYTES?readExerciseFile(new Uint8Array(MAX_FILE_BYTES+1)):await chosen.arrayBuffer().then(bytes=>readExerciseFile(new Uint8Array(bytes)),():ExerciseFile=>({rows:[],problems:['This file could not be read.']}));
  if(turn.current===here){setFile(read);input.value='';}
 }
 const {add,skipped}=planExerciseImport(library.map(entry=>entry.data),file?.rows??[]),problems=file?.problems??[],room=WORKOUT_LIMITS.exercises-library.length,full=add.length>room;
 return <div className="wellness-form wk-edit" role="group" aria-label="Import exercises"><h4 ref={heading} tabIndex={-1}>Import exercises</h4>
  {finished?<div className="wellness-actions"><button ref={done} type="button" className="wellness-primary" onClick={onDone}>Done</button></div>:<>
   <p className="wellness-hint">Adds the exercises of a file to {person}. Those already in the list stay as they are.</p>
   <label className="wellness-file"><span>JSON file, up to 63 KB</span><input type="file" accept=".json,application/json" disabled={blocked(write)} onChange={event=>void choose(event.target)}/></label>
   {file&&!problems.length&&<><dl className="wellness-counts"><div><dt>New</dt><dd>{add.length}</dd></div><div><dt>Same name, skipped</dt><dd>{skipped.length}</dd></div></dl>
    {add.length>0&&<div className="wk-file" tabIndex={0} role="region" aria-label="New exercises"><ul className="wk-plain">{add.map(row=><li key={row.name}><strong>{row.name}</strong><small>{targetText(row)}{row.muscles&&'. '+row.muscles}</small></li>)}</ul></div>}
    {skipped.length>0&&<p className="wellness-hint">Skipped: {skipped.map(({name})=>name).join(', ')}.</p>}</>}
   <div className="wellness-error" role="alert">{problems.length>0&&<><p>Nothing can be imported from this file yet.</p><ul>{problems.slice(0,PROBLEMS).map((text,i)=><li key={i}>{text}</li>)}{problems.length>PROBLEMS&&<li>And {problems.length-PROBLEMS} more.</li>}</ul></>}{full&&<p>There is room for {plural(room,'more exercise','more exercises')}. A profile holds up to {WORKOUT_LIMITS.exercises}.</p>}</div>
   <div className="wellness-actions">{file&&!problems.length&&<button type="button" className="wellness-primary" disabled={busy||full||!add.length} onClick={()=>void save({command:'import-workout-exercises',profileId,rows:file.rows})}>{add.length?'Import '+plural(add.length,'exercise'):'Nothing new to import'}</button>}<button type="button" onClick={onDone}>Cancel</button></div></>}
  <p role="status">{finished}</p></div>;
}
