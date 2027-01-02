import React,{memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ClipboardEvent,type ComponentProps,type FocusEvent,type KeyboardEvent,type ReactNode} from 'react';
import {EXPENSE_LIMITS,ME,type ExpenseCategory,type ExpenseLists,type ListEntry} from '../../../../../packages/shared-core/expenses';
import type {BillsDocument} from '../../../../../packages/shared-core/bills';
import {TimeField} from '../../core/TimeField';
import {showToast} from '../../core/toast-store';
import {dayMonth,rupees} from '../bills/bills-model';
import {describe,newId,type Draft,type ExpensesClient,type ExpensesState} from './expenses-client';
import {ALL_CHOSEN,byDate,categoryColour,categoryName,bare,cellsWith,clockText,COLUMN_NAMES,COLUMNS,daysOf,daysReached,drawnOf,emptyRow,expenseCount,isDaily,isFilled,isFiltered,isUnknown,known,lastOf,likeABill,matches,methodName,monthName,monthOf,monthYear,keyStep,noFilter,NO_TEXT,NOTHING_KNOWN,offeredPlaces,offeredQuantities,offeredWhats,payerName,quantityText,readAmount,readRow,sameExpense,sorted,sums,textOf,TYPES,undone,unknownText,usedUnits,whatsIn,whenText,withChoice,entryNamed,type Cell,type Change,type Chosen,type Column,type Day,type Expense,type Filling,type Filter,type RowText,type Sorting} from './expenses-model';
import {Chevron,Clock,Mark} from './ExpenseMark';
import {ExpenseSuggest} from './ExpenseSuggest';
import {isTable,readPaste} from './expenses-paste';
import {columnWidths,ruler,TOOL} from './expenses-widths';
// The month as a spreadsheet. Only the row in use holds fields, so a month with hundreds of rows stays quick.
const SHOWN=()=>matchMedia('(max-width:980px)').matches?15:150;
const at=(column:Column|'open'|'delete',id:string)=>'ex-'+column+'-'+id;
// The cells that name an entry of a list, and the choice in them that turns the cell into a field for a new one.
const NAMED={method:{list:'methods',ask:'New way to pay'},payer:{list:'payers',ask:'Name of the person'}} as const,ADD='+';
type Named=keyof typeof NAMED;
const isNamed=(column:Column):column is Named=>column==='method'||column==='payer';
const LABELS:Readonly<Record<Column,string>>={...COLUMN_NAMES,amount:'Amount (₹)'};
type Place=Readonly<{id:string;column:Column}>;
type Actions=Readonly<{go:(id:string,column:Column)=>void;key:(event:KeyboardEvent,id:string,column:Cell|null)=>void;away:(id:string)=>void;paste:(event:ClipboardEvent,id:string,column:Cell)=>void;say:(text:string)=>void;done:(id:string)=>void;remove:(id:string)=>void;anyway:(id:string)=>void;
 // naming: a new name is being typed in a cell, and this takes it. add: what was pasted becomes an entry of its list.
 naming:(take:(()=>void)|null)=>void;add:(id:string,column:Named)=>void}>;
// daily: the row stands under its day, so its date is not repeated.
type RowProps=Readonly<{id:string;daily:boolean;saved:Expense|null;start:RowText;active:boolean;last:boolean;mark:'waiting'|'kept'|'saved'|null;cells:readonly Cell[];from:Filling;units:readonly string[];locked:boolean;bills:BillsDocument|null;expenses:ExpensesClient;actions:Actions}>;
const choices=(map:Readonly<Record<string,string>>,value:string)=>[...(value===''?[['','']]:[]),...(isUnknown(value)?[[value,value.slice(1)]]:[]),...Object.entries(map)];
const Row=memo(({id,daily,saved,start,active,last,mark,cells,from,units,locked,bills,expenses,actions}:RowProps)=>{
 const {categories,lists}=from,[naming,setNaming]=useState<Readonly<{column:Named;name:string}>|null>(null);
 const {drafts}=expenses,draft=useSyncExternalStore(useCallback(seen=>drafts.subscribe(id,seen),[drafts,id]),()=>drafts.get(id)),text=draft?.text??(saved?textOf(saved):start);
 const {expense,errors}=readRow(text,categories,id),paise=readAmount(text.amount),wrong=draft?.left===true,bill=wrong&&expense&&bills&&!draft.base&&!draft.asked?likeABill(bills,expense):null,problems=wrong?COLUMNS.filter(column=>errors[column]):[];
 // What a field held when it was entered, for Esc. The type can change along with the category, so it is the whole row.
 const chosen=draft?.chosen??(saved?ALL_CHOSEN:[]),has=draft!==null&&isFilled(draft),before=useRef({text,chosen});
 const entered=()=>{before.current={text,chosen};},back=()=>put(before.current.text,before.current.chosen);
 const put=(next:RowText,picked:Chosen)=>{
  if(saved&&JSON.stringify(next)===JSON.stringify(textOf(saved))||!saved&&!picked.length&&JSON.stringify(next)===JSON.stringify(start)){drafts.drop(id);return;}
  drafts.put({id,month:draft?.month??expenses.state.getSnapshot().month,base:draft?draft.base:saved,text:next,chosen:picked,left:draft?.left??false,asked:draft?.asked??false});
 };
 const set=(column:Column,value:string)=>{const next=withChoice(text,chosen,column,value,from);put(next.text,next.chosen);};
 // A new name for a list, typed in the cell. One that can't be added stays in the cell and says why. While another window
 // or tab has the focus, the field stays open: a name that is half typed would stay in the list for good.
 const take=useRef(()=>{});take.current=()=>{
  if(!naming)return;setNaming(null);actions.naming(null);if(!naming.name.trim())return;
  const found=expenses.name(NAMED[naming.column].list,naming.name);if('problem' in found){actions.say(found.problem);set(naming.column,unknownText(naming.name.trim()));}else set(naming.column,found.id);
 };
 const returning=useRef<string|null>(null);useLayoutEffect(()=>{if(returning.current&&!naming){const field=document.getElementById(returning.current);returning.current=null;field?.focus();}});
 const nameField=({column,name}:{column:Named;name:string})=><input id={at(column,id)} autoFocus aria-label={NAMED[column].ask} placeholder={NAMED[column].ask} maxLength={EXPENSE_LIMITS.listName} autoComplete="off" value={name} onChange={event=>setNaming({column,name:event.target.value})} onBlur={()=>{if(document.hasFocus())take.current();}} onKeyDown={event=>{if(event.nativeEvent.isComposing||event.key!=='Enter'&&event.key!=='Escape')return;event.preventDefault();event.stopPropagation();returning.current=at(column,id);if(event.key==='Enter')take.current();else{setNaming(null);actions.naming(null);}}}/>;
 const shown:Readonly<Record<Column,string>>={
  date:isUnknown(text.date)?text.date.slice(1):text.date&&dayMonth(text.date),time:isUnknown(text.time)?text.time.slice(1):clockText(text.time),
  amount:paise===null?text.amount:rupees(paise),what:text.what,quantity:text.quantity,place:text.place,
  category:isUnknown(text.category)?text.category.slice(1):text.category&&categoryName(categories,text.category),
  type:TYPES[text.type as keyof typeof TYPES]??text.type.replace(/^\?/,''),method:isUnknown(text.method)?text.method.slice(1):text.method&&methodName(lists,text.method),payer:isUnknown(text.payer)?text.payer.slice(1):text.payer&&payerName(lists,text.payer),note:text.note
 };
 // A date that was changed and is not saved yet is not the one of the day above it.
 const below=daily&&text.date===saved?.date;
 const called=saved||has?[shown.amount,shown.what,shown.quantity,shown.place,shown.category,shown.note].filter(Boolean).join(', '):'the new row';
 const common=(column:Cell)=>({id:at(column,id),'aria-label':LABELS[column]+(column==='amount'?'':' for '+called),'aria-invalid':problems.includes(column)?true as const:undefined,'aria-describedby':problems.includes(column)?at(column,id)+'-error':undefined,value:text[column],autoComplete:'off',
  onFocus:entered,onChange:(event:{target:{value:string}})=>set(column,event.target.value),onPaste:(event:ClipboardEvent)=>actions.paste(event,id,column),
  onKeyDown:(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing){event.preventDefault();back();return;}actions.key(event,id,column);}});
 const select=(column:Cell,map:Readonly<Record<string,string>>)=><select {...common(column)}>{choices(map,text[column]).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select>;
 const entry=(column:Named)=>{
  if(naming?.column===column)return nameField(naming);
  const list:readonly ListEntry[]=lists[NAMED[column].list],now=text[column],name=column==='method'?methodName(lists,now):payerName(lists,now),props=common(column);
  return <select {...props} onChange={event=>{if(event.target.value!==ADD){set(column,event.target.value);return;}setNaming({column,name:''});actions.naming(()=>take.current());}}>{isUnknown(now)&&<option value={now}>{now.slice(1)}</option>}{now&&!isUnknown(now)&&!list.some(e=>e.id===now)&&<option value={now}>{name}</option>}{list.filter(e=>!e.hidden||e.id===now).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}{!locked&&<option value={ADD}>Add new…</option>}</select>;
 };
 const suggest=(column:Cell,more:Pick<ComponentProps<typeof ExpenseSuggest>,'label'|'names'|'none'|'maxLength'|'keep'|'autoCapitalize'>)=>{const {onChange:_,...props}=common(column);return <ExpenseSuggest {...props} {...more} floats enterKeyHint="next" onText={value=>set(column,value)}/>;};
 const worded=(column:'what'|'place',names:readonly string[],none:string,mine:readonly ListEntry[])=>{
  const typed=text[column].trim(),kept=entryNamed(mine,typed),can=typed!==''&&(!kept||kept.hidden)&&!locked&&(column==='place'||text.category!==''&&!isUnknown(text.category));
  return suggest(column,{label:LABELS[column],names,none,maxLength:Math.max(EXPENSE_LIMITS[column],text[column].length),keep:can?()=>{const found=expenses.name(column==='what'?'whats':'places',typed,column==='what'?text.category:'');actions.say('problem' in found?found.problem:'“'+typed+'” is in your list now.');}:null});
 };
 const label=(column:Cell)=><label className="ex-cell-name" htmlFor={at(column,id)}>{LABELS[column]}</label>;
 const field:Readonly<Record<Exclude<Cell,'date'>,()=>ReactNode>>={
  amount:()=><input {...common('amount')} inputMode="decimal" maxLength={20} enterKeyHint="next"/>,
  what:()=>worded('what',offeredWhats(from,text.category),'Nothing in your list yet.',whatsIn(lists,text.category)),
  quantity:()=>suggest('quantity',{label:'Quantity with a unit',names:offeredQuantities(text.quantity,units),none:'',maxLength:40,autoCapitalize:'none'}),
  place:()=>worded('place',offeredPlaces(from),'No places in your list yet.',lists.places),
  category:()=>select('category',Object.fromEntries(categories.filter(c=>!c.hidden||c.id===text.category).map(c=>[c.id,c.name]))),
  type:()=>select('type',TYPES),method:()=>entry('method'),payer:()=>entry('payer'),note:()=><input {...common('note')} maxLength={Math.max(EXPENSE_LIMITS.note,text.note.length)} enterKeyHint="next"/>
 };
 // The time is a field of its own in the cell of the date. Esc closes its choices first, and then works as in any cell.
 const when=()=><div className="ex-when" onFocus={event=>{const time=event.target.closest('.time-field');if(time&&!time.contains(event.relatedTarget))entered();}} onKeyDown={event=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();back();}}}>
  <div className="ex-day">{label('date')}<input {...common('date')} value={isUnknown(text.date)?'':text.date} type="date" min={EXPENSE_LIMITS.firstYear+'-01-01'} max={EXPENSE_LIMITS.lastYear+'-12-31'}/></div>
  <TimeField label="Time (optional)" optional value={text.time} onChange={time=>set('time',time)} cell={{id:at('time',id),error:problems.includes('time')?at('time',id)+'-error':undefined,say:actions.say}}/></div>;
 const bad=(column:Cell)=>problems.includes(column)||column==='date'&&problems.includes('time');
 return <><tr role="row" className="ex-row" data-active={active} data-wrong={problems.length>0||bill!==null} data-new={last&&!has} onMouseDown={event=>{
   // Only the empty row begins with a click anywhere. A saved one is read, and its text can be selected.
   if(active||event.button!==0||!last||has)return;event.preventDefault();actions.go(id,'amount');}}
   onBlur={(event:FocusEvent<HTMLTableRowElement>)=>{if(!event.currentTarget.contains(event.relatedTarget))actions.away(id);}}>
  {cells.map(column=><td key={column} role="cell" className={'ex-cell ex-c-'+column} data-bad={bad(column)} data-none={!active&&column!=='amount'&&!bad(column)&&(!(below&&column==='date'?shown.time:shown[column])||column==='payer'&&text.payer===ME)?true:undefined} data-colour={column==='category'&&text.category&&!isUnknown(text.category)?categoryColour(categories,text.category):undefined}>
   {active?column==='date'?when():<>{label(column)}{field[column]()}</>
    :column==='amount'&&last&&!has?<button type="button" id={at('open',id)} onClick={()=>actions.go(id,'amount')}><span className="ex-hint">Add a row</span></button>
    :<span>{below&&column==='date'?<><span className="ex-sr">{shown.date}{shown.time&&', '}</span>{shown.time&&<span className="ex-time">{shown.time}</span>}</>:<>{last&&!has?'':shown[column]||(column==='amount'?'Amount?':problems.includes(column)?column==='category'?'Category?':'Date?':'')}{column==='date'&&shown.time&&<><i className="ex-comma">, </i><span className="ex-time">{shown.time}</span></>}</>}</span>}</td>)}
  <td role="cell" className="ex-c-tool">{mark&&<span className="ex-mark" key={mark} data-mark={mark} title={mark==='kept'?'Waiting to send':undefined}>{mark==='saved'?'✓':mark==='kept'?<Clock/>:'…'}<span className="ex-sr">{mark==='saved'?'Saved':mark==='kept'?'Waiting to send':'Not saved yet'}</span></span>}
   {(saved||has)&&(active?<><button type="button" className="ex-done" aria-label={'Done with '+called} onClick={()=>actions.done(id)}>Done</button><button type="button" id={at('delete',id)} className="ex-bin" aria-label={'Delete '+called} onKeyDown={event=>{if(event.key==='Tab')actions.key(event,id,null);}} onClick={()=>actions.remove(id)}>Delete</button></>
    :<button type="button" id={at('open',id)} className="ex-edit" aria-label={'Edit '+called} onClick={()=>actions.go(id,'amount')}>Edit</button>)}</td></tr>
  {(problems.length>0||bill!==null)&&<tr role="row" className="ex-why"><td role="cell" colSpan={cells.length+1}>{problems.length>0&&<><b>Not saved yet.</b> {problems.map(column=><span key={column} id={at(column,id)+'-error'}>{errors[column]} {isNamed(column)&&isUnknown(text[column])&&!locked&&<button type="button" onClick={()=>actions.add(id,column)}>Add “{text[column].slice(1)}” to {COLUMN_NAMES[column]}</button>} </span>)}</>}
   {bill!==null&&<><span>This looks like a bill you already marked paid: {bill}. </span><button type="button" onClick={()=>actions.anyway(id)}>Save anyway</button></>}</td></tr>}</>;
});

const DayRow=({day:{date,open,count,sum},span,toggle}:{day:Day;span:number;toggle:(date:string)=>void})=><tr role="row" className="ex-fold"><td role="cell" colSpan={span}><button type="button" aria-expanded={open} onClick={()=>toggle(date)}><Chevron/><span><b>{dayMonth(date)}</b>{[expenseCount(count),(sum.spent>0||sum.aside===0)&&rupees(sum.spent),sum.aside>0&&rupees(sum.aside)+' put aside'].filter(Boolean).map(part=>' · '+part).join('')}</span></button></td></tr>;

// What each column holds at its widest: the month as it is saved, its total, and the words above it.
function widthsOf(room:number,cells:readonly Cell[],entries:readonly Expense[],categories:readonly ExpenseCategory[],lists:ExpenseLists,frame:HTMLElement,editing:boolean,daily:boolean){
 const {fontSize,fontFamily}=getComputedStyle(frame.querySelector('table')!),width=ruler(fontSize+' '+fontFamily),bold=ruler('650 '+fontSize+' '+fontFamily);
 const text:Readonly<Record<Cell,(e:Expense)=>string>>={date:e=>daily?clockText(e.time):whenText(e),amount:e=>rupees(e.paise),what:e=>e.what,quantity:quantityText,place:e=>e.place,category:e=>categoryName(categories,e.category),type:e=>TYPES[e.type],method:e=>methodName(lists,e.method),payer:e=>payerName(lists,e.payer),note:e=>e.note};
 const extra:Readonly<Partial<Record<Cell,number>>>={category:19},total=bold(rupees(sums(entries).spent));
 const widest=(cell:Cell,part:(typed:string)=>number)=>entries.reduce((most,e)=>Math.max(most,part(text[cell](e))),0);
 return columnWidths(room,cells,cell=>Math.max(widest(cell,cell==='amount'?bold:width),width(COLUMN_NAMES[cell])*.9,cell==='amount'?total:0)+(extra[cell]??0),cell=>widest(cell,typed=>typed.split(' ').reduce((most,word)=>Math.max(most,width(word)),0)),editing);
}
const ORDERS:readonly Readonly<{name:string;sorting:Sorting}>[]=[{name:'Oldest first',sorting:byDate},{name:'Newest first',sorting:{by:'date',down:true}},{name:'Largest first',sorting:{by:'amount',down:true}},{name:'By what',sorting:{by:'what',down:false}},{name:'By place',sorting:{by:'place',down:false}},{name:'By category',sorting:{by:'category',down:false}},{name:'By type',sorting:{by:'type',down:false}},{name:'By payment',sorting:{by:'method',down:false}},{name:'By who paid',sorting:{by:'payer',down:false}},{name:'By note',sorting:{by:'note',down:false}}];
export function ExpenseTable({expenses,state,today,bills}:{expenses:ExpensesClient;state:ExpensesState;today:string;bills:BillsDocument|null}){
 const {month,here,before,categories,lists,waiting,saved}=state,entries=here!.entries,{drafts}=expenses;
 const [filter,setFilter]=useState<Filter>(noFilter),[sorting,setSorting]=useState<Sorting>(byDate),[most,setMost]=useState<number>(SHOWN),[active,setActive]=useState<Place|null>(null),[blank,setBlank]=useState(newId),[typed,setTyped]=useState<string|null>(null),[said,setSaid]=useState(''),[closed,setClosed]=useState<ReadonlySet<string>>(new Set()),[changed,setChanged]=useState<string|null>(null);
 const byId=new Map(entries.map(e=>[e.id,e])),from=useMemo<Filling>(()=>({categories,lists,known:known([...before?.entries??[],...entries]),last:lastOf(entries,before?.entries??[])}),[categories,lists,before?.entries,entries]),still=useMemo<Filling>(()=>({categories,lists,known:NOTHING_KNOWN,last:null}),[categories,lists]),start=emptyRow(month,today,typed,entries,from),units=useMemo(()=>usedUnits([...before?.entries??[],...entries]),[before?.entries,entries]),startKey=JSON.stringify(start),kept=useRef(start);if(JSON.stringify(kept.current)!==startKey)kept.current=start;
 const narrowed=isFiltered(filter),hits=narrowed?entries.filter(e=>matches(e,filter,state)):entries,total=sums(hits);
 // The row in use and unfinished ones stay, whatever is looked for.
 const stays=(e:Expense)=>e.id===active?.id||drafts.get(e.id)!==null,found=sorted(narrowed?entries.filter(e=>hits.includes(e)||stays(e)):entries,sorting,state),daily=isDaily(sorting),oldestFirst=daily&&!sorting.down;
 const fresh=state.fresh.filter(id=>id!==blank),drawn=drawnOf(found,most,{end:oldestFirst,daily,needed:e=>e.id===changed||stays(e)}),hidden=found.length-drawn.length,days=daily?daysOf(drawn,hits,closed,stays):null,order=[...(days?.flatMap(day=>day.shown)??drawn).map(e=>e.id),...fresh,blank];
 // Rows that were drawn for one change stay when the next one is made.
 useEffect(()=>{if(drawn.length>most)setMost(drawn.length);},[drawn.length,most]);
 // Who paid is shown once somebody else can have, or has.
 const people=lists.payers.length>1||entries.some(e=>e.payer!==ME)||fresh.some(id=>drafts.get(id)?.text.payer!==ME),cells=useMemo(()=>cellsWith(people),[people]);
 const focus=useRef<string|null>(null),box=useRef<HTMLDivElement>(null),atEnd=useRef(true),naming=useRef<(()=>void)|null>(null),[room,setRoom]=useState(0);
 useLayoutEffect(()=>{const frame=box.current!,look=()=>setRoom(frame.clientWidth),seen=new ResizeObserver(look);seen.observe(frame);look();return()=>seen.disconnect();},[]);
 const widths=useMemo(()=>room?widthsOf(room,cells,entries,categories,lists,box.current!,active!==null,daily):null,[room,cells,entries,categories,lists,active!==null,daily]);
 // A spreadsheet is opened where the next row goes. While it stands at its end it stays there, also when a row
 // grows, so that the total never covers part of the last row.
 const measure=()=>{const frame=box.current;if(frame)atEnd.current=frame.scrollHeight-frame.clientHeight-frame.scrollTop<4;};
 useLayoutEffect(()=>{atEnd.current=true;},[month]);
 useLayoutEffect(()=>{const frame=box.current;if(frame&&atEnd.current)frame.scrollTop=frame.scrollHeight;});
 useLayoutEffect(()=>{const id=focus.current;if(id===null)return;focus.current=null;const field=document.getElementById(id)??document.getElementById(at('open',blank));if(!field)return;field.focus({preventScroll:true});if(field instanceof HTMLInputElement&&field.type==='text')field.select();
  const row=field.closest('tr')!,frame=box.current!;
  // Kept clear of the heading and the total, which stay in place while the rows move under them.
  if(frame.scrollHeight>frame.clientHeight+1){const a=row.getBoundingClientRect(),b=frame.getBoundingClientRect();if(a.top<b.top+48)frame.scrollTop-=b.top+48-a.top;else if(a.bottom>b.bottom-52)frame.scrollTop+=a.bottom-b.bottom+52;}
  row.scrollIntoView({block:'nearest'});measure();});
 const say=(change:Change,expense:Expense)=>{if(monthOf(expense.date)!==month)showToast('This one is in '+monthYear(expense.date)+'.',{label:'Show '+monthName(expense.date),run:()=>expenses.show(monthOf(expense.date))});else if(isFiltered(filter)&&!matches(expense,filter,state))setSaid('That row is hidden by the search or a filter.');};
 const open=(dates:readonly string[])=>setClosed(now=>dates.some(date=>now.has(date))?new Set([...now].filter(date=>!dates.includes(date))):now);
 const toggle=(date:string)=>{atEnd.current=false;setClosed(now=>now.has(date)?new Set([...now].filter(d=>d!==date)):new Set([...now,date]));};
 const commit=(changes:readonly Change[])=>{const problem=expenses.commit(changes);if(problem===null){open(daysReached(changes));setChanged(changes.length===1?changes[0]!.id:null);}return problem;};
 // Saves a row that is complete. One that is not stays, and says what is missing.
 function settle(id:string,asked=false):boolean{
  naming.current?.();const draft=drafts.get(id);if(!draft)return true;
  const {expense}=readRow(draft.text,categories,id);
  if(!draft.base&&!isFilled(draft)){if(id!==blank)drafts.drop(id);return true;}
  if(expense&&sameExpense(expense,draft.base)){drafts.drop(id);return true;}
  const question=expense!==null&&!draft.base&&!draft.asked&&!asked&&bills!==null&&likeABill(bills,expense)!==null;
  if(expense&&!question){
   const change={id,was:draft.base,now:expense},problem=commit([change]);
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
  const draft=drafts.get(id),next=keyStep({column,last:id===blank,filled:draft!==null&&isFilled(draft)},event);
  if(event.key==='Enter'&&column!==null||next)event.preventDefault();
  if(!next||event.repeat&&event.key==='Enter')return;
  if(next==='done'){done(id);return;}
  const after=newId();settle(id);setBlank(after);setActive({id:after,column:next});focus.current=at(next,after);
 }
 // Opens the day of a row that gets the focus.
 const show=(id:string)=>{const own=expenses.state.getSnapshot().here?.entries.find(e=>e.id===id);if(own)open([own.date]);};
 // One that is not complete closes too, and says below it what is missing.
 function done(id:string){settle(id);show(id);setActive(null);focus.current=at('open',id);}
 function paste(event:ClipboardEvent,id:string,column:Cell){
  const text=event.clipboardData.getData('text/plain');if(!isTable(text))return;event.preventDefault();
  const draft=drafts.get(id),own=byId.get(id)??null,full=own!==null||draft!==null&&isFilled(draft);
  const start=full?kept.current:draft?.text??kept.current;let read=readPaste(text,column,bare(start),state,cells);
  if('rows' in read&&read.rows.length===1&&full)read=readPaste(text,column,draft?.text??textOf(own!),state,cells);
  if('problem' in read){setSaid(read.problem);return;}
  // One row fills the row it was pasted into. Several never write over saved expenses: they are added.
  const into=read.rows.length===1||!full?id:null,changes:Change[]=[],left:Draft[]=[];
  if(into===null)settle(id);
  read.rows.forEach((row,i)=>{
   const target=i===0&&into!==null?into:newId(),base=target===id?draft?draft.base:own:null,{expense}=readRow(row,categories,target);
   if(expense&&(base||bills===null||likeABill(bills,expense)===null))changes.push({id:target,was:base,now:expense});else left.push({id:target,month,base,text:row,chosen:ALL_CHOSEN,left:true,asked:false});
  });
  const problem=changes.length?commit(changes):null;
  if(problem!==null){setSaid(problem+' Nothing was pasted.');return;}
  for(const change of changes)drafts.drop(change.id);for(const row of left)drafts.put(row);
  const after=newId(),{date}=read.rows.at(-1)!;setBlank(after);setActive(null);if(monthOf(date)===month)setTyped(date);
  const message=(changes.length===1?'1 row':changes.length+' rows')+' pasted'+(left.length?'. '+(left.length===1?'1 row needs':left.length+' rows need')+' a look before '+(left.length===1?'it is':'they are')+' saved.':'.');
  // One row that went into a filled one keeps how and by whom that was paid.
  const {method,payer}=start,{unsaid}=read,rows=(n:number)=>n===1?'1 row':n+' rows',assumed=into!==null&&full?[]:[...(unsaid.method?['Paid with: '+methodName(lists,method)+' for '+rows(unsaid.method)+'.']:[]),...(unsaid.payer&&payer!==ME?['Paid by: '+payerName(lists,payer)+' for '+rows(unsaid.payer)+'.']:[])];
  setSaid([message,...assumed,...(read.noted.length?['Put in the note: '+read.noted.join(', ')+'.']:[])].join(' '));focus.current=at('open',left[0]?.id??after);
  if(changes.length)showToast(expenseCount(changes.length)+' pasted.',{label:'Undo',run:()=>void commit(changes.map(undone))});
 }
 function remove(id:string){
  const draft=drafts.get(id),own=byId.get(id),place=order.indexOf(id),next=order[place+1]??order[place-1];
  if(own){const change={id,was:own,now:null},problem=commit([change]);if(problem!==null){setSaid(problem);return;}drafts.drop(id);showToast('Deleted '+rupees(own.paise)+', '+describe(own,categories)+'.',{label:'Undo',run:()=>{const wrong=commit([undone(change)]);if(wrong)setSaid(wrong);}});}
  else if(draft){drafts.drop(id);showToast('Removed the unfinished row.',{label:'Undo',run:()=>drafts.put({...draft,left:true})});}
  if(id===blank){const after=newId();setBlank(after);focus.current=at('open',after);}else if(next)focus.current=at('open',next);
  setActive(null);setSaid('');
 }
 // What was pasted and is not in the list yet. Every row that waits with the same name gets it.
 function add(id:string,column:Named){
  const asked=drafts.get(id)?.text[column];if(!asked||!isUnknown(asked))return;
  const found=expenses.name(NAMED[column].list,asked.slice(1));if('problem' in found){setSaid(found.problem);return;}
  for(const other of [...entries.map(e=>e.id),...state.fresh]){const draft=drafts.get(other);if(draft?.text[column]!==asked)continue;drafts.put({...draft,text:{...draft.text,[column]:found.id}});if(other!==active?.id)settle(other);}
  if(active?.id===id)done(id);else{show(id);focus.current=at('open',id);}
 }
 const latest=useRef({go,key,settle,paste,done,remove,add});latest.current={go,key,settle,paste,done,remove,add};
 const [actions]=useState<Actions>(()=>({
  go:(id,column)=>latest.current.go(id,column),key:(event,id,column)=>latest.current.key(event,id,column),paste:(event,id,column)=>latest.current.paste(event,id,column),done:id=>latest.current.done(id),remove:id=>latest.current.remove(id),say:setSaid,naming:take=>{naming.current=take;},add:(id,column)=>latest.current.add(id,column),anyway:id=>{latest.current.settle(id,true);},
  // Later, so that a click that takes the focus away still lands before anything moves under the pointer.
  away:id=>{const done=()=>setTimeout(()=>{if(document.getElementById(at('amount',id))?.closest('tr')?.contains(document.activeElement))return;latest.current.settle(id);if(document.hasFocus())setActive(now=>now?.id===id?null:now);});if(document.documentElement.matches(':active'))addEventListener('mouseup',done,{once:true});else done();}
 }));
 useEffect(()=>{setActive(null);setMost(SHOWN());setFilter(noFilter);setTyped(null);setSaid('');setBlank(newId());setClosed(new Set());setChanged(null);},[month]);
 useEffect(()=>{if(!said)return;const timer=setTimeout(()=>setSaid(''),12000);return()=>clearTimeout(timer);},[said]);
 const row=(id:string,own:Expense|null)=><Row key={id} id={id} daily={daily&&own!==null} saved={own} start={own?NO_TEXT:kept.current} active={active?.id===id} last={id===blank} cells={cells} from={active?.id===id?from:still} units={units} locked={state.settingsLocked} mark={waiting.has(id)?state.saving.phase==='kept'?'kept':'waiting':saved.has(id)&&own?'saved':null} bills={bills} expenses={expenses} actions={actions}/>;
 const change=(part:Partial<Filter>)=>{setFilter({...filter,...part});setSaid('');},orderAt=ORDERS.findIndex(({sorting:s})=>s.by===sorting.by&&s.down===sorting.down);
 const used=new Set(entries.flatMap(e=>[e.category,e.method,e.payer])),offer=(list:readonly ListEntry[])=>list.filter(e=>!e.hidden||used.has(e.id)).map(e=><option key={e.id} value={e.id}>{e.name}</option>),orders=ORDERS.filter(({sorting:s})=>people||s.by!=='payer'),more=hidden>0&&<button type="button" className="ex-earlier" onClick={()=>{atEnd.current=false;setMost(Infinity);}}>Show {hidden.toLocaleString('en-IN')} {oldestFirst?'earlier':'more'}</button>;
 return <div className="lib-panel ex-sheet"><div className="ex-head"><div className="ex-title"><Mark name="days" colour="rose"/><h3 id="ex-sheet-title">Day by day</h3></div><span className="lib-muted">{state.saving.phase==='idle'?saved.size>0?'Saved':'':state.saving.phase==='stopped'?'Not saved yet':state.saving.phase==='kept'?'Waiting to send':'Saving…'}</span></div>
  <div className="ex-filters"><input type="search" className="ex-search" aria-label="Search this month" placeholder="Search this month" autoComplete="off" value={filter.query} onChange={event=>change({query:event.target.value})}/>
   <select aria-label="Category" value={filter.category} onChange={event=>change({category:event.target.value})}><option value="">All categories</option>{categories.filter(c=>!c.hidden||used.has(c.id)).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
   <select aria-label="Type" value={filter.type} onChange={event=>change({type:event.target.value})}><option value="">All types</option>{Object.entries(TYPES).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
   <select aria-label="Paid with" value={filter.method} onChange={event=>change({method:event.target.value})}><option value="">Paid any way</option>{offer(lists.methods)}</select>
   {people&&<select aria-label="Paid by" value={filter.payer} onChange={event=>change({payer:event.target.value})}><option value="">Paid by anyone</option>{offer(lists.payers)}</select>}
   <select aria-label="Order" className="ex-order" value={orderAt} onChange={event=>setSorting(ORDERS[Number(event.target.value)]!.sorting)}>{orderAt<0&&<option value={-1}>Own order</option>}{orders.map(order=><option key={order.name} value={ORDERS.indexOf(order)}>{order.name}</option>)}</select></div>
  <p className="ex-said" role="status">{said}</p>
  {oldestFirst&&more}
  <div className="ex-box" ref={box} onScroll={measure}><table role="table" aria-labelledby="ex-sheet-title">
   {widths&&<colgroup>{cells.map(column=><col key={column} width={widths[column]}/>)}<col width={TOOL}/></colgroup>}
   <thead role="rowgroup"><tr role="row">{cells.map(column=><th key={column} role="columnheader" scope="col" className={'ex-c-'+column} aria-sort={sorting.by===column?sorting.down?'descending':'ascending':undefined}><button type="button" onClick={()=>setSorting({by:column,down:sorting.by===column&&!sorting.down})}>{COLUMN_NAMES[column]}<span aria-hidden="true">{sorting.by===column?sorting.down?' ↓':' ↑':''}</span></button></th>)}<th role="columnheader" scope="col" className="ex-c-tool"><span className="ex-sr">Edit</span></th></tr></thead>
   <tbody role="rowgroup">{[...(days?days.flatMap(day=>[<DayRow key={day.date} day={day} span={cells.length+1} toggle={toggle}/>,...day.shown.map(e=>row(e.id,e))]):drawn.map(e=>row(e.id,e))),...fresh.map(id=>row(id,null)),row(blank,null)]}</tbody>
   <tfoot role="rowgroup"><tr role="row"><th role="rowheader" scope="row">{narrowed?'Found':'Total'}</th><td role="cell" className="ex-c-amount">{rupees(total.spent)}</td><td role="cell" colSpan={cells.length-1}>{expenseCount(hits.length)}{total.aside>0&&', and '+rupees(total.aside)+' put aside'}</td></tr></tfoot></table></div>{!oldestFirst&&more}
  <p className="lib-muted ex-keys">Edit opens a row, and Delete is in there. Tab goes to the next cell, Esc puts a cell back, and Enter saves the row. In “Add a row”, Enter also starts the next one, and rows copied from Excel or Google Sheets can be pasted there, with the day first in dates.</p></div>;
}
