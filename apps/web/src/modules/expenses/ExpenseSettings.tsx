import React,{useState,type ReactNode} from 'react';
import {looksLikeCardNumber} from '../../../../../packages/shared-core/bills';
import {AS_LAST,COLOURS,EXPENSE_LIMITS,ME,type Colour,type ExpenseCategory,type ExpenseDefaults,type ExpenseLists,type ListEntry,type ListName,type SpendType} from '../../../../../packages/shared-core/expenses';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {showToast} from '../../core/toast-store';
import {described} from '../bills/BillFormPanel';
import {rupees} from '../bills/bills-model';
import {newId,type ExpensesClient} from './expenses-client';
import {entryNamed,freeColour,isVisible,notListed,readAmount,TYPES,WHAT_STARTERS,whatsIn,withTyped,type Expense,type Owned} from './expenses-model';
type Field=Readonly<{id:string;name:string;type:SpendType;limit:string;hidden:boolean;colour:Colour}>;
type Section='categories'|ListName;
const SECTIONS:readonly (readonly [Section,string])[]=[['categories','Categories'],['whats','What'],['places','Where'],['methods','Paid with'],['payers','Paid by']];
const ABOUT:Readonly<Record<Section,string>>={
 categories:'The type is what a new expense starts with. A limit is optional, for one month, and never stops you from saving. The round mark chooses the colour. A category you no longer need can be hidden; its expenses stay.',
 whats:'What an expense was for, such as Metro or Vegetables. Each category has its own list, and anything else can still be typed.',
 places:'Shops, places, apps and websites that are offered as buttons. Anything else can still be typed.',
 methods:'How you pay. A new name also changes the expenses that use it. One you no longer use can be hidden; its expenses stay.',
 payers:'Who pays. What anybody here paid counts in your totals and limits. A person can be hidden; the expenses stay.'};
const COLOUR_NAMES=COLOURS.map(colour=>[colour,colour[0]!.toUpperCase()+colour.slice(1)] as const);
const fieldsOf=(categories:readonly ExpenseCategory[]):readonly Field[]=>categories.map(c=>({id:c.id,name:c.name,type:c.type,limit:c.limitPaise===null?'':rupees(c.limitPaise).replace('₹',''),hidden:c.hidden,colour:c.colour}));
const tidy=(name:string)=>name.replace(/\s+/g,' ').trim(),moved=<T,>(list:readonly T[],at:number,to:number):readonly T[]=>{const next=[...list],[one]=next.splice(at,1);next.splice(to,0,one!);return next;};
// recent: the expenses of this month and the one before, which say what is used often.
export function ExpenseSettings({expenses,owned,recent,focus,onDone}:{expenses:ExpensesClient;owned:Owned;recent:readonly Expense[];focus:(id:string)=>void;onDone:()=>void}){
 // opened: as it was when typing began, so that only what is changed here is saved.
 const [opened]=useState<Owned>({categories:owned.categories,lists:owned.lists}),[rows,setRows]=useState(()=>fieldsOf(opened.categories)),[lists,setLists]=useState(opened.lists),[errors,setErrors]=useState<ReadonlyMap<string,string>>(new Map()),[problem,setProblem]=useState(''),[clash,setClash]=useState(false),[busy,setBusy]=useState(false);
 const [section,setSection]=useState<Section>('categories'),[sorting,setSorting]=useState(false),[fresh,setFresh]=useState(''),[within,setWithin]=useState(()=>opened.categories.find(c=>c.id==='tra'&&!c.hidden)?.id??opened.categories[0]!.id);
 useUnsavedText([rows,lists,fresh],[fieldsOf(opened.categories),opened.lists,'']);
 const touched=()=>{setErrors(new Map());setProblem('');},change=(id:string,part:Partial<Field>)=>{setRows(rows.map(row=>row.id===id?{...row,...part}:row));touched();};
 const edit=(list:ListName,step:(entries:readonly ListEntry[])=>readonly ListEntry[])=>{setLists({...lists,[list]:step(lists[list])} as ExpenseLists);touched();},start=(part:Partial<ExpenseDefaults>)=>{setLists({...lists,defaults:{...lists.defaults,...part}});touched();};
 const names=rows.map(row=>tidy(row.name)),shownIn=(from:ExpenseLists,list:ListName)=>list==='whats'?whatsIn(from,within):from[list];
 const refuse=(why:string)=>{setErrors(new Map([['new',why]]));return null;};
 // What is typed in the field at the end goes into the list that is shown, before another list, another category or an
 // error elsewhere takes its place. Null when it can't be added: then the field stays and says why.
 function taken():ExpenseLists|null{
  const next=section==='categories'?lists:withTyped(lists,section,fresh,within);if(typeof next==='string'){focus('ex-list-new');return refuse(next);}
  setLists(next);setFresh('');setErrors(new Map([...errors].filter(([key])=>key!=='new')));return next;
 }
 const add=()=>{if(taken()){touched();focus('ex-list-new');}};
 // One tap on an offer. Its button goes away, so the one that takes its place gets the focus, or the field after the last.
 function addOffer(name:string,at:number,count:number){
  if(section==='categories')return;const next=withTyped(lists,section,name,within);if(typeof next==='string'){refuse(next);return;}
  setLists(next);touched();focus(count>1?'ex-offer-'+Math.min(at,count-2):'ex-list-new');
 }
 const show=(next:Section)=>{if(taken()){setSection(next);setSorting(false);}};
 async function save(){
  const found=new Map<string,string>(),last=taken();if(!last)return;
  const typed=rows.map((row,i):ExpenseCategory=>({id:row.id,name:names[i]!,type:row.type,limitPaise:row.limit.trim()?readAmount(row.limit):null,hidden:row.hidden,colour:row.colour}));
  typed.forEach((c,i)=>{
   if(!isVisible(c.name))found.set('categories-'+c.id,'Give this category a name.');else if(names.some((name,at)=>at!==i&&name.toLocaleLowerCase('en')===c.name.toLocaleLowerCase('en')))found.set('categories-'+c.id,'Two categories have this name.');
   else if(looksLikeCardNumber(c.name))found.set('categories-'+c.id,'That looks like a card or account number. Please leave it out.');
   else if(rows[i]!.limit.trim()&&c.limitPaise===null)found.set('categories-'+c.id,'Enter a limit above 0, like 8,000, or leave it empty.');
  });
  const clean=<T extends ListEntry>(list:readonly T[])=>list.map(e=>({...e,name:tidy(e.name)})),tidied:ExpenseLists={...last,methods:clean(last.methods),payers:clean(last.payers),places:clean(last.places),whats:clean(last.whats)};
  for(const [list] of SECTIONS)if(list!=='categories')for(const e of tidied[list]){
   const near=list==='whats'?whatsIn(tidied,(e as typeof tidied.whats[number]).category):tidied[list];
   if(!isVisible(e.name))found.set(list+'-'+e.id,'Give this a name, or hide it.');else if(near.some(x=>x!==e&&!x.hidden&&!e.hidden&&x.name.toLocaleLowerCase('en')===e.name.toLocaleLowerCase('en')))found.set(list+'-'+e.id,'Two entries have this name.');
   else if(looksLikeCardNumber(e.name))found.set(list+'-'+e.id,'That looks like a card or account number. Please leave it out.');
  }
  setErrors(found);const [first]=found.keys();
  if(first){const at=first.slice(0,first.indexOf('-')) as Section;if(at==='whats')setWithin(tidied.whats.find(w=>'whats-'+w.id===first)!.category);setSection(at);setSorting(false);focus('ex-list-'+first);return;}
  setBusy(true);const result=await expenses.saveSettings(opened,{categories:typed,lists:tidied},clash);setBusy(false);
  if(result==='saved'||result==='same'){if(result==='saved')showToast('Saved.');onDone();return;}
  if(result==='changed'){setClash(true);setProblem('The same entry was changed in another way on another device. Nothing was overwritten. Save again to keep what is typed here.');}
  else setProblem(result==='invalid'?'That can’t be saved. Another device may have added a category with the same name, or a list is too long.':'That was not saved. What you typed is still here. Try again.');
 }
 // Order: one button up and one down for each, so that it works by touch and by keyboard.
 const order=(all:readonly Readonly<{id:string;name:string}>[],move:(at:number,to:number)=>void)=><ul className="ex-list">{all.map(({id,name},i)=><li key={id}><span>{name}</span><button type="button" id={'ex-up-'+id} disabled={i===0} aria-label={'Move '+name+' up'} onClick={()=>{move(i,i-1);focus((i===1?'ex-down-':'ex-up-')+id);}}>↑</button><button type="button" id={'ex-down-'+id} disabled={i===all.length-1} aria-label={'Move '+name+' down'} onClick={()=>{move(i,i+1);focus((i===all.length-2?'ex-up-':'ex-down-')+id);}}>↓</button></li>)}</ul>;
 const from=(value:string,none:boolean,options:readonly ListEntry[],pick:(value:string)=>void,label='A new expense starts with')=><label className="ex-start"><span>{label}</span><select value={value} onChange={event=>pick(event.target.value)}>{none&&<option value="">Nothing, I choose each time</option>}<option value={AS_LAST}>As last time</option>{options.filter(e=>!e.hidden||e.id===value).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>;
 const body=():ReactNode=>{
  if(section==='categories')return <>{from(lists.defaults.category,true,rows,category=>start({category}))}{sorting?order(rows,(at,to)=>{setRows(moved(rows,at,to));touched();}):<ul className="ex-limits"><li className="ex-lh" aria-hidden="true"><span>Colour</span><span>Category</span><span>Type</span><span>Limit, ₹</span><span>Show</span></li>
   {rows.map((row,i)=>{const called=names[i]||'the new category',key='categories-'+row.id,id='ex-list-'+key;return <li key={row.id} data-hidden={row.hidden}><span className="ex-swatch" data-colour={row.colour}><select aria-label={'Colour of '+called} value={row.colour} onChange={event=>change(row.id,{colour:event.target.value as Colour})}>{COLOUR_NAMES.map(([colour,name])=><option key={colour} value={colour}>{name}</option>)}</select><i className="ex-dot"/></span>
    <input {...described(id,errors.get(key))} aria-label="Name" autoComplete="off" maxLength={EXPENSE_LIMITS.categoryName} value={row.name} onChange={event=>change(row.id,{name:event.target.value})}/>
    <select aria-label={'Type of '+called} value={row.type} onChange={event=>change(row.id,{type:event.target.value as SpendType})}>{Object.entries(TYPES).map(([type,name])=><option key={type} value={type}>{name}</option>)}</select>
    <input aria-label={'Monthly limit of '+called} inputMode="decimal" autoComplete="off" maxLength={14} placeholder="No limit" value={row.limit} onChange={event=>change(row.id,{limit:event.target.value})}/>
    <label className="ex-show"><input type="checkbox" aria-label={'Show '+called} checked={!row.hidden} onChange={event=>change(row.id,{hidden:!event.target.checked})}/><small aria-hidden="true">Show</small></label>
    {errors.has(key)&&<span className="ex-error" id={id+'-error'}>{errors.get(key)}</span>}</li>;})}</ul>}
   <div><button type="button" disabled={busy||rows.length>=EXPENSE_LIMITS.categories} onClick={()=>{const id=newId();setSorting(false);setRows([...rows,{id,name:'',type:'need',limit:'',hidden:false,colour:freeColour(rows.map(r=>r.colour))}]);focus('ex-list-categories-'+id);}}>Add a category</button></div></>;
  const list=section,mine=shownIn(lists,list),max=list==='whats'?EXPENSE_LIMITS.what:list==='places'?EXPENSE_LIMITS.place:EXPENSE_LIMITS.listName,title=SECTIONS.find(([id])=>id===list)![1],alone=(e:ListEntry)=>e.id===ME&&list==='payers'||list==='methods'&&mine.every(x=>x.hidden||x===e);
  const used=list==='whats'?[...WHAT_STARTERS.get(within)??[],...notListed(recent.filter(e=>e.category===within).map(e=>e.what),mine,1)]:list==='places'?notListed(recent.map(e=>e.place),mine,2):[],offers=used.filter((name,i)=>!entryNamed(mine,name)&&used.findIndex(x=>tidy(x).toLowerCase()===tidy(name).toLowerCase())===i);
  const category=rows.find(r=>r.id===within)?.name??'';
  return <>{list==='whats'&&<label className="ex-start"><span>For the category</span><select value={within} onChange={event=>{if(taken()){setWithin(event.target.value);setSorting(false);}}}>{rows.filter(r=>!r.hidden||r.id===within).map(r=><option key={r.id} value={r.id}>{tidy(r.name)}</option>)}</select></label>}
   {list==='whats'?from(lists.defaults.whats.find(([id])=>id===within)?.[1]??'',true,mine,what=>start({whats:[...lists.defaults.whats.filter(([id])=>id!==within),...(what?[[within,what] as const]:[])]}),category+' starts with'):from(lists.defaults[list==='places'?'place':list==='methods'?'method':'payer'],list==='places',mine,value=>start({[list==='places'?'place':list==='methods'?'method':'payer']:value}))}
   {offers.length>0&&<div role="group" aria-label="Add with one tap"><span className="ex-label">{list==='places'?'Used often. Add with one tap':'Add with one tap'}</span><div className="ex-chips">{offers.map((name,i)=><button key={name} id={'ex-offer-'+i} type="button" aria-label={'Add '+name} onClick={()=>addOffer(name,i,offers.length)}>+ {name}</button>)}</div></div>}
   {sorting?order(mine,(at,to)=>edit(list,all=>{const a=all.indexOf(mine[at]!),b=all.indexOf(mine[to]!);return moved(all,a,b);})):mine.length>0&&<ul className="ex-list">{mine.map(e=>{const key=list+'-'+e.id,id='ex-list-'+key,called=tidy(e.name)||'this entry';return <li key={e.id} data-hidden={e.hidden}><input {...described(id,errors.get(key))} aria-label={'Name in '+title} autoComplete="off" maxLength={max} value={e.name} onChange={event=>edit(list,all=>all.map(x=>x.id===e.id?{...x,name:event.target.value}:x))}/>
    <label className="ex-show"><input type="checkbox" aria-label={'Show '+called} checked={!e.hidden} disabled={!e.hidden&&alone(e)} onChange={event=>edit(list,all=>all.map(x=>x.id===e.id?{...x,hidden:!event.target.checked}:x))}/><small aria-hidden="true">{alone(e)?'Always':'Show'}</small></label>{errors.has(key)&&<span className="ex-error" id={id+'-error'}>{errors.get(key)}</span>}</li>;})}</ul>}
   <div><label className="ex-label" htmlFor="ex-list-new">{list==='whats'?'Add to '+category:list==='payers'?'Add a person':list==='places'?'Add a place':'Add a way to pay'}</label><div className="ex-words"><input {...described('ex-list-new',errors.get('new'))} className="ex-note" autoComplete="off" maxLength={max} value={fresh} onChange={event=>{setFresh(event.target.value);touched();}} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();add();}}}/><button type="button" onClick={add}>Add</button></div>{errors.has('new')&&<span className="ex-error" id="ex-list-new-error">{errors.get('new')}</span>}</div></>;
 };
 const length=section==='categories'?rows.length:shownIn(lists,section).length;
 return <form className="ex-form" onSubmit={event=>{event.preventDefault();if(!busy)void save();}}><div className="lib-panel">
  <div className="ex-head"><h3 id="ex-settings-title" tabIndex={-1}>Your lists</h3><button type="button" className="ex-quiet" disabled={busy} onClick={onDone}>Cancel</button></div>
  <div className="ex-tabs" role="group" aria-label="Which list">{SECTIONS.map(([id,name])=><button key={id} type="button" aria-pressed={section===id} onClick={()=>show(id)}>{name}</button>)}</div>
  <p className="lib-muted">{ABOUT[section]}</p>{body()}
  {length>1&&<div><button type="button" className="ex-quiet" aria-pressed={sorting} onClick={()=>setSorting(!sorting)}>{sorting?'Done with the order':'Change the order'}</button></div>}
  {problem&&<p className="ex-error" role="alert">{problem}</p>}
  <div className="lib-actions"><button type="submit" className="lib-primary ex-save" disabled={busy}>{busy?'Saving…':clash?'Save mine':'Save'}</button></div></div></form>;
}
