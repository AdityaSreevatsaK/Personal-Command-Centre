import React,{useEffect,useRef,useState,useSyncExternalStore,type FormEvent} from 'react';
import {addDays,BILL_LIMITS,billCounts,decideBy,documentBytes,toDecide,type Bill,type BillsDocument} from '../../../../../packages/shared-core/bills';
import {failureReason,staleNotice} from '../workspace/resilient-read';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {useSettling} from '../../core/use-settling';
import {dismissToast,showProblem} from '../../core/toast-store';
import {useToday} from '../../core/use-today';
import {useWorthSaying} from '../../core/use-worth-saying';
import {workspaceHref} from '../workspace/workspace-navigation';
import {openBills,type Bills,type BillsNotice} from './bills-client';
import {activeBills,amountSlip,amountText,checked,cycleText,datesUntil,dayMonth,dayOnly,estimate,expected,followingDates,fullDate,homeLine,keep,listed,METHODS,monthOnly,parseAmount,pay,plural,remind,remove,resume,rupees,setAside,skip,totals,typedAmount,when,type Slip} from './bills-model';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {BillFormPanel,described,Field,SlipQuestion} from './BillFormPanel';
import '../health/wellness.css';
import './bills.css';
// What a row can do. Each change moves focus to a heading that stays, then can be undone.
type Actions=Readonly<{today:string;blocked:boolean;open:string|null;toggle:(id:string)=>void;edit:(id:string)=>void;run:(edit:(doc:BillsDocument)=>BillsDocument,say:(doc:BillsDocument)=>string,focus:string)=>Promise<boolean>;focus:(id:string)=>void}>;
const nextOf=(doc:BillsDocument,id:string)=>fullDate(doc.bills.find(b=>b.id===id)!.due);
const paidWith=({run,today}:Actions,b:Bill,paise:number)=>run(doc=>pay(doc,b.id,paise,today),doc=>b.name+' paid, '+rupees(paise)+'. Next: '+nextOf(doc,b.id)+'.','bills-due');
const stop=({run}:Actions,b:Bill)=>run(doc=>setAside(doc,b.id,'cancelled'),()=>'Marked '+b.name+' as cancelled here. Cancel it with the provider'+(b.method==='upi'?' and in your UPI app':'')+' too.','bills-still');
function Tile({date}:{date:string}){return <span className="home-date-tile bill-tile" aria-hidden="true"><b>{dayOnly(date)}</b>{monthOnly(date)}</span>;}

function PayForm({bill,actions,onClose}:{bill:Bill;actions:Actions;onClose:()=>void}){
 const known=expected(bill),average=estimate(bill),id='pay-'+bill.id,[value,setValue]=useState(known===null?'':typedAmount(known)),[error,setError]=useState<string>(),[slip,setSlip]=useState<Slip|null>(null);
 useUnsavedText(value,known===null?'':typedAmount(known));
 const hint=bill.amount!==null?'Usually '+rupees(bill.amount)+'.':average?'Filled with the average of the last '+plural(average.from,'payment')+'. Change it to the real amount.':'The first payment starts the estimate.';
 const save=(sure:boolean)=>{
  const paise=parseAmount(value);
  if(paise===null){setError('Enter an amount above zero, for example 1,249.50.');actions.focus(id);return;}
  const found=sure?null:amountSlip(paise,bill);setError(undefined);
  if(found){setSlip(found);actions.focus(id+'-change');return;}
  void paidWith(actions,bill,paise).then(saved=>{if(saved)onClose();});
 };
 return <form className="wellness-confirm bill-pay" onSubmit={(event:FormEvent)=>{event.preventDefault();save(false);}} noValidate><Field id={id} label="What was paid, in rupees" error={error} hint={hint}><input {...described(id,error,hint)} inputMode="decimal" autoComplete="off" maxLength={14} value={value} onChange={event=>{setSlip(null);setValue(event.target.value);}}/></Field>
  {slip&&<SlipQuestion id={id} slips={[slip]} blocked={actions.blocked} onSave={()=>save(true)} onChange={()=>{setSlip(null);actions.focus(id);}}/>}
  <div className="wellness-actions">{!slip&&<button type="submit" className="wellness-primary" disabled={actions.blocked}>Record as paid</button>}<button type="button" onClick={()=>{onClose();actions.focus('paid-'+bill.id);}}>Cancel</button></div></form>;
}
function DeleteBill({bill,actions}:{bill:Bill;actions:Actions}){
 const [asking,setAsking]=useState(false),id='delete-'+bill.id;
 if(!asking)return <button type="button" id={id} disabled={actions.blocked} aria-label={'Delete '+bill.name} onClick={()=>{setAsking(true);actions.focus('keep-'+bill.id);}}>Delete</button>;
 return <span className="bill-ask" role="group" aria-label={'Delete '+bill.name}><span>Delete it{bill.paid.length?' and its '+plural(bill.paid.length,'payment'):''}?</span><button type="button" className="wellness-danger" disabled={actions.blocked} onClick={()=>void actions.run(doc=>remove(doc,bill.id),()=>'Deleted '+bill.name+'.','bills-top')}>Delete</button><button type="button" id={'keep-'+bill.id} onClick={()=>{setAsking(false);actions.focus(id);}}>Keep it</button></span>;
}
function Details({bill,actions,onOther}:{bill:Bill;actions:Actions;onOther:()=>void}){
 const average=bill.amount===null?estimate(bill):null,decide=decideBy(bill),{run,blocked}=actions;
 return <div className="bill-more" id={'more-'+bill.id}><dl className="bill-facts"><div><dt>After this</dt><dd>{followingDates(bill,bill.due).map(fullDate).join(', ')}</dd></div>
  {decide&&<div><dt>Decide by</dt><dd>{fullDate(decide)}</dd></div>}{average&&<div><dt>Estimate</dt><dd>Average of the last {plural(average.from,'payment')}</dd></div>}{bill.note&&<div><dt>Note</dt><dd className="bill-note">{bill.note}</dd></div>}
  <div><dt>Paid before</dt><dd>{bill.paid.length?<ul>{[...bill.paid].reverse().map(([due,paise,on],index)=><li key={index}>{rupees(paise)} on {fullDate(on)}{on===due?'':', for '+fullDate(due)}</li>)}</ul>:'Nothing recorded yet'}</dd></div></dl>
  <div className="wellness-actions">{bill.amount!==null&&<button type="button" disabled={blocked} onClick={onOther}>Paid a different amount</button>}
   <button type="button" disabled={blocked} onClick={()=>void run(doc=>skip(doc,bill.id),doc=>'Skipped '+bill.name+' for '+fullDate(bill.due)+'. Next: '+nextOf(doc,bill.id)+'.','bills-due')}>Skip once</button>
   <button type="button" disabled={blocked} onClick={()=>void run(doc=>setAside(doc,bill.id,'paused'),()=>'Paused '+bill.name+'. It is out of the totals until you start it again.','bills-still')}>Pause</button>
   <button type="button" disabled={blocked} onClick={()=>void stop(actions,bill)}>Cancelled</button><button type="button" id={'edit-'+bill.id} onClick={()=>actions.edit(bill.id)}>Edit</button><DeleteBill bill={bill} actions={actions}/></div></div>;
}
function Row({bill,actions}:{bill:Bill;actions:Actions}){
 const [paying,setPaying]=useState(false),{today,open:openId,toggle,blocked,focus}=actions,late=bill.due<today,open=openId===bill.id,also=datesUntil(bill,addDays(today,29)).slice(1);
 const ask=()=>{setPaying(true);focus('pay-'+bill.id);};
 return <li className="bill-row" data-late={late}><Tile date={bill.due}/><div className="bill-name"><h4>{bill.name}</h4><small className={late?'bill-late':undefined}>{fullDate(bill.due)}, {when(bill.due,today)}</small><small>{bill.category} · {cycleText(bill)} · {METHODS[bill.method]}{also.length?' · also '+(also.length>4?plural(also.length,'more date'):listed(also.map(dayMonth))):''}</small></div>
  <p className="bill-amount">{amountText(bill)}</p>
  <div className="bill-actions"><button type="button" className="wellness-primary" id={'paid-'+bill.id} disabled={blocked} aria-label={'Paid: '+bill.name} onClick={()=>{if(bill.amount===null)ask();else void paidWith(actions,bill,bill.amount);}}>Paid</button><button type="button" id={'open-'+bill.id} aria-expanded={open} aria-label={(open?'Less':'More')+': '+bill.name} onClick={()=>{setPaying(false);toggle(bill.id);}}>{open?'Less':'More'}</button></div>
  {paying&&<PayForm key={bill.due} bill={bill} actions={actions} onClose={()=>setPaying(false)}/>}{open&&<Details bill={bill} actions={actions} onOther={ask}/>}</li>;
}
function Deciding({list,actions}:{list:readonly Bill[];actions:Actions}){
 return <section className="wellness-panel" aria-labelledby="bills-decide"><h3 id="bills-decide">Worth deciding on</h3><ul className="bill-list">{list.map(b=>{const last=b.paid[b.paid.length-1];return <li key={b.id} className="bill-row"><Tile date={b.due}/><div className="bill-name"><h4>{b.name}</h4><small>Decide by {fullDate(decideBy(b)!)}. Renews {fullDate(b.due)}.</small>{b.note&&<small className="bill-note">{b.note}</small>}</div>
  <p className="bill-amount">{amountText(b)}{last&&last[1]!==expected(b)&&<small>Last time {rupees(last[1])}</small>}</p>
  <div className="bill-actions"><button type="button" disabled={actions.blocked} aria-label={'Keep: '+b.name} onClick={()=>void actions.run(doc=>keep(doc,b.id),()=>'Keeping '+b.name+'. It renews on '+fullDate(b.due)+'.','bills-due')}>Keep it</button><button type="button" disabled={actions.blocked} aria-label={'Cancelled: '+b.name} onClick={()=>void stop(actions,b)}>Cancelled</button></div></li>;})}</ul></section>;
}
function Checkup({doc,actions}:{doc:BillsDocument;actions:Actions}){
 const {on,due}=doc.checkup,{today,run,blocked}=actions,ready=on&&due<=today,auto=activeBills(doc).filter(b=>b.method==='upi'||b.method==='card');
 return <section className="wellness-panel" aria-labelledby="bills-check"><div className="wellness-heading"><h3 id="bills-check" tabIndex={-1}>Autopay check-up</h3><small>{!on?'Off':ready?'Ready now':'Next on '+fullDate(due)}</small></div>
  {ready?<><p>Every three months, look for payments that still run but are no longer wanted. {auto.length?'These are paid by UPI autopay or card:':'Nothing here is paid by UPI autopay or card.'}</p>
   {auto.length>0&&<ul className="bill-check-list">{auto.map(b=><li key={b.id}><strong>{b.name}</strong> <span>{amountText(b)}, {cycleText(b).toLowerCase()}, {METHODS[b.method]}</span></li>)}</ul>}
   <p className="wellness-hint">Compare this with the mandates in your UPI app and your card statement. This app can’t see either.</p>
   <div className="wellness-actions"><button type="button" className="wellness-primary" disabled={blocked} onClick={()=>void run(before=>checked(before,today),after=>'Check-up done. Next on '+fullDate(after.checkup.due)+'.','bills-check')}>Checked</button></div></>
   :<p className="wellness-hint">Every three months this lists what is paid by UPI autopay or card, to compare with your UPI app and card statement.</p>}
  <label className="bill-check"><input type="checkbox" checked={on} disabled={blocked} onChange={()=>void run(before=>remind(before,!on),()=>on?'The check-up reminder is off.':'The check-up reminder is on.','')}/> Remind me here every three months</label></section>;
}
function Figure({label,paise,note}:{label:string;paise:number;note:string}){return <div className="wellness-figure"><dt>{label}</dt><dd>{rupees(Math.round(paise/100)*100)}<small>{note}</small></dd></div>;}
function List({doc,actions}:{doc:BillsDocument;actions:Actions}){
 const {today,blocked}=actions,end=addDays(today,29),all=activeBills(doc),late=all.filter(b=>b.due<today),due=all.filter(b=>b.due<=end),later=all.filter(b=>b.due>end),still=doc.bills.filter(b=>b.state!=='active'),deciding=all.filter(b=>toDecide(b,today)),sum=totals(doc,today),line=homeLine(billCounts(doc,today));
 const caveat=[...(sum.estimated?[plural(sum.estimated,'estimate')+' included']:[]),...(sum.unknown?[plural(sum.unknown,'bill')+' without an estimate left out']:[])].join(', ');
 return <>{all.length>0&&<dl className="wellness-figures"><Figure label="Next 30 days" paise={sum.soon} note={late.length?'Includes '+late.length+' past '+(late.length===1?'its':'their')+' date':'To '+fullDate(end)}/><Figure label="A usual month" paise={sum.month} note="Yearly and other bills spread out"/><Figure label="A usual year" paise={sum.year} note={caveat||'All active bills'}/></dl>}
  {deciding.length>0&&<Deciding list={deciding} actions={actions}/>}
  <section className="wellness-panel" aria-labelledby="bills-due"><div className="wellness-heading"><h3 id="bills-due" tabIndex={-1}>Due in the next 30 days</h3><small>To {fullDate(end)}</small></div>{due.length>0?<ul className="bill-list">{due.map(b=><Row key={b.id} bill={b} actions={actions}/>)}</ul>:<p className="wellness-hint">{doc.bills.length===0?'No bills yet. Add rent, electricity, a subscription or an insurance renewal to start.':'Nothing is due.'}</p>}</section>
  {later.length>0&&<section className="wellness-panel" aria-labelledby="bills-later"><h3 id="bills-later">Later</h3><ul className="bill-list">{later.map(b=><Row key={b.id} bill={b} actions={actions}/>)}</ul></section>}
  {still.length>0&&<section className="wellness-panel" aria-labelledby="bills-still"><h3 id="bills-still" tabIndex={-1}>Paused and cancelled</h3><ul className="bill-list">{still.map(b=><li key={b.id} className="bill-row bill-still"><div className="bill-name"><h4>{b.name}</h4><small>{b.state==='paused'?'Paused':'Cancelled'} · {amountText(b)} · {cycleText(b)} · not in any total</small></div><div className="bill-actions"><button type="button" disabled={blocked} aria-label={'Start again: '+b.name} onClick={()=>void actions.run(before=>resume(before,b.id,today),after=>'Started '+b.name+' again. Next: '+nextOf(after,b.id)+'.','bills-due')}>Start again</button><DeleteBill bill={b} actions={actions}/></div></li>)}</ul></section>}
  <div className="wellness-columns"><Checkup doc={doc} actions={actions}/><section className="wellness-panel" aria-labelledby="bills-home"><h3 id="bills-home">Homepage line</h3><p>{line?<>The homepage says: <strong>{line}</strong></>:'Nothing is due this week, so the homepage says nothing.'}</p><p className="wellness-hint">It never shows a name or an amount, because the homepage is often open where others can see it.</p></section></div></>;
}
const PROBLEMS:readonly BillsNotice['phase'][]=['refused','full','changed','unconfirmed'];
// Everything but a success, which is a toast. A save that is over in a moment is not mentioned.
function Notice({bills,notice:{phase,text,undo},settling,onUndone}:{bills:Bills;notice:BillsNotice;settling:boolean;onUndone:()=>void}){
 const slow=useWorthSaying(phase!=='sending',false,700),shown=phase==='checking'||slow||PROBLEMS.includes(phase);
 return <div className="wellness-notice bill-notice" data-phase={phase} data-empty={!shown}><p role="status">{shown?text:''}</p>{shown&&<>
  {undo&&<button type="button" disabled={settling} onClick={()=>void bills.undo().then(onUndone)}>Undo</button>}{phase==='unconfirmed'&&<button type="button" className="wellness-primary" onClick={bills.check}>Check now</button>}
  {['refused','full','changed'].includes(phase)&&<button type="button" onClick={()=>{bills.dismiss();onUndone();}}>Close</button>}</>}</div>;
}
export function BillsPage({bills}:{bills:Bills}){
 const reading=useSyncExternalStore(bills.reading.subscribe,bills.reading.getSnapshot),notice=useSyncExternalStore(bills.notice.subscribe,bills.notice.getSnapshot),{active}=useRouteFocus();
 const today=useToday(),[open,setOpen]=useState<string|null>(null),[form,setForm]=useState<string|null>(null),target=useRef('');
 // Each visit reads again, so a change made on another device is seen.
 useEffect(()=>{if(!active)return;bills.reading.load();return()=>bills.reading.cancel();},[bills,active]);
 // Undo can be pressed on any page. If it fails there, or a save does, a toast leads back to the message here.
 useEffect(()=>{
  if(active||!PROBLEMS.includes(notice.phase))return;
  const id=showProblem('Bills: '+notice.text,{label:'Open Bills',run:()=>navigate(workspaceHref('bills')!)});return()=>dismissToast(id);
 },[active,notice]);
 // A control that has just been used may be gone, so focus moves only once its new place is drawn.
 const [,redraw]=useState(0),focus=(id:string)=>{target.current=id;redraw(n=>n+1);};
 useEffect(()=>{const id=target.current,element=id?document.getElementById(id):null;if(element){target.current='';element.focus();}});
 // Every button that saves is locked while one runs, and so drops the focus. The pressed one gets it back
 // once it can be used again, unless the person has moved on.
 const pressed=useRef<Element|null>(null);
 useEffect(()=>{const button=pressed.current;if(!(button instanceof HTMLElement)||button.matches(':disabled'))return;pressed.current=null;if(document.activeElement===document.body)button.focus({preventScroll:true});});
 const change:Bills['change']=async(edit,say)=>{const button=document.activeElement,saved=await bills.change(edit,say);pressed.current=button;redraw(n=>n+1);return saved;};
 const {data,pending,failure}=reading,settling=useSettling(data?.available?data.revision??0:null),blocked=settling||['sending','unconfirmed','checking'].includes(notice.phase);
 if(!data)return <div className="wellness"><div className="wellness-panel wellness-loading"><p role="status">{pending?failure?'Still trying to load your bills…':'Loading your bills…':'Your bills couldn’t be loaded: '+failureReason(failure??'failed')+'.'}</p>{!pending&&<button type="button" onClick={bills.reading.load}>Try again</button>}</div></div>;
 if(!data.available)return <div className="wellness"><div className="wellness-panel wellness-empty"><h2>Not set up yet</h2><p role="status">Bills and renewals are not switched on for this site, so nothing is loaded or saved here. The rest of Taiyou Home works as usual.</p><button type="button" disabled={pending} onClick={bills.reading.load}>Check again</button></div></div>;
 const doc=openBills(data,today);
 if(!doc)return <div className="wellness"><div className="wellness-panel wellness-empty"><h2>Your bills can’t be opened</h2><p role="alert">They don’t open with this site’s current encryption key, or a newer version of the app saved them. Nothing has been deleted.</p><button type="button" disabled={pending} onClick={bills.reading.load}>Try again</button></div></div>;
 const stale=staleNotice(reading,'earlier'),actions:Actions={today,blocked,open,focus,toggle:id=>setOpen(open===id?null:id),edit:id=>{setForm(id);focus('bill-form-title');},
  run:async(edit,say,next)=>{const saved=await change(edit,say);if(saved&&next)focus(next);return saved;}};
 const close=()=>{const id=form;setForm(null);focus(id?'edit-'+id:'bills-add');};
 return <div className="wellness bills"><div className="wellness-head"><div><h2 id="bills-top" tabIndex={-1}>Bills and renewals</h2><p>Entered by you. There is no bank connection, so never enter a card or account number.</p></div>{form===null&&<button type="button" id="bills-add" className="wellness-primary" onClick={()=>{setForm('');focus('bill-name');}}>Add a bill</button>}</div>
  <Notice bills={bills} notice={notice} settling={settling} onUndone={()=>focus('bills-top')}/>
  {stale&&failure&&<div className="wellness-notice"><p role="status">{stale}</p>{!pending&&<button type="button" onClick={bills.reading.load}>Try again</button>}</div>}
  {documentBytes(doc)>BILL_LIMITS.documentBytes*.9&&<div className="wellness-notice"><p>The space for bills is nearly full. Delete bills you no longer need, or shorten some notes.</p></div>}
  {form!==null&&<BillFormPanel key={form} bills={bills} change={change} base={doc.bills.find(b=>b.id===form)??null} blocked={blocked} onDone={close} onFocus={focus}/>}
  <List doc={doc} actions={actions}/></div>;
}
