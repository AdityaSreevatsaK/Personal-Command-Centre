import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {indiaDateKey,type DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import type {CalendarData} from '../../../../../packages/shared-core/calendar';
import type {CalendarClient} from '../calendar/calendar-client';
import type {View} from '../intelligence/public-intelligence-model';
import {FestivalNames} from '../intelligence/FestivalNames';
import type {QuickAdd,QuickAddState} from '../productivity/quick-add';
import {QuickAddStatus} from '../productivity/QuickAddStatus';
import {LAPSED,TypedDate,useTypedTask,type Typed} from '../productivity/TypedDate';
import {taskDateText,typedTaskCommand} from '../productivity/typed-task';
import {findEntries,findItems,searchedText,sourceTrouble,type FindMode,type FindPage,type NamedSource,type SourceState} from './finder';
import {HomeIcon} from './HomeIcon';
import type {HomeApps,HomeShortcuts} from './home-shortcuts';
import type {PublicNews} from './public-news';
import type {Reading,ResilientRead,Store} from './resilient-read';
import './find-box.css';
// What the workspace already reads for its pages. Each part is absent when it is not admitted.
export type FindPorts=Readonly<{quickAdd?:QuickAdd|undefined;priorities?:ResilientRead<DailyPriorities>|undefined;shortcuts?:HomeShortcuts|undefined;news?:PublicNews|undefined;calendar?:CalendarClient|undefined}>;
const idle=()=>()=>{},absent=():null=>null;
const useReading=<T,>(port:Store<Reading<T>>|undefined):Reading<T>|null=>useSyncExternalStore<Reading<T>|null>(port?.subscribe??idle,port?.getSnapshot??absent);
const useQuick=(port:QuickAdd|undefined):QuickAddState|null=>useSyncExternalStore<QuickAddState|null>(port?.subscribe??idle,port?.getSnapshot??absent);
const stateOf=(reading:Reading<unknown>|null):SourceState=>!reading?'absent':reading.data!==null?'ready':reading.pending?'loading':'failed';
// Only what no page has read yet is requested. The open page (`here`) has its own reads under way;
// anywhere else, a read that says it is pending has not been started.
const missing=({data,pending}:Reading<unknown>,underWay:boolean)=>data===null&&!(underWay&&pending);
// Both News reads carry the festivals. The first that has them, or is getting them, is used.
function festivalRead(news:PublicNews|undefined,here:string):ResilientRead<View>|undefined{
 return news&&(news.calendar.getSnapshot().data===null&&!missing(news.briefing.getSnapshot(),here===''||here==='intelligence')?news.briefing:news.calendar);
}
// One box to find or do anything. It opens with Ctrl+K, and it adds a task only when told to.
export function FindBox({mode,open,close,here,pages,...ports}:FindPorts&{mode:FindMode|null;open:(mode:FindMode)=>void;close:()=>void;here:string;pages:readonly FindPage[]}){
 const {quickAdd}=ports,dialog=useRef<HTMLDialogElement>(null),typed=useTypedTask(),{type}=typed;
 const quick=useQuick(quickAdd),phase=quick?.phase??'idle',saved=quick?.saved??0;
 // Set while a task sent from here is unsettled. Its text is kept until the planner has answered.
 const sent=useRef(false),keep=useRef(false),before=useRef(phase),latest=useRef({mode,open});
 latest.current={mode,open};
 useEffect(()=>{
  const was=before.current;before.current=phase;
  if(!sent.current||phase==='saving'||phase==='checking')return;
  if(phase==='idle'){sent.current=false;type('');dialog.current?.close();return;}
  if(phase==='refused')sent.current=false;
  // It was closed while saving, so it comes back to say that the task was not added.
  if(was==='saving'&&latest.current.mode===null){keep.current=true;latest.current.open('add');}
 },[phase,saved,type]);
 useLayoutEffect(()=>{
  const node=dialog.current;if(!node||mode===null||node.open)return;
  if(!sent.current&&!keep.current)type('');
  keep.current=false;node.showModal();
 },[mode,type]);
 useEffect(()=>{
  const press=(event:KeyboardEvent)=>{
   if(!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.key.toLowerCase()!=='k')return;
   // Another dialog keeps its own keys.
   if(!dialog.current?.open&&document.querySelector('dialog:modal'))return;
   event.preventDefault();if(event.repeat)return;
   if(dialog.current?.open)dialog.current.close();else latest.current.open('find');
  };
  document.addEventListener('keydown',press);return()=>document.removeEventListener('keydown',press);
 },[]);
 const submit=useCallback(()=>{
  if(!quickAdd||!['idle','refused'].includes(quickAdd.getSnapshot().phase))return;
  const form=typedTaskCommand(typed.task,Date.now());
  if(form){sent.current=true;quickAdd.submit(form);}else if(typed.task.when)typed.readAgain();
 },[quickAdd,typed]);
 const dismiss=()=>dialog.current?.close();
 return <dialog ref={dialog} className="find-box" aria-label="Find or add anything" onClose={close} onClick={event=>{if(event.target===event.currentTarget)dismiss();}}>{mode!==null&&<FindPanel mode={mode} here={here} pages={pages} ports={ports} typed={typed} submit={submit} dismiss={dismiss}/>}</dialog>;
}
function FindPanel({mode,here,pages,ports,typed,submit,dismiss}:{mode:FindMode;here:string;pages:readonly FindPage[];ports:FindPorts;typed:Typed;submit:()=>void;dismiss:()=>void}){
 const {quickAdd}=ports,{text,task}=typed,field=useRef<HTMLInputElement>(null),results=useRef<HTMLUListElement>(null);
 const quick=useQuick(quickAdd),phase=quick?.phase??'idle',locked=phase!=='idle'&&phase!=='refused';
 const {shortcuts,calendar:events}=ports,[festivalPort]=useState(()=>festivalRead(ports.news,here));
 const summary=useReading<DailyPriorities>(ports.priorities),apps=useReading<HomeApps>(shortcuts),dates=useReading<View>(festivalPort),calendar=useReading<CalendarData>(events);
 useEffect(()=>{
  events?.open();
  if(shortcuts&&missing(shortcuts.getSnapshot(),here===''))shortcuts.load();
  if(festivalPort&&missing(festivalPort.getSnapshot(),here==='calendar'||festivalPort===ports.news?.briefing))festivalPort.load();
  // Once for each opening. The box closes before the page can change.
 },[]);
 const [opened]=useState(Date.now),today=indiaDateKey(opened);
 // Yesterday's summary is not today's list.
 const priorities=summary?.data&&indiaDateKey(Date.parse(summary.data.observedAt))===today?summary.data:null;
 const festivals=dates?.data?.calendar.data??null,connected=calendar?.data?.connected===false?null:calendar;
 const items=useMemo(()=>findItems({pages,directory:apps?.data?.directory??null,festivals:festivals??[],events:calendar?.data?.connected?calendar.data.events:[],priorities},opened),[pages,apps?.data,festivals,calendar?.data,priorities,opened]);
 const sources:readonly NamedSource[]=[{name:'pages',state:'ready'},{name:'applications',state:stateOf(apps)},{name:'festivals',state:stateOf(dates)==='ready'&&!festivals?'failed':stateOf(dates)},{name:'your calendar for the next month',state:stateOf(connected)},{name:'the tasks and goals due soon that the homepage has loaded',state:priorities?'ready':'absent'}];
 const loading=sources.some(source=>source.state==='loading');
 const {entries,first}=findEntries(items,text,{title:task.title,dated:task.when!==null},{mode,canAdd:quickAdd!==undefined&&!locked,loading});
 // The chosen entry keeps its place by name, so results that arrive late do not change it.
 const [chosen,setChosen]=useState<string|null>(null),held=entries.findIndex(entry=>entry.key===chosen),current=held>=0?held:first;
 useEffect(()=>{results.current?.children[current]?.scrollIntoView({block:'nearest'});},[current]);
 // The button that was pressed goes away while saving, so focus returns to the box.
 const add=()=>{submit();field.current?.focus();};
 const run=(index:number)=>{const entry=entries[index];if(entry?.kind==='add')add();else results.current?.children[index]?.querySelector('a')?.click();};
 const press=(event:React.KeyboardEvent)=>{
  if(event.nativeEvent.isComposing)return;
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){
   event.preventDefault();const size=entries.length,step=event.key==='ArrowDown'?current+1:current<0?size-1:current-1;
   if(size>0)setChosen(entries[(step+size)%size]!.key);
  }else if(event.key==='Enter'){event.preventDefault();if(!event.repeat)run(current);}
 };
 const asked=text.trim()!=='',found=entries.filter(entry=>entry.kind!=='add').length,when=task.when&&taskDateText(task.when,typed.at);
 const count=locked?'':!asked?mode==='add'?'Type a task. A day or time in it is picked up, for example “dentist Friday 5pm”.':'':found===0?loading?'':'Nothing found for this.':found===1?'1 result.':found+' results.';
 return <>
  <div className="find-top"><HomeIcon name="search"/><input ref={field} type="text" role="combobox" aria-expanded={entries.length>0} aria-controls="find-results" aria-autocomplete="list" aria-activedescendant={current>=0?'find-result-'+current:undefined} aria-label={quickAdd?'Find anything, or type a new task':'Find anything'} placeholder={mode==='add'?'New task':quickAdd?'Find anything, or type a new task':'Find anything'} autoComplete="off" spellCheck={false} enterKeyHint="go" maxLength={200} value={text} readOnly={phase==='saving'||phase==='checking'} onChange={event=>{setChosen(null);typed.type(event.target.value);}} onKeyDown={press}/><button type="button" className="find-close" aria-label="Close" onClick={dismiss}><HomeIcon name="close"/></button></div>
  <div className="find-results"><ul ref={results} id="find-results" role="listbox" aria-label="Results">{entries.map((entry,index)=><li key={entry.key} id={'find-result-'+index} role="option" aria-selected={index===current} onPointerMove={event=>{if(event.pointerType==='mouse')setChosen(entry.key);}}>{entry.kind==='add'
    ?<button type="button" tabIndex={-1} onClick={add}><HomeIcon name="plus"/><span>Add task: {task.title}{when&&', '+when}</span><small>New</small></button>
    :<a tabIndex={-1} href={entry.href} {...(entry.kind==='app'?{target:'_blank'}:{})} {...(entry.href.startsWith('/')?{}:{rel:'noopener noreferrer',referrerPolicy:'no-referrer' as const})} onClick={dismiss}><HomeIcon name={entry.icon}/><span>{entry.kind==='festival'?<FestivalNames names={[entry.title]}/>:entry.title}</span><small>{entry.detail}</small></a>}</li>)}</ul>
   <p className="find-note" role="status">{[count,sourceTrouble(sources)].filter(Boolean).join(' ')}</p></div>
  <div className="find-foot">{quickAdd&&(asked||locked)?<>
    {!locked&&<div className="find-preview"><small>New task</small><p><strong>{task.title||'…'}</strong><TypedDate typed={typed} locked={locked} chosen={()=>field.current?.focus()}/></p><small>{!task.title?'Add a few words to name the task.':[task.note,task.when?'Nothing is added until you choose Add task.':'No date, so it goes to the planner only.'].filter(Boolean).join(' ')}</small>{typed.lapsed&&<small role="alert">{LAPSED}</small>}</div>}
    {phase==='saving'&&<p className="find-preview" role="status">Adding “{plainTitle(quick?.last?.title??'')}”…</p>}
    <QuickAddStatus port={quickAdd}/>
    {!locked&&<button type="button" className="find-add" disabled={!task.title} onClick={add}>Add task</button>}</>
   :<small className="find-scope">{searchedText(sources)}</small>}</div>
  <p className="find-keys" aria-hidden="true"><kbd>↑</kbd> <kbd>↓</kbd> move <kbd>Enter</kbd> choose <kbd>Esc</kbd> close</p>
 </>;
}
