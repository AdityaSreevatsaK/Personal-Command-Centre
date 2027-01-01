import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {Detail,Receipt} from '../../../../api/src/modules/productivity/handler';
import type {Kind,Priority} from '../../../../api/src/modules/productivity/domain';
import {noAnswer} from '../../core/scoped-read';
import {WriteRefused} from '../../core/scoped-write';
import {readNewer,type ProductivityClient,type FormData,type Action,type ReceiptLookup,type MutationAttempt} from './client';
import {createAddKeys,lookUpSave} from './save-lookup';
import {steadyNow} from '../../core/settle-write';
import {clashText,formOf,rebaseForm,type Clash} from './task-moves';
import {WorkloadReviewPanel} from './WorkloadReviewPanel';
import {quickCaptureCommand} from './quick-capture';
import {milestoneTitleCommand} from './milestone-title';
import {ProductivityMigrationPanel} from './ProductivityMigrationPanel';
import {TaskNoteEditor,closeNote,noteToggleId} from './TaskNoteEditor';
import {CaptureNote} from './CaptureNote';
import {noteContent,unsaved,type TaskNotes,type TaskNotesState} from './task-note-client';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {FormattedTitle} from '../../core/FormattedText';
import './productivity.css';
import {showProblem,showToast} from '../../core/toast-store';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {PlannerDueField,PlannerCategoryField,PlannerRepeatField} from './PlannerFields';
import {describeSeries,ruleOf,seriesFor} from '../../../../../packages/shared-core/recurrence';
import {plannerFull,formatPlannerDeadline as localDue,formatPlannerStatus,formatPlannerPriority,groupByMonth} from './planner-presentation';
import {PlannerIconButton} from './PlannerIconButton';
import {focusPlan,loadFocused,type FocusedPlan,type PlanScope} from './planner-focus';
import {createCalendarClient,useCalendar} from '../calendar/calendar-client';
import {calendarNotice,EventList} from '../calendar/CalendarViews';
import {eventCoversDay} from '../../../../../packages/shared-core/calendar';
import {classifyDeadline,indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import {navigate,useRouteFocus,useWhileShown} from '../workspace/route-focus';
import {useSettling} from '../../core/use-settling';
import {useToday} from '../../core/use-today';
import {workspaceHref,type PlannerStatus} from '../workspace/workspace-navigation';
import {ViewLink} from '../workspace/ViewLink';
const longDay=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const focusTitle=({scope}:FocusedPlan<unknown>)=>scope.view==='today'?'Due today and overdue':scope.view==='day'?'Due on '+longDay.format(new Date(scope.date+'T00:00:00Z')):'Selected item';
const noNotes:TaskNotesState={available:null,noted:new Set(),open:new Map()},unwatched=()=>()=>{},noNotesYet=()=>noNotes;
const addButtonId='pd-add',editButtonId=(id:string)=>'pd-edit-'+id;
const empty=():FormData=>({title:'',due:null,priority:'normal',category:null});

type Added=readonly [Kind,FormData];
type AdmissionState='checking'|'writable'|'read-only'|'unavailable';
// CRUD admission alone does not establish verified migration recovery.
export function ProductivityPanel({client,migrationClient=client,readOnly=false,migrationRecoveryReady=false,scheduledReminders=true,refreshAdmission,admissionState,externalChanges=0,taskNotes}:{client:ProductivityClient;migrationClient?:ProductivityClient;readOnly?:boolean;migrationRecoveryReady?:boolean;scheduledReminders?:boolean;refreshAdmission?:()=>void;admissionState?:AdmissionState;externalChanges?:number;taskNotes?:TaskNotes}){
 const [items,setItems]=useState<readonly Detail[]>([]),[paged,setPaged]=useState<{kind:Kind;cursor:string|null}>({kind:'task',cursor:null}),[next,setNext]=useState<string|null>(null),[refresh,setRefresh]=useState(0),[form,setForm]=useState<FormData>(empty),[editing,setEditing]=useState<Detail|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState<string|Clash>(''),[confirm,setConfirm]=useState(false),[milestoneGoal,setMilestoneGoal]=useState<string|null>(null),[milestoneTitle,setMilestoneTitle]=useState('');
 const [milestoneEdit,setMilestoneEdit]=useState<{goal:Detail;milestone:Detail['milestones'][number]}|null>(null);
 // The add form stays open across saves so several items can be entered in a row.
 const [adding,setAdding]=useState(false);
 // The note typed for a new item. It leaves the form only when the item is saved or the person drops it, so a save that ends later reads it from the ref.
 const [note,setNote]=useState(''),[noteOpen,setNoteOpen]=useState(false),noteNow=useRef(''),refocus=useRef(false),hasNote=note.trim()!=='';
 // The item type, status filter and focused view come from the address.
 const routed=useRouteFocus(),listing=routed.focus?.view==='list'?routed.focus:null,kind:Kind=listing?.kind??'task',filter:PlannerStatus=listing?.status??'open';
 const changedElsewhere=useWhileShown(externalChanges),mutationLock=useRef(false),active=useRef<AbortController|null>(null),listReads=useRef(0);
 const [original,setOriginal]=useState<ReceiptLookup|null>(null),[recoveryMessage,setRecoveryMessage]=useState(''),[checking,setChecking]=useState(false);
 // When the answer to `original` was lost, and what it added, if it was an add.
 const lost=useRef<{at:number;add:Added|undefined}|null>(null),[addKeys]=useState(()=>createAddKeys());
 // What the planner held when a change was refused because someone else got there first.
 const [newer,setNewer]=useState<Detail|null>(null);
 const [listError,setListError]=useState(false),[unreached,setUnreached]=useState(false),[search,setSearch]=useState('');
 const focus=routed.focus?.view==='today'||routed.focus?.view==='day'||routed.focus?.view==='task'||routed.focus?.view==='goal'?routed.focus:null,focusKey=focus?workspaceHref('productivity',focus):null,today=useToday();
 const cursor=paged.kind===kind?paged.cursor:null,setCursor=(next:string|null)=>setPaged({kind,cursor:next});
 const listHref=(nextKind:Kind,status:PlannerStatus)=>workspaceHref('productivity',{view:'list',kind:nextKind,status})!;
 // The selected type keeps the current address, so choosing it again changes nothing.
 const kindHref=(tab:Kind)=>tab===kind?workspaceHref('productivity',listing??undefined)!:listHref(tab,'open');
 // A day or today view also lists that day's calendar events.
 const [calendar]=useState(()=>createCalendarClient()),events=useCalendar(routed.active&&(focus?.view==='day'||focus?.view==='today')?calendar:undefined);
 const [allListed,setAllListed]=useState(true),[loadedKey,setLoadedKey]=useState<string|null>(null);
 const target=useRef<HTMLLIElement>(null),top=useRef<HTMLDivElement>(null),shownFocus=useRef<string|null>(null);
 // Note text leaves the page while the planner is hidden. Unsaved text waits in memory.
 const {available:notesAvailable,noted,open:notes}=useSyncExternalStore(taskNotes?.subscribe??unwatched,taskNotes?.getSnapshot??noNotesYet),showNotes=taskNotes!==undefined&&routed.active;
 useEffect(()=>{if(!showNotes||!taskNotes)return;taskNotes.refresh();return taskNotes.retire;},[showNotes,taskNotes]);
 const state=admissionState??(readOnly?'read-only':'writable');
 const blocked=readOnly||busy||loading||listError||original!==null;
 // A second press just after a save must not act on what has come under the pointer.
 const rowsBlocked=useSettling(items.length?items:null)||blocked;
 // A focused view has its own list, so the page filters do not apply to it.
 const held=useRef<{key:string;scope:PlanScope}|null>(null);
 const plan=focus?focusPlan(items,focus,Date.now(),held.current?.key===focusKey?held.current.scope:null):null;
 const eventDate=focus?.view==='day'?focus.date:focus?.view==='today'?today:null;
 const dayEvents=eventDate===null?[]:events.data?.events.filter(event=>eventCoversDay(event,eventDate))??[],eventNotice=eventDate===null?null:calendarNotice(events);
 const upcoming=plan?.upcoming??[],alsoListed=dayEvents.length+upcoming.length>0;
 const wanted=search.trim().toLocaleLowerCase(),found=(...texts:readonly string[])=>texts.some(text=>text.toLocaleLowerCase().includes(wanted));
 const milestoneFound=(item:Detail)=>item.milestones.some(m=>found(m.title,plainTitle(m.title)));
 const visible=plan?plan.rows:items.filter(item=>(filter==='all'||item.status===filter)&&(!wanted||found(item.title,plainTitle(item.title),item.category??'')||milestoneFound(item)));
 // The server pages by id, not by date, so on a longer list a month can continue on another page.
 const partial=!focus&&(next!==null||cursor!==null);
 // Unsaved text whose item has left the list stays in reach above it.
 const stray=taskNotes&&showNotes&&(!loading||listError)?[...notes].filter(([id,note])=>!note.added&&unsaved(note)&&!visible.some(item=>item.id===id)):[];
 // The item is saved and its note is not. It stands beside the form, whatever the list shows.
 const waitingNotes=[...notes].filter(([,note])=>note.added==='waiting'),sendingNote=[...notes.values()].some(note=>note.added==='sending'),waitingBefore=useRef(0);
 const open=items.filter(item=>item.status==='open').length,complete=items.length-open;
 const titleRef=useRef<HTMLInputElement>(null),listed=useRef<readonly unknown[]>([]);
 const formOpen=adding||editing!==null,openedBy=useRef<string|null>(null);
 // Whether a form with typed text is on the page now. A save or look-up that ends later reads it then.
 const typedShown=useRef(false);typedShown.current=formOpen||milestoneGoal!==null&&visible.some(item=>item.id===milestoneGoal);
 const typedFields=({title,due,priority,category,repeat}:FormData)=>[title,due,priority,category?.trim()||null,repeat??null];
 useUnsavedText([formOpen?typedFields(form):null,milestoneTitle,note],[formOpen?typedFields(editing?formOf(editing):empty()):null,milestoneEdit?.milestone.title??'','']);
 // What is open now. The answer to a save arrives when its form may be closed, or another view shown.
 const openNow=useRef({form,editing,milestoneGoal,milestoneEdit});openNow.current={form,editing,milestoneGoal,milestoneEdit};
 const stillTyped=(id:string)=>editing?.id===id||milestoneGoal===id&&visible.some(item=>item.id===id);
 // The keyboard goes to the form, and back to the button that opened it unless it is already elsewhere.
 useEffect(()=>{
  if(formOpen){titleRef.current?.focus();return;}
  if(openedBy.current&&document.activeElement===document.body)document.getElementById(openedBy.current)?.focus();
  openedBy.current=null;
 },[adding,editing]);
 // The note field leaves with a capture, and a waiting note once it is saved, so the keyboard goes on to the form.
 useEffect(()=>{if(!refocus.current||blocked)return;refocus.current=false;if(document.activeElement===document.body)titleRef.current?.focus();},[blocked,noteOpen]);
 useEffect(()=>{
  const before=waitingBefore.current,now=waitingNotes.length;waitingBefore.current=now;
  if(now<before&&routed.active&&document.activeElement===document.body)(titleRef.current??document.getElementById(addButtonId))?.focus();
  if(now>before&&!routed.active)showProblem('A new item was saved, but its note was not.',{label:'Open the planner',run:()=>navigate(workspaceHref('productivity')!)});
 },[waitingNotes.length]);
 useEffect(()=>{setOriginal(null);setRecoveryMessage('');setChecking(false);setBusy(false);mutationLock.current=false;return()=>{active.current?.abort();active.current=null;}},[client]);
 useEffect(()=>{const controller=new AbortController();listReads.current++;setLoading(true);setListError(false);
  // Reloading the same view keeps its rows (actions stay disabled); another client, type or page never shows them.
  const view=[client,kind,cursor,focusKey];if(view.some((part,i)=>part!==listed.current[i])){setItems([]);setNext(null);}listed.current=view;
  const read:Promise<{items:readonly Detail[];nextCursor:string|null;complete:boolean}>=focus?loadFocused(client,controller.signal).then(all=>({items:all.items,nextCursor:null,complete:all.complete})):client.list(kind,cursor,controller.signal).then(page=>({...page,complete:true}));
  void read.then(page=>{if(!controller.signal.aborted){setItems(page.items);setNext(page.nextCursor);setAllListed(page.complete);setLoadedKey(focusKey);setLoading(false)}}).catch((error:unknown)=>{if(!controller.signal.aborted){setUnreached(noAnswer(error));setItems([]);setNext(null);setListError(true);setLoading(false)}});return()=>controller.abort()},[client,kind,cursor,focusKey,refresh,changedElsewhere]);
 useEffect(()=>{openedBy.current=null;if(!noteTyped())setAdding(false);reset();setError('');setSearch('')},[focusKey,kind]);
 // Remembered once the view has loaded; a reload of the address decides afresh.
 useEffect(()=>{if(focusKey===null)held.current=null;else if(plan&&!loading&&loadedKey===focusKey&&!plan.missing&&held.current?.key!==focusKey)held.current={key:focusKey,scope:plan.scope};},[focusKey,loadedKey,loading,plan?.missing]);
 // Brings the linked item into view once each time the view is opened.
 useEffect(()=>{if(!routed.active||focusKey===null){shownFocus.current=null;return;}if(loading||loadedKey!==focusKey||shownFocus.current===focusKey)return;shownFocus.current=focusKey;const node=target.current??top.current;node?.scrollIntoView({block:target.current?'center':'start'});target.current?.focus({preventScroll:true});},[routed.active,focusKey,loadedKey,loading]);
 function typeNote(text:string){noteNow.current=text;setNote(text);}
 function noteTyped(){return noteNow.current.trim()!=='';}
 // Asks before typed note text is dropped. False keeps everything as it is.
 function dropNote(){if(noteTyped()&&!window.confirm('Discard the unsaved note text?'))return false;typeNote('');setNoteOpen(false);return true;}
 // The new item is saved, so its note can follow under its id.
 function sendNote(id:string,title:string){const typed=noteNow.current;refocus.current=noteOpen||typed!=='';typeNote('');setNoteOpen(false);taskNotes?.add(id,title,typed);}
 // A new item with a typed note is kept: another save, page or view must not lose it.
 function reset(){if(!noteTyped())setForm(empty());setEditing(null);setConfirm(false);setMilestoneGoal(null);setMilestoneTitle('');setMilestoneEdit(null);setNewer(null)}
 function reload(){setCursor(null);setRefresh(x=>x+1)}
 // Shows a confirmed save from the server's own reply. The list is read again only when the
 // reply cannot say what this page now holds.
 function settle(ref:Omit<ReceiptLookup,'key'>,saved:Detail|undefined,before:number){
  const rest=items.filter(item=>item.id!==ref.id),added=ref.method==='POST',removing=ref.method==='DELETE';
  // A list read that began during the save may hold the older version, or another view.
  if(listReads.current!==before||!removing&&!saved||added&&(cursor!==null||focus)||removing&&!rest.length&&(cursor!==null||next!==null)){reload();return;}
  if(added&&saved){const last=items.at(-1);if(next===null||last&&saved.id<last.id)setItems([...items,saved].sort((a,b)=>a.id<b.id?-1:1));}
  else setItems(removing?rest:items.map(item=>saved&&item.id===saved.id?saved:item));
 }
 async function run(ref:Omit<ReceiptLookup,'key'>,action:(attempt:MutationAttempt)=>Promise<Receipt>,item?:Detail,success?:string,add?:Added){
  if(readOnly||loading||listError||mutationLock.current||original)return;const c=new AbortController(),key=add===undefined?crypto.randomUUID():addKeys.keyFor(add),before=listReads.current;active.current=c;
  mutationLock.current=true;setBusy(true);setError('');setRecoveryMessage('');setNewer(null);
  try{const reply:{item?:Detail}={};setOriginal({...ref,key});const receipt=await action({key,signal:c.signal,saved:stored=>{reply.item=stored;}});if(!receipt||Object.keys(receipt).length!==3||receipt.kind!==ref.kind||typeof receipt.id!=='string'||!receipt.id||receipt.id.length>128||/[^A-Za-z0-9_-]/.test(receipt.id)||(ref.id!==null&&receipt.id!==ref.id)||receipt.revision!==ref.expectedRevision)throw Error('UNAVAILABLE');
   if(!c.signal.aborted){setOriginal(null);if(add){addKeys.saved();sendNote(receipt.id,add[1].title);}reset();settle(ref,reply.item,before);if(success)showToast(success);}}
  catch(error){if(c.signal.aborted)return;
   // The list is read again on the same page, so that the item a milestone is typed under stays in view.
   if(item&&error instanceof WriteRefused&&error.reason==='changed'){setOriginal(null);const latest=await readNewer(client,item,c.signal);if(!c.signal.aborted){showClash(item,latest);if(latest===null)reload();else setRefresh(x=>x+1);}}
   // Read again, because a second delivery of this request may have saved it. A change stays on its page, so typed milestone text stays in view.
   else if(error instanceof WriteRefused&&(error.reason==='blocked'||error.reason==='full')){setOriginal(null);setError(error.reason==='full'?plannerFull(ref.kind):'The planner didn’t accept this change. Nothing was saved.');if(item)setRefresh(x=>x+1);else reload();}
   else if(error instanceof WriteRefused&&error.reason==='unreached'){setOriginal(null);setError('The server could not be reached, so nothing was saved.'+(typedShown.current?' What you typed is still here.':'')+' Try again.');}
   else{lost.current={at:steadyNow(),add};setOriginal({...ref,key});setError('We couldn’t confirm that your change was saved. Choose “Check whether it saved” before making another change.');reload();}}
  finally{if(active.current===c){active.current=null;mutationLock.current=false;setBusy(false);}}
 }
 // The server saved nothing, so nothing is unconfirmed: what was typed is kept, on top of the newer version.
 function showClash(item:Detail,latest:Detail|null|undefined){
  const {form,editing,milestoneGoal,milestoneEdit}=openNow.current,milestone=milestoneEdit?.goal.id===item.id?milestoneEdit.milestone.id:null;
  setError({id:item.id,kind:item.kind,found:latest===undefined?'unread':latest?'newer':'deleted'});
  if(latest===null){if(editing?.id===item.id||milestoneGoal===item.id)reset();return;}
  if(!latest)return;
  if(editing?.id===item.id){setForm(rebaseForm(form,editing,latest));setEditing(latest);}
  if(milestone!==null){const renaming=latest.milestones.find(m=>m.id===milestone);if(renaming)setMilestoneEdit({goal:latest,milestone:renaming});else{setMilestoneGoal(null);setMilestoneTitle('');setMilestoneEdit(null);}}
  setNewer(latest);
 }
 async function recoverOriginal(){
  if(!original||!client.reconcile||mutationLock.current)return;const c=new AbortController();active.current=c;mutationLock.current=true;setBusy(true);setChecking(true);setRecoveryMessage('');
  const {at,add}=lost.current??{at:steadyNow(),add:undefined};
  try{
   const found=await lookUpSave(client,original,at,c.signal,()=>setRecoveryMessage('Your change is not saved so far, but it could still arrive. This page checks once more by itself within half a minute.'));if(c.signal.aborted)return;
   if(found.state==='saved'){setOriginal(null);setRecoveryMessage('');if(add){addKeys.saved();sendNote(found.id,add[1].title);}showToast('Confirmed: your change was saved. The list is up to date.');setError('');reset();reload();refreshAdmission?.();}
   // It can no longer be stored, so nothing is unconfirmed. What was typed is kept, and the list is read again.
   else if(found.state==='not-saved'){setOriginal(null);setRecoveryMessage('');if(add)addKeys.notSaved(original.key,add,found.reserved);setError('Your change was not saved.'+(typedShown.current?' What you typed is still here.':'')+' Try again.');reload();refreshAdmission?.();}
   else setRecoveryMessage('We still can’t tell whether your change was saved. Nothing was sent again. Please check again before re-entering it.');}
  finally{if(active.current===c){active.current=null;mutationLock.current=false;setChecking(false);setBusy(false);}}
 }
 function createItem(k:Kind,value:FormData){void run({kind:k,method:'POST',id:null,expectedRevision:1},a=>client.create(k,value,a),undefined,undefined,[k,value])}
 function deleteItem(item:Detail){void run({kind:item.kind,method:'DELETE',id:item.id,expectedRevision:item.revision+1},a=>client.remove(item,a),item)}
 async function runMigration(action:()=>Promise<void>):Promise<boolean>{if(!migrationRecoveryReady||readOnly||loading||listError||mutationLock.current||original)return false;mutationLock.current=true;setBusy(true);setError('');try{await action();return true}finally{reset();reload();mutationLock.current=false;setBusy(false)}}
 function change(item:Detail,action:Action){void run({kind:item.kind,method:'PATCH',id:item.id,expectedRevision:item.revision+1},a=>client.change(item,action,a),item,action.op==='complete'&&item.repeat?'Marked done. A repeating task moves to its next date, or completes once its schedule has ended.':action.op==='complete'&&!focus&&filter==='open'?'Marked done. It is under Complete now.':undefined)}
 // A message from before the form opened must not speak of what is typed in it.
 function clearMessage(){setError('');setNewer(null)}
 function openMilestone(goal:Detail,milestone:Detail['milestones'][number]|null){clearMessage();setMilestoneGoal(goal.id);setMilestoneTitle(milestone?.title??'');setMilestoneEdit(milestone&&{goal,milestone})}
 function select(item:Detail){if(blocked||!dropNote())return;clearMessage();openedBy.current=editButtonId(item.id);setEditing(item);setForm(formOf(item))}
 function toggleNotes(notesOf:TaskNotes,{id,title}:Detail){
  const note=notes.get(id);
  if(note?.added)document.querySelector<HTMLElement>('#pd-note-'+id+' textarea')?.focus();else if(note)closeNote(notesOf,id);else notesOf.open(id,title);
 }
 // A focused view names its day already, so its strips have no month above them.
 const ItemHeading=focus?'h4':'h5';
 const icons=(item:Detail,name:string)=><div className="pd-strip-actions">
  {item.status==='open'?<PlannerIconButton icon="complete" action="Complete" name={name} disabled={rowsBlocked} onClick={()=>change(item,{op:'complete'})}/>
   :<PlannerIconButton icon="reopen" action="Reopen" name={name} disabled={rowsBlocked} onClick={()=>change(item,{op:'reopen'})}/>}
  <PlannerIconButton icon="edit" action="Edit" name={name} id={editButtonId(item.id)} disabled={blocked} onClick={()=>select(item)}/>
  {taskNotes&&<PlannerIconButton icon="note" action="Notes" name={name} id={noteToggleId(item.id)} aria-expanded={notes.has(item.id)} aria-controls={'pd-note-'+item.id} disabled={original!==null&&hasNote} onClick={()=>toggleNotes(taskNotes,item)}/>}
  <PlannerIconButton icon="delete" action="Delete" name={name} disabled={rowsBlocked} onClick={()=>{if(window.confirm(item.repeat?'Move this repeating task to deleted records? It will stop repeating.':'Move this item to deleted records?'))deleteItem(item)}}/>
 </div>;
 // Closed until asked for, so goals stay strips. A search that found a milestone, or a link to the goal, opens it.
 const milestones=(item:Detail)=><section aria-label="Milestones" className="pd-milestones"><details open={item.id===plan?.target||wanted!==''&&milestoneFound(item)}><summary><span>{item.milestones.length?`${item.milestones.filter(m=>m.done).length} of ${item.milestones.length} milestones complete`:'No milestones defined'}</span>{item.milestones.length>0&&<progress aria-hidden="true" value={item.milestones.filter(m=>m.done).length} max={item.milestones.length}/>}</summary>
  <ul>{item.milestones.map(m=><li key={m.id}><span className="pd-milestone"><label><input type="checkbox" aria-label={plainTitle(m.title)} checked={m.done} disabled={rowsBlocked} onChange={e=>change(item,{op:'milestone',id:m.id,title:m.title,done:e.target.checked})}/></label><span><FormattedTitle text={m.title}/></span></span><PlannerIconButton icon="edit" action="Rename milestone" name={plainTitle(m.title)} disabled={blocked} onClick={()=>openMilestone(item,m)}/><PlannerIconButton icon="delete" action="Remove milestone" name={plainTitle(m.title)} disabled={rowsBlocked} onClick={()=>{if(window.confirm('Remove this milestone?'))change(item,{op:'milestone-remove',id:m.id})}}/></li>)}</ul>
  {milestoneGoal===item.id?<form onSubmit={e=>{e.preventDefault();if(milestoneEdit&&(milestoneEdit.goal.id!==item.id||milestoneEdit.goal.revision!==item.revision)){showClash(milestoneEdit.goal,item);return;}const command=milestoneTitleCommand(milestoneTitle,milestoneEdit?.milestone??null,()=>crypto.randomUUID());if(!command){setError('Enter a changed milestone title of 1 to 200 characters.');return;}change(milestoneEdit?.goal??item,command)}}><label>Milestone title <input required maxLength={200} value={milestoneTitle} disabled={blocked} onChange={e=>setMilestoneTitle(e.target.value)}/></label><button type="submit" disabled={blocked}>{milestoneEdit?'Save milestone name':'Add milestone'}</button><button type="button" disabled={busy} onClick={()=>{setMilestoneGoal(null);setMilestoneTitle('');setMilestoneEdit(null);setNewer(null);if(!original)setError('')}}>Cancel</button></form>:<button type="button" disabled={blocked||item.milestones.length>=50} onClick={()=>openMilestone(item,null)}>Add milestone</button>}</details></section>;
 const strip=(item:Detail)=>{
  const name=plainTitle(item.title),overdue=item.status==='open'&&item.due!==null&&classifyDeadline(item.due,Date.now())==='overdue';
  const more=[...(item.repeat?[describeSeries(item.repeat)]:[]),...(focus?[item.kind==='task'?'Task':'Goal']:[]),...(item.category?[item.category]:[]),...(noted.has(item.id)?['Has a note']:[])];
  return <li key={item.kind+':'+item.id} className="pd-card pd-strip" data-status={item.status} data-overdue={overdue} {...(item.id===plan?.target?{ref:target,tabIndex:-1,'data-focus':true,'aria-current':true}:{})}>
   <div className="pd-strip-main"><ItemHeading className="pd-strip-title"><FormattedTitle text={item.title}/></ItemHeading>{more.length>0&&<p className="pd-muted">{item.repeat&&<span aria-hidden="true">↻ </span>}{more.join(' · ')}</p>}</div>
   {(item.due||item.status==='complete')&&<p className="pd-due">{overdue&&<strong>Overdue</strong>}{item.status==='complete'&&<span>{formatPlannerStatus(item.status)}</span>}{item.due&&<time dateTime={item.due}>{localDue(item.due)}</time>}</p>}
   <span className="pd-chip" data-priority={item.priority}>{formatPlannerPriority(item.priority)}</span>
   {icons(item,name)}
   {item.kind==='goal'&&milestones(item)}
   {scheduledReminders&&item.status==='open'&&item.due&&<div className="pd-actions"><button type="button" disabled={blocked||!confirm} onClick={()=>change(item,{op:'arm',confirmDuplicateRisk:true})}>Schedule in-app reminder</button></div>}
   {taskNotes&&showNotes&&notes.get(item.id)?.added===null&&<TaskNoteEditor notes={taskNotes} id={item.id} note={notes.get(item.id)!}/>}
  </li>;
 };
 return <section aria-label="Productivity" className="pcc-productivity"><header className="pd-heading"><div><span className="pd-overline">Your private planner</span><h2>Tasks and goals</h2><p className="pd-muted">Capture a thought, plan the next step, and keep track of progress.</p></div>{state!=='writable'&&<span className="pd-chip" role="status">{state==='checking'?'Checking access…':state==='read-only'?'View only':'Changes unavailable'}</span>}</header>{state==='read-only'&&<p role="status" className="pd-notice">You can view your saved items, but changes are turned off right now.</p>}{state==='unavailable'&&<p role="status" className="pd-notice">We couldn’t check whether changes can be saved. Choose Refresh to try again. Nothing will be changed in the meantime.</p>}<div className="pd-bar" hidden={!!focus}><div className="pd-segment" role="group" aria-label="Choose item type"><ViewLink href={kindHref('task')} selected={kind==='task'} disabled={busy}>Tasks</ViewLink><ViewLink href={kindHref('goal')} selected={kind==='goal'} disabled={busy}>Goals</ViewLink></div>{!formOpen&&<PlannerIconButton icon="add" action={kind==='task'?'Add task':'Add goal'} id={addButtonId} disabled={blocked} onClick={()=>{openedBy.current=addButtonId;setAdding(true);}}/>}</div>
 {listError&&unreached&&<p role="alert" className="pd-notice">The server could not be reached, so your planner could not be read. {formOpen?'What you typed is still here. ':''}<button type="button" onClick={()=>{reload();refreshAdmission?.();}}>Try again</button></p>}
 {formOpen&&<form className="pd-card pd-capture" onSubmit={event=>{event.preventDefault();if(blocked)return;
 const title=quickCaptureCommand(form.title);if(!title||form.category!==null&&(!form.category.trim()||/[\x00-\x1f\x7f]/.test(form.category))){setError('Enter a valid title and optional category.');return;}
 // Send repeat only when it is set, or to stop an existing schedule.
 const {repeat:chosen=null,...fields}=form,repeat=(editing?.kind??kind)==='task'?chosen:null,value={...fields,title:title.title,category:form.category?.trim()||null,...(repeat||editing?.repeat?{repeat}:{})};
 if(repeat&&(!value.due||!seriesFor(repeat,value.due,editing??undefined))){setError('A repeating task needs a due date, at least one weekday if weekly, and an end date no earlier than the due date.');return;}
 if(editing){if(value.title===editing.title&&value.due===editing.due&&value.priority===editing.priority&&value.category===editing.category&&repeat===(editing.repeat?ruleOf(editing.repeat):null)){setError('Nothing changed.');return;}change(editing,{op:'edit',...value});}else if(noteContent(note))createItem(kind,value)}}><fieldset disabled={blocked}><legend>{editing?'Edit item':kind==='task'?'Quick capture':'New goal'}</legend><p className="pd-muted">{editing?'Update the selected record.':kind==='task'?'Add a title and press Enter. Everything else is optional.':'Give this goal a clear next step.'}</p><label>Title <input ref={titleRef} required maxLength={200} placeholder={kind==='task'?'What needs doing?':'What do you want to achieve?'} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label><div className="pd-fields"><PlannerDueField value={form.due} disabled={blocked} change={due=>setForm(x=>({...x,due}))}/><label>Priority <select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value as Priority})}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label><PlannerCategoryField value={form.category} items={items.map(item=>item.category)} disabled={blocked} change={category=>setForm(x=>({...x,category}))}/>{(editing?.kind??kind)==='task'&&editing?.status!=='complete'&&<PlannerRepeatField value={form.repeat??null} due={form.due} disabled={blocked} change={repeat=>setForm(x=>({...x,repeat}))}/>}</div>{taskNotes&&!editing?<CaptureNote value={note} open={noteOpen&&showNotes} available={notesAvailable} change={typeNote} toggle={()=>{if(!noteOpen)setNoteOpen(true);else dropNote();}} checkAgain={taskNotes.refresh}/>:<p className="pd-muted">Titles can hold **bold**, `code` and [links](https://…).{taskNotes?' For a longer description, use Notes on the saved item.':''}</p>}</fieldset><div className="pd-actions"><button type="submit" className="pd-primary" disabled={blocked||!quickCaptureCommand(form.title)||!editing&&!noteContent(note)}>{editing?'Save changes':kind==='task'?'Capture task':'Create item'}</button>{editing?<button type="button" disabled={blocked} onClick={()=>{reset();setError('')}}>Cancel edit</button>:<button type="button" onClick={()=>{if(!dropNote())return;reset();setAdding(false)}}>Close</button>}</div></form>}
 {taskNotes&&showNotes&&waitingNotes.map(([id,note])=><section key={id} className="pd-card pd-waiting" aria-label="Note not saved yet"><h4>“{plainTitle(note.title)}” is saved, but its note is not yet</h4><p className="pd-muted">Don’t add it again. Only the note below still needs saving.</p><TaskNoteEditor notes={taskNotes} id={id} note={note}/></section>)}{sendingNote&&<p role="status" className="pd-notice">Saving the note…</p>}
 {busy&&!(checking&&recoveryMessage)&&<p role="status" className="pd-notice">{checking?'Checking…':'Saving…'}</p>}{error&&<p role="alert" className="pd-notice pd-error">{typeof error==='string'?error:clashText(error,stillTyped(error.id))}</p>}{newer&&<div className="pd-note-newer"><strong>Newer version</strong><p>{plainTitle(newer.title)}</p><p>{[formatPlannerStatus(newer.status),formatPlannerPriority(newer.priority),...(newer.due?[localDue(newer.due)]:[]),...(newer.repeat?[describeSeries(newer.repeat)]:[]),...(newer.category?[newer.category]:[]),...(newer.milestones.length?[`${newer.milestones.filter(m=>m.done).length} of ${newer.milestones.length} milestones complete`]:[])].join(' · ')}</p></div>}{original&&!busy&&<section aria-label="Unconfirmed change" className="pd-card pd-recovery"><p>Your last change may or may not have been saved.</p><details><summary>Technical details for recovery (keep private)</summary><p>{original.method} {original.kind} key: <code>{original.key}</code>{original.id?' · Record '+original.id:''} · Expected revision {original.expectedRevision}</p></details><button type="button" disabled={busy||!client.reconcile} onClick={()=>void recoverOriginal()}>Check whether it saved</button></section>}{recoveryMessage&&<p role="status" className="pd-notice">{recoveryMessage}</p>}<div className="pd-list-heading" ref={top}><div><h3>{plan?focusTitle(plan):kind==='task'?'Your tasks':'Your goals'}</h3>{focus&&<p><a href={workspaceHref('productivity')!}>All tasks and goals</a></p>}{!focus&&(!loading||items.length>0)&&!listError&&<p className="pd-muted">{open} open · {complete} complete on this page{loading?' · Updating…':''}</p>}</div><div className="pd-filters"><label hidden={!!focus}>Search this page <input type="search" maxLength={200} placeholder="Title or category" value={search} onChange={e=>setSearch(e.target.value)}/></label><label hidden={!!focus}>Status <select value={filter} onChange={e=>navigate(listHref(kind,e.target.value as PlannerStatus))}><option value="all">All</option><option value="open">Open</option><option value="complete">Complete</option></select></label><button type="button" disabled={busy||loading||state==='checking'} onClick={()=>{if(!original){setError('');setNewer(null);}reload();refreshAdmission?.();taskNotes?.refresh();}}>Refresh</button></div></div>{taskNotes&&stray.map(([id,note])=><section key={id} className="pd-card" aria-label="Unsaved note"><h4>Unsaved note for “{plainTitle(note.title)}”</h4><TaskNoteEditor notes={taskNotes} id={id} note={note}/></section>)}{plan&&!loading&&loadedKey===focusKey&&!listError&&(plan.missing&&allListed?<p role="status" className="pd-notice">That item is no longer in your planner.</p>:!allListed&&<p role="status" className="pd-notice">Your planner is too large to list here in full. Check All tasks and goals too.</p>)}{loading&&items.length===0?<div role="status" className="pd-card pd-loading"><span className="pd-skeleton"/><span className="pd-skeleton"/><p>Loading items…</p></div>:listError?<div role="alert" className="pd-card pd-empty"><h4>Items unavailable</h4><p>The current records could not be read. Refresh to try again; this is not an empty list.</p></div>:plan&&visible.length===0?alsoListed?null:<div className="pd-card pd-empty"><h4>{events.state==='loading'&&eventDate!==null?'Loading your calendar…':'Nothing open here.'}</h4></div>:items.length===0?<div className="pd-card pd-empty"><h4>No items on this page.</h4><p>{kind==='task'?'Use the + button above to add your first task.':'Use the + button above to add a goal, then add milestones as you go.'}</p></div>:visible.length===0?<p role="status" className="pd-notice">No items match these filters on this page.{next!==null&&' Your list has more than one page: press “Next page” below to see more.'}</p>:<>{partial&&<p className="pd-muted">Your list has more than one page. Each month shows only what is on this page.</p>}{focus?<ul className="pd-strips">{visible.map(strip)}</ul>:groupByMonth(visible).map(({month,rows},i)=><div key={month??'none'} className="pd-month"><h4 id={'pd-month-'+i}>{month??'No date'}</h4><ul className="pd-strips" aria-labelledby={'pd-month-'+i}>{rows.map(strip)}</ul></div>)}</>}{plan&&!listError&&upcoming.length>0&&<section className="pd-card" aria-label="Upcoming repeats"><h4>Upcoming repeats</h4><ul>{upcoming.map(item=><li key={item.id}><a href={workspaceHref('productivity',{view:item.kind,id:item.id})!}>{plainTitle(item.title)}</a> <span className="pd-muted">{item.repeat?describeSeries(item.repeat):''}</span></li>)}</ul></section>}{eventDate!==null&&(dayEvents.length>0||eventNotice)&&<section className="pd-card" aria-label="Calendar events"><h4>On your calendar</h4>{dayEvents.length>0&&<EventList events={dayEvents} date={eventDate}/>}{eventNotice&&<p className="calendar-notice" role="status">{eventNotice}</p>}</section>}
 {scheduledReminders?<label><input type="checkbox" checked={confirm} disabled={blocked} onChange={e=>setConfirm(e.target.checked)}/> I intend to schedule a reminder; reissuing may duplicate an earlier notification.</label>:<p className="pd-muted">Due dates appear in Notifications when enabled.</p>}<div className="pd-secondary" hidden={!!focus}><ProductivityMigrationPanel client={migrationClient} readOnly={readOnly||listError||original!==null} recoveryReady={migrationRecoveryReady} busy={busy||loading} runMutation={runMigration} {...(refreshAdmission?{onRecovered:refreshAdmission}:{})}/><details className="pd-card"><summary>Weekly and monthly review</summary>{!busy&&<WorkloadReviewPanel key={refresh} client={client}/>}</details></div>{next&&<button type="button" disabled={busy||loading} onClick={()=>{setCursor(next);reset()}}>Next page</button>}{cursor&&!focus&&<button type="button" disabled={busy||loading} onClick={()=>{setCursor(null);reset()}}>First page</button>}</section>
}
