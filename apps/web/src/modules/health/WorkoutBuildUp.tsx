// The build-up of the plan: from one Monday on, how many sets, rounds and climbs each stretch of weeks has.
import React,{useRef,useState,type FormEvent} from 'react';
import {WORKOUT_LIMITS,type BuildUp} from '../../../../api/src/modules/health/workouts';
import {NoteField,NumberBox} from './PlanFields';
import {blocked,ChangedNotice,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {longDate,shortDate} from './workout-model';
import {addStage,buildUpDraft,changeStage,readBuildUp,removeStage,stageRows,startOf,type StageText} from './workout-plan-edit';
import type {PlanProps} from './WorkoutsPlan';
const beginning=(from:string)=>longDate(from)+' '+from.slice(0,4);
export function StageList({buildUp,today}:{buildUp:NonNullable<BuildUp>;today:string}){
 return <><p className="wellness-hint">{today<buildUp.from?'Begins':'Began'} on {beginning(buildUp.from)}.{today<buildUp.from&&' Until then the first stage counts.'}</p>
  <ol className="wk-plain wk-stages">{stageRows(buildUp,today).map(({title,starts,text,note,now},at)=><li key={at} data-now={now||undefined}><div><strong>{title}{now&&', now'}</strong><small>from {shortDate(starts)}</small></div><p>{text}.{note&&<small>{note}</small>}</p></li>)}</ol></>;
}
function BuildUpForm({profileId,data:{plan,planRevision,today},client,write,fresh,onDone}:PlanProps&{onDone:()=>void}){
 const saved=plan?.buildUp??null,[draft,setDraft]=useState(()=>buildUpDraft(saved,today)),[was,setWas]=useState(()=>JSON.stringify(saved)),[error,setError]=useState(''),form=useRef<HTMLFormElement>(null),first=useOpeningFocus<HTMLInputElement>();
 const save=useCheckedSave(client,write,onDone),changed=JSON.stringify(saved)!==was&&!blocked(write),from=startOf(draft.from),{length}=draft.stages;
 const go=(field:string)=>form.current?.querySelector<HTMLElement>('[data-field='+field+']')?.focus(),edit=(next:typeof draft)=>{setDraft(next);setError('');},change=(key:number,more:Partial<Omit<StageText,'key'>>)=>edit(changeStage(draft,key,more));
 function submit(event:FormEvent){
  event.preventDefault();const buildUp=readBuildUp(draft);if('wrong' in buildUp){setError(buildUp.text);go(buildUp.wrong);return;}
  setError('');void save({command:'save-workout-plan',profileId,plan:{templates:plan?.templates??[],week:plan?.week??Array(7).fill(null),buildUp},expected:planRevision});
 }
 return <form ref={form} className="wellness-form" noValidate onSubmit={submit}><p className="wellness-hint">An empty box keeps what each workout says.</p>
  <label>Begins in the week of<input ref={first} data-field="from" type="date" value={draft.from} onChange={event=>edit({...draft,from:event.target.value})}/><small>{from?'From '+beginning(from)+'.':'Choose a day. The build-up begins on the Monday of its week.'}</small></label>
  <ol className="wk-plain wk-lines">{draft.stages.map(({key,weeks,sets,rounds,low,high,note},at)=><li key={key} role="group" aria-label={'Stage '+(at+1)}><div className="wk-line-head"><strong>Stage {at+1}</strong>{length>1&&<button type="button" className="wellness-quiet" aria-label={'Remove stage '+(at+1)} onClick={()=>{edit(removeStage(draft,key));requestAnimationFrame(()=>go('add-stage'));}}>Remove</button>}</div>
   <div className="wk-numbers wk-numbers-5">{at===length-1?<div className="wk-onwards"><span>Weeks</span><span>Onwards</span></div>:<NumberBox field={'weeks-'+key} label="Weeks" value={weeks} most={2} onType={weeks=>change(key,{weeks})}/>}<NumberBox field={'sets-'+key} label="Sets" spoken="Sets of each main exercise, optional" value={sets} most={2} onType={sets=>change(key,{sets})}/><NumberBox field={'rounds-'+key} label="Rounds" spoken="Rounds of each circuit, optional" value={rounds} most={2} onType={rounds=>change(key,{rounds})}/><NumberBox field={'low-'+key} label="Climbs" spoken="Climbs from, optional" value={low} onType={low=>change(key,{low})}/><NumberBox field={'high-'+key} label="to" spoken="Climbs to, optional" value={high} onType={high=>change(key,{high})}/></div>
   <NoteField field={'note-'+key} value={note} onType={note=>change(key,{note})}/></li>)}</ol>
  {length<WORKOUT_LIMITS.stages&&<div><button type="button" data-field="add-stage" onClick={()=>{edit(addStage(draft));requestAnimationFrame(()=>go('sets-'+draft.next));}}>Add a stage</button></div>}
  {changed&&<ChangedNotice saved={saved?'from '+beginning(saved.from)+', '+stageRows(saved,today).map(({title,text})=>title.toLowerCase()+': '+text.toLowerCase()).join('; ')+'.':'no build-up.'} onLoad={()=>{setWas(JSON.stringify(saved));setDraft(buildUpDraft(saved,today));setError('');}} onKeep={()=>setWas(JSON.stringify(saved))}/>}
  <p className="wellness-error" role="alert">{error}</p><div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||!fresh||changed}>Save build-up</button><button type="button" onClick={onDone}>Cancel</button></div></form>;
}
export function WorkoutBuildUp(props:PlanProps){
 const {profileId,data:{plan,planRevision,today},client,write,fresh}=props,[editing,setEditing]=useState(false),[asking,setAsking]=useState(false),busy=blocked(write)||!fresh,buildUp=plan?.buildUp??null;
 const remove=()=>void client.write({command:'save-workout-plan',profileId,plan:{templates:plan!.templates,week:plan!.week,buildUp:null},expected:planRevision}).then(done=>{if(done)setAsking(false);});
 return <section className="wellness-panel" aria-label="Build-up by week"><div className="wellness-heading"><h3>Build-up by week</h3>{!editing&&!buildUp&&<button type="button" onClick={()=>setEditing(true)}>Set a build-up</button>}</div>
  {editing?<BuildUpForm {...props} onDone={()=>setEditing(false)}/>:buildUp?<><StageList buildUp={buildUp} today={today}/>
   {asking?<ConfirmDelete label="Remove build-up" question="Remove the build-up? Each workout then keeps its own sets, rounds and climbs." busy={busy} onCancel={()=>setAsking(false)} onDelete={remove}/>:<div className="wellness-actions"><button type="button" aria-label="Edit the build-up" onClick={()=>setEditing(true)}>Edit</button><button type="button" aria-label="Remove the build-up" disabled={busy} onClick={()=>setAsking(true)}>Remove</button></div>}</>
   :<p className="wellness-hint">Optional: more sets, rounds or climbs as the weeks go by.</p>}</section>;
}
