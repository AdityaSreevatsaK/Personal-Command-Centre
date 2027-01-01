import React,{useState} from 'react';
import {looksLikeCardNumber} from '../../../../../packages/shared-core/bills';
import {COLOURS,EXPENSE_LIMITS,type Colour,type ExpenseCategory,type SpendType} from '../../../../../packages/shared-core/expenses';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {showToast} from '../../core/toast-store';
import {described} from '../bills/BillFormPanel';
import {rupees} from '../bills/bills-model';
import {newId,type ExpensesClient} from './expenses-client';
import {freeColour,readAmount,TYPES} from './expenses-model';
type Field=Readonly<{id:string;name:string;type:SpendType;limit:string;hidden:boolean;colour:Colour}>;
const COLOUR_NAMES=COLOURS.map(colour=>[colour,colour[0]!.toUpperCase()+colour.slice(1)] as const);
const fieldsOf=(categories:readonly ExpenseCategory[]):readonly Field[]=>categories.map(c=>({id:c.id,name:c.name,type:c.type,limit:c.limitPaise===null?'':rupees(c.limitPaise).replace('₹',''),hidden:c.hidden,colour:c.colour}));
export function ExpenseSettings({expenses,categories,focus,onDone}:{expenses:ExpensesClient;categories:readonly ExpenseCategory[];focus:(id:string)=>void;onDone:()=>void}){
 // opened: the categories as they were when typing began, so that only what is changed here is saved.
 const [opened]=useState(categories),[rows,setRows]=useState(()=>fieldsOf(categories)),[errors,setErrors]=useState<ReadonlyMap<string,string>>(new Map()),[problem,setProblem]=useState(''),[clash,setClash]=useState(false),[busy,setBusy]=useState(false);
 useUnsavedText(rows,fieldsOf(opened));
 const change=(id:string,part:Partial<Field>)=>{setRows(rows.map(row=>row.id===id?{...row,...part}:row));setErrors(new Map());setProblem('');};
 const names=rows.map(row=>row.name.replace(/\s+/g,' ').trim());
 async function save(){
  const found=new Map<string,string>(),typed=rows.map((row,i):ExpenseCategory=>({id:row.id,name:names[i]!,type:row.type,limitPaise:row.limit.trim()?readAmount(row.limit):null,hidden:row.hidden,colour:row.colour}));
  typed.forEach((c,i)=>{
   if(!c.name)found.set(c.id,'Give this category a name.');else if(names.some((name,at)=>at!==i&&name.toLocaleLowerCase('en')===c.name.toLocaleLowerCase('en')))found.set(c.id,'Two categories have this name.');
   else if(looksLikeCardNumber(c.name))found.set(c.id,'That looks like a card or account number. Please leave it out.');
   else if(rows[i]!.limit.trim()&&c.limitPaise===null)found.set(c.id,'Enter a limit above 0, like 8,000, or leave it empty.');
  });
  setErrors(found);const [first]=found.keys();if(first){focus('ex-cat-'+first);return;}
  setBusy(true);const result=await expenses.saveCategories(opened,typed,clash);setBusy(false);
  if(result==='saved'||result==='same'){if(result==='saved')showToast('Saved.');onDone();return;}
  if(result==='changed'){setClash(true);setProblem('The same category was changed in another way on another device. Nothing was overwritten. Save again to keep what is typed here.');}
  else setProblem(result==='invalid'?'That can’t be saved. Another device may have added a category with the same name.':'That was not saved. What you typed is still here. Try again.');
 }
 return <form className="ex-form" onSubmit={event=>{event.preventDefault();if(!busy)void save();}}><div className="lib-panel">
  <div className="ex-head"><h3 id="ex-settings-title" tabIndex={-1}>Categories and limits</h3><button type="button" className="ex-quiet" disabled={busy} onClick={onDone}>Cancel</button></div>
  <p className="lib-muted">The type is what a new expense starts with. A limit is optional, for one month, and never stops you from saving. A category you no longer need can be hidden; its expenses stay. The round mark chooses its colour.</p>
  <ul className="ex-limits"><li className="ex-lh" aria-hidden="true"><span>Colour</span><span>Category</span><span>Type</span><span>Limit, ₹</span><span>Show</span></li>
   {rows.map((row,i)=>{const called=names[i]||'the new category',id='ex-cat-'+row.id;return <li key={row.id} data-hidden={row.hidden}><span className="ex-swatch" data-colour={row.colour}><select aria-label={'Colour of '+called} value={row.colour} onChange={event=>change(row.id,{colour:event.target.value as Colour})}>{COLOUR_NAMES.map(([colour,name])=><option key={colour} value={colour}>{name}</option>)}</select><i className="ex-dot"/></span>
    <input {...described(id,errors.get(row.id))} aria-label="Name" autoComplete="off" maxLength={EXPENSE_LIMITS.categoryName} value={row.name} onChange={event=>change(row.id,{name:event.target.value})}/>
    <select aria-label={'Type of '+called} value={row.type} onChange={event=>change(row.id,{type:event.target.value as SpendType})}>{Object.entries(TYPES).map(([type,name])=><option key={type} value={type}>{name}</option>)}</select>
    <input aria-label={'Monthly limit of '+called} inputMode="decimal" autoComplete="off" maxLength={14} placeholder="No limit" value={row.limit} onChange={event=>change(row.id,{limit:event.target.value})}/>
    <label className="ex-show"><input type="checkbox" aria-label={'Show '+called} checked={!row.hidden} onChange={event=>change(row.id,{hidden:!event.target.checked})}/><small aria-hidden="true">Show</small></label>
    {errors.has(row.id)&&<span className="ex-error" id={id+'-error'}>{errors.get(row.id)}</span>}</li>;})}</ul>
  {problem&&<p className="ex-error" role="alert">{problem}</p>}
  <div className="lib-actions"><button type="button" disabled={busy||rows.length>=EXPENSE_LIMITS.categories} onClick={()=>{const id=newId();setRows([...rows,{id,name:'',type:'need',limit:'',hidden:false,colour:freeColour(rows.map(r=>r.colour))}]);focus('ex-cat-'+id);}}>Add a category</button><button type="submit" className="lib-primary" disabled={busy}>{busy?'Saving…':clash?'Save mine':'Save'}</button></div></div></form>;
}
