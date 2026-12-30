import React,{useState,type FormEvent,type KeyboardEvent,type ReactNode} from 'react';
import {FIRST_COST,isOutingDate,OUTING_KINDS,OUTING_LIMITS,type OutingAgain,type OutingItem} from '../../../../../packages/shared-core/outings';
import {plural,typedAmount} from '../bills/bills-model';
import {described,Field} from '../bills/BillFormPanel';
import {HomeIcon} from '../workspace/HomeIcon';
import {AGAIN,dateText,formDate,isAhead,isReadable,KINDS,lengthOf,moneyTotal,MONTHS,moveRow,newMoneyRow,nextKey,readForm,SUGGESTED,typedMoney,withPrecision,type FormErrors,type OutingForm,type Precision} from './outings-model';
import {draftChanged,type OutingDraft,type Outings} from './outings-client';
const PRECISIONS:Readonly<Record<Precision,string>>={day:'Exact date',month:'Month and year',year:'Only the year'};
const FIRST=OUTING_LIMITS.firstYear+'-01-01',LAST=OUTING_LIMITS.lastYear+'-12-31';
export const Chevron=({className}:{className?:string})=><svg className={className} aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>;
function Choice({name,value,checked,onChoose,kind,children}:{name:string;value:string;checked:boolean;onChoose:()=>void;kind?:string;children:ReactNode}){
 return <label className="out-choice" data-kind={kind}><input type="radio" name={name} value={value} checked={checked} onChange={onChoose}/><span>{kind&&<i className="out-dot"/>}{children}</span></label>;
}
type Part=Readonly<{form:OutingForm;errors:FormErrors;set:(change:Partial<OutingForm>)=>void;focus:(id:string)=>void}>;
const Problem=({id,errors}:{id:string;errors:FormErrors})=>errors.has(id)?<span className="bill-error" id={id+'-error'}>{errors.get(id)}</span>:null;
function When({form,errors,set}:Part){
 const year=<Field id="out-year" label="Year" error={errors.get('out-year')}><input {...described('out-year',errors.get('out-year'),'hint')} inputMode="numeric" autoComplete="off" maxLength={4} value={form.year} onChange={event=>set({year:event.target.value})}/></Field>;
 if(form.precision==='day')return <Field id="out-date" label="Date" error={errors.get('out-date')}><input {...described('out-date',errors.get('out-date'),'hint')} type="date" min={FIRST} max={LAST} value={form.date} onChange={event=>set({date:event.target.value})}/></Field>;
 return form.precision==='year'?year:<div className="out-month-year"><Field id="out-month" label="Month" error={errors.get('out-month')}><select {...described('out-month',errors.get('out-month'))} value={form.month} onChange={event=>set({month:event.target.value})}>{form.month===''&&<option value="">Choose a month</option>}{MONTHS.map((name,i)=><option key={name} value={String(i+1).padStart(2,'0')}>{name}</option>)}</select></Field>{year}</div>;
}
// One amount, as before the money rows. It changes the only row there is, and only shows the total of several.
function Cost({form,errors,set}:Part){
 const [row]=form.money,several=form.money.length>1,id='out-money-amount-'+(row?.key??0),{paise}=moneyTotal(typedMoney(form.money));
 const change=(amount:string)=>set({money:!amount.trim()&&row?.item===FIRST_COST&&!row.date&&!row.quantity&&!row.note?[]:[{...(row??{...newMoneyRow(form),date:'',item:FIRST_COST}),amount}]});
 return <Field id={id} label="Cost in rupees" error={errors.get(id)}><input {...described(id,errors.get(id))} inputMode="decimal" maxLength={14} autoComplete="off" readOnly={several} value={several?paise===null?'':typedAmount(paise):row?.amount??''} onChange={event=>change(event.target.value)}/></Field>;
}
function Places({form,errors,set,focus}:Part){
 const [said,setSaid]=useState(''),rows=form.places,full=rows.length>=OUTING_LIMITS.places;
 const change=(key:number,part:Partial<{name:string;note:string}>)=>set({places:rows.map(row=>row.key===key?{...row,...part}:row)});
 const add=(at:number)=>{if(full)return;const key=nextKey(rows);set({places:[...rows.slice(0,at),{key,name:'',note:''},...rows.slice(at)]});focus('out-place-'+key);};
 const move=(from:number,to:number)=>{
  const {key,name}=rows[from]!;set({places:moveRow(rows,from,to)});setSaid((name||'This place')+' is now '+(to+1)+' of '+rows.length+'.');
  // The button that was used is switched off at either end, so the other one takes the focus.
  const up=to<from;focus((up?to>0:to===rows.length-1)?'out-up-'+key:'out-down-'+key);
 };
 const remove=(at:number)=>{const {name}=rows[at]!,next=rows[at+1]??rows[at-1];set({places:rows.filter((_,i)=>i!==at)});setSaid('Removed '+(name||'this place')+'.');focus(next?'out-place-'+next.key:'out-place-add');};
 return <fieldset><legend>Places visited</legend>
  {rows.length>0&&<ol className="out-rows out-plain">{rows.map(({key,name,note},i)=>{const id='out-place-'+key,called=name||'place '+(i+1);return <li key={key} className="out-place-row">
   <span className="out-number" aria-hidden="true">{i+1}</span>
   <span className="out-cell"><input {...described(id,errors.get(id))} aria-label={'Place '+(i+1)} placeholder="Place" autoComplete="off" maxLength={OUTING_LIMITS.placeName} value={name} onChange={event=>change(key,{name:event.target.value})}
    onKeyDown={event=>{if(event.key==='Enter'&&!event.ctrlKey&&!event.nativeEvent.isComposing){event.preventDefault();if(name.trim())add(i+1);}}}/><Problem id={id} errors={errors}/></span>
   <input className="out-place-note" aria-label={'Note about '+called+', optional'} placeholder="Short note, optional" autoComplete="off" maxLength={OUTING_LIMITS.placeNote} value={note} onChange={event=>change(key,{note:event.target.value})}/>
   <span className="out-row-tools"><button type="button" id={'out-up-'+key} className="out-square" disabled={i===0} aria-label={'Move '+called+' up'} onClick={()=>move(i,i-1)}><Chevron className="out-up"/></button><button type="button" id={'out-down-'+key} className="out-square" disabled={i===rows.length-1} aria-label={'Move '+called+' down'} onClick={()=>move(i,i+1)}><Chevron/></button><button type="button" className="out-square" aria-label={'Remove '+called} onClick={()=>remove(i)}><HomeIcon name="close"/></button></span>
  </li>;})}</ol>}
  <div className="wellness-actions"><button type="button" id="out-place-add" disabled={full} onClick={()=>add(rows.length)}>Add a place</button>{(rows.length>0||full)&&<small>{full?'That is the most one outing can hold.':'Press Enter in a place to add the next one.'}</small>}</div>
  <span className="out-sr" role="status">{said}</span></fieldset>;
}
function Details({form,errors,set,focus}:Part){
 const rows=form.details,full=rows.length>=OUTING_LIMITS.details,used=new Set(rows.map(row=>row.label.trim().toLowerCase()));
 const change=(key:number,part:Partial<{label:string;value:string}>)=>set({details:rows.map(row=>row.key===key?{...row,...part}:row)});
 const add=(label:string)=>{const key=nextKey(rows);set({details:[...rows,{key,label,value:''}]});focus((label?'out-value-':'out-label-')+key);};
 const remove=(at:number)=>{const next=rows[at+1]??rows[at-1];set({details:rows.filter((_,i)=>i!==at)});focus(next?'out-value-'+next.key:'out-detail-add');};
 return <fieldset><legend>Your own details</legend>
  {rows.length>0&&<ul className="out-rows out-plain">{rows.map(({key,label,value},i)=>{const at='out-label-'+key,what='out-value-'+key,called=label||'detail '+(i+1);return <li key={key} className="out-detail-row">
   <span className="out-cell"><input {...described(at,errors.get(at))} aria-label={'Detail '+(i+1)+', what it is'} placeholder="What it is" autoComplete="off" maxLength={OUTING_LIMITS.label} value={label} onChange={event=>change(key,{label:event.target.value})}/><Problem id={at} errors={errors}/></span>
   <span className="out-cell"><input {...described(what,errors.get(what))} aria-label={called} placeholder="Your words" autoComplete="off" maxLength={OUTING_LIMITS.value} value={value} onChange={event=>change(key,{value:event.target.value})}/><Problem id={what} errors={errors}/></span>
   <button type="button" className="out-square" aria-label={'Remove '+called} onClick={()=>remove(i)}><HomeIcon name="close"/></button></li>;})}</ul>}
  <div className="wellness-actions">{full?<small>That is the most one outing can hold.</small>:<>{SUGGESTED.filter(label=>!used.has(label.toLowerCase())).map(label=><button key={label} type="button" onClick={()=>add(label)}>{label}</button>)}<button type="button" id="out-detail-add" onClick={()=>add('')}>Something else</button></>}</div></fieldset>;
}
// What the date will look like once saved, so nothing about it is a surprise.
function dateHint({form,base,follows}:OutingDraft,today:string):string{
 const date=formDate(form);if(date===null)return '';
 return dateText(date)+(follows&&form.precision==='day'&&form.date===base.date?', the same as the last one':isAhead(date,today)?', goes to Coming up':form.precision==='day'?'':', shown without a '+(form.precision==='month'?'day':'month'));
}
export type FormView=Readonly<{more:boolean;errors:FormErrors;waiting:boolean}>;
export function OutingFormPanel({outings,draft,saved,today,busy,view,setView,focus}:{outings:Outings;draft:OutingDraft;saved:OutingItem|null;today:string;busy:boolean;view:FormView;setView:(change:Partial<FormView>)=>void;focus:(id:string)=>void}){
 const [discarding,setDiscarding]=useState(false),{form,revision}=draft,{more,errors,waiting}=view,isNew=revision===null&&!saved;
 const set=(change:Partial<OutingForm>)=>{setDiscarding(false);if(errors.size||waiting)setView({errors:new Map(),waiting:false});outings.change({...form,...change});};
 // The saved version is no longer the one this was typed over.
 const changed=revision!==(saved?.revision??null),date=formDate(form),ahead=date!==null&&isAhead(date,today);
 const save=(another:boolean)=>{
  if(busy||changed)return;
  const {outing,errors:found}=readForm(form,today),[first]=found.keys();
  setView({errors:found,waiting:false,...(first&&!['out-title','out-date','out-month','out-year'].includes(first)?{more:true}:{})});
  if(outing)outings.save(outing,another);else if(first)focus(first);
 };
 const close=()=>{outings.discard();focus(isNew?'out-add':'out-edit-'+draft.id);};
 const keys=(event:KeyboardEvent)=>{if(event.key==='Enter'&&event.ctrlKey&&isNew&&!event.nativeEvent.isComposing){event.preventDefault();save(true);}};
 const part:Part={form,errors,set,focus},span=form.precision==='day'&&date!==null&&isOutingDate(form.end)&&form.end>date?plural(lengthOf({date,end:form.end}),'day'):'Only if it took more than one day';
 return <form className={'wellness-form out-form'+(isNew?' wellness-panel':'')} noValidate aria-labelledby="out-form-title" onKeyDown={keys} onSubmit={(event:FormEvent)=>{event.preventDefault();save(false);}}>
  <h3 id="out-form-title">{isNew?'Add an outing':'Edit '+draft.title}</h3>
  <fieldset className="out-fields" disabled={busy}>
   <div><div className="out-pair"><Field id="out-title" label="Place or title" error={errors.get('out-title')}><input {...described('out-title',errors.get('out-title'))} required maxLength={OUTING_LIMITS.title} autoComplete="off" value={form.title} onChange={event=>set({title:event.target.value})}/></Field><When {...part}/></div>
    <small id={form.precision==='day'?'out-date-hint':'out-year-hint'} className="out-date-hint" role="status">{dateHint(draft,today)}</small></div>
   <fieldset><legend>What do you know of the date?</legend><div className="out-choices">{(Object.keys(PRECISIONS) as Precision[]).map(key=><Choice key={key} name="out-precision" value={key} checked={form.precision===key} onChoose={()=>set(withPrecision(form,key))}>{PRECISIONS[key]}</Choice>)}</div></fieldset>
   <fieldset><legend>Kind</legend><div className="out-choices">{OUTING_KINDS.map(key=><Choice key={key} name="out-kind" value={key} kind={key} checked={form.kind===key} onChoose={()=>{set({kind:key});if(key==='trip')setView({more:true});}}>{KINDS[key]}</Choice>)}</div></fieldset>
   <button type="button" className="wellness-quiet out-fold" aria-expanded={more} aria-controls="out-more" onClick={()=>setView({more:!more})}><Chevron/><span>More details, optional</span></button>
   <div className="out-details" id="out-more" hidden={!more}>
    <div className="wellness-fields">{form.precision==='day'&&<Field id="out-end" label="Last day" error={errors.get('out-end')} hint={span}><input {...described('out-end',errors.get('out-end'),'hint')} type="date" min={isOutingDate(form.date)?form.date:FIRST} max={LAST} value={form.end} onChange={event=>set({end:event.target.value})}/></Field>}
     <Field id="out-who" label="With"><input id="out-who" maxLength={OUTING_LIMITS.who} autoComplete="off" value={form.who} onChange={event=>set({who:event.target.value})}/></Field>
     <Cost {...part}/></div>
    <Places {...part}/>
    {!ahead&&<fieldset><legend>Would you do it again?</legend><div className="out-choices"><Choice name="out-again" value="" checked={form.again===''} onChoose={()=>set({again:''})}>Not said</Choice>{(Object.keys(AGAIN) as OutingAgain[]).map(key=><Choice key={key} name="out-again" value={key} checked={form.again===key} onChoose={()=>set({again:key})}>{AGAIN[key]}</Choice>)}</div></fieldset>}
    <Field id="out-note" label="Note"><textarea id="out-note" rows={3} maxLength={OUTING_LIMITS.note} value={form.note} onChange={event=>set({note:event.target.value})}/></Field>
    <Details {...part}/>
   </div>
   {changed&&<div className="wellness-confirm" role="alert"><p>{saved?'This outing was changed after you opened it.':'This outing was deleted after you opened it. Saving adds it again.'}</p><div className="wellness-actions">{saved&&isReadable(saved)&&<button type="button" onClick={()=>{setView({errors:new Map()});outings.takeSaved(saved);focus('out-title');}}>Use the saved version</button>}<button type="button" onClick={()=>{outings.keepTyped(saved);focus('out-save');}}>Keep what I typed</button></div></div>}
   {waiting&&<p className="wellness-error" role="alert">Save this or cancel it first.</p>}
   {discarding?<div className="wellness-actions"><span>Discard what you typed?</span><button type="button" className="wellness-danger" onClick={close}>Discard</button><button type="button" id="out-keep-editing" onClick={()=>{setDiscarding(false);focus('out-cancel');}}>Keep editing</button></div>
    :<div className="wellness-actions"><button type="submit" id="out-save" className="wellness-primary" disabled={changed}>{isNew?'Save':'Save changes'}</button>{isNew&&<button type="button" id="out-another" disabled={changed} aria-keyshortcuts="Control+Enter" title="Ctrl+Enter" onClick={()=>save(true)}>Save and add another</button>}<button type="button" id="out-cancel" onClick={()=>{if(draftChanged(draft)){setDiscarding(true);focus('out-keep-editing');}else close();}}>Cancel</button></div>}
  </fieldset></form>;
}
