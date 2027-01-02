import React,{useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {BillsDocument} from '../../../../../packages/shared-core/bills';
import {EXPENSE_LIMITS,type Colour} from '../../../../../packages/shared-core/expenses';
import {TimeField} from '../../core/TimeField';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {showToast} from '../../core/toast-store';
import {described} from '../bills/BillFormPanel';
import {rupees} from '../bills/bills-model';
import {ExpenseCalendar} from './ExpenseCalendar';
import {ExpenseSuggest} from './ExpenseSuggest';
import {describe,newId,type ExpensesClient,type ExpensesState} from './expenses-client';
import {emptyRow,entryNamed,fewOf,filled,inWords,known,lastOf,likeABill,marked,monthOf,monthYear,offered,offeredPlaces,offeredQuantities,offeredWhats,readRow,TYPES,undone,usedUnits,whatChoices,whatsIn,withPick,type Adding,type Column,type Entering,type Expense,type Filling,type RowErrors,type RowText} from './expenses-model';
const FIRST_CHIPS=6,FEW=5;
// mark: a few words beside the name.
const Label=({htmlFor,mark,children}:{htmlFor?:string;mark?:string|undefined;children:ReactNode})=>{const text=<>{children}{mark&&<small> {mark}</small>}</>;return htmlFor?<label className="ex-label" htmlFor={htmlFor}>{text}</label>:<span className="ex-label">{text}</span>;};
type Item=readonly [id:string,name:string,colour?:Colour];
// id: of the group, which takes the focus when its choice is missing. say: its name for a screen reader, where that is longer.
function Chips({id,label,say=label,mark,items,on,pick,more,moreName='More',error,children}:{id?:string;label?:string;say?:string|undefined;mark?:string|undefined;items:readonly Item[];on:string;pick:(id:string)=>void;more?:(()=>void)|undefined;moreName?:string;error?:string|undefined;children?:ReactNode}){
 // "More" goes away once it is used, so the first button that it brought takes the focus.
 const box=useRef<HTMLDivElement>(null),had=useRef<ReadonlySet<string>|null>(null);
 useEffect(()=>{const before=had.current;if(!before)return;had.current=null;(box.current!.children[Math.max(0,items.findIndex(([id])=>!before.has(id)))] as HTMLElement|undefined)?.focus();});
 return <div role="group" aria-label={say} id={id} tabIndex={id?-1:undefined} className="ex-group" aria-describedby={error&&id?id+'-error':undefined}>{label&&<Label mark={mark}>{label}</Label>}<div className="ex-chips" ref={box}>{items.map(([id,name,colour])=><button key={id} type="button" data-colour={colour} aria-pressed={on===id} onClick={()=>pick(id)}>{colour&&<i className="ex-dot"/>}{name}</button>)}{more&&<button type="button" className="ex-more" onClick={()=>{had.current=new Set(items.map(([id])=>id));more();}}>{moreName}</button>}{children}</div></div>;
}
const Wrong=({id,text}:{id:string;text:string|undefined})=>text?<span className="ex-error" id={id+'-error'}>{text}</span>:null;
// The two that an expense names by the id of an entry.
const NAMED={method:{list:'methods',label:'Paid with',ask:'New way to pay'},payer:{list:'payers',label:'Paid by',ask:'Name of the person'}} as const;
type Named=keyof typeof NAMED;
// just: the expense that was added last from this form. It counts as the last one also when another month holds it.
function fillingOf({categories,lists,month,here,before}:ExpensesState,just:Expense|null):Filling{
 const list=here?.entries??[],earlier=before?.entries??[],away=just&&monthOf(just.date)!==month?just:null;
 return {categories,lists,known:known([...earlier,...list,...(away?[away]:[])]),last:away??lastOf(list,earlier)};
}
// The fields as they are read, for the first one that is wrong.
const READ:readonly Column[]=['what','quantity','category','place','amount','date','time','method','payer','note'];
// Said by the list of a field while there is nothing to offer.
const NONE={what:'Nothing in your list yet.',place:'No places in your list yet.'} as const;
// The quick way in: what it was on one side, when and how it was paid on the other. In one column they follow each other.
export function ExpenseForm({expenses,state,today,bills,focus,onDone}:{expenses:ExpensesClient;state:ExpensesState;today:string;bills:BillsDocument|null;focus:(id:string)=>void;onDone:()=>void}){
 const {categories,lists}=state,here=state.here?.entries??[],before=state.before?.entries??[],all=useMemo(()=>[...before,...here],[state.before?.entries,state.here?.entries]);
 const [just,setJust]=useState<Expense|null>(null),from=useMemo(()=>fillingOf(state,just),[categories,lists,all,just]);
 const [opened,setOpened]=useState<RowText>(()=>emptyRow(state.month,today,null,here,from)),[text,setText]=useState(opened),[chosen,setChosen]=useState<Entering['chosen']>([]),[errors,setErrors]=useState<RowErrors>({}),[problem,setProblem]=useState(''),[bill,setBill]=useState<string|null>(null);
 const [every,setEvery]=useState<ReadonlySet<string>>(new Set()),[adding,setAdding]=useState<Adding>({});
 useUnsavedText([text,adding],[opened,{}]);
 const list=offered(categories,before,here),shown=every.has('category')?list:list.filter((c,i)=>i<FIRST_CHIPS||c.id===text.category),sources=filled(text,chosen,from);
 const more=(column:string)=>()=>setEvery(new Set([...every,column]));
 const take=(next:Entering,column:Column)=>{setText(next.text);setChosen(next.chosen);setAdding(next.adding);setErrors({...errors,[column]:undefined} as RowErrors);setProblem('');setBill(null);};
 const set=(column:Column,value:string)=>take(withPick({text,chosen,adding},column,value,from),column);
 // Names that are still typed in "Add new" are taken as well, so that Save never leaves one behind.
 function named(columns:readonly Named[]):Entering|null{
  let now:Entering={text,chosen,adding};
  for(const column of columns){
   const typed=adding[column];if(typed===undefined)continue;
   if(!typed.trim()){const {[column]:_,...left}=now.adding;now={...now,adding:left};continue;}
   const found=expenses.name(NAMED[column].list,typed);
   if('problem' in found){take(now,column);setErrors({...errors,[column]:found.problem});focus('ex-form-new-'+column);return null;}
   now=withPick(now,column,found.id,from);
  }
  return now;
 }
 const add=(column:Named)=>{const now=named([column]);if(now){take(now,column);focus('ex-form-'+column);}};
 function save(another:boolean,asked=false){
  const now=named(['method','payer']);if(!now)return;setText(now.text);setChosen(now.chosen);setAdding(now.adding);
  const {expense,errors:found}=readRow(now.text,categories,newId());setErrors(found);
  if(!expense){const wrong=READ.find(column=>found[column]);focus('ex-form-'+wrong);return;}
  const like=!asked&&bills?likeABill(bills,expense):null;if(like!==null){setBill(like);focus('ex-form-change');return;}
  const change={id:expense.id,was:null,now:expense},wrong=expenses.commit([change]);if(wrong!==null){setProblem(wrong);return;}
  showToast('Added '+rupees(expense.paise)+', '+describe(expense,categories)+(monthOf(expense.date)===state.month?'':', in '+monthYear(expense.date))+'.'+(expenses.state.getSnapshot().saving.phase==='kept'?' Waiting to be sent.':''),{label:'Undo',run:()=>void expenses.commit([undone(change)])});
  if(!another){onDone();return;}
  // The lists as they are by now: a name that was just added is in them, and the next one starts with it.
  const next={...emptyRow(state.month,today,null,here,fillingOf(expenses.state.getSnapshot(),expense)),date:text.date};setJust(expense);setOpened(next);setText(next);setChosen([]);setBill(null);focus('ex-form-what');
 }
 // A field for any text, and under it a few of the owner's entries. A tap on the one that is chosen takes it out. What
 // offers every category until the person chooses one, so that its chips stay in place when a tap fills the category in.
 const worded=(column:'what'|'place',label:string,hint:string)=>{
  const group=chosen.includes('category')?text.category:'',names=column==='what'?whatChoices(from,group):lists.places.filter(e=>!e.hidden).map(e=>e.name),items=names.map(name=>({id:name,name,hidden:false})),few=every.has(column)?items:fewOf(items,all.map(e=>e[column]),FEW,entryNamed(items,text[column])?.id??''),on=entryNamed(few,text[column]),id='ex-form-'+column,typed=text[column].trim();
  const kept=entryNamed(column==='what'?whatsIn(lists,text.category):lists.places,typed),keep=()=>{const found=expenses.name(column==='what'?'whats':'places',typed,column==='what'?text.category:'');if('problem' in found)setErrors({...errors,[column]:found.problem});else showToast('“'+typed+'” is in your list now.');focus(id);};
  const canKeep=typed!==''&&(!kept||kept.hidden)&&!state.settingsLocked&&(column==='place'||text.category!=='');
  const field=<><Label htmlFor={id}>{label}</Label><ExpenseSuggest {...described(id,errors[column])} className="ex-note" maxLength={EXPENSE_LIMITS[column]} placeholder={hint} label={label} none={NONE[column]} names={column==='what'?offeredWhats(from,group):offeredPlaces(from)} value={text[column]} onText={value=>set(column,value)} keep={canKeep?keep:null}/></>;
  return <div>{column==='what'?<div className="ex-amounts"><div>{field}</div><div><Label htmlFor="ex-form-quantity">Quantity</Label><ExpenseSuggest {...described('ex-form-quantity',errors.quantity)} className="ex-note" autoCapitalize="none" maxLength={40} placeholder="2 kg" label="Quantity with a unit" none="" names={offeredQuantities(text.quantity,usedUnits(all))} value={text.quantity} onText={value=>set('quantity',value)}/></div></div>:field}
   <Wrong id={id} text={errors[column]}/>{column==='what'&&<Wrong id="ex-form-quantity" text={errors.quantity}/>}
   {few.length>0&&<Chips say={label+', your usual ones'} items={few.map(e=>[e.id,e.name])} on={on?.id??''} pick={name=>set(column,name===on?.id?'':name)} more={few.length<items.length?more(column):undefined}/>}</div>;
 };
 const entries=(column:Named)=>{
  const {list:which,label,ask}=NAMED[column],mine=lists[which],few=every.has(column)?mine.filter(e=>!e.hidden||e.id===text[column]):fewOf(mine,all.map(e=>e[column]),FEW,text[column]),typed=adding[column],id='ex-form-new-'+column,on=marked({text,adding},column),last=on!==''&&sources[column]==='last'&&sources.text[column]===on;
  return <div><Chips id={'ex-form-'+column} label={label} say={last?label+', as last time':label} mark={last?'as last time':undefined} items={few.map(e=>[e.id,e.name])} on={on} pick={entry=>set(column,entry)} more={few.length<mine.filter(e=>!e.hidden).length?more(column):undefined}>{typed===undefined&&!state.settingsLocked&&<button type="button" className="ex-more" aria-label={'Add new to '+label} onClick={()=>{setAdding({...adding,[column]:''});focus(id);}}>+ Add new</button>}</Chips>
   {typed!==undefined&&<div className="ex-words"><input {...described(id,errors[column])} aria-label={ask} placeholder={ask} className="ex-note" autoComplete="off" maxLength={EXPENSE_LIMITS.listName} value={typed} onChange={event=>{setAdding({...adding,[column]:event.target.value});setErrors({...errors,[column]:undefined} as RowErrors);}} onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Enter'){event.preventDefault();add(column);}else if(event.key==='Escape'){event.preventDefault();const {[column]:_,...left}=adding;setAdding(left);setErrors({...errors,[column]:undefined} as RowErrors);focus('ex-form-'+column);}}}/><button type="button" onClick={()=>add(column)}>{typed.trim()?'Add':'Close'}</button></div>}<Wrong id={id} text={errors[column]}/></div>;
 };
 const words=inWords({text,adding},state,today);
 return <form className="ex-form ex-entry" onSubmit={event=>{event.preventDefault();save(false);}}><div className="lib-panel">
  <div className="ex-head"><h3>Add expense</h3><button type="button" className="ex-quiet" onClick={onDone}>Cancel</button></div>
  <div className="ex-halves"><section aria-label="What it was">
   {worded('what','What','Vegetables, a bus ride, a gift')}
   <div className="ex-kind"><Chips id="ex-form-category" label="Category" say="Category, your recent ones first" mark="required" error={errors.category} items={shown.map(c=>[c.id,c.name,c.colour])} on={text.category} pick={id=>set('category',id)} more={shown.length<list.length?more('category'):undefined} moreName="All categories"/><Wrong id="ex-form-category" text={errors.category}/>
    <div className="ex-type"><Chips label="Spend type" say="Spend type, set by the category" items={Object.entries(TYPES)} on={text.type} pick={id=>set('type',id)}/></div></div>
   {worded('place','Where','Shop, place, app or website')}</section>
  <section aria-label="When and how it was paid">
   <div className="ex-moment"><div><Label htmlFor="ex-form-amount" mark="required">Amount</Label><span className="ex-sum"><span aria-hidden="true">₹</span><input {...described('ex-form-amount',errors.amount)} className="ex-note" aria-required="true" inputMode="decimal" autoComplete="off" maxLength={20} value={text.amount} onChange={event=>set('amount',event.target.value)}/></span><Wrong id="ex-form-amount" text={errors.amount}/></div>
    <div className="ex-day-of"><Label>When</Label><ExpenseCalendar id="ex-form-date" value={text.date} today={today} onPick={date=>set('date',date)}/><Wrong id="ex-form-date" text={errors.date}/></div><TimeField label="Time" optional value={text.time} onChange={time=>set('time',time)}/></div>
   {entries('method')}{entries('payer')}</section></div>
  <div><Label htmlFor="ex-form-note">Note</Label><input {...described('ex-form-note',errors.note)} className="ex-note" autoComplete="off" maxLength={EXPENSE_LIMITS.note} placeholder="Anything worth remembering" value={text.note} onChange={event=>set('note',event.target.value)}/><Wrong id="ex-form-note" text={errors.note}/></div>
  {problem&&<p className="ex-error" role="alert">{problem}</p>}
  <div className="ex-end"><p id="ex-form-said">{words.said}{words.needs&&<span> Still needs {words.needs}.</span>}</p>
  {bill!==null?<div className="lib-notice" role="group" aria-label="Check before saving"><p id="ex-form-why">This looks like a bill you already marked paid: {bill}. Save anyway?</p><div className="lib-actions"><button type="button" onClick={()=>save(false,true)}>Save anyway</button><button type="button" id="ex-form-change" aria-describedby="ex-form-why" onClick={()=>{setBill(null);focus('ex-form-amount');}}>Change it</button></div></div>
   :<div className="lib-actions"><button type="submit" className="lib-primary ex-save" aria-describedby="ex-form-said">Save</button><button type="button" onClick={()=>save(true)}>Save and add another</button></div>}</div>
  <p className="lib-muted">Money of an outing stays in Outings and is not part of these totals.</p></div></form>;
}
