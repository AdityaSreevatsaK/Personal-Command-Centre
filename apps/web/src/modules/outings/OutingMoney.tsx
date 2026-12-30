import React,{useState,type KeyboardEvent,type ReactNode} from 'react';
import {OUTING_LIMITS,type Outing} from '../../../../../packages/shared-core/outings';
import {rupees} from '../bills/bills-model';
import {described} from '../bills/BillFormPanel';
import {HomeIcon} from '../workspace/HomeIcon';
import {emptyDays,formSpan,groupMoney,isFilled,lengthOf,missingText,moneyTotal,moveMoney,newMoneyRow,partText,quantityText,rowDate,typedMoney,UNITS,type MoneyField,type MoneyTotal} from './outings-model';
import {Chevron,FIRST,LAST,Problem,type Part} from './OutingFields';
// What was spent, by day: the table of an opened outing, and the one in its form.
const Sum=({total}:{total:MoneyTotal})=><>{total.paise!==null&&rupees(total.paise)}{total.unknown>0&&<small>{missingText(total)}</small>}</>;
const Heading=({title,date}:{title:string;date:string})=><>{title}{date&&<small>{date}</small>}</>;
const wholeText=(days:number)=>days>1?'Whole trip':'Total';

// The roles are written out because a phone lays the rows out as a grid, and Safari then stops calling them a table.
export function MoneyTable({outing}:{outing:Outing}){
 const groups=groupMoney(outing,outing.money),days=lengthOf(outing),dated=outing.money.some(row=>row.date!==null),several=groups.length>1;
 return <div className="out-money"><h5 id="out-money-title">Money</h5><div className="out-money-box"><table className="out-money-read" role="table" aria-labelledby="out-money-title" data-dated={dated}>
  <thead role="rowgroup"><tr role="row">{dated&&<th role="columnheader" scope="col" className="out-money-date">Date</th>}<th role="columnheader" scope="col">Item</th><th role="columnheader" scope="col" className="out-money-quantity">Quantity</th><th role="columnheader" scope="col" className="out-money-amount">Amount</th><th role="columnheader" scope="col">Notes</th></tr></thead>
  {groups.map(group=><tbody key={group.key} role="rowgroup">
   {several&&<tr role="row" className="out-money-day"><th role="rowheader" scope="rowgroup" colSpan={dated?2:1}><Heading {...partText(group,outing)}/></th><td role="cell" colSpan={2} className="out-money-amount"><Sum total={group.total}/></td><td role="cell" className="out-money-rest"/></tr>}
   {group.rows.map((row,i)=>{const date=row.date===null?'':rowDate(row.date,outing);return <tr key={i} role="row" className="out-money-row">
    {dated&&<td role="cell" className="out-money-date">{date}</td>}<td role="cell" className="out-money-item">{row.item}</td><td role="cell" className="out-money-quantity">{quantityText(row)&&<><span className="out-money-number">{row.quantity}</span>{row.unit&&' '+row.unit}</>}</td><td role="cell" className="out-money-amount">{row.paise!==null&&rupees(row.paise)}</td>
    <td role="cell" className="out-money-note">{date&&!(several&&group.part==='day')&&<span className="out-money-when" aria-hidden="true">{date}{row.note&&' · '}</span>}{row.note}</td></tr>;})}</tbody>)}
  {outing.money.length>1&&<tfoot role="rowgroup"><tr role="row"><th role="rowheader" scope="row" colSpan={dated?2:1}>{wholeText(days)}</th><td role="cell" colSpan={2} className="out-money-amount"><Sum total={moneyTotal(outing.money)}/></td><td role="cell" className="out-money-rest"/></tr></tfoot>}
 </table></div></div>;
}

type Column='date'|'item'|'quantity'|'unit'|'amount'|'note';
const at=(column:Column|'open'|'up'|'down',key:number)=>'out-money-'+column+'-'+key;
export function MoneyEditor({form,errors,set,focus}:Part){
 // held: dates being typed. Their rows stay where they were until the field is left.
 const [open,setOpen]=useState<number|null>(null),[held,setHeld]=useState<ReadonlyMap<number,string>>(new Map()),[said,setSaid]=useState('');
 const rows=form.money,span=formSpan(form),days=span?lengthOf(span):1,full=rows.length>=OUTING_LIMITS.money;
 const placed=typedMoney(rows.map(row=>held.has(row.key)?{...row,date:held.get(row.key)!}:row)),groups=groupMoney(span??{date:'',end:null},placed),offered=span?emptyDays(span,typedMoney(rows)):[];
 const total=(list:readonly (typeof placed)[number][])=>moneyTotal(list.filter(isFilled));
 const change=(key:number,part:Partial<MoneyField>)=>set({money:rows.map(row=>row.key===key?{...row,...part}:row)});
 const add=(place:number,date:string)=>{
  if(full)return;
  const row={...newMoneyRow(form,place),date};set({money:[...rows.slice(0,place),row,...rows.slice(place)]});setOpen(row.key);focus(at('item',row.key));
 };
 const addAfter=(key:number)=>{const place=rows.findIndex(row=>row.key===key);add(place+1,typedMoney([rows[place]!])[0]!.date??'');};
 const remove=(key:number)=>{
  const order=groups.flatMap(group=>group.rows),i=order.findIndex(row=>row.key===key),next=order[i+1]??order[i-1];
  set({money:rows.filter(row=>row.key!==key)});setSaid('Removed '+(order[i]!.item.trim()||'the row')+'.');
  // In a narrow table the next row is one line with a button, and stays closed.
  const line=next&&at('open',next.key);focus(!next?'out-money-add':document.getElementById(line!)?.checkVisibility()?line!:at('item',next.key));
 };
 const move=(key:number,step:-1|1)=>{
  const {money,at:place,of}=moveMoney(rows,key,step);set({money});setSaid((rows.find(row=>row.key===key)!.item.trim()||'This row')+' is now '+place+' of '+of+'.');
  // The button that was used is switched off at either end, so the other one takes the focus.
  focus(at((step<0?place>1:place===of)?'up':'down',key));
 };
 const enter=(event:KeyboardEvent,column:Column,row:MoneyField,next:number|undefined)=>{
  // Ctrl+Enter belongs to the form. Safari ends an IME word with an Enter that only its key code tells apart.
  if(event.key!=='Enter'||event.ctrlKey||event.nativeEvent.isComposing||event.keyCode===229)return;
  event.preventDefault();if(event.repeat)return;
  if(next!==undefined){setOpen(next);focus(at(column,next));}else if(isFilled(row))addAfter(row.key);
 };
 // Later, so that a click that takes the focus away still lands before anything moves under the pointer.
 const release=(key:number)=>{
  const settle=()=>setTimeout(()=>{if(document.activeElement?.id!==at('date',key))setHeld(now=>{const rest=new Map(now);rest.delete(key);return rest;});});
  if(document.documentElement.matches(':active'))addEventListener('mouseup',settle,{once:true});else settle();
 };
 return <fieldset className="out-money"><legend>Money</legend>
  {rows.length>0&&<div className="out-money-box"><table className="out-money-edit" aria-label="Money">
   <thead><tr><th scope="col" className="out-money-date">Date</th><th scope="col">Item</th><th scope="col" className="out-money-quantity">Quantity</th><th scope="col" className="out-money-unit">Unit</th><th scope="col" className="out-money-amount">Amount</th><th scope="col">Notes</th><th scope="col" className="out-money-tool"><span className="out-sr">Move or remove</span></th></tr></thead>
   {/* One body for all days: a row that moves to another day is then moved, not made again, and keeps the focus. */}
   <tbody>{groups.flatMap(group=>{const text=partText(group,span),last=group.rows.at(-1)!;return [
    <tr key={group.key} className="out-money-day"><th scope="colgroup" colSpan={2}><Heading {...text}/></th><td colSpan={3} className="out-money-amount"><Sum total={total(group.rows)}/></td><td colSpan={2} className="out-money-add"><button type="button" className="wellness-quiet" disabled={full} aria-label={'Add a row, '+[text.title,text.date].filter(Boolean).join(', ')} onClick={()=>add(rows.findIndex(row=>row.key===last.key)+1,last.date??'')}>Add a row</button></td></tr>,
    ...group.rows.map((shown,i)=>{
     const {key}=shown,row=rows.find(x=>x.key===key)!,called=row.item.trim()||'this row',wrong=(['date','item','quantity','amount'] as const).some(column=>errors.has(at(column,key)));
     const cell=(column:Column,label:string,input:ReactNode)=><td className={'out-money-cell out-money-'+column}><label className="out-money-label" htmlFor={at(column,key)}>{label}</label>{input}<Problem id={at(column,key)} errors={errors}/></td>;
     const field=(column:Column,label:string)=>({...described(at(column,key),errors.get(at(column,key))),'aria-label':label+(column==='item'?'':' for '+called),autoComplete:'off',value:row[column],onChange:(event:{target:{value:string}})=>change(key,{[column]:event.target.value}),onKeyDown:(event:KeyboardEvent)=>enter(event,column,row,group.rows[i+1]?.key)});
     return <tr key={'row-'+key} className="out-money-row" data-open={open===key||wrong} onFocus={event=>{if(event.target.tagName==='INPUT')setOpen(key);}}>
      <td className="out-money-brief"><button type="button" id={at('open',key)} className="wellness-quiet" onClick={()=>{setOpen(key);focus(at('item',key));}}><span><b><span className="out-sr">Edit </span>{row.item.trim()||'New row'}</b><small>{[group.part==='before'||group.part==='after'?rowDate(shown.date!,span):'',quantityText(row),row.note].filter(Boolean).join(' · ')}</small></span><b>{shown.paise!==null&&rupees(shown.paise)}</b></button></td>
      {cell('date','Date',<input {...field('date','Date')} type="date" min={FIRST} max={LAST} onFocus={()=>setHeld(now=>now.has(key)?now:new Map(now).set(key,row.date))} onBlur={()=>release(key)}/>)}
      {cell('item','Item',<input {...field('item','Item')} maxLength={OUTING_LIMITS.item}/>)}
      {cell('quantity','Quantity',<input {...field('quantity','Quantity')} inputMode="decimal" maxLength={16}/>)}
      {cell('unit','Unit',<input {...field('unit','Unit')} list="out-money-units" autoCapitalize="none" maxLength={OUTING_LIMITS.unit}/>)}
      {cell('amount','Amount (₹)',<input {...field('amount','Amount (₹)')} inputMode="decimal" maxLength={14}/>)}
      {cell('note','Notes',<input {...field('note','Notes')} maxLength={OUTING_LIMITS.moneyNote}/>)}
      <td className="out-money-tool"><span className="out-row-tools"><button type="button" id={at('up',key)} className="wellness-quiet" disabled={group.rows[i-1]?.date!==shown.date} aria-label={'Move '+called+' up'} onClick={()=>move(key,-1)}><Chevron className="out-up"/></button><button type="button" id={at('down',key)} className="wellness-quiet" disabled={group.rows[i+1]?.date!==shown.date} aria-label={'Move '+called+' down'} onClick={()=>move(key,1)}><Chevron/></button><button type="button" className="wellness-quiet" aria-label={'Remove '+called} onClick={()=>remove(key)}><HomeIcon name="close"/></button></span></td></tr>;
    })];})}</tbody>
   <tfoot><tr><th scope="row" colSpan={2}>{wholeText(days)}</th><td colSpan={3} className="out-money-amount"><Sum total={total(placed)}/></td><td colSpan={2} className="out-money-rest"/></tr></tfoot>
  </table></div>}
  <div className="wellness-actions">{offered.map(({day,date})=><button key={date} type="button" disabled={full} onClick={()=>add(rows.length,date)}>{days>1?'Add to day '+day:'Add a row'}</button>)}
   <button type="button" id="out-money-add" disabled={full} onClick={()=>add(rows.length,'')}>{!span&&!rows.length?'Add a row':'Add a row without a date'}</button>
   {rows.length>0&&<small>{full?'That is the most one outing can hold.':'Enter goes to the next row, Tab to the next cell.'}</small>}</div>
  <datalist id="out-money-units">{UNITS.map(unit=><option key={unit} value={unit}/>)}</datalist>
  <span className="out-sr" role="status">{said}</span></fieldset>;
}
