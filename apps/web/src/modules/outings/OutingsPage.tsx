import React,{useEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {isFullDate,OUTING_KINDS,OUTING_LIMITS,type Outing,type OutingKind} from '../../../../../packages/shared-core/outings';
import {plural,rupees} from '../bills/bills-model';
import {dismissToast,showProblem} from '../../core/toast-store';
import {useToday} from '../../core/use-today';
import {useWorthSaying} from '../../core/use-worth-saying';
import {HomeIcon} from '../workspace/HomeIcon';
import {SectionIcon} from '../workspace/SectionIcon';
import {failureReason,staleNotice} from '../workspace/resilient-read';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {workspaceHref} from '../workspace/workspace-navigation';
import {AGAIN,dateText,dayOf,foundIn,groupOutings,isAhead,isOnNow,isReadable,KINDS,lengthOf,matches,missingText,moneyTotal,monthOf,MONTHS,savedText,shortMonth,shownYear,sortOutings,spanText,summary,untilText,weekday,yearOf,type SavedOuting,type Sorted} from './outings-model';
import {OutingFormPanel,type FormView} from './OutingForm';
import {Chevron} from './OutingFields';
import {MoneyTable} from './OutingMoney';
import {WaitingChanges} from './OutingsWaiting';
import {withWaiting,type ShownOuting} from '../../offline/outings-waiting';
import {draftChanged,type Outings,type OutingsNotice} from './outings-client';
import '../health/wellness.css';
import '../bills/bills.css';
import './outings.css';
// More rows than this are drawn only when asked for, and a month shows at most this many marks.
const SHOWN=100,MARKS=8;
// reason: the id of the line that says why the buttons are off.
type Row=Readonly<{today:string;blocked:boolean;undecided:ReadonlySet<string>;stopped:ReadonlySet<string>;reason:string|undefined;query:string;open:string|null;asking:string|null;fresh:string|null;toggle:(id:string)=>void;ask:(id:string|null)=>void;edit:(item:SavedOuting)=>void;remove:(item:SavedOuting)=>void;focus:(id:string)=>void;form:(id:string)=>ReactNode}>;
// The month heading already gives the month, so a tile there names the weekday. A rough date shows only what is known.
function Tile({outing:{date,end},soon}:{outing:Outing;soon:boolean}){
 if(!isFullDate(date))return <span className="out-tile" data-long="true" aria-hidden="true"><b>{monthOf(date)===null?date:shortMonth(date)}</b>{monthOf(date)===null?null:yearOf(date)}</span>;
 return <span className="out-tile" data-long={end?true:undefined} aria-hidden="true"><b>{dayOf(date)}{end?'–'+dayOf(end):''}</b>{soon?shortMonth(date):weekday(date)+(end?'–'+weekday(end):'')}</span>;
}
const Fact=({name,children}:{name:string;children:ReactNode})=><div><dt>{name}</dt><dd>{children}</dd></div>;
function Opened({item,row}:{item:SavedOuting;row:Row}){
 const {id,content:e}=item,days=lengthOf(e),full=isFullDate(e.date),{asking,ask,focus}=row,undecided=row.undecided.has(id),blocked=row.blocked||undecided,reason=row.reason??(undecided?'out-choose-'+id:undefined);
 return <div className="out-more" id={'out-more-'+id}>{e.note&&<p className="out-note">{e.note}</p>}
  {e.places.length>0&&<div className="out-visited"><h5>Places visited</h5><ol>{e.places.map((place,i)=><li key={i}><strong>{place.name}</strong>{place.note&&<span>{place.note}</span>}</li>)}</ol></div>}
  <dl className="out-facts"><Fact name={!full?'When':days>1?'Dates':'Date'}>{spanText(e)}{days>1?' ('+days+' days)':full?'':monthOf(e.date)===null?', month not known':', day not known'}</Fact>
   {e.who&&<Fact name="With">{e.who}</Fact>}{e.again&&<Fact name="Would do it again">{AGAIN[e.again]}</Fact>}{e.details.map(({label,value},i)=><Fact key={i} name={label}>{value}</Fact>)}</dl>
  {e.money.length>0&&<MoneyTable outing={e}/>}
  <div className="wellness-actions"><button type="button" id={'out-edit-'+id} disabled={blocked} aria-describedby={reason} aria-label={'Edit '+e.title} onClick={()=>row.edit(item)}>Edit</button>
   {asking===id?<span className="bill-ask" role="group" aria-label={'Delete '+e.title}><span>Delete this outing?</span><button type="button" className="wellness-danger" disabled={blocked} onClick={()=>row.remove(item)}>Delete</button><button type="button" id={'out-keep-'+id} onClick={()=>{ask(null);focus('out-delete-'+id);}}>Keep it</button></span>
    :<button type="button" id={'out-delete-'+id} disabled={blocked} aria-describedby={reason} aria-label={'Delete '+e.title} onClick={()=>{ask(id);focus('out-keep-'+id);}}>Delete</button>}</div></div>;
}
function Card({item,row,soon=false}:{item:SavedOuting;row:Row;soon?:boolean}){
 const {id,content:e}=item,{today,query}=row,open=row.open===id,days=lengthOf(e),total=moneyTotal(e.money),form=row.form(id);
 if(form)return <li className="out-card" data-kind={e.kind} data-open="true">{form}</li>;
 const line=open?null:foundIn(item,query)??(e.note.split('\n')[0]||null);
 return <li className="out-card" data-kind={e.kind} data-open={open} data-new={row.fresh===id||undefined}><div className="out-row"><Tile outing={e} soon={soon}/><div className="out-words">
   <h4><button type="button" className="out-open" id={'out-open-'+id} aria-expanded={open} onClick={()=>row.toggle(id)}><span className="out-sr">{spanText(e)}: </span>{e.title}</button></h4>
   <div className="out-meta">{item.waiting&&<span className="out-waits">{row.stopped.has(id)?'Not sent':'Waiting to send'}</span>}<span><i className="out-dot"/>{KINDS[e.kind]}</span>{soon&&<span>{untilText(e.date,today)}</span>}{!soon&&isOnNow(e,today)&&<span>On now</span>}{days>1&&<span>{days} days</span>}{total.paise!==null&&<span>{rupees(total.paise)}{total.unknown>0&&', '+missingText(total)}</span>}{!open&&<>{e.places.length>0&&<span>{plural(e.places.length,'place')}</span>}{e.who&&<span>With {e.who}</span>}</>}</div>
   {line&&<p className="out-first">{line}</p>}</div><Chevron className="out-turn"/></div>
  {open&&<Opened item={item} row={row}/>}</li>;
}
type Filter=Readonly<{year:string|null;month:number|null;kind:OutingKind|null;query:string}>;
const unfiltered={month:null,kind:null,query:''} as const;
function Year({sorted:{done,years},year,filter,choose,shown}:{sorted:Sorted;year:string;filter:Filter;choose:(change:Partial<Filter>)=>void;shown:(item:SavedOuting)=>boolean}){
 const at=years.indexOf(year),later=years[at-1],earlier=years[at+1],ofYear=done.filter(x=>yearOf(x.content.date)===year);
 const show=(next:string|undefined)=>{if(next!==undefined)choose({year:next,month:null,query:''});};
 return <section className="wellness-panel" aria-label="Your outings by month"><div className="out-top"><div className="out-years">
   <button type="button" className="out-square out-flip" disabled={earlier===undefined} aria-label={earlier===undefined?'No earlier year':'Show '+earlier} onClick={()=>show(earlier)}><HomeIcon name="arrow"/></button>
   <select id="out-show-year" aria-label="Year" value={year} onChange={event=>show(event.target.value)}>{years.map(value=><option key={value} value={value}>{value}</option>)}</select>
   <button type="button" className="out-square" disabled={later===undefined} aria-label={later===undefined?'No later year':'Show '+later} onClick={()=>show(later)}><HomeIcon name="arrow"/></button></div>
  <div className="out-search"><HomeIcon name="search"/><input type="search" id="out-search" aria-label="Search all your outings" placeholder="Search every year" autoComplete="off" maxLength={80} value={filter.query} onChange={event=>choose({query:event.target.value,month:null})}/></div></div>
  <ul className="out-months out-plain">{MONTHS.map((name,i)=>{
   const list=ofYear.filter(x=>monthOf(x.content.date)===i+1).reverse(),short=name.slice(0,3),more=list.length>MARKS+1?list.length-MARKS:0;
   if(!list.length)return <li key={name}><div className="out-month"><span className="out-none"/><span aria-hidden="true">{short}</span><span className="out-sr">{name}: none</span></div></li>;
   return <li key={name}><button type="button" className="out-month" aria-pressed={filter.month===i+1} aria-label={name+' '+year+': '+plural(list.length,'outing')} title={list.slice(0,12).map(x=>x.content.title).join(', ')+(list.length>12?' and '+(list.length-12)+' more':'')} onClick={()=>choose({month:filter.month===i+1?null:i+1,query:''})}><span className="out-stack">{(more?list.slice(0,MARKS):list).map(x=><i key={x.id} data-kind={x.content.kind} data-off={shown(x)?undefined:true}/>)}{more>0&&<small>+{more}</small>}</span><span>{short}</span></button></li>;})}</ul>
  <div className="out-kinds" role="group" aria-label="Show one kind">{OUTING_KINDS.filter(kind=>kind===filter.kind||done.some(x=>x.content.kind===kind)).map(kind=><button key={kind} type="button" data-kind={kind} aria-pressed={filter.kind===kind} onClick={()=>choose({kind:filter.kind===kind?null:kind})}><i className="out-dot"/>{KINDS[kind]}</button>)}</div></section>;
}
// One year, one month of it, or a search of every year. `list` is all of it and `drawn` what is on screen.
function Timeline({list,drawn,ahead,years,year,filter,choose,showAll,row}:{list:readonly SavedOuting[];drawn:readonly SavedOuting[];ahead:number;years:readonly string[];year:string;filter:Filter;choose:(change:Partial<Filter>)=>void;showAll:()=>void;row:Row}){
 const {month,kind}=filter,{query}=row,filtered=query!==''||kind!==null||month!==null,earlier=years[years.indexOf(year)+1];
 const where=query?'for “'+query+'” in every year':'in '+(month===null?'':MONTHS[month-1]+' ')+year;
 return <div className="out-lines">{filtered&&<div className="out-result"><p role="status"><strong>{plural(list.length+(query?ahead:0),'outing')}</strong> {where}{kind?', '+KINDS[kind].toLowerCase()+' only':''}</p><button type="button" onClick={()=>{choose(unfiltered);row.focus('out-top');}}>Show all of {year}</button></div>}
  {groupOutings(drawn).map(({key,items})=><section key={key} className="out-group" aria-labelledby={'out-in-'+key}><h3 id={'out-in-'+key}>{key.length>4?<>{MONTHS[Number(key.slice(5))-1]}{query&&<> <small>{key.slice(0,4)}</small></>}</>:'Some time in '+key}</h3><ul className="out-list out-plain">{items.map(item=><Card key={item.id} item={item} row={row}/>)}</ul></section>)}
  {drawn.length<list.length&&<div className="wellness-actions out-middle"><button type="button" onClick={()=>{showAll();row.focus('out-open-'+list[drawn.length]!.id);}}>Show {list.length-drawn.length} more</button></div>}
  {!filtered&&earlier!==undefined&&<div className="wellness-actions out-middle"><button type="button" onClick={()=>{choose({year:earlier});row.focus('out-show-year');}}>Show {earlier}</button></div>}</div>;
}
const PROBLEMS:readonly OutingsNotice['phase'][]=['refused','full','changed','unconfirmed'];
// Everything but a success, which is a toast. A save that is over in a moment is not mentioned.
function Notice({outings,notice:{phase,text,undo},onClosed}:{outings:Outings;notice:OutingsNotice;onClosed:()=>void}){
 const slow=useWorthSaying(phase!=='sending',false,700),shown=phase==='checking'||slow||PROBLEMS.includes(phase);
 return <div className="wellness-notice bill-notice" data-phase={phase} data-empty={!shown}><p role="status">{shown?text:''}</p>{shown&&<>
  {undo&&<button type="button" id="out-undo" onClick={outings.undo}>Undo</button>}{phase==='unconfirmed'&&<button type="button" id="out-check" className="wellness-primary" onClick={outings.check}>Check now</button>}
  {['refused','full','changed'].includes(phase)&&<button type="button" onClick={()=>{outings.dismiss();onClosed();}}>Close</button>}</>}</div>;
}
const closed:FormView={more:false,errors:new Map(),waiting:false};
const hasMore=({end,who,again,note,places,details,money}:Outing)=>!!(end||who||again||note||places.length||details.length||money.length);
// savedAtMs: set for the copy on this device.
export function OutingsPage({outings,online,savedAtMs}:{outings:Outings;online:boolean;savedAtMs?:number}){
 const reading=useSyncExternalStore(outings.reading.subscribe,outings.reading.getSnapshot),{draft,notice,done}=useSyncExternalStore(outings.editing.subscribe,outings.editing.getSnapshot),waiting=useSyncExternalStore(outings.waiting.subscribe,outings.waiting.getSnapshot),leaving=useSyncExternalStore(outings.leaving.subscribe,outings.leaving.getSnapshot),{active}=useRouteFocus();
 const today=useToday(),[filter,setFilter]=useState<Filter>({year:null,...unfiltered}),[open,setOpen]=useState<string|null>(null),[asking,setAsking]=useState<string|null>(null),[fresh,setFresh]=useState<string|null>(null),[view,setView]=useState<FormView>(closed),[all,setAll]=useState('');
 // Each visit reads again, so a change made on another device is seen, and so does the return of the connection.
 useEffect(()=>{if(!active||!online)return;outings.reading.load();return()=>outings.reading.cancel();},[outings,active,online]);
 // Undo can be pressed on any page. If it fails there, or a save does, a toast leads back to the message here.
 useEffect(()=>{
  if(active||!PROBLEMS.includes(notice.phase))return;
  const id=showProblem('Outings: '+notice.text,{label:'Open Outings',run:()=>navigate(workspaceHref('outings')!)});return()=>dismissToast(id);
 },[active,notice]);
 // A control that has just been used may be gone, so focus moves only once its new place is drawn.
 const target=useRef<Readonly<{id:string;show:boolean}>|null>(null),[,redraw]=useState(0);
 const focus=(id:string,show=false)=>{target.current={id,show};redraw(n=>n+1);};
 useEffect(()=>{
  const wanted=target.current;if(!wanted)return;target.current=null;
  const element=document.getElementById(wanted.id);element?.focus({preventScroll:wanted.show});
  if(wanted.show)element?.closest('.out-card')?.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
 });
 const choose=(change:Partial<Filter>)=>{setFilter(now=>({...now,...change}));if(change.kind===undefined){setOpen(null);setAsking(null);}};
 // A finished change is shown where it now belongs, whatever was filtered before. The toast can undo one while
 // the next is being typed, or from another page: then nothing moves, and the field in use gets its focus back.
 const saved=reading.data?.items??[],items=withWaiting(saved,[...waiting,...leaving]),seen=useRef(done),field=useRef<HTMLElement|null>(null);
 useEffect(()=>{
  if(!done||seen.current===done)return;seen.current=done;
  const item=items.find(x=>x.id===done.id),saved=item&&isReadable(item)?item:null;
  setAsking(null);setView(now=>done.did==='another'?{...closed,more:now.more}:done.did==='saved'?closed:now);setFresh(saved?.id??null);
  if(done.did==='undone'&&draft){if(document.activeElement===document.body)field.current?.focus({preventScroll:true});return;}
  if(done.did!=='another')setOpen(now=>saved&&done.did==='saved'&&now===saved.id?now:null);
  if(saved&&!isAhead(saved.content.date,today)){const {date,kind}=saved.content;setFilter(now=>({year:yearOf(date),month:now.month===monthOf(date)?now.month:null,kind:now.kind===kind?kind:null,query:matches(saved,now.query)?now.query:''}));}
  if(!active)return;
  if(done.did==='another')focus('out-title');else if(saved)focus('out-open-'+saved.id,true);else focus('out-top');
 });
 // While a change is on its way the form is switched off, which drops the focus. It comes back with the answer.
 const {phase}=notice;
 useEffect(()=>{if(!active||document.activeElement!==document.body)return;if(phase==='unconfirmed')focus('out-check');else if(notice.undo&&phase!=='saved')focus('out-undo');else if(draft&&['refused','full','changed'].includes(phase))focus('out-save');},[phase]);
 const {data,pending,failure}=reading;
 if(!data)return <div className="wellness"><div className="wellness-panel wellness-loading"><p role="status">{pending?failure?'Still trying to load your outings…':'Loading your outings…':'Your outings couldn’t be loaded: '+failureReason(failure??'failed')+'.'}</p>{!pending&&<button type="button" onClick={outings.reading.load}>Try again</button>}</div></div>;
 if(!data.available&&!draft)return <div className="wellness bills outings"><div className="wellness-head"><div><h2>Outings</h2></div></div><div className="wellness-panel wellness-empty"><h3>Not set up yet</h3><p role="status">Outings are not switched on for this site, so nothing is loaded or saved here. The rest of Taiyou Home works as usual.</p><button type="button" disabled={pending} onClick={outings.reading.load}>Check again</button></div></div>;
 const sorted=sortOutings(items,today),year=shownYear(sorted.years,filter.year),query=filter.query.trim(),shown=(x:SavedOuting)=>(!filter.kind||x.content.kind===filter.kind)&&matches(x,query),soon=query?sorted.ahead.filter(shown):sorted.ahead;
 const list=sorted.done.filter(x=>shown(x)&&(query!==''||yearOf(x.content.date)===year&&(filter.month===null||monthOf(x.content.date)===filter.month))),here=JSON.stringify([year,filter.month,filter.kind,query]),drawn=all===here?list:list.slice(0,SHOWN);
 const busy=['sending','unconfirmed','checking'].includes(phase),local=!online||savedAtMs!==undefined,off=local&&!outings.keeps,blocked=off||phase==='unconfirmed'||phase==='checking',reason=off?'out-off':undefined,stale=staleNotice(reading,'earlier'),unreadable=items.filter(x=>x.content===null).length,empty=items.length===0;
 // One form at a time, so typing in it is never thrown away by opening another.
 const start=(begin:()=>void,more:boolean)=>{if(draft&&draftChanged(draft)){setView(now=>({...now,waiting:true}));focus('out-title');return;}setView({...closed,more});begin();focus('out-title');};
 const current:ShownOuting|null=draft&&(items.find(x=>x.id===draft.id)??null);
 const form=draft&&<OutingFormPanel key={draft.id} outings={outings} draft={draft} saved={current} today={today} busy={busy} off={off} view={view} setView={change=>setView(now=>({...now,...change}))} focus={focus}/>;
 const edits=(id:string)=>draft!==null&&draft.revision!==null&&draft.id===id;
 const refused=new Set(waiting.filter(w=>w.stop==='full'||w.stop==='refused').map(w=>w.id)),undecided=new Set(waiting.filter(w=>w.stop==='changed').map(w=>w.id));
 const row:Row={today,blocked,undecided,stopped:refused,reason,query,open,asking,fresh,ask:setAsking,focus,toggle:id=>{setOpen(open===id?null:id);setAsking(null);},edit:item=>start(()=>outings.edit(item),hasMore(item.content)),remove:outings.remove,form:id=>edits(id)?form:null};
 // The form stands in the row it edits, or at the top when that row is not on screen.
 const visible=[...soon,...drawn].some(x=>edits(x.id));
 const add=<button type="button" id="out-add" className="wellness-primary" disabled={blocked} aria-describedby={reason} onClick={()=>start(outings.add,false)}>Add an outing</button>;
 return <div className="wellness bills outings" onFocus={({target})=>{if(target.closest('.out-form'))field.current=target;}}><div className="wellness-head"><div><h2 id="out-top" tabIndex={-1}>Outings</h2><p>{empty||unreadable>0&&!sorted.done.length?'':summary(sorted,today)}</p></div>{!draft&&!empty&&add}</div>
  {local&&<div className="wellness-notice" id="out-off"><p role="status">{savedAtMs===undefined?'No connection. ':<><strong>Saved copy from {savedText(savedAtMs)}.</strong> </>}{off?'Adding, editing and deleting need a connection.':'What you add, edit or delete is kept on this device and sent when the connection and your sign-in are back.'}</p></div>}
  <WaitingChanges outings={outings} waiting={waiting} items={saved} fresh={!local&&!pending&&!failure} focus={focus}/>
  <Notice outings={outings} notice={notice} onClosed={()=>focus('out-top')}/>
  {stale&&failure&&<div className="wellness-notice"><p role="status">{stale}</p>{!pending&&<button type="button" onClick={outings.reading.load}>Try again</button>}</div>}
  {unreadable>0&&<div className="wellness-notice"><p role="alert">{plural(unreadable,'saved outing')} can’t be opened{savedAtMs===undefined?'':' from this copy'}. {unreadable===1?'It doesn’t':'They don’t'} open with this site’s current encryption key, or a newer version of the app saved {unreadable===1?'it':'them'}. Nothing has been deleted.</p></div>}
  {items.length>OUTING_LIMITS.records*.95&&<div className="wellness-notice"><p>{plural(items.length,'outing')} saved, of the {OUTING_LIMITS.records.toLocaleString('en-IN')} there is room for.</p></div>}
  {!visible&&form}
  {soon.length>0&&<section className="wellness-panel out-soon" aria-labelledby="out-soon-title"><h3 id="out-soon-title">Coming up</h3><ul className="out-list out-plain">{soon.map(item=><Card key={item.id} item={item} row={row} soon/>)}</ul></section>}
  {year!==null&&<><Year sorted={sorted} year={year} filter={filter} choose={choose} shown={shown}/><Timeline list={list} drawn={drawn} ahead={soon.length} years={sorted.years} year={year} filter={filter} choose={choose} showAll={()=>setAll(here)} row={row}/></>}
  {empty&&!draft&&<div className="wellness-panel wellness-empty out-empty"><SectionIcon name="outings"/><h3>Where did you go?</h3><p>A place and a rough date are enough, however long ago it was. Add more only if you want to remember it.</p>{add}</div>}</div>;
}
