import React,{useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {addDays,type BillsDocument} from '../../../../../packages/shared-core/bills';
import {EXPENSE_LIMITS,type Colour} from '../../../../../packages/shared-core/expenses';
import {TimeField} from '../../core/TimeField';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {showToast} from '../../core/toast-store';
import {described} from '../bills/BillFormPanel';
import {rupees} from '../bills/bills-model';
import {describe,newId,type ExpensesClient,type ExpensesState} from './expenses-client';
import {clockText,emptyRow,entryNamed,fewOf,filled,known,lastOf,likeABill,marked,monthOf,monthYear,offered,offeredPlaces,offeredWhats,readAmount,readRow,TYPE_COLOURS,TYPES,undone,whatsIn,withChoice,withPick,type Adding,type Column,type Entering,type Expense,type Filling,type RowErrors,type RowText} from './expenses-model';
const FIRST_CHIPS=6,FEW=5;
type Item=readonly [id:string,name:string,colour?:Colour];
function Chips({label,items,on,pick,more,moreName='More',first,children}:{label:string;items:readonly Item[];on:string;pick:(id:string)=>void;more?:(()=>void)|undefined;moreName?:string;first?:string;children?:ReactNode}){
 // "More" goes away once it is used, so the first button that it brought takes the focus.
 const box=useRef<HTMLDivElement>(null),had=useRef<ReadonlySet<string>|null>(null);
 useEffect(()=>{const before=had.current;if(!before)return;had.current=null;(box.current!.children[Math.max(0,items.findIndex(([id])=>!before.has(id)))] as HTMLElement|undefined)?.focus();});
 return <div role="group" aria-label={label}><span className="ex-label">{label}</span><div className="ex-chips" ref={box}>{items.map(([id,name,colour],i)=><button key={id} id={i===0?first:undefined} type="button" data-colour={colour} aria-pressed={on===id} onClick={()=>pick(id)}>{colour&&<i className="ex-dot"/>}{name}</button>)}{more&&<button type="button" className="ex-more" onClick={()=>{had.current=new Set(items.map(([id])=>id));more();}}>{moreName}</button>}{children}</div></div>;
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
// The quick way in, above all on a phone: an amount, a category and Save.
export function ExpenseForm({expenses,state,today,bills,focus,onDone}:{expenses:ExpensesClient;state:ExpensesState;today:string;bills:BillsDocument|null;focus:(id:string)=>void;onDone:()=>void}){
 const {categories,lists}=state,here=state.here?.entries??[],before=state.before?.entries??[],all=useMemo(()=>[...before,...here],[state.before?.entries,state.here?.entries]);
 const [just,setJust]=useState<Expense|null>(null),from=useMemo(()=>fillingOf(state,just),[categories,lists,all,just]);
 const [opened,setOpened]=useState<RowText>(()=>emptyRow(state.month,today,null,here,from)),[text,setText]=useState(opened),[chosen,setChosen]=useState<Entering['chosen']>([]),[errors,setErrors]=useState<RowErrors>({}),[problem,setProblem]=useState(''),[bill,setBill]=useState<string|null>(null);
 const [every,setEvery]=useState<ReadonlySet<string>>(new Set()),[details,setDetails]=useState(false),[other,setOther]=useState(opened.date!==today),[adding,setAdding]=useState<Adding>({});
 useUnsavedText([text,adding],[opened,{}]);
 const list=offered(categories,before,here),shown=every.has('category')?list:list.filter((c,i)=>i<FIRST_CHIPS||c.id===text.category),yesterday=addDays(today,-1),paise=readAmount(text.amount),sources=filled(text,chosen,from);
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
  if(!expense){if(found.date||found.note)setDetails(true);focus(found.amount?'ex-form-amount':found.category?'ex-form-category':found.what?'ex-form-what':found.place?'ex-form-place':found.date?'ex-form-date':'ex-form-note');return;}
  const like=!asked&&bills?likeABill(bills,expense):null;if(like!==null){setBill(like);focus('ex-form-change');return;}
  const change={id:expense.id,was:null,now:expense},wrong=expenses.commit([change]);if(wrong!==null){setProblem(wrong);return;}
  showToast('Added '+rupees(expense.paise)+', '+describe(expense,categories)+(monthOf(expense.date)===state.month?'':', in '+monthYear(expense.date))+'.'+(expenses.state.getSnapshot().saving.phase==='kept'?' Waiting to be sent.':''),{label:'Undo',run:()=>void expenses.commit([undone(change)])});
  if(!another){onDone();return;}
  // The lists as they are by now: a name that was just added is in them, and the next one starts with it.
  const next={...emptyRow(state.month,today,null,here,fillingOf(expenses.state.getSnapshot(),expense)),date:text.date};setJust(expense);setOpened(next);setText(next);setChosen([]);setBill(null);focus('ex-form-amount');
 }
 // One of the owner's lists as chips, and a field for anything else. A tap on the one that is chosen takes it out.
 const worded=(column:'what'|'place',label:string,hint:string)=>{
  const mine=column==='what'?whatsIn(lists,text.category):lists.places,key=(e:{name:string})=>e.name,few=every.has(column)?mine.filter(e=>!e.hidden):fewOf(mine.filter(e=>!e.hidden),all.map(e=>e[column]),FEW,text[column],key),on=entryNamed(mine,text[column]),id='ex-form-'+column,typed=text[column].trim();
  const keep=()=>{const found=expenses.name(column==='what'?'whats':'places',typed,column==='what'?text.category:'');if('problem' in found)setErrors({...errors,[column]:found.problem});else showToast('“'+typed+'” is in your list now.');focus(id);};
  return <div>{few.length>0?<Chips label={label} items={few.map(e=>[e.name,e.name])} on={on?.name??''} pick={name=>set(column,name===on?.name?'':name)} more={few.length<mine.filter(e=>!e.hidden).length?more(column):undefined}/>:<label className="ex-label" htmlFor={id}>{label}</label>}
   <div className="ex-words"><input {...described(id,errors[column])} aria-label={label} className="ex-note" list={id+'s'} autoComplete="off" maxLength={EXPENSE_LIMITS[column]} placeholder={hint} value={text[column]} onChange={event=>set(column,event.target.value)}/>{typed&&(!on||on.hidden)&&!state.settingsLocked&&(column==='place'||text.category!=='')&&<button type="button" className="ex-quiet" aria-label={'Keep “'+typed+'” in my list'} onClick={keep}>Keep in my list</button>}</div>
   <datalist id={id+'s'}>{(column==='what'?offeredWhats(from,text.category):offeredPlaces(from)).map(name=><option key={name} value={name}/>)}</datalist><Wrong id={id} text={errors[column]}/></div>;
 };
 const entries=(column:Named)=>{
  const {list:which,label,ask}=NAMED[column],mine=lists[which],few=every.has(column)?mine.filter(e=>!e.hidden||e.id===text[column]):fewOf(mine,all.map(e=>e[column]),FEW,text[column]),typed=adding[column],id='ex-form-new-'+column,on=marked({text,adding},column);
  return <div id={'ex-form-'+column} tabIndex={-1} className="ex-focus"><Chips label={label+(on&&sources[column]==='last'&&sources.text[column]===on?', as last time':'')} items={few.map(e=>[e.id,e.name])} on={on} pick={entry=>set(column,entry)} more={few.length<mine.filter(e=>!e.hidden).length?more(column):undefined}>{typed===undefined&&!state.settingsLocked&&<button type="button" className="ex-more" aria-label={'Add new to '+label} onClick={()=>{setAdding({...adding,[column]:''});focus(id);}}>+ Add new</button>}</Chips>
   {typed!==undefined&&<div className="ex-words"><input {...described(id,errors[column])} aria-label={ask} placeholder={ask} className="ex-note" autoComplete="off" maxLength={EXPENSE_LIMITS.listName} value={typed} onChange={event=>{setAdding({...adding,[column]:event.target.value});setErrors({...errors,[column]:undefined} as RowErrors);}} onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Enter'){event.preventDefault();add(column);}else if(event.key==='Escape'){event.preventDefault();const {[column]:_,...left}=adding;setAdding(left);setErrors({...errors,[column]:undefined} as RowErrors);focus('ex-form-'+column);}}}/><button type="button" onClick={()=>add(column)}>{typed.trim()?'Add':'Close'}</button></div>}<Wrong id={id} text={errors[column]}/></div>;
 };
 const day=text.date===today?'Today':text.date===yesterday?'Yesterday':text.date.split('-').reverse().join('/');
 return <form className="ex-form" onSubmit={event=>{event.preventDefault();save(false);}}><div className="lib-panel">
  <div className="ex-head"><h3>Add expense</h3><button type="button" className="ex-quiet" onClick={onDone}>Cancel</button></div>
  <div><label className="ex-label" htmlFor="ex-form-amount">Amount</label><span className="ex-amount"><span aria-hidden="true">₹</span><input {...described('ex-form-amount',errors.amount)} inputMode="decimal" autoComplete="off" maxLength={20} value={text.amount} onChange={event=>set('amount',event.target.value)}/></span><Wrong id="ex-form-amount" text={errors.amount}/></div>
  <div id="ex-form-category" tabIndex={-1} className="ex-focus"><Chips label="Category, your recent ones first" items={shown.map(c=>[c.id,c.name,c.colour])} on={text.category} pick={id=>set('category',id)} more={shown.length<list.length?more('category'):undefined} moreName="All categories"/><Wrong id="ex-form-category" text={errors.category}/></div>
  {worded('what','What (optional)',text.category==='tra'?'Metro, bus, cab…':'What it was for')}
  {worded('place','Where (optional)','Shop, place, app or website')}
  {entries('method')}{entries('payer')}
  {details?<><Chips first="ex-form-type" label="Spend type, set by the category" items={Object.entries(TYPES).map(([id,name])=>[id,name,TYPE_COLOURS[id as keyof typeof TYPES]])} on={text.type} pick={id=>set('type',id)}/>
   <div className="ex-form-when"><div><Chips label="Date" items={[[today,'Today'],[yesterday,'Yesterday'],['other','Another day']]} on={other?'other':text.date} pick={id=>{setOther(id==='other');if(id!=='other')set('date',id);else focus('ex-form-date');}}/>
    {other&&<input {...described('ex-form-date',errors.date)} className="ex-note" aria-label="Day" type="date" min={EXPENSE_LIMITS.firstYear+'-01-01'} max={EXPENSE_LIMITS.lastYear+'-12-31'} value={text.date} onChange={event=>set('date',event.target.value)}/>}<Wrong id="ex-form-date" text={errors.date}/></div><TimeField label="Time (optional)" optional value={text.time} onChange={time=>set('time',time)}/></div>
   <div><label className="ex-label" htmlFor="ex-form-note">Note (optional)</label><input {...described('ex-form-note',errors.note)} className="ex-note" autoComplete="off" maxLength={EXPENSE_LIMITS.note} value={text.note} onChange={event=>set('note',event.target.value)}/><Wrong id="ex-form-note" text={errors.note}/></div></>
   :<div className="ex-brief"><span>{[TYPES[text.type as keyof typeof TYPES],day,clockText(text.time)].filter(Boolean).join(' · ')}</span><button type="button" className="ex-quiet" onClick={()=>{setDetails(true);focus('ex-form-type');}}>Change, or add a time or note</button></div>}
  {problem&&<p className="ex-error" role="alert">{problem}</p>}
  {bill!==null?<div className="lib-notice" role="group" aria-label="Check before saving"><p id="ex-form-why">This looks like a bill you already marked paid: {bill}. Save anyway?</p><div className="lib-actions"><button type="button" onClick={()=>save(false,true)}>Save anyway</button><button type="button" id="ex-form-change" aria-describedby="ex-form-why" onClick={()=>{setBill(null);focus('ex-form-amount');}}>Change it</button></div></div>
   :<div className="lib-actions"><button type="submit" className="lib-primary ex-save">{paise===null?'Save':'Save '+rupees(paise)}</button><button type="button" onClick={()=>save(true)}>Save and add another</button></div>}
  <p className="lib-muted">Money of an outing stays in Outings and is not part of these totals.</p></div></form>;
}
