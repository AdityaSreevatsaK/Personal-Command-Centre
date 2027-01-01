import React,{useMemo,useState} from 'react';
import {addDays,type BillsDocument} from '../../../../../packages/shared-core/bills';
import {EXPENSE_LIMITS,type Colour} from '../../../../../packages/shared-core/expenses';
import {TimeField} from '../../core/TimeField';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {showToast} from '../../core/toast-store';
import {described} from '../bills/BillFormPanel';
import {rupees} from '../bills/bills-model';
import {describe,newId,type ExpensesClient,type ExpensesState} from './expenses-client';
import {clockText,emptyRow,knownPlaces,likeABill,METHODS,monthOf,monthYear,offered,readAmount,readRow,TYPE_COLOURS,TYPES,undone,withChoice,type Chosen,type Column,type RowErrors,type RowText} from './expenses-model';
const FIRST_CHIPS=6;
function Chips({label,items,on,pick,more}:{label:string;items:readonly (readonly [id:string,name:string,colour?:Colour])[];on:string;pick:(id:string)=>void;more?:()=>void}){
 return <div role="group" aria-label={label}><span className="ex-label">{label}</span><div className="ex-chips">{items.map(([id,name,colour])=><button key={id} type="button" data-colour={colour} aria-pressed={on===id} onClick={()=>pick(id)}>{colour&&<i className="ex-dot"/>}{name}</button>)}{more&&<button type="button" onClick={more}>All categories</button>}</div></div>;
}
const Wrong=({id,text}:{id:string;text:string|undefined})=>text?<span className="ex-error" id={id+'-error'}>{text}</span>:null;
// The quick way in, above all on a phone: an amount, a category and Save.
export function ExpenseForm({expenses,state,today,bills,focus,onDone}:{expenses:ExpensesClient;state:ExpensesState;today:string;bills:BillsDocument|null;focus:(id:string)=>void;onDone:()=>void}){
 const {categories}=state,here=state.here?.entries??[],before=state.before?.entries??[],blank=()=>emptyRow(state.month,today,null,here,before);
 const [opened,setOpened]=useState<RowText>(blank),[text,setText]=useState(opened),[chosen,setChosen]=useState<Chosen>([]),[errors,setErrors]=useState<RowErrors>({}),[problem,setProblem]=useState(''),[bill,setBill]=useState<string|null>(null);
 const [every,setEvery]=useState(false),[details,setDetails]=useState(false),[other,setOther]=useState(opened.date!==today);
 useUnsavedText(text,opened);
 const places=useMemo(()=>knownPlaces([...before,...here]),[state.before,state.here]);
 const list=offered(categories,before,here),shown=every?list:list.filter((c,i)=>i<FIRST_CHIPS||c.id===text.category),yesterday=addDays(today,-1),paise=readAmount(text.amount);
 const set=(column:Column,value:string)=>{const next=withChoice(text,chosen,column,value,categories,places,opened.method);setText(next.text);setChosen(next.chosen);setErrors({...errors,[column]:undefined} as RowErrors);setProblem('');setBill(null);};
 function save(another:boolean,asked=false){
  const {expense,errors:found}=readRow(text,categories,newId());setErrors(found);
  if(!expense){if(found.date||found.note)setDetails(true);focus(found.amount?'ex-form-amount':found.place?'ex-form-place':found.category?'ex-form-category':found.date?'ex-form-date':'ex-form-note');return;}
  const like=!asked&&bills?likeABill(bills,expense):null;if(like!==null){setBill(like);focus('ex-form-change');return;}
  const change={id:expense.id,was:null,now:expense},wrong=expenses.commit([change]);if(wrong!==null){setProblem(wrong);return;}
  showToast('Added '+rupees(expense.paise)+', '+describe(expense,categories)+(monthOf(expense.date)===state.month?'':', in '+monthYear(expense.date))+'.'+(expenses.state.getSnapshot().saving.phase==='kept'?' Waiting to be sent.':''),{label:'Undo',run:()=>void expenses.commit([undone(change)])});
  if(!another){onDone();return;}
  const next={...text,time:'',amount:'',place:'',category:'',type:'',note:''};setOpened(next);setText(next);setChosen([]);setBill(null);focus('ex-form-amount');
 }
 const day=text.date===today?'Today':text.date===yesterday?'Yesterday':text.date.split('-').reverse().join('/');
 return <form className="ex-form" onSubmit={event=>{event.preventDefault();save(false);}}><div className="lib-panel">
  <div className="ex-head"><h3>Add expense</h3><button type="button" className="ex-quiet" onClick={onDone}>Cancel</button></div>
  <div><label className="ex-label" htmlFor="ex-form-amount">Amount</label><span className="ex-amount"><span aria-hidden="true">₹</span><input {...described('ex-form-amount',errors.amount)} inputMode="decimal" autoComplete="off" maxLength={20} value={text.amount} onChange={event=>set('amount',event.target.value)}/></span><Wrong id="ex-form-amount" text={errors.amount}/></div>
  <div><label className="ex-label" htmlFor="ex-form-place">Where (optional)</label><input {...described('ex-form-place',errors.place)} className="ex-note" list="ex-form-places" autoComplete="off" maxLength={EXPENSE_LIMITS.place} placeholder="Shop, place, app or website" value={text.place} onChange={event=>set('place',event.target.value)}/><datalist id="ex-form-places">{[...places.values()].map(({name})=><option key={name} value={name}/>)}</datalist><Wrong id="ex-form-place" text={errors.place}/></div>
  <div id="ex-form-category" tabIndex={-1}><Chips label="Category, your recent ones first" items={shown.map(c=>[c.id,c.name,c.colour])} on={text.category} pick={id=>set('category',id)} {...(shown.length<list.length?{more:()=>setEvery(true)}:{})}/><Wrong id="ex-form-category" text={errors.category}/></div>
  {details?<><Chips label="Spend type, set by the category" items={Object.entries(TYPES).map(([id,name])=>[id,name,TYPE_COLOURS[id as keyof typeof TYPES]])} on={text.type} pick={id=>set('type',id)}/>
   <Chips label="Paid with, as last time" items={Object.entries(METHODS)} on={text.method} pick={id=>set('method',id)}/>
   <div className="ex-form-when"><div><Chips label="Date" items={[[today,'Today'],[yesterday,'Yesterday'],['other','Another day']]} on={other?'other':text.date} pick={id=>{setOther(id==='other');if(id!=='other')set('date',id);else focus('ex-form-date');}}/>
    {other&&<input {...described('ex-form-date',errors.date)} className="ex-note" aria-label="Day" type="date" min={EXPENSE_LIMITS.firstYear+'-01-01'} max={EXPENSE_LIMITS.lastYear+'-12-31'} value={text.date} onChange={event=>set('date',event.target.value)}/>}<Wrong id="ex-form-date" text={errors.date}/></div><TimeField label="Time (optional)" optional value={text.time} onChange={time=>set('time',time)}/></div>
   <div><label className="ex-label" htmlFor="ex-form-note">Note (optional)</label><input {...described('ex-form-note',errors.note)} className="ex-note" autoComplete="off" maxLength={EXPENSE_LIMITS.note} value={text.note} onChange={event=>set('note',event.target.value)}/><Wrong id="ex-form-note" text={errors.note}/></div></>
   :<div className="ex-brief"><span>{[TYPES[text.type as keyof typeof TYPES],METHODS[text.method as keyof typeof METHODS],day,clockText(text.time)].filter(Boolean).join(' · ')}</span><button type="button" className="ex-quiet" onClick={()=>setDetails(true)}>Change, or add a time or note</button></div>}
  {problem&&<p className="ex-error" role="alert">{problem}</p>}
  {bill!==null?<div className="lib-notice" role="group" aria-label="Check before saving"><p id="ex-form-why">This looks like a bill you already marked paid: {bill}. Save anyway?</p><div className="lib-actions"><button type="button" onClick={()=>save(false,true)}>Save anyway</button><button type="button" id="ex-form-change" aria-describedby="ex-form-why" onClick={()=>{setBill(null);focus('ex-form-amount');}}>Change it</button></div></div>
   :<div className="lib-actions"><button type="submit" className="lib-primary ex-save">{paise===null?'Save':'Save '+rupees(paise)}</button><button type="button" onClick={()=>save(true)}>Save and add another</button></div>}
  <p className="lib-muted">Money of an outing stays in Outings and is not part of these totals.</p></div></form>;
}
