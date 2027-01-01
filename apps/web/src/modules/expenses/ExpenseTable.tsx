import React,{memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ClipboardEvent,type FocusEvent,type KeyboardEvent,type ReactNode} from 'react';
import {EXPENSE_LIMITS,type ExpenseCategory} from '../../../../../packages/shared-core/expenses';
import type {BillsDocument} from '../../../../../packages/shared-core/bills';
import {TimeField} from '../../core/TimeField';
import {showToast} from '../../core/toast-store';
import {dayMonth,rupees} from '../bills/bills-model';
import {HomeIcon} from '../workspace/HomeIcon';
import {describe,newId,type Draft,type ExpensesClient,type ExpensesState} from './expenses-client';
import {ALL_CHOSEN,byDate,categoryColour,categoryName,CELLS,clockText,COLUMN_NAMES,COLUMNS,emptyRow,expenseCount,isFilled,isFiltered,isUnknown,knownPlaces,likeABill,matches,METHODS,monthName,monthOf,monthYear,nextCell,noFilter,readAmount,readRow,sameExpense,sorted,sums,textOf,TYPES,undone,withChoice,type Cell,type Change,type Chosen,type Column,type Expense,type Filter,type KnownPlace,type RowText,type Sorting} from './expenses-model';
import {Clock,Mark} from './ExpenseMark';
import {isTable,readPaste} from './expenses-paste';
// The month as a spreadsheet. Only the row in use holds fields, so a month with hundreds of rows stays quick.
const SHOWN=()=>matchMedia('(max-width:980px)').matches?15:150;
const at=(column:Column|'open'|'delete',id:string)=>'ex-'+column+'-'+id;
const NEW_ROW:RowText=Object.freeze({date:'',time:'',amount:'',place:'',category:'',type:'',method:'',note:''});
const NO_PLACES:ReadonlyMap<string,KnownPlace>=new Map();
const LABELS:Readonly<Record<Column,string>>={...COLUMN_NAMES,amount:'Amount (₹)'};
type Place=Readonly<{id:string;column:Column}>;
type Actions=Readonly<{go:(id:string,column:Column)=>void;key:(event:KeyboardEvent,id:string,column:Cell|null)=>void;away:(id:string)=>void;paste:(event:ClipboardEvent,id:string,column:Cell)=>void;say:(text:string)=>void;remove:(id:string)=>void;anyway:(id:string)=>void}>;
type RowProps=Readonly<{id:string;saved:Expense|null;start:RowText;active:boolean;last:boolean;mark:'waiting'|'kept'|'saved'|null;categories:readonly ExpenseCategory[];places:ReadonlyMap<string,KnownPlace>;bills:BillsDocument|null;expenses:ExpensesClient;actions:Actions}>;
const choices=(map:Readonly<Record<string,string>>,value:string)=>[...(value===''?[['','']]:[]),...(isUnknown(value)?[[value,value.slice(1)]]:[]),...Object.entries(map)];
const Row=memo(({id,saved,start,active,last,mark,categories,places,bills,expenses,actions}:RowProps)=>{
 const {drafts}=expenses,draft=useSyncExternalStore(useCallback(seen=>drafts.subscribe(id,seen),[drafts,id]),()=>drafts.get(id)),text=draft?.text??(saved?textOf(saved):start);
 const {expense,errors}=readRow(text,categories,id),paise=readAmount(text.amount),wrong=draft?.left===true,bill=wrong&&expense&&bills&&!draft.base&&!draft.asked?likeABill(bills,expense):null,problems=wrong?COLUMNS.filter(column=>errors[column]):[];
 // What a field held when it was entered, for Esc. The type can change along with the category, so it is the whole row.
 const chosen=draft?.chosen??(saved?ALL_CHOSEN:[]),before=useRef({text,chosen});
 const entered=()=>{before.current={text,chosen};},back=()=>put(before.current.text,before.current.chosen);
 const put=(next:RowText,picked:Chosen)=>{
  if(saved&&JSON.stringify(next)===JSON.stringify(textOf(saved))||!saved&&!picked.length&&JSON.stringify(next)===JSON.stringify(start)){drafts.drop(id);return;}
  drafts.put({id,month:draft?.month??expenses.state.getSnapshot().month,base:draft?draft.base:saved,text:next,chosen:picked,left:draft?.left??false,asked:draft?.asked??false});
 };
 const set=(column:Column,value:string)=>{const next=withChoice(text,chosen,column,value,categories,places,start.method);put(next.text,next.chosen);};
 const shown:Readonly<Record<Column,string>>={
  date:isUnknown(text.date)?text.date.slice(1):text.date&&dayMonth(text.date),time:isUnknown(text.time)?text.time.slice(1):clockText(text.time),
  amount:paise===null?text.amount:rupees(paise),place:text.place,
  category:isUnknown(text.category)?text.category.slice(1):text.category&&categoryName(categories,text.category),
  type:TYPES[text.type as keyof typeof TYPES]??text.type.replace(/^\?/,''),method:METHODS[text.method as keyof typeof METHODS]??text.method.replace(/^\?/,''),note:text.note
 };
 const called=saved||isFilled(text)?[shown.amount,shown.place,shown.category,shown.note].filter(Boolean).join(', '):'the new row';
 const common=(column:Cell)=>({id:at(column,id),'aria-label':LABELS[column]+(column==='amount'?'':' for '+called),'aria-invalid':problems.includes(column)?true as const:undefined,'aria-describedby':problems.includes(column)?at(column,id)+'-error':undefined,value:text[column],autoComplete:'off',
  onFocus:entered,onChange:(event:{target:{value:string}})=>set(column,event.target.value),onPaste:(event:ClipboardEvent)=>actions.paste(event,id,column),
  onKeyDown:(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing){event.preventDefault();back();return;}actions.key(event,id,column);}});
 const select=(column:Cell,map:Readonly<Record<string,string>>)=><select {...common(column)}>{choices(map,text[column]).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select>;
 const label=(column:Cell)=><label className="ex-cell-name" htmlFor={at(column,id)}>{LABELS[column]}</label>;
 const field:Readonly<Record<Exclude<Cell,'date'>,()=>ReactNode>>={
  amount:()=><input {...common('amount')} inputMode="decimal" maxLength={20} enterKeyHint="next"/>,
  place:()=><input {...common('place')} list="ex-places" maxLength={Math.max(EXPENSE_LIMITS.place,text.place.length)} enterKeyHint="next"/>,
  category:()=>select('category',Object.fromEntries(categories.filter(c=>!c.hidden||c.id===text.category).map(c=>[c.id,c.name]))),
  type:()=>select('type',TYPES),method:()=>select('method',METHODS),note:()=><input {...common('note')} maxLength={Math.max(EXPENSE_LIMITS.note,text.note.length)} enterKeyHint="next"/>
 };
 // The time is a field of its own in the cell of the date. Esc closes its choices first, and then works as in any cell.
 const when=()=><div className="ex-when" onFocus={event=>{const time=event.target.closest('.time-field');if(time&&!time.contains(event.relatedTarget))entered();}} onKeyDown={event=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();back();}}}>
  <div className="ex-day">{label('date')}<input {...common('date')} value={isUnknown(text.date)?'':text.date} type="date" min={EXPENSE_LIMITS.firstYear+'-01-01'} max={EXPENSE_LIMITS.lastYear+'-12-31'}/></div>
  <TimeField label="Time (optional)" optional value={text.time} onChange={time=>set('time',time)} cell={{id:at('time',id),error:problems.includes('time')?at('time',id)+'-error':undefined,say:actions.say}}/></div>;
 const bad=(column:Cell)=>problems.includes(column)||column==='date'&&problems.includes('time');
 return <><tr role="row" className="ex-row" data-active={active} data-wrong={problems.length>0||bill!==null} data-new={last&&!isFilled(text)} onMouseDown={event=>{
   // Before the field that is left loses the focus, so a row that then moves to another place does not take the click.
   const column=(event.target as HTMLElement).closest<HTMLElement>('[data-cell]')?.dataset.cell;if(active||event.button!==0||!column)return;event.preventDefault();actions.go(id,column as Column);}}
   onBlur={(event:FocusEvent<HTMLTableRowElement>)=>{if(!event.currentTarget.contains(event.relatedTarget))actions.away(id);}}>
  {CELLS.map(column=><td key={column} role="cell" data-cell={column} className={'ex-cell ex-c-'+column} data-bad={bad(column)} data-colour={column==='category'&&text.category&&!isUnknown(text.category)?categoryColour(categories,text.category):undefined}>
   {active?column==='date'?when():<>{label(column)}{field[column]()}</>
    :column==='amount'?<button type="button" id={at('open',id)} tabIndex={-1} aria-label={(saved?'Edit ':'Fill in ')+called} onClick={()=>actions.go(id,'amount')}>{last&&!isFilled(text)?<span className="ex-hint">Add a row</span>:shown.amount||'Amount?'}</button>
    :<span title={(column==='note'||column==='place')&&text[column]||undefined}>{last&&!isFilled(text)?'':shown[column]||(problems.includes(column)?column==='category'?'Category?':'Date?':'')}{column==='date'&&shown.time&&<><i className="ex-comma">, </i><span className="ex-time" data-cell="time">{shown.time}</span></>}</span>}</td>)}
  <td role="cell" className="ex-c-tool">{mark&&<span className="ex-mark" key={mark} data-mark={mark} title={mark==='kept'?'Waiting to send':undefined}>{mark==='saved'?'✓':mark==='kept'?<Clock/>:'…'}<span className="ex-sr">{mark==='saved'?'Saved':mark==='kept'?'Waiting to send':'Not saved yet'}</span></span>}
   {(saved||draft&&isFilled(text))&&<button type="button" id={at('delete',id)} className="ex-x" tabIndex={active?0:-1} aria-label={'Delete '+called} onKeyDown={event=>{if(event.key==='Tab')actions.key(event,id,null);}} onClick={()=>actions.remove(id)}><HomeIcon name="close"/></button>}</td></tr>
  {(problems.length>0||bill!==null)&&<tr role="row" className="ex-why"><td role="cell" colSpan={8}>{problems.length>0&&<><b>Not saved yet.</b> {problems.map(column=><span key={column} id={at(column,id)+'-error'}>{errors[column]} </span>)}</>}
   {bill!==null&&<><span>This looks like a bill you already marked paid: {bill}. </span><button type="button" onClick={()=>actions.anyway(id)}>Save anyway</button></>}</td></tr>}</>;
});

const ORDERS:readonly Readonly<{name:string;sorting:Sorting}>[]=[{name:'Oldest first',sorting:byDate},{name:'Newest first',sorting:{by:'date',down:true}},{name:'Largest first',sorting:{by:'amount',down:true}},{name:'By place',sorting:{by:'place',down:false}},{name:'By category',sorting:{by:'category',down:false}},{name:'By type',sorting:{by:'type',down:false}},{name:'By payment',sorting:{by:'method',down:false}},{name:'By note',sorting:{by:'note',down:false}}];
export function ExpenseTable({expenses,state,today,bills}:{expenses:ExpensesClient;state:ExpensesState;today:string;bills:BillsDocument|null}){
 const {month,here,before,categories,waiting,saved}=state,entries=here!.entries,{drafts}=expenses;
 const [filter,setFilter]=useState<Filter>(noFilter),[sorting,setSorting]=useState<Sorting>(byDate),[most,setMost]=useState<number>(SHOWN),[active,setActive]=useState<Place|null>(null),[blank,setBlank]=useState(newId),[typed,setTyped]=useState<string|null>(null),[said,setSaid]=useState('');
 const byId=new Map(entries.map(e=>[e.id,e])),start=emptyRow(month,today,typed,entries,before?.entries??[]),startKey=JSON.stringify(start),kept=useRef(start);if(JSON.stringify(kept.current)!==startKey)kept.current=start;
 const narrowed=isFiltered(filter),hits=narrowed?entries.filter(e=>matches(e,filter,categories)):entries,total=sums(hits);
 // The row in use and unfinished ones stay, whatever is looked for.
 const found=sorted(narrowed?entries.filter(e=>hits.includes(e)||e.id===active?.id||drafts.get(e.id)!==null):entries,sorting,categories),oldestFirst=sorting.by==='date'&&!sorting.down;
 const fresh=state.fresh.filter(id=>id!==blank),drawn=most>=found.length?found:oldestFirst?found.slice(-most):found.slice(0,most),hidden=found.length-drawn.length,order=[...drawn.map(e=>e.id),...fresh,blank];
 const places=useMemo(()=>knownPlaces([...before?.entries??[],...entries]),[before?.entries,entries]);
 const focus=useRef<string|null>(null),box=useRef<HTMLDivElement>(null),atEnd=useRef(true);
 // A spreadsheet is opened where the next row goes. While it stands at its end it stays there, also when a row
 // grows, so that the total never covers part of the last row.
 const measure=()=>{const frame=box.current;if(frame)atEnd.current=frame.scrollHeight-frame.clientHeight-frame.scrollTop<4;};
 useLayoutEffect(()=>{atEnd.current=true;},[month]);
 useLayoutEffect(()=>{const frame=box.current;if(frame&&atEnd.current)frame.scrollTop=frame.scrollHeight;});
 useLayoutEffect(()=>{const id=focus.current;if(id===null)return;focus.current=null;const field=document.getElementById(id);if(!field)return;field.focus({preventScroll:true});if(field instanceof HTMLInputElement&&field.type==='text')field.select();
  const row=field.closest('tr')!,frame=box.current!;
  // Kept clear of the heading and the total, which stay in place while the rows move under them.
  if(frame.scrollHeight>frame.clientHeight+1){const a=row.getBoundingClientRect(),b=frame.getBoundingClientRect();if(a.top<b.top+48)frame.scrollTop-=b.top+48-a.top;else if(a.bottom>b.bottom-52)frame.scrollTop+=a.bottom-b.bottom+52;}
  row.scrollIntoView({block:'nearest'});measure();});
 const say=(change:Change,expense:Expense)=>{if(monthOf(expense.date)!==month)showToast('This one is in '+monthYear(expense.date)+'.',{label:'Show '+monthName(expense.date),run:()=>expenses.show(monthOf(expense.date))});else if(isFiltered(filter)&&!matches(expense,filter,categories))setSaid('That row is hidden by the search or a filter.');};
 // Saves a row that is complete. One that is not stays, and says what is missing.
 function settle(id:string,asked=false):boolean{
  const draft=drafts.get(id);if(!draft)return true;
  const {expense}=readRow(draft.text,categories,id);
  if(!draft.base&&!isFilled(draft.text)){if(id!==blank)drafts.drop(id);return true;}
  if(expense&&sameExpense(expense,draft.base)){drafts.drop(id);return true;}
  const question=expense!==null&&!draft.base&&!draft.asked&&!asked&&bills!==null&&likeABill(bills,expense)!==null;
  if(expense&&!question){
   const change={id,was:draft.base,now:expense},problem=expenses.commit([change]);
   if(problem===null){drafts.drop(id);setSaid('');if(!draft.base)setTyped(expense.date);say(change,expense);if(id===blank)setBlank(newId());return true;}
   setSaid(problem);
  }
  drafts.put({...draft,left:true,asked:draft.asked||asked});if(id===blank)setBlank(newId());
  return false;
 }
 const go=(id:string,column:Column)=>{
  if(active&&active.id!==id)settle(active.id);
  // The empty row gets a new name once it is filled in, so a step to "the row after it" means the new empty one.
  setActive({id,column});focus.current=at(column,id);
 };
 function key(event:KeyboardEvent,id:string,column:Cell|null){
  // Safari ends a word of an input method with an Enter that only its key code tells apart.
  if(event.nativeEvent.isComposing||event.keyCode===229||event.ctrlKey||event.altKey||event.metaKey)return;
  const draft=drafts.get(id),next=nextCell(order,{id,column,saved:byId.has(id),filled:draft!==null&&isFilled(draft.text)},event);
  if(event.key==='Enter'&&column!==null||next)event.preventDefault();
  if(!next||event.repeat&&event.key==='Enter')return;
  if(next.id!==null){go(next.id,next.column);return;}
  const after=newId();settle(id);setBlank(after);setActive({id:after,column:next.column});focus.current=at(next.column,after);
 }
 function paste(event:ClipboardEvent,id:string,column:Cell){
  const text=event.clipboardData.getData('text/plain');if(!isTable(text))return;event.preventDefault();
  const draft=drafts.get(id),own=byId.get(id)??null,full=own!==null||draft!==null&&isFilled(draft.text);
  let read=readPaste(text,column,full?kept.current:draft?.text??kept.current,categories);
  if('rows' in read&&read.rows.length===1&&full)read=readPaste(text,column,draft?.text??textOf(own!),categories);
  if('problem' in read){setSaid(read.problem);return;}
  // One row fills the row it was pasted into. Several never write over saved expenses: they are added.
  const into=read.rows.length===1||!full?id:null,changes:Change[]=[],left:Draft[]=[];
  if(into===null)settle(id);
  read.rows.forEach((row,i)=>{
   const target=i===0&&into!==null?into:newId(),base=target===id?draft?draft.base:own:null,{expense}=readRow(row,categories,target);
   if(expense&&(base||bills===null||likeABill(bills,expense)===null))changes.push({id:target,was:base,now:expense});else left.push({id:target,month,base,text:row,chosen:ALL_CHOSEN,left:true,asked:false});
  });
  const problem=changes.length?expenses.commit(changes):null;
  if(problem!==null){setSaid(problem+' Nothing was pasted.');return;}
  for(const change of changes)drafts.drop(change.id);for(const row of left)drafts.put(row);
  const after=newId(),{date}=read.rows.at(-1)!;setBlank(after);setActive(null);if(monthOf(date)===month)setTyped(date);
  const message=(changes.length===1?'1 row':changes.length+' rows')+' pasted'+(left.length?'. '+(left.length===1?'1 row needs':left.length+' rows need')+' a look before '+(left.length===1?'it is':'they are')+' saved.':'.');
  setSaid(message);focus.current=at('open',left[0]?.id??after);
  if(changes.length)showToast(expenseCount(changes.length)+' pasted.',{label:'Undo',run:()=>void expenses.commit(changes.map(undone))});
 }
 function remove(id:string){
  const draft=drafts.get(id),own=byId.get(id),place=order.indexOf(id),next=order[place+1]??order[place-1];
  if(own){const change={id,was:own,now:null},problem=expenses.commit([change]);if(problem!==null){setSaid(problem);return;}drafts.drop(id);showToast('Deleted '+rupees(own.paise)+', '+describe(own,categories)+'.',{label:'Undo',run:()=>{const wrong=expenses.commit([undone(change)]);if(wrong)setSaid(wrong);}});}
  else if(draft){drafts.drop(id);showToast('Removed the unfinished row.',{label:'Undo',run:()=>drafts.put({...draft,left:true})});}
  if(id===blank){const after=newId();setBlank(after);focus.current=at('open',after);}else if(next)focus.current=at('open',next);
  setActive(null);setSaid('');
 }
 const latest=useRef({go,key,settle,paste,remove});latest.current={go,key,settle,paste,remove};
 const [actions]=useState<Actions>(()=>({
  go:(id,column)=>latest.current.go(id,column),key:(event,id,column)=>latest.current.key(event,id,column),paste:(event,id,column)=>latest.current.paste(event,id,column),remove:id=>latest.current.remove(id),say:setSaid,anyway:id=>{latest.current.settle(id,true);},
  // Later, so that a click that takes the focus away still lands before anything moves under the pointer.
  away:id=>{const done=()=>setTimeout(()=>{if(document.getElementById(at('amount',id))?.closest('tr')?.contains(document.activeElement))return;latest.current.settle(id);if(document.hasFocus())setActive(now=>now?.id===id?null:now);});if(document.documentElement.matches(':active'))addEventListener('mouseup',done,{once:true});else done();}
 }));
 useEffect(()=>{setActive(null);setMost(SHOWN());setFilter(noFilter);setTyped(null);setSaid('');setBlank(newId());},[month]);
 useEffect(()=>{if(!said)return;const timer=setTimeout(()=>setSaid(''),12000);return()=>clearTimeout(timer);},[said]);
 const row=(id:string,own:Expense|null)=><Row key={id} id={id} saved={own} start={own?NEW_ROW:kept.current} active={active?.id===id} last={id===blank} places={active?.id===id?places:NO_PLACES} mark={waiting.has(id)?state.saving.phase==='kept'?'kept':'waiting':saved.has(id)&&own?'saved':null} categories={categories} bills={bills} expenses={expenses} actions={actions}/>;
 const change=(part:Partial<Filter>)=>{setFilter({...filter,...part});setSaid('');},orderAt=ORDERS.findIndex(({sorting:s})=>s.by===sorting.by&&s.down===sorting.down);
 const used=new Set(entries.map(e=>e.category)),more=hidden>0&&<button type="button" className="ex-earlier" onClick={()=>{atEnd.current=false;setMost(Infinity);}}>Show {hidden.toLocaleString('en-IN')} {oldestFirst?'earlier':'more'}</button>;
 return <div className="lib-panel ex-sheet"><div className="ex-head"><div className="ex-title"><Mark name="days" colour="rose"/><h3 id="ex-sheet-title">Day by day</h3></div><span className="lib-muted">{state.saving.phase==='idle'?saved.size>0?'Saved':'':state.saving.phase==='stopped'?'Not saved yet':state.saving.phase==='kept'?'Waiting to send':'Saving…'}</span></div>
  <div className="ex-filters"><input type="search" className="ex-search" aria-label="Search this month" placeholder="Search this month" autoComplete="off" value={filter.query} onChange={event=>change({query:event.target.value})}/>
   <select aria-label="Category" value={filter.category} onChange={event=>change({category:event.target.value})}><option value="">All categories</option>{categories.filter(c=>!c.hidden||used.has(c.id)).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
   <select aria-label="Type" value={filter.type} onChange={event=>change({type:event.target.value})}><option value="">All types</option>{Object.entries(TYPES).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
   <select aria-label="Paid with" value={filter.method} onChange={event=>change({method:event.target.value})}><option value="">Paid any way</option>{Object.entries(METHODS).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
   <select aria-label="Order" className="ex-order" value={orderAt} onChange={event=>setSorting(ORDERS[Number(event.target.value)]!.sorting)}>{orderAt<0&&<option value={-1}>Own order</option>}{ORDERS.map(({name},i)=><option key={name} value={i}>{name}</option>)}</select></div>
  <p className="ex-said" role="status">{said}</p>
  {oldestFirst&&more}
  <datalist id="ex-places">{[...places.values()].map(({name})=><option key={name} value={name}/>)}</datalist>
  <div className="ex-box" ref={box} onScroll={measure}><table role="table" aria-labelledby="ex-sheet-title">
   <thead role="rowgroup"><tr role="row">{CELLS.map(column=><th key={column} role="columnheader" scope="col" className={'ex-c-'+column} aria-sort={sorting.by===column?sorting.down?'descending':'ascending':undefined}><button type="button" onClick={()=>setSorting({by:column,down:sorting.by===column&&!sorting.down})}>{COLUMN_NAMES[column]}<span aria-hidden="true">{sorting.by===column?sorting.down?' ↓':' ↑':''}</span></button></th>)}<th role="columnheader" scope="col" className="ex-c-tool"><span className="ex-sr">Delete</span></th></tr></thead>
   <tbody role="rowgroup">{[...drawn.map(e=>row(e.id,e)),...fresh.map(id=>row(id,null)),row(blank,null)]}</tbody>
   <tfoot role="rowgroup"><tr role="row"><th role="rowheader" scope="row">{narrowed?'Found':'Total'}</th><td role="cell" className="ex-c-amount">{rupees(total.spent)}</td><td role="cell" colSpan={6}>{expenseCount(hits.length)}{total.aside>0&&', and '+rupees(total.aside)+' put aside'}</td></tr></tfoot></table></div>{!oldestFirst&&more}
  <p className="lib-muted ex-keys">Enter goes to the next row, Tab to the next cell, and Esc puts a cell back. Rows copied from Excel or Google Sheets can be pasted into the last row, with the day first in dates.</p></div>;
}
