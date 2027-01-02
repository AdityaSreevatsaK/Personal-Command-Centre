import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {contentSize,EXPENSE_LIMITS,ME,type Colour,type ExpenseLists} from '../../../../../packages/shared-core/expenses';
import {dismissToast,showProblem} from '../../core/toast-store';
import {useToday} from '../../core/use-today';
import {openBills,type Bills} from '../bills/bills-client';
import {dayMonth,plural,rupees} from '../bills/bills-model';
import {HomeIcon} from '../workspace/HomeIcon';
import {failureReason,staleNotice} from '../workspace/resilient-read';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {workspaceHref} from '../workspace/workspace-navigation';
import type {Clash,ExpensesClient} from './expenses-client';
import {ExpenseForm} from './ExpenseForm';
import {Clock,Mark,type MarkName} from './ExpenseMark';
import {ExpenseSettings} from './ExpenseSettings';
import {savedText} from '../outings/outings-model';
import {ExpenseTable} from './ExpenseTable';
import {billsPaid,categoryName,methodName,monthContent,monthName,monthOf,monthYear,payerName,quantityText,sameExpense,shiftMonth,summary,TYPE_COLOURS,TYPES,whenText,type Expense,type Summary} from './expenses-model';
import '../library/library.css';
import './expenses.css';
const ordinal=(n:number)=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]??'th');
// What the same days of the month before came to, in few words.
const shortly=(month:string,day:number|null)=>{const last=shiftMonth(month,-1);return day===null?monthName(last):'By '+dayMonth(last+'-'+String(day).padStart(2,'0'));};
const Bar=({part,colour,kind='now',limit=null}:{part:number;colour:Colour;kind?:'now'|'before'|'want';limit?:number|null})=>{
 const width=(value:number)=>Math.max(0,Math.min(100,value*100)).toFixed(1)+'%';
 return <svg className="ex-bar" data-kind={kind} data-colour={colour} aria-hidden="true" width="100%" height="20"><rect className="ex-track" y="4" width="100%" height="12" rx="4"/>{part>0&&<rect className="ex-fill" y="4" width={width(part)} height="12" rx="4"/>}{part>0&&kind==='want'&&<line className="ex-stripes" x2={width(part)} y1="10" y2="10"/>}{limit!==null&&<rect className="ex-limit" x={width(limit)} width="3" height="20" rx="1"/>}</svg>;
};
const Panel=({title,mark,colour,side,children}:{title:string;mark:MarkName;colour:Colour;side?:ReactNode;children:ReactNode})=><div className="lib-panel"><div className="ex-title"><Mark name={mark} colour={colour}/><div><h3>{title}</h3>{side&&<span className="lib-muted">{side}</span>}</div></div>{children}</div>;
// Who paid what of the total, in the order of the owner's list. Nothing when it was only the owner.
function payersLine({payers}:Summary,lists:ExpenseLists):string|null{
 const at=(id:string)=>{const i=lists.payers.findIndex(p=>p.id===id);return i<0?lists.payers.length:i;};
 return payers.some(p=>p.id!==ME)?[...payers].sort((a,b)=>at(a.id)-at(b.id)).map(({id,paise})=>payerName(lists,id)+'\u00a0'+rupees(paise)).join(' · '):null;
}
function Totals({month,sum,bills,lists}:{month:string;sum:Summary;bills:number|null;lists:ExpenseLists}){
 const {day,beforeDay,now,before,later}=sum,last=shiftMonth(month,-1),most=Math.max(now.spent,before.spent,1),less=before.spent-now.spent,name=monthName(month),earlier=monthName(last),people=payersLine(sum,lists);
 const row=(label:ReactNode,paise:number)=><div><dt>{label}</dt><dd className="ex-num">{rupees(paise)}</dd></div>;
 return <><Panel title={day===null?'Spent in '+name:'Spent so far in '+name} mark="money" colour="teal" side={day===null?undefined:day===1?dayMonth(month+'-01'):'1 to '+dayMonth(month+'-'+String(day).padStart(2,'0'))}>
  <div className="ex-total">{rupees(now.spent)}</div>
  {people!==null&&<p className="ex-people"><span className="ex-sr">Paid by: </span>{people}</p>}
  {before.spent>0&&<p>{less===0?'The same as':<><b>{rupees(Math.abs(less))} {less>0?'less':'more'}</b> than</>} {beforeDay===null?'in '+earlier:'by '+beforeDay+' '+earlier}</p>}
  <ul className="ex-rows"><li><div className="ex-line"><span>{name}{day!==null&&', to the '+ordinal(day)}</span><span className="ex-num">{rupees(now.spent)}</span></div><Bar part={now.spent/most} colour="teal"/></li>
   <li><div className="ex-line"><span>{earlier}{beforeDay!==null&&', to the '+ordinal(beforeDay)}</span><span className="ex-num">{rupees(before.spent)}</span></div><Bar part={before.spent/most} colour="ochre" kind="before"/></li></ul>
  <dl className="ex-aside">{row(<><i className="ex-dot" data-colour={TYPE_COLOURS.saving}/>Put aside<small>Savings are not counted as spent</small></>,now.aside)}{later>0&&row(<>Entered for later days<small>Counted once the day has come</small></>,later)}
   {bills!==null&&<>{row(<>Bills paid in {name}<small>From your Bills page, not in the total above</small></>,bills)}{row(<b>Spent, with bills</b>,now.spent+bills)}</>}</dl></Panel>
 {now.spent>0&&<Panel title="By spend type" mark="types" colour="indigo"><ul className="ex-rows">{sum.types.map(({type,paise,before:then})=><li key={type}><div className="ex-line"><strong>{TYPES[type]}</strong><span className="ex-num">{rupees(paise)}</span></div><Bar part={paise/now.spent} colour={TYPE_COLOURS[type]} kind={type==='want'?'want':'now'}/>
   <div className="ex-sub"><span>{Math.round(paise/now.spent*100)}% of what you spent</span><span>{shortly(month,beforeDay)} {rupees(then)}</span></div></li>)}</ul></Panel>}</>;
}
function ByCategory({sum,month}:{sum:Summary;month:string}){
 const most=Math.max(1,...sum.categories.map(c=>Math.max(c.paise,c.limitPaise??0)));
 return <Panel title="By category" mark="parts" colour="ochre" side={sum.categories.some(c=>c.limitPaise!==null)&&<><i className="ex-key"/>monthly limit</>}><ul className="ex-rows">{sum.categories.map(({id,name,colour,paise,before,limitPaise:limit})=><li key={id}><div className="ex-line"><strong>{name}</strong><span className="ex-num">{rupees(paise)}</span></div><Bar part={paise/most} colour={colour} limit={limit===null?null:limit/most}/>
  <div className="ex-sub">{limit===null?<span>No limit</span>:paise>limit?<span className="ex-over">! {rupees(paise-limit)} over the limit of {rupees(limit)}</span>:<span>{rupees(limit-paise)} left of {rupees(limit)}</span>}<span>{shortly(month,sum.beforeDay)} {rupees(before)}</span></div></li>)}</ul></Panel>;
}
// Everything that needs the person: what could not be saved, and what two devices changed.
function Notices({expenses,focus}:{expenses:ExpensesClient;focus:(id:string)=>void}){
 const {device,saving,clashes,twins,categories,lists,newNames,namesProblem,elsewhere,settingsLocked}=useSyncExternalStore(expenses.state.subscribe,expenses.state.getSnapshot);
 const words=(e:Expense|null)=>e===null?'deleted':[rupees(e.paise),e.what,quantityText(e),e.place,categoryName(categories,e.category),TYPES[e.type],methodName(lists,e.method),lists.payers.length>1||e.payer!==ME?'paid by '+payerName(lists,e.payer):'',whenText(e),e.note].filter(Boolean).join(' · ');
 const both=({mine,there}:Clash)=><dl className="ex-both"><div><dt>Yours</dt><dd>{words(mine)}</dd></div><div><dt>On the other device</dt><dd>{there===null?'gone from its month':words(there)}</dd></div></dl>;
 return <div className="lib-status"><div role="status">{saving.phase==='stopped'&&<div className="lib-notice"><p>{saving.text}</p><button type="button" id="ex-retry" onClick={expenses.retry}>Try again</button></div>}</div>
  {device&&saving.phase==='kept'&&<div className="lib-notice ex-kept" role="group" aria-label="Waiting on this device"><p role="status"><Clock/> <strong>{plural(device.changes,'change')} waiting to send.</strong> {device.changes===1?'It is':'They are'} kept on this device and {device.changes===1?'goes':'go'} out by {device.changes===1?'itself':'themselves'} when the connection and your sign-in are back.</p>
   {device.removed.length>0&&<ul>{device.removed.map(e=><li key={e.id}><span>Deleted: {words(e)}</span><button type="button" aria-label={'Bring back '+words(e)} onClick={()=>{expenses.commit([{id:e.id,was:null,now:e}]);focus('ex-add');}}>Bring back</button></li>)}</ul>}</div>}
  {clashes.map(clash=><div key={clash.id} className="lib-notice ex-clash" role="group" aria-label="Changed on two devices"><p>{clash.unsure?'No answer came back when this change was sent, and its month was changed on another device since. It may have arrived and been changed there. Which one is right?':'An expense was changed on another device before yours was saved. Which one is right?'}{clash.there===null&&(clash.unsure?' It is not in its month now.':' On the other device it was deleted, or moved to a month that was not checked. If it was moved, keeping yours puts it in both.')}</p>{both(clash)}<div className="lib-actions"><button type="button" onClick={()=>{expenses.resolve(clash.id,'mine');focus('ex-add');}}>Keep mine</button><button type="button" onClick={()=>{expenses.resolve(clash.id,'there');focus('ex-add');}}>Keep the other</button></div></div>)}
  {twins.map(({id,copies})=>{const differ=copies.some(e=>!sameExpense({...e,date:copies[0]!.date},copies[0]!));return <div key={id} className="lib-notice" role="group" aria-label="Finish moving"><p>{differ?'An expense is in two months, and the two are not the same. It is counted once. Which one is right? The other is deleted.':'Moving an expense to another month was interrupted, so it is in both. It is counted once. Finish moving: which date is right?'}</p>
   {differ&&<dl className="ex-both">{copies.map(e=><div key={e.date}><dt>{monthYear(e.date)}</dt><dd>{words(e)}</dd></div>)}</dl>}<div className="lib-actions">{copies.map(({date})=><button key={date} type="button" onClick={()=>{expenses.keepIn(id,date);focus('ex-add');}}>{dayMonth(date)} {date.slice(0,4)}</button>)}</div></div>;})}
  {elsewhere.map(({month,rows})=><div key={month} className="lib-notice"><p>{plural(rows,'row')} in {monthYear(month)} {rows===1?'is':'are'} not finished, so not saved.</p><button type="button" onClick={()=>expenses.show(month)}>Show {monthName(month)}</button></div>)}
  {namesProblem!==null&&newNames.length>0&&!settingsLocked&&<div className="lib-notice"><p role="status">{newNames.map(({name})=>'“'+name+'”').join(', ')} {newNames.length===1?'is':'are'} not saved in your lists yet. {namesProblem} {device?'Kept on this device until then.':'Leave this page open until then.'} Your expenses are saved all the same.</p><button type="button" onClick={expenses.retry}>Try again</button></div>}
  {settingsLocked&&<p className="lib-notice" role="alert">Your lists can’t be opened with this version of the app or its current key. If the site was just updated, reload the page. They are left alone, and the first categories and payment methods are shown.</p>}</div>;
}
// online: false also over the copy on this device, when the app was opened without a connection.
export function ExpensesPage({expenses,bills,online}:{expenses:ExpensesClient;bills:Bills;online:boolean}){
 const state=useSyncExternalStore(expenses.state.subscribe,expenses.state.getSnapshot),reading=useSyncExternalStore(expenses.reading.subscribe,expenses.reading.getSnapshot),billsRead=useSyncExternalStore(bills.reading.subscribe,bills.reading.getSnapshot);
 const {active}=useRouteFocus(),today=useToday(),[panel,setPanel]=useState<'month'|'add'|'settings'>('month'),{month,here,before,categories,saving,device}=state;
 useEffect(()=>{if(active&&panel==='month')expenses.follow(today);},[expenses,active,panel,today]);
 // Each visit reads again, so a change made on another device is seen, and so does the return of the connection.
 useEffect(()=>{if(!active)return;expenses.load();return()=>expenses.reading.cancel();},[expenses,active,online]);
 useEffect(()=>{if(!active||!online&&device)return;bills.reading.load();return()=>bills.reading.cancel();},[bills,active,online,device!==null]);
 const trouble=saving.phase==='stopped'?saving.text:state.clashes.length?'An expense was changed on two devices.':null;
 useEffect(()=>{if(active||trouble===null)return;const id=showProblem('Expenses: '+trouble,{label:'Open Expenses',run:()=>navigate(workspaceHref('expenses')!)});return()=>dismissToast(id);},[active,trouble]);
 // A control that has just been used may be gone, so focus moves only once its new place is drawn.
 const target=useRef<string|null>(null),[,redraw]=useState(0),focus=(id:string)=>{target.current=id;redraw(n=>n+1);};
 useEffect(()=>{const id=target.current;if(id===null)return;target.current=null;document.getElementById(id)?.focus();});
 // Left out when Bills can't be read, so that the line is never wrong without saying so.
 const reply=billsRead.data,doc=useMemo(()=>reply?.available&&reply.revision!==null?openBills(reply,today):null,[reply]);
 const sum=useMemo(()=>here?summary(month,today,here.entries,before?.entries??[],categories):null,[month,today,here?.entries,before?.entries,categories]);
 const open=(next:typeof panel,id:string)=>{setPanel(next);focus(id);};
 // Without a connection, where changes can wait on this device.
 const local=!online&&device!==null;
 const step=(by:number)=>expenses.show(shiftMonth(month,by)),off=reading.data?.available===false;
 const top=(ready:boolean)=><div className="ex-top"><div className="ex-month"><button type="button" className="ex-step" aria-label="Month before" disabled={month===EXPENSE_LIMITS.firstYear+'-02'} onClick={()=>step(-1)}><HomeIcon name="arrow"/></button><strong aria-live="polite">{monthYear(month)}</strong><button type="button" className="ex-step" aria-label="Month after" disabled={month===EXPENSE_LIMITS.lastYear+'-12'} onClick={()=>step(1)}><HomeIcon name="arrow"/></button>{month!==monthOf(today)&&<button type="button" className="ex-quiet" onClick={()=>expenses.show(monthOf(today))}>This month</button>}</div>
  {ready&&<div className="lib-actions"><button type="button" id="ex-settings" disabled={state.settingsLocked||local} aria-describedby={local?'ex-local':undefined} onClick={()=>open('settings','ex-settings-title')}>Your lists</button>{!here?.locked&&<button type="button" id="ex-add" className="lib-primary" onClick={()=>open('add','ex-form-what')}>Add expense</button>}</div>}</div>;
 const notices=<Notices expenses={expenses} focus={focus}/>;
 if(panel==='add'&&here&&!off)return <div className="lib ex">{notices}<ExpenseForm expenses={expenses} state={state} today={today} bills={doc} focus={focus} onDone={()=>open('month','ex-add')}/></div>;
 if(local&&device.empty)return <div className="lib ex">{notices}<div className="lib-panel"><p role="status">There is no copy of your expenses on this device, so they need a connection this time. One is saved whenever you open them with a connection.</p></div></div>;
 // A month that was never loaded is shown in part only while there is no connection.
 if(!here||!sum||off||here.partial&&!local){
  return <div className="lib ex">{!off&&top(false)}<div className="lib-panel">{off?<><h3>Not set up yet</h3><p className="lib-muted" role="status">Expenses are not switched on for this site, so nothing is loaded or saved here. The rest of Taiyou Home works as usual.</p></>:<p role="status">{reading.pending?reading.failure?'Still trying to load your expenses…':'Loading your expenses…':'Your expenses couldn’t be loaded: '+failureReason(reading.failure??'failed')+'.'}</p>}{!reading.pending&&<button type="button" onClick={expenses.reading.load}>{off?'Check again':'Try again'}</button>}</div></div>;
 }
 if(panel==='settings')return <div className="lib ex">{notices}<ExpenseSettings expenses={expenses} owned={state} recent={[...before?.entries??[],...here.entries]} focus={focus} onDone={()=>open('month','ex-settings')}/></div>;
 const stale=!local&&reading.failure&&staleNotice(reading,'earlier'),empty=here.entries.length===0&&!here.locked,part=here.partial,paid=doc&&billsPaid(doc,month);
 return <div className="lib ex">{local&&<p className="lib-notice" id="ex-local" role="status"><span><strong>{device.copiedAtMs===null?'No connection.':'Saved copy from '+savedText(device.copiedAtMs)+'.'}</strong> You can add, edit and delete, also with a new way to pay or a new person. Changing your lists, limits and bills needs a connection.</span></p>}{notices}{stale&&<div className="lib-notice"><p role="status">{stale}</p>{!reading.pending&&<button type="button" onClick={expenses.reading.load}>Try again</button>}</div>}
  {top(true)}
  {here.locked?<div className="lib-panel"><h3>{monthYear(month)} can’t be opened</h3><p>It doesn’t open with this site’s current encryption key, or a newer version of the app saved it. Nothing has been deleted, and it is left alone.</p></div>
   :<>{contentSize(monthContent(month,here.entries))>EXPENSE_LIMITS.contentBytes*.9&&<p className="lib-notice">{monthYear(month)} is almost full. Shorter places and notes leave more room.</p>}
    <div className="ex-grid"><div className="ex-col">{part?<div className="lib-panel ex-empty"><h3>{monthYear(month)} is not on this device</h3><p className="lib-muted">You can add to it all the same. Until the connection is back, only what you add here is shown, without totals.</p></div>:empty?<div className="lib-panel ex-empty"><h3>Nothing spent yet in {monthName(month)}</h3><p className="lib-muted">An amount and a category are enough. The rest is filled in for you.</p>{before&&before.entries.length>0&&<p className="lib-muted">{monthName(shiftMonth(month,-1))} came to {rupees(before.entries.filter(e=>e.type!=='saving').reduce((n,e)=>n+e.paise,0))}.</p>}{paid!==null&&paid>0&&<p className="lib-muted">Bills paid in {monthName(month)}: {rupees(paid)}.</p>}</div>:<Totals month={month} sum={sum} bills={paid} lists={state.lists}/>}
     {!empty&&!part&&<ByCategory sum={sum} month={month}/>}</div>
     <div className="ex-col"><ExpenseTable expenses={expenses} state={state} today={today} bills={doc}/></div></div></>}
 </div>;
}
