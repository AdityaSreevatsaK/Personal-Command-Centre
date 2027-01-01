import React,{useState,type FormEvent,type ReactNode} from 'react';
import {BILL_LIMITS,type Bill,type BillMethod,type BillUnit} from '../../../../../packages/shared-core/bills';
import {asksEvery,billSlips,CATEGORIES,CYCLES,FIELD_ORDER,followingDates,formOf,fullDate,listed,METHODS,newForm,offersLastDay,put,readForm,scheduleOf,UNITS,type BillForm,type Cycle,type FormErrors,type Slip} from './bills-model';
import type {Bills} from './bills-client';
import {useDeliberate} from '../health/OddQuestion';
import {useUnsavedText} from '../../core/use-unsaved-text';
export function Field({id,label,error,hint,children}:{id:string;label:string;error?:string|undefined;hint?:string|undefined;children:ReactNode}){
 return <label htmlFor={id}>{label}{children}{hint&&<small id={id+'-hint'}>{hint}</small>}{error&&<span className="bill-error" id={id+'-error'}>{error}</span>}</label>;
}
export const described=(id:string,error?:string,hint?:string)=>{const ids=[...(error?[id+'-error']:[]),...(hint?[id+'-hint']:[])];return {id,'aria-invalid':error?true:undefined,'aria-describedby':ids.length?ids.join(' '):undefined};};
// Stands in for the save button until it is answered. Focus starts on "Change it", so a second
// Enter saves nothing, and that button reads the question out.
export function SlipQuestion({id,slips,blocked,onSave,onChange}:{id:string;slips:readonly Slip[];blocked:boolean;onSave:()=>void;onChange:()=>void}){
 const save=useDeliberate(onSave);
 return <div className="wellness-confirm" role="group" aria-label="Check before saving"><div id={id+'-why'}>{slips.map(({field,text})=><p key={field}>{text}</p>)}</div><div className="wellness-actions"><button type="button" disabled={blocked} onClick={save}>Save anyway</button><button type="button" id={id+'-change'} aria-describedby={id+'-why'} onClick={onChange}>Change it</button></div></div>;
}
const choices=<K extends string>(items:Readonly<Record<K,string>>)=>(Object.keys(items) as K[]).map(key=><option key={key} value={key}>{items[key]}</option>);
export function BillFormPanel({bills,change,base,blocked,onDone,onFocus}:{bills:Bills;change:Bills['change'];base:Bill|null;blocked:boolean;onDone:()=>void;onFocus:(id:string)=>void}){
 // The bill this form was opened from. It changes only when the person chooses the saved values.
 const [opened,setOpened]=useState(base),[id]=useState(()=>base?.id??crypto.randomUUID()),[form,setForm]=useState<BillForm>(()=>base?formOf(base):newForm()),[errors,setErrors]=useState<FormErrors>({}),[slips,setSlips]=useState<readonly Slip[]>([]);
 const [shown,setShown]=useState(form);useUnsavedText(form,shown);
 // Any edit withdraws the question, so an answer covers only what was shown.
 const set=(change:Partial<BillForm>)=>{setSlips([]);setForm(now=>({...now,...change}));};
 const changed=opened!==null&&JSON.stringify(opened)!==JSON.stringify(base),gone=opened!==null&&base===null;
 const schedule=scheduleOf(form,opened),every=asksEvery(form);
 const save=(sure:boolean)=>{
  if(blocked||changed)return;
  const read=readForm(form,opened,id);
  if(!read.bill){setErrors(read.errors);const first=FIELD_ORDER.find(field=>read.errors[field]);if(first)onFocus('bill-'+first);return;}
  const bill=read.bill,found=sure?[]:billSlips(bill,opened,bills.today());setErrors({});
  if(found.length){setSlips(found);onFocus('bill-change');return;}
  void change(doc=>put(doc,bill),()=>(opened?'Saved ':'Added ')+bill.name+'.').then(saved=>{if(saved)onDone();});
 };
 return <form className="wellness-panel wellness-form" onSubmit={(event:FormEvent)=>{event.preventDefault();save(false);}} noValidate aria-labelledby="bill-form-title"><h3 id="bill-form-title" tabIndex={-1}>{opened?'Edit '+opened.name:'Add a bill or renewal'}</h3>
  <div className="wellness-fields">
   <Field id="bill-name" label="Name" error={errors.name}><input {...described('bill-name',errors.name)} maxLength={BILL_LIMITS.name} autoComplete="off" value={form.name} onChange={event=>set({name:event.target.value})}/></Field>
   <Field id="bill-amount" label="Amount in rupees" error={errors.amount}><input {...described('bill-amount',errors.amount)} inputMode="decimal" autoComplete="off" maxLength={14} disabled={form.varies} placeholder={form.varies?'Estimated from payments':undefined} value={form.varies?'':form.amount} onChange={event=>set({amount:event.target.value})}/></Field>
   <Field id="bill-cycle" label="How often"><select id="bill-cycle" value={form.cycle} onChange={event=>set({cycle:event.target.value as Cycle})}>{choices(CYCLES)}</select></Field>
   <Field id="bill-due" label="Next date" error={errors.due}><input {...described('bill-due',errors.due)} type="date" min="2000-01-01" max="2099-12-31" value={form.due} onChange={event=>set({due:event.target.value})}/></Field>
  </div>
  <label className="bill-check"><input type="checkbox" checked={form.varies} onChange={event=>set({varies:event.target.checked})}/> The amount varies. Estimate it from the last three payments.</label>
  {every&&<div className="wellness-fields"><Field id="bill-every" label={form.cycle==='months'?'Every how many months':'Every'} error={errors.every}><input {...described('bill-every',errors.every)} inputMode="numeric" autoComplete="off" maxLength={3} value={form.every} onChange={event=>set({every:event.target.value})}/></Field>
   {form.cycle==='custom'&&<Field id="bill-unit" label="Days, weeks, months or years"><select id="bill-unit" value={form.unit} onChange={event=>set({unit:event.target.value as BillUnit})}>{choices(UNITS)}</select></Field>}</div>}
  {offersLastDay(form)&&<label className="bill-check"><input type="checkbox" checked={form.lastDay} onChange={event=>set({lastDay:event.target.checked})}/> Always the last day of the month</label>}
  <p className="wellness-hint" role="status">{schedule?'Then '+listed(followingDates(schedule,form.due).map(fullDate))+'.':'Choose the next date to see the ones after it.'}</p>
  <div className="wellness-fields">
   <Field id="bill-category" label="Category"><select id="bill-category" value={form.category} onChange={event=>set({category:event.target.value})}>{CATEGORIES.map(name=><option key={name}>{name}</option>)}</select></Field>
   <Field id="bill-method" label="How it is paid" hint="A label only. Never enter card or account numbers."><select {...described('bill-method',undefined,'hint')} value={form.method} onChange={event=>set({method:event.target.value as BillMethod})}>{choices(METHODS)}</select></Field>
   <Field id="bill-decide" label="Decide by, optional" error={errors.decide} hint="For a renewal you may not want to keep."><input {...described('bill-decide',errors.decide,'hint')} type="date" min="2000-01-01" max="2099-12-31" value={form.decide} onChange={event=>set({decide:event.target.value})}/></Field>
  </div>
  <Field id="bill-note" label="Note, optional" error={errors.note}><textarea {...described('bill-note',errors.note)} rows={2} maxLength={BILL_LIMITS.note} value={form.note} onChange={event=>set({note:event.target.value})}/></Field>
  {changed&&<div className="wellness-confirm" role="alert"><p>{gone?'This bill was deleted after you opened it. Saving adds it again.':'This bill changed after you opened it. Its next date is now '+fullDate(base!.due)+'.'}</p><div className="wellness-actions">{base&&<button type="button" onClick={()=>{const saved=formOf(base);setForm(saved);setShown(saved);setOpened(base);setErrors({});setSlips([]);}}>Use the saved values</button>}<button type="button" onClick={()=>{setOpened(base);setSlips([]);}}>Keep what I typed</button></div></div>}
  {slips[0]&&<SlipQuestion id="bill" slips={slips} blocked={blocked||changed} onSave={()=>save(true)} onChange={()=>{onFocus('bill-'+slips[0]!.field);setSlips([]);}}/>}
  <div className="wellness-actions">{!slips.length&&<button type="submit" className="wellness-primary" disabled={blocked||changed}>{opened?'Save changes':'Add'}</button>}<button type="button" onClick={onDone}>Cancel</button></div>
 </form>;
}
