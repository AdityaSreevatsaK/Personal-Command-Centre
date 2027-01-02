import React,{useEffect,useState} from 'react';
import type {Detail} from '../../../../api/src/modules/productivity/handler';
import type {Milestone} from '../../../../api/src/modules/productivity/domain';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {FormattedTitle} from '../../core/FormattedText';
import {STEP_LIMIT,type Action} from './client';
import {PlannerIconButton} from './PlannerIconButton';
// The step being typed: a new one, or the new name of `step`. `item` is the task as it was when that began.
export type StepEntry=Readonly<{item:Detail;step:Milestone|null;title:string}>;
// The ids that the keyboard goes back to. The first is the summary, or the button that stands in for it without steps.
export const checklistId=(item:string)=>'pd-checklist-'+item,addStepId=(item:string)=>'pd-step-add-'+item,stepTitleId=(item:string)=>'pd-step-title-'+item,stepId=(item:string,step:string)=>'pd-step-'+item+'-'+step,renameStepId=(item:string,step:string)=>stepId(item,step)+'-name';
const sectionId=(item:string)=>checklistId(item)+'-steps';
export const stepsDone=({milestones}:Pick<Detail,'milestones'>)=>`${milestones.filter(step=>step.done).length} of ${milestones.length} ${milestones.length===1?'step':'steps'} done`;
// A plain task shows only this.
export const AddChecklist=({item,name,typing,disabled,onClick}:{item:string;name:string;typing:boolean;disabled:boolean;onClick:()=>void})=><PlannerIconButton icon="checklist" action="Add checklist" name={name} id={checklistId(item)} aria-expanded={typing} aria-controls={sectionId(item)} disabled={disabled} onClick={onClick}/>;
type Props=Readonly<{item:Detail;entry:StepEntry|null;
 // A search found a step, or the address names this task.
 reveal:boolean;
 blocked:boolean;rowsBlocked:boolean;busy:boolean;
 change:(action:Action)=>void;begin:(step:Milestone|null)=>void;type:(title:string)=>void;submit:()=>void;cancel:()=>void}>;
// Closed until asked for, so that tasks stay strips.
export function TaskChecklist({item,entry,reveal,blocked,rowsBlocked,busy,change,begin,type,submit,cancel}:Props){
 const typing=entry!==null,[open,setOpen]=useState(reveal||typing),steps=item.milestones;
 useEffect(()=>setOpen(reveal||typing),[reveal]);
 useEffect(()=>{if(typing)setOpen(true);},[typing]);
 const form=entry&&<form onSubmit={e=>{e.preventDefault();submit();}}><label>{entry.step?'Step name':'New step'} <input id={stepTitleId(item.id)} required maxLength={200} value={entry.title} disabled={blocked} onChange={e=>type(e.target.value)}/></label><button type="submit" disabled={blocked}>{entry.step?'Save step name':'Add step'}</button><button type="button" disabled={busy} onClick={cancel}>{entry.step||steps.length===0?'Cancel':'Close'}</button></form>;
 return <section aria-label="Checklist" id={sectionId(item.id)} className="pd-milestones">{steps.length===0?form:<details open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary id={checklistId(item.id)}><span>{stepsDone(item)}</span><progress aria-hidden="true" value={steps.filter(step=>step.done).length} max={steps.length}/></summary>
  <ul>{steps.map(step=><li key={step.id}><span className="pd-milestone"><label><input type="checkbox" id={stepId(item.id,step.id)} aria-label={plainTitle(step.title)} checked={step.done} disabled={rowsBlocked} onChange={e=>change({op:'milestone',id:step.id,title:step.title,done:e.target.checked})}/></label><span><FormattedTitle text={step.title}/></span></span><PlannerIconButton icon="edit" action="Rename step" name={plainTitle(step.title)} id={renameStepId(item.id,step.id)} disabled={blocked} onClick={()=>begin(step)}/><PlannerIconButton icon="delete" action="Remove step" name={plainTitle(step.title)} disabled={rowsBlocked} onClick={()=>{if(window.confirm('Remove this step?'))change({op:'milestone-remove',id:step.id});}}/></li>)}</ul>
  {form??<button type="button" id={addStepId(item.id)} disabled={blocked||steps.length>=STEP_LIMIT} onClick={()=>begin(null)}>Add step</button>}</details>}</section>;
}
