import React,{useRef,useState} from 'react';
import {stageOn,WORKOUT_LIMITS,type PlanInput,type Template} from '../../../../api/src/modules/health/workouts';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {blocked,ChangedNotice,ConfirmDelete} from './WellnessForms';
import {DAYS,plural,sameNameDays,templateOn} from './workout-model';
import {dailyMark} from '../../../../api/src/modules/health/workout-daily';
import {DailyForm} from './WorkoutDaily';
import {WorkoutBuildUp} from './WorkoutBuildUp';
import {WorkoutExercises} from './WorkoutExercises';
import {HarderPlan} from './WorkoutHarder';
import {WorkoutImportPanel} from './WorkoutImportPanel';
import {minutesOf} from './workout-lines';
import {LinePicture,Tiles,type WorkoutsData} from './WorkoutParts';
import {WorkoutTemplateForm} from './WorkoutTemplateForm';
import type {WorkoutsClient} from './workouts-client';
import './workouts-plan.css';
export type PlanProps={profileId:string;person:string;data:WorkoutsData;client:WellnessClient;write:WellnessWrite;fresh:boolean};
// The seven days are chosen first and saved together, so one change of plan is one save.
function Week({profileId,data:{plan,planRevision},client,write,fresh}:PlanProps){
 const templates=plan?.templates??[],saved=plan?.week??DAYS.map(()=>null),[draft,setDraft]=useState<Readonly<{week:PlanInput['week'];was:string}>|null>(null),now=JSON.stringify(saved);
 const week=(draft?.week??saved).map(day=>day==='rest'||templates.some(x=>x.id===day)?day:null),different=JSON.stringify(week)!==now,changed=!!draft&&different&&draft.was!==now&&!blocked(write);
 const word=(day:string|null|undefined)=>day==='rest'?'recovery':templates.find(x=>x.id===day)?.name??'nothing',days=sameNameDays(templates,saved);
 return <section className="wellness-panel" aria-label="Your week"><div className="wellness-heading"><h3>Your week</h3></div>
  <form className="wellness-form" onSubmit={event=>{event.preventDefault();void client.write({command:'save-workout-plan',profileId,plan:{templates,week,buildUp:plan?.buildUp??null},expected:planRevision});}}>
   <ul className="wk-plain wk-days">{DAYS.map((name,i)=><li key={name}><label htmlFor={'wk-day-'+i}>{name}</label><select id={'wk-day-'+i} value={week[i]??''} onChange={event=>setDraft({week:week.map((day,x)=>x===i?event.target.value||null:day),was:draft?.was??now})}><option value="">Nothing planned</option><option value="rest">Recovery day</option>{templates.map(template=><option key={template.id} value={template.id}>{template.name}{days.has(template.id)&&' ('+days.get(template.id)+')'}</option>)}</select></li>)}</ul>
   {changed&&<ChangedNotice saved={DAYS.map((name,i)=>name+' '+word(saved[i])).join(', ')+'.'} onLoad={()=>setDraft(null)} onKeep={()=>setDraft({week,was:now})}/>}
   {different&&<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||!fresh||changed}>Save week</button><button type="button" onClick={()=>setDraft(null)}>Cancel</button></div>}</form></section>;
}
export function WorkoutsPlan({first,workouts,...props}:PlanProps&{first:boolean;workouts:WorkoutsClient}){
 const {profileId,data,client,write,fresh}=props,{plan,planRevision}=data,templates=plan?.templates??[],[open,setOpen]=useState<string|null>(null),[form,setForm]=useState<Readonly<{id:string;from:Template|null}>|null>(()=>first?{id:crypto.randomUUID(),from:null}:null),[asking,setAsking]=useState(false),[importing,setImporting]=useState(false),exercises=useRef<HTMLHeadingElement>(null),row=useRef<HTMLButtonElement>(null),busy=blocked(write)||!fresh;
 // A workout deleted elsewhere keeps its place while it is being edited, so nothing typed is lost.
 const rows=form?.from&&!templates.some(x=>x.id===form.id)?[...templates,form.from]:templates;
 const built=(own:Template)=>!!plan&&!!stageOn(plan.buildUp,data.today)&&templateOn(plan,own,data.today,[])!==own;
 const close=()=>setForm(null),editing=(id:string)=><WorkoutTemplateForm key={id} {...props} id={id} onDone={()=>{setOpen(id);close();}} toExercises={()=>exercises.current?.focus()}/>;
 const remove=(id:string)=>void client.write({command:'save-workout-plan',profileId,plan:{templates:templates.filter(x=>x.id!==id),week:plan!.week.map(day=>day===id?null:day),buildUp:plan!.buildUp},expected:planRevision}).then(done=>{if(done)setAsking(false);});
 return <><div className="wellness-notice wk-plan-top"><p>Saved and started workouts stay as they are.</p>{!importing&&<button type="button" onClick={()=>setImporting(true)}>Import from a file</button>}</div>
  {importing&&<WorkoutImportPanel {...props} onDone={()=>setImporting(false)}/>}
  <div className="wk-columns"><div className="wk-stack"><Week {...props}/>{templates.length>0&&<HarderPlan {...props} workouts={workouts}/>}
   <section className="wellness-panel" aria-label="Workouts"><div className="wellness-heading"><h3>Workouts</h3>{templates.length<WORKOUT_LIMITS.templates?!form&&<button type="button" onClick={()=>setForm({id:crypto.randomUUID(),from:null})}>New workout</button>:<small>{WORKOUT_LIMITS.templates} is the most</small>}</div>
    {form&&!form.from&&!templates.some(x=>x.id===form.id)&&editing(form.id)}
    {rows.length>0?<ul className="wk-plain wk-list">{rows.map(own=>{const template=plan?templateOn(plan,own,data.today,data.grows):own,{id,name,lines,circuits}=template,here=open===id;return <li key={id}>{form?.id===id?editing(id):<><button ref={here?row:null} type="button" className="wk-row" aria-expanded={here} onClick={()=>{setOpen(here?null:id);setAsking(false);}}><LinePicture line={lines.find(({section})=>section==='main')??lines[0]}/><span className="wk-row-words"><strong>{name}</strong> <small>{minutesOf(template,data.extras)} min · {plural(lines.length,'exercise')}{dailyMark(data.extras)?.templateId===id&&' · every day'}</small></span></button>
     {here&&<div className="wk-detail"><Tiles lines={lines} circuits={circuits} data={data}/>{built(own)&&<p className="wellness-hint">With this week’s build-up.</p>}<DailyForm {...props} template={own} toRow={()=>row.current?.focus()}/>{asking?<ConfirmDelete label="Delete workout" question={<>Delete {name} from your plan? Its days become free. Workouts you have saved stay.</>} busy={busy} onCancel={()=>setAsking(false)} onDelete={()=>remove(id)}/>:<div className="wellness-actions"><button type="button" aria-label={'Edit '+name} onClick={()=>setForm({id,from:own})}>Edit</button><button type="button" aria-label={'Delete '+name} disabled={busy} onClick={()=>setAsking(true)}>Delete</button></div>}</div>}</>}</li>;})}</ul>:!form&&<p className="wellness-hint">No workouts yet.</p>}</section>
   <WorkoutBuildUp {...props}/></div>
  <WorkoutExercises {...props} top={exercises} onImport={importing?null:()=>setImporting(true)}/></div></>;
}
