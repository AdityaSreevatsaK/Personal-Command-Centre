import React,{useEffect,useId,useImperativeHandle,useRef,useState,type Ref} from 'react';
import type {Milestone,Priority} from '../../../../api/src/modules/productivity/domain';
import {ruleOf,seriesFor} from '../../../../../packages/shared-core/recurrence';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {CaptureNote} from './CaptureNote';
import {STEP_LIMIT,newSteps,type FormData,type NewTask} from './client';
import {PlannerCategoryField,PlannerDueField,PlannerRepeatField} from './PlannerFields';
import {PlannerIconButton} from './PlannerIconButton';
import {quickCaptureCommand} from './quick-capture';
import {noteContent} from './task-note-client';
// What is typed, as it is sent, or the words that say what is wrong with it.
// `was` is the repeat that is stored: null is sent only to stop it.
export function checkedFields(form:FormData,was?:Readonly<{due:string|null;repeat?:string}>):FormData|string{
 const title=quickCaptureCommand(form.title),{repeat=null,...fields}=form;
 if(!title||form.category!==null&&(!form.category.trim()||/[\x00-\x1f\x7f]/.test(form.category)))return 'Enter a valid title and optional category.';
 if(repeat&&(!form.due||!seriesFor(repeat,form.due,was)))return 'A repeating task needs a due date, at least one weekday if weekly, and an end date no earlier than the due date.';
 return {...fields,title:title.title,category:form.category?.trim()||null,...(repeat||was?.repeat?{repeat}:{})};
}
export const sameFields=(a:FormData,b:Readonly<FormData>)=>a.title===b.title&&a.due===b.due&&a.priority===b.priority&&a.category===b.category&&(a.repeat??null)===(b.repeat?ruleOf(b.repeat):null);
// The fields that a new task and the edit form share.
export function TaskFields({titleRef,form,change,disabled,categories,repeats=true}:{titleRef:Ref<HTMLInputElement>;form:FormData;change:(change:Partial<FormData>)=>void;disabled:boolean;categories:readonly (string|null)[];repeats?:boolean}){
 return <><label>Title <input ref={titleRef} required maxLength={200} placeholder="What needs doing?" value={form.title} onChange={e=>change({title:e.target.value})}/></label>
  <div className="pd-fields"><PlannerDueField value={form.due} disabled={disabled} change={due=>change({due})}/><label>Priority <select value={form.priority} onChange={e=>change({priority:e.target.value as Priority})}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label><PlannerCategoryField value={form.category} items={categories} disabled={disabled} change={category=>change({category})}/>{repeats&&<PlannerRepeatField value={form.repeat??null} due={form.due} disabled={disabled} change={repeat=>change({repeat})}/>}</div></>;
}
// A step has its id from the moment its field opens, so that saving again after a lost answer sends the same request.
const blankStep=():Milestone=>({id:crypto.randomUUID(),title:'',done:false});
function StepFields({id,steps,change,disabled}:{id:string;steps:readonly Milestone[];change:(steps:readonly Milestone[])=>void;disabled:boolean}){
 const fields=useRef<HTMLDivElement>(null),next=useRef<number|null>(0);
 useEffect(()=>{if(next.current===null)return;fields.current?.querySelectorAll<HTMLInputElement>('input')[next.current]?.focus();next.current=null;},[steps]);
 // An empty field that waits already is used before another one is made.
 function add(after:number){
  if(steps[after+1]?.title===''){fields.current?.querySelectorAll<HTMLInputElement>('input')[after+1]?.focus();return;}
  if(steps[after]?.title.trim()===''||steps.length>=STEP_LIMIT)return;
  next.current=after+1;change([...steps.slice(0,after+1),blankStep(),...steps.slice(after+1)]);
 }
 return <div className="pd-steps" id={id} ref={fields} role="group" aria-label="Checklist"><ul>{steps.map((step,index)=><li key={step.id}><input aria-label={'Step '+(index+1)} placeholder={'Step '+(index+1)} maxLength={200} value={step.title} onChange={e=>change(steps.map(x=>x===step?{...x,title:e.target.value}:x))} onKeyDown={e=>{
   if(e.key!=='Enter'||e.nativeEvent.isComposing)return;
   e.preventDefault();if(e.ctrlKey||e.metaKey)e.currentTarget.form?.requestSubmit();else add(index);}}/>
   {steps.length>1&&<PlannerIconButton icon="delete" action="Remove step" name={step.title.trim()||String(index+1)} disabled={disabled} onClick={()=>{next.current=Math.max(0,index-1);change(steps.filter(x=>x!==step));}}/>}</li>)}</ul>
  <div className="pd-hint"><small className="ft-hint">Enter adds the next step. Ctrl+Enter captures.</small><button type="button" disabled={disabled||steps.length>=STEP_LIMIT} onClick={()=>add(steps.length-1)}>Add step</button></div></div>;
}
// `drop` asks before typed steps or note text are lost, and answers whether the form may close.
export type AddTaskHandle=Readonly<{focus:()=>void;holds:()=>boolean;drop:()=>boolean}>;
// The form for a new task. It keeps what is typed, and its host saves it, so it can stand on the planner or in a
// dialog. Its styles need a `pcc-productivity` element around it.
export type AddTaskFormProps=Readonly<{
 ref?:Ref<AddTaskHandle>;
 // What the form opens with.
 start?:Readonly<{title?:string;due?:string|null}>;
 // Categories to offer.
 categories:readonly (string|null)[];
 // Nothing can be saved now: a save is running, or the last one is not confirmed.
 disabled:boolean;
 // The id once the task is surely saved, or null when it surely is not; until one of them is known it stays
 // pending. The host says what went wrong, and a null keeps everything typed.
 save:(task:NewTask,withNote:boolean)=>Promise<string|null>;
 // The form is empty again and stays open. The note goes under the new id.
 onSaved:(saved:Readonly<{id:string;title:string;note:string}>)=>void;
 onClose:()=>void;
 // Absent: a note cannot be added. `shown` is false while the page around the form is hidden.
 notes?:Readonly<{available:boolean|null;shown:boolean;checkAgain:()=>void}>|undefined;
}>;
export function AddTaskForm({ref,start,categories,disabled,save,onSaved,onClose,notes}:AddTaskFormProps){
 const blank=(from?:AddTaskFormProps['start']):FormData=>({title:from?.title??'',due:from?.due??null,priority:'normal',category:null});
 const id=useId(),[opened,setOpened]=useState(()=>blank(start)),[form,setForm]=useState(opened),[steps,setSteps]=useState<readonly Milestone[]|null>(null),[note,setNote]=useState(''),[noteOpen,setNoteOpen]=useState(false),[problem,setProblem]=useState('');
 const title=useRef<HTMLInputElement>(null),noteButton=useRef<HTMLButtonElement>(null),stepsButton=useRef<HTMLButtonElement>(null),refocus=useRef(false);
 const typedSteps=(steps??[]).filter(step=>step.title.trim()!=='');
 // Read by a save whose answer arrives later, when this form may be closed.
 const now=useRef({note,steps:typedSteps});now.current={note,steps:typedSteps};
 useUnsavedText([{...form,category:form.category?.trim()||null,repeat:form.repeat??null},typedSteps.map(step=>step.title),note],[{...opened,repeat:null},[],'']);
 useEffect(()=>{title.current?.focus();},[]);
 // The fields are off during a save, and what held the keyboard may leave with it.
 useEffect(()=>{if(!refocus.current||disabled)return;refocus.current=false;if(document.activeElement===document.body)title.current?.focus();},[disabled,opened]);
 // One question for whatever would be lost. Refused, everything stays.
 function drop(parts:readonly ('steps'|'note')[]=['steps','note']):boolean{
  const {note,steps}=now.current,lost=[...(parts.includes('steps')&&steps.length>0?['the steps you typed']:[]),...(parts.includes('note')&&note.trim()!==''?['the unsaved note text']:[])];
  if(lost.length>0&&!window.confirm('Discard '+lost.join(' and ')+'?'))return false;
  if(parts.includes('steps')){now.current={...now.current,steps:[]};setSteps(null);}
  if(parts.includes('note')){now.current={...now.current,note:''};setNote('');setNoteOpen(false);}
  return true;
 }
 useImperativeHandle(ref,()=>({focus:()=>title.current?.focus(),holds:()=>now.current.note.trim()!==''||now.current.steps.length>0,drop:()=>drop()}));
 async function submit(){
  if(disabled)return;
  const fields=checkedFields(form),milestones=newSteps(steps??[]);
  if(typeof fields==='string'||!milestones){setProblem(typeof fields==='string'?fields:'A step can’t hold line breaks or other control characters.');return;}
  if(!noteContent(note))return;
  setProblem('');
  const saved=await save({...fields,...(milestones.length?{milestones}:{})},note.trim()!=='');if(saved===null)return;
  const typed=now.current.note,empty=blank();now.current={note:'',steps:[]};
  refocus.current=true;setOpened(empty);setForm(empty);setSteps(null);setNote('');setNoteOpen(false);
  onSaved({id:saved,title:fields.title,note:typed});
 }
 return <form className="pd-card pd-capture" onSubmit={event=>{event.preventDefault();void submit();}}><fieldset disabled={disabled}><legend>Quick capture</legend><p className="pd-muted">Add a title and press Enter. Everything else is optional.</p>
  <TaskFields titleRef={title} form={form} change={change=>{setProblem('');setForm(x=>({...x,...change}));}} disabled={disabled} categories={categories}/>
  <div className="pd-hint"><p className="pd-muted">Titles can hold **bold**, `code` and [links](https://…).</p><div className="pd-actions">
   <button ref={stepsButton} type="button" aria-expanded={steps!==null} aria-controls={id+'steps'} onClick={()=>{if(steps===null)setSteps([blankStep()]);else if(drop(['steps']))stepsButton.current?.focus();}}>{steps===null?'Add checklist':'Remove checklist'}</button>
   {notes&&<button ref={noteButton} type="button" aria-expanded={noteOpen&&notes.shown} aria-controls={id+'note'} onClick={()=>{if(!noteOpen)setNoteOpen(true);else drop(['note']);}}>{noteOpen?'Remove note':'Add a note'}</button>}</div></div>
  {steps!==null&&<StepFields id={id+'steps'} steps={steps} change={next=>{setProblem('');setSteps(next);}} disabled={disabled}/>}
  {notes&&noteOpen&&notes.shown&&<CaptureNote id={id+'note'} value={note} opener={noteButton} available={notes.available} change={setNote} checkAgain={notes.checkAgain}/>}
 </fieldset>{problem&&<p role="alert" className="pd-notice pd-error">{problem}</p>}
 <div className="pd-actions"><button type="submit" className="pd-primary" disabled={disabled||!quickCaptureCommand(form.title)||!noteContent(note)}>Capture task</button><button type="button" onClick={()=>{if(drop())onClose();}}>Close</button></div></form>;
}
