import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {Detail,Receipt} from '../../../../api/src/modules/productivity/handler';
import type {Kind,Milestone} from '../../../../api/src/modules/productivity/domain';
import {noAnswer} from '../../core/scoped-read';
import {WriteRefused} from '../../core/scoped-write';
import {STEP_LIMIT,readNewer,type ProductivityClient,type FormData,type NewTask,type Action,type ReceiptLookup,type MutationAttempt} from './client';
import {createAddKeys,lookUpSave} from './save-lookup';
import {steadyNow} from '../../core/settle-write';
import {clashText,formOf,rebaseForm,type Clash} from './task-moves';
import {WorkloadReviewPanel} from './WorkloadReviewPanel';
import {milestoneTitleCommand} from './milestone-title';
import {ProductivityMigrationPanel} from './ProductivityMigrationPanel';
import {TaskNoteEditor,closeNote,noteToggleId} from './TaskNoteEditor';
import {AddTaskForm,TaskFields,checkedFields,sameFields,type AddTaskHandle} from './TaskForm';
import {AddChecklist,TaskChecklist,addStepId,checklistId,renameStepId,stepId,stepTitleId,stepsDone,type StepEntry} from './TaskChecklist';
import {unsaved,type TaskNotes,type TaskNotesState} from './task-note-client';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {FormattedTitle} from '../../core/FormattedText';
import './productivity.css';
import {showProblem,showToast} from '../../core/toast-store';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {describeSeries} from '../../../../../packages/shared-core/recurrence';
import {plannerFull,formatPlannerDeadline as localDue,formatPlannerStatus,formatPlannerPriority,groupByMonth} from './planner-presentation';
import {PlannerIconButton} from './PlannerIconButton';
import {FIRST_PAGE,byId,focusPlan,loadFocused,loadPage,type FocusedPlan,type PlanScope,type PlannerPlace} from './planner-focus';
import {createCalendarClient,useCalendar} from '../calendar/calendar-client';
import {calendarNotice,EventList} from '../calendar/CalendarViews';
import {eventCoversDay} from '../../../../../packages/shared-core/calendar';
import {classifyDeadline,indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import {navigate,useRouteFocus,useWhileShown} from '../workspace/route-focus';
import {useSettling} from '../../core/use-settling';
import {useToday} from '../../core/use-today';
import {workspaceHref,type PlannerStatus} from '../workspace/workspace-navigation';
const longDay=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const focusTitle=({scope}:FocusedPlan<unknown>)=>scope.view==='today'?'Due today and overdue':scope.view==='day'?'Due on '+longDay.format(new Date(scope.date+'T00:00:00Z')):'Selected task';
const noNotes:TaskNotesState={available:null,noted:new Set(),open:new Map()},unwatched=()=>()=>{},noNotesYet=()=>noNotes;
const addButtonId='pd-add',editButtonId=(id:string)=>'pd-edit-'+id;
const empty=():FormData=>({title:'',due:null,priority:'normal',category:null});

// A new task on its way. `settled` gets its id once it is surely saved, or null once it surely is not.
type Added=Readonly<{task:NewTask;settled:(id:string|null)=>void}>;
type AdmissionState='checking'|'writable'|'read-only'|'unavailable';
// CRUD admission alone does not establish verified migration recovery.
export function ProductivityPanel({client,migrationClient=client,readOnly=false,migrationRecoveryReady=false,scheduledReminders=true,refreshAdmission,admissionState,externalChanges=0,taskNotes}:{client:ProductivityClient;migrationClient?:ProductivityClient;readOnly?:boolean;migrationRecoveryReady?:boolean;scheduledReminders?:boolean;refreshAdmission?:()=>void;admissionState?:AdmissionState;externalChanges?:number;taskNotes?:TaskNotes}){
 const [items,setItems]=useState<readonly Detail[]>([]),[place,setPlace]=useState(FIRST_PAGE),[next,setNext]=useState<PlannerPlace|null>(null),[refresh,setRefresh]=useState(0),[form,setForm]=useState<FormData>(empty),[editing,setEditing]=useState<Detail|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState<string|Clash>(''),[confirm,setConfirm]=useState(false),[entry,setEntry]=useState<StepEntry|null>(null);
 // The add form stays open across saves so several items can be entered in a row.
 const [adding,setAdding]=useState(false);
 // Only the form knows what is typed in it. `noteWaits`: the new task that is being saved has a note.
 const addForm=useRef<AddTaskHandle>(null),[noteWaits,setNoteWaits]=useState(false);
 // The status filter and focused view come from the address.
 const routed=useRouteFocus(),listing=routed.focus?.view==='list'?routed.focus:null,filter:PlannerStatus=listing?.status??'open';
 const changedElsewhere=useWhileShown(externalChanges),mutationLock=useRef(false),active=useRef<AbortController|null>(null),listReads=useRef(0);
 const [original,setOriginal]=useState<ReceiptLookup|null>(null),[recoveryMessage,setRecoveryMessage]=useState(''),[checking,setChecking]=useState(false);
 // When the answer to `original` was lost, and what it added, if it was an add.
 const lost=useRef<{at:number;add:Added|undefined}|null>(null),[addKeys]=useState(()=>createAddKeys());
 // What the planner held when a change was refused because someone else got there first.
 const [newer,setNewer]=useState<Detail|null>(null);
 const [listError,setListError]=useState(false),[unreached,setUnreached]=useState(false),[search,setSearch]=useState('');
 const focus=routed.focus?.view==='today'||routed.focus?.view==='day'||routed.focus?.view==='task'||routed.focus?.view==='goal'?routed.focus:null,focusKey=focus?workspaceHref('productivity',focus):null,today=useToday();
 const listHref=(status:PlannerStatus)=>workspaceHref('productivity',{view:'list',status})!;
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
 const stepFound=(item:Detail)=>item.milestones.some(m=>found(m.title,plainTitle(m.title)));
 const visible=plan?plan.rows:items.filter(item=>(filter==='all'||item.status===filter)&&(!wanted||found(item.title,plainTitle(item.title),item.category??'')||stepFound(item)));
 // The server pages by id, not by date, so on a longer list a month can continue on another page.
 const partial=!focus&&(next!==null||place!==FIRST_PAGE);
 // Unsaved text whose item has left the list stays in reach above it.
 const stray=taskNotes&&showNotes&&(!loading||listError)?[...notes].filter(([id,note])=>!note.added&&unsaved(note)&&!visible.some(item=>item.id===id)):[];
 // The item is saved and its note is not. It stands beside the form, whatever the list shows.
 const waitingNotes=[...notes].filter(([,note])=>note.added==='waiting'),sendingNote=[...notes.values()].some(note=>note.added==='sending'),waitingBefore=useRef(0);
 const open=items.filter(item=>item.status==='open').length,complete=items.length-open;
 const titleRef=useRef<HTMLInputElement>(null),listed=useRef<readonly unknown[]>([]);
 const formOpen=adding||editing!==null,openedBy=useRef<string|null>(null);
 // Whether a form with typed text is on the page now. A save or look-up that ends later reads it then.
 const typedShown=useRef(false);typedShown.current=formOpen||entry!==null&&visible.some(item=>item.id===entry.item.id);
 const typedFields=({title,due,priority,category,repeat}:FormData)=>[title,due,priority,category?.trim()||null,repeat??null];
 useUnsavedText([editing?typedFields(form):null,entry?.title??''],[editing?typedFields(formOf(editing)):null,entry?.step?.title??'']);
 // What is open now. The answer to a save arrives when its form may be closed, or another view shown.
 const openNow=useRef({form,editing,entry});openNow.current={form,editing,entry};
 const stillTyped=(id:string)=>editing?.id===id||entry?.item.id===id&&visible.some(item=>item.id===id);
 // The keyboard goes to the form, and back to the button that opened it unless it is already elsewhere.
 useEffect(()=>{
  if(editing)titleRef.current?.focus();
  if(formOpen)return;
  if(openedBy.current&&document.activeElement===document.body)document.getElementById(openedBy.current)?.focus();
  openedBy.current=null;
 },[adding,editing]);
 // A button that is pressed is off during its save, and may be gone after it. The keyboard goes on from here, unless it
 // is already elsewhere. `always`: a field that was just asked for.
 const goOn=useRef<Readonly<{id:string;always?:boolean}>|null>(null);
 useEffect(()=>{
  const to=goOn.current;if(!to)return;
  if(!to.always&&document.activeElement!==document.body){if(!busy)goOn.current=null;return;}
  const node=document.getElementById(to.id);if(!node||node.matches(':disabled'))return;
  goOn.current=null;node.focus();
 });
 useEffect(()=>{
  const before=waitingBefore.current,now=waitingNotes.length;waitingBefore.current=now;
  if(now<before&&routed.active&&document.activeElement===document.body)(titleRef.current??addForm.current??document.getElementById(addButtonId))?.focus();
  if(now>before&&!routed.active)showProblem('A new task was saved, but its note was not.',{label:'Open the planner',run:()=>navigate(workspaceHref('productivity')!)});
 },[waitingNotes.length]);
 useEffect(()=>{setOriginal(null);setRecoveryMessage('');setChecking(false);setBusy(false);mutationLock.current=false;return()=>{active.current?.abort();active.current=null;}},[client]);
 useEffect(()=>{const controller=new AbortController();listReads.current++;setLoading(true);setListError(false);
  // Reloading the same view keeps its rows (actions stay disabled); another client or page never shows them.
  const view=[client,place,focusKey];if(view.some((part,i)=>part!==listed.current[i])){setItems([]);setNext(null);}listed.current=view;
  const read:Promise<{items:readonly Detail[];next:PlannerPlace|null;complete:boolean}>=focus?loadFocused(client,controller.signal).then(all=>({...all,next:null})):loadPage(client,place,controller.signal).then(page=>({...page,complete:true}));
  void read.then(page=>{if(!controller.signal.aborted){setItems(page.items);setNext(page.next);setAllListed(page.complete);setLoadedKey(focusKey);setLoading(false)}}).catch((error:unknown)=>{if(!controller.signal.aborted){setUnreached(noAnswer(error));setItems([]);setNext(null);setListError(true);setLoading(false)}});return()=>controller.abort()},[client,place,focusKey,refresh,changedElsewhere]);
 // A new task with typed steps or a note is kept: another view must not lose it.
 useEffect(()=>{openedBy.current=null;if(!addForm.current?.holds())setAdding(false);reset();setError('');setSearch('')},[focusKey]);
 // Remembered once the view has loaded; a reload of the address decides afresh.
 useEffect(()=>{if(focusKey===null)held.current=null;else if(plan&&!loading&&loadedKey===focusKey&&!plan.missing&&held.current?.key!==focusKey)held.current={key:focusKey,scope:plan.scope};},[focusKey,loadedKey,loading,plan?.missing]);
 // Brings the linked item into view once each time the view is opened.
 useEffect(()=>{if(!routed.active||focusKey===null){shownFocus.current=null;return;}if(loading||loadedKey!==focusKey||shownFocus.current===focusKey)return;shownFocus.current=focusKey;const node=target.current??top.current;node?.scrollIntoView({block:target.current?'center':'start'});target.current?.focus({preventScroll:true});},[routed.active,focusKey,loadedKey,loading]);
 function reset(){setForm(empty());setEditing(null);setConfirm(false);setEntry(null);setNewer(null)}
 function reload(){setPlace(FIRST_PAGE);setRefresh(x=>x+1)}
 // The new task is saved, so its note can follow under its id.
 function added({id,title,note}:Readonly<{id:string;title:string;note:string}>){taskNotes?.add(id,title,note);}
 // Closes what a confirmed save was about. What is typed for another task, or as another step, stays.
 function finish({id}:Omit<ReceiptLookup,'key'>,saved:Detail|undefined,step:boolean){
  const {editing,entry}=openNow.current;setConfirm(false);setNewer(null);
  if(editing&&editing.id===id){setForm(empty());setEditing(null);}
  if(!entry||entry.item.id!==id)return;
  if(step&&saved&&!entry.step&&saved.milestones.length<STEP_LIMIT){goOn.current={id:stepTitleId(saved.id)};setEntry({item:saved,step:null,title:''});}
  // Completed or reopened, the task may leave the list, and its open field with it.
  else if(step||!saved||saved.status!==entry.item.status||entry.step&&!saved.milestones.some(x=>x.id===entry.step?.id)){if(step)goOn.current={id:entry.step?renameStepId(entry.item.id,entry.step.id):checklistId(entry.item.id)};setEntry(null);}
  else setEntry({...entry,item:saved});
 }
 // Shows a confirmed save from the server's own reply. The list is read again only when the
 // reply cannot say what this page now holds.
 function settle(ref:Omit<ReceiptLookup,'key'>,saved:Detail|undefined,before:number){
  const rest=items.filter(item=>item.id!==ref.id),added=ref.method==='POST',removing=ref.method==='DELETE';
  // A list read that began during the save may hold the older version, or another view.
  if(listReads.current!==before||!removing&&!saved||added&&(place!==FIRST_PAGE||focus)||removing&&!rest.length&&(place!==FIRST_PAGE||next!==null)){reload();return;}
  // The server pages each kind by id, so a later id may belong to a page that is not shown.
  if(added&&saved){const last=items.filter(item=>item.kind===saved.kind).at(-1);if(next?.[saved.kind]===undefined||last&&saved.id<last.id)setItems([...items,saved].sort(byId));}
  else setItems(removing?rest:items.map(item=>saved&&item.id===saved.id?saved:item));
 }
 async function run(ref:Omit<ReceiptLookup,'key'>,action:(attempt:MutationAttempt)=>Promise<Receipt>,{item,success,add,step=false}:Readonly<{item?:Detail;success?:string|undefined;add?:Added;step?:boolean}>){
  if(readOnly||loading||listError||mutationLock.current||original){add?.settled(null);return;}const c=new AbortController(),key=add===undefined?crypto.randomUUID():addKeys.keyFor(add.task),before=listReads.current;active.current=c;
  mutationLock.current=true;setBusy(true);setError('');setRecoveryMessage('');setNewer(null);
  try{const reply:{item?:Detail}={};setOriginal({...ref,key});const receipt=await action({key,signal:c.signal,saved:stored=>{reply.item=stored;}});if(!receipt||Object.keys(receipt).length!==3||receipt.kind!==ref.kind||typeof receipt.id!=='string'||!receipt.id||receipt.id.length>128||/[^A-Za-z0-9_-]/.test(receipt.id)||(ref.id!==null&&receipt.id!==ref.id)||receipt.revision!==ref.expectedRevision)throw Error('UNAVAILABLE');
   if(!c.signal.aborted){setOriginal(null);if(add){addKeys.saved();add.settled(receipt.id);}finish(ref,reply.item,step);settle(ref,reply.item,before);if(success)showToast(success);}}
  catch(error){if(c.signal.aborted)return;
   // The list is read again on the same page, so that the task a step is typed under stays in view.
   if(item&&error instanceof WriteRefused&&error.reason==='changed'){setOriginal(null);const latest=await readNewer(client,item,c.signal);if(!c.signal.aborted){showClash(item,latest);if(latest===null)reload();else setRefresh(x=>x+1);}}
   // Read again, because a second delivery of this request may have saved it. A change stays on its page, so a typed step stays in view.
   else if(error instanceof WriteRefused&&(error.reason==='blocked'||error.reason==='full')){setOriginal(null);add?.settled(null);setError(error.reason==='full'?plannerFull(ref.kind):'The planner didn’t accept this change. Nothing was saved.');if(item)setRefresh(x=>x+1);else reload();}
   else if(error instanceof WriteRefused&&error.reason==='unreached'){setOriginal(null);add?.settled(null);setError('The server could not be reached, so nothing was saved.'+(typedShown.current?' What you typed is still here.':'')+' Try again.');}
   else{lost.current={at:steadyNow(),add};setOriginal({...ref,key});setError('We couldn’t confirm that your change was saved. Choose “Check whether it saved” before making another change.');reload();}}
  finally{if(active.current===c){active.current=null;mutationLock.current=false;setBusy(false);}}
 }
 // The server saved nothing, so nothing is unconfirmed: what was typed is kept, on top of the newer version.
 function showClash(item:Detail,latest:Detail|null|undefined){
  const {form,editing,entry}=openNow.current;
  setError({id:item.id,kind:item.kind,found:latest===undefined?'unread':latest?'newer':'deleted'});
  if(latest===null){if(editing?.id===item.id){setForm(empty());setEditing(null);}if(entry?.item.id===item.id)setEntry(null);setNewer(null);return;}
  if(!latest)return;
  if(editing?.id===item.id){setForm(rebaseForm(form,editing,latest));setEditing(latest);}
  if(entry?.item.id===item.id){const step=entry.step&&latest.milestones.find(x=>x.id===entry.step?.id);setEntry(step===undefined?null:{...entry,item:latest,step});}
  setNewer(latest);
 }
 async function recoverOriginal(){
  if(!original||!client.reconcile||mutationLock.current)return;const c=new AbortController();active.current=c;mutationLock.current=true;setBusy(true);setChecking(true);setRecoveryMessage('');
  const {at,add}=lost.current??{at:steadyNow(),add:undefined};
  try{
   const found=await lookUpSave(client,original,at,c.signal,()=>setRecoveryMessage('Your change is not saved so far, but it could still arrive. This page checks once more by itself within half a minute.'));if(c.signal.aborted)return;
   if(found.state==='saved'){setOriginal(null);setRecoveryMessage('');if(add){addKeys.saved();add.settled(found.id);}showToast('Confirmed: your change was saved. The list is up to date.');setError('');reset();reload();refreshAdmission?.();}
   // It can no longer be stored, so nothing is unconfirmed. What was typed is kept, and the list is read again.
   else if(found.state==='not-saved'){setOriginal(null);setRecoveryMessage('');if(add){addKeys.notSaved(original.key,add.task,found.reserved);add.settled(null);}setError('Your change was not saved.'+(typedShown.current?' What you typed is still here.':'')+' Try again.');reload();refreshAdmission?.();}
   else setRecoveryMessage('We still can’t tell whether your change was saved. Nothing was sent again. Please check again before re-entering it.');}
  finally{if(active.current===c){active.current=null;mutationLock.current=false;setChecking(false);setBusy(false);}}
 }
 // New items are always tasks. Everything else keeps the kind it is stored with.
 const saveNew=(task:NewTask,withNote:boolean)=>new Promise<string|null>(settled=>{setNoteWaits(withNote);void run({kind:'task',method:'POST',id:null,expectedRevision:1},a=>client.create('task',task,a),{add:{task,settled}});});
 function deleteItem(item:Detail){void run({kind:item.kind,method:'DELETE',id:item.id,expectedRevision:item.revision+1},a=>client.remove(item,a),{item})}
 async function runMigration(action:()=>Promise<void>):Promise<boolean>{if(!migrationRecoveryReady||readOnly||loading||listError||mutationLock.current||original)return false;mutationLock.current=true;setBusy(true);setError('');try{await action();return true}finally{reset();reload();mutationLock.current=false;setBusy(false)}}
 function change(item:Detail,action:Action,step=false){void run({kind:item.kind,method:'PATCH',id:item.id,expectedRevision:item.revision+1},a=>client.change(item,action,a),{item,step,success:action.op==='complete'&&item.repeat?'Marked done. A repeating task moves to its next date'+(item.milestones.length?', with its steps unticked':'')+', or completes once its schedule has ended.':action.op==='complete'&&!focus&&filter==='open'?'Marked done. It is under Complete now.':undefined})}
 // A message from before the form opened must not speak of what is typed in it.
 function clearMessage(){setError('');setNewer(null)}
 function beginStep(item:Detail,step:Milestone|null){
  if(entry&&entry.title.trim()!==(entry.step?.title??'')&&(entry.item.id!==item.id||entry.step?.id!==step?.id)&&!window.confirm('Discard the step you typed?'))return;
  clearMessage();goOn.current={id:stepTitleId(item.id),always:true};setEntry({item,step,title:step?.title??''});
 }
 function cancelStep(){if(entry)goOn.current={id:entry.step?renameStepId(entry.item.id,entry.step.id):entry.item.milestones.length?addStepId(entry.item.id):checklistId(entry.item.id)};setEntry(null);setNewer(null);if(!original)setError('');}
 function submitStep(item:Detail){
  if(!entry)return;
  if(entry.step&&entry.item.revision!==item.revision){showClash(entry.item,item);return;}
  const command=milestoneTitleCommand(entry.title,entry.step,()=>crypto.randomUUID());
  if(!command){setError('Enter a '+(entry.step?'changed ':'')+'step name of 1 to 200 characters.');return;}
  change(entry.step?entry.item:item,command,true);
 }
 function changeStep(item:Detail,action:Action){
  if(action.op==='milestone')goOn.current={id:stepId(item.id,action.id)};else if(action.op==='milestone-remove')goOn.current={id:checklistId(item.id)};
  change(item,action);
 }
 function select(item:Detail){if(blocked||addForm.current?.drop()===false)return;clearMessage();setAdding(false);openedBy.current=editButtonId(item.id);setEditing(item);setForm(formOf(item))}
 function saveEdit(){
  if(!editing||blocked)return;
  const value=checkedFields(form,editing);if(typeof value==='string'){setError(value);return;}
  if(sameFields(value,editing)){setError('Nothing changed.');return;}
  change(editing,{op:'edit',...value});
 }
 function toggleNotes(notesOf:TaskNotes,{id,title}:Detail){
  const note=notes.get(id);
  if(note?.added)document.querySelector<HTMLElement>('#pd-note-'+id+' textarea')?.focus();else if(note)closeNote(notesOf,id);else notesOf.open(id,title);
 }
 // A focused view names its day already, so its strips have no month above them.
 const ItemHeading=focus?'h4':'h5';
 const icons=(item:Detail,name:string)=><div className="pd-strip-actions">
  {item.status==='open'&&item.milestones.length===0&&<AddChecklist item={item.id} name={name} typing={entry?.item.id===item.id} disabled={blocked} onClick={()=>{if(entry?.item.id===item.id)cancelStep();else beginStep(item,null);}}/>}
  {item.status==='open'?<PlannerIconButton icon="complete" action="Complete" name={name} disabled={rowsBlocked} onClick={()=>change(item,{op:'complete'})}/>
   :<PlannerIconButton icon="reopen" action="Reopen" name={name} disabled={rowsBlocked} onClick={()=>change(item,{op:'reopen'})}/>}
  <PlannerIconButton icon="edit" action="Edit" name={name} id={editButtonId(item.id)} disabled={blocked} onClick={()=>select(item)}/>
  {taskNotes&&<PlannerIconButton icon="note" action="Notes" name={name} id={noteToggleId(item.id)} aria-expanded={notes.has(item.id)} aria-controls={'pd-note-'+item.id} disabled={original!==null&&original.id===null&&noteWaits} onClick={()=>toggleNotes(taskNotes,item)}/>}
  <PlannerIconButton icon="delete" action="Delete" name={name} disabled={rowsBlocked} onClick={()=>{if(window.confirm(item.repeat?'Move this repeating task to deleted records? It will stop repeating.':'Move this item to deleted records?'))deleteItem(item)}}/>
 </div>;
 const strip=(item:Detail)=>{
  const name=plainTitle(item.title),overdue=item.status==='open'&&item.due!==null&&classifyDeadline(item.due,Date.now())==='overdue';
  const more=[...(item.repeat?[describeSeries(item.repeat)]:[]),...(item.category?[item.category]:[]),...(noted.has(item.id)?['Has a note']:[])];
  return <li key={item.kind+':'+item.id} className="pd-card pd-strip" data-status={item.status} data-overdue={overdue} {...(item.id===plan?.target?{ref:target,tabIndex:-1,'data-focus':true,'aria-current':true}:{})}>
   <div className="pd-strip-main"><ItemHeading className="pd-strip-title"><FormattedTitle text={item.title}/></ItemHeading>{more.length>0&&<p className="pd-muted">{item.repeat&&<span aria-hidden="true">↻ </span>}{more.join(' · ')}</p>}</div>
   {(item.due||item.status==='complete')&&<p className="pd-due">{overdue&&<strong>Overdue</strong>}{item.status==='complete'&&<span>{formatPlannerStatus(item.status)}</span>}{item.due&&<time dateTime={item.due}>{localDue(item.due)}</time>}</p>}
   <span className="pd-chip" data-priority={item.priority}>{formatPlannerPriority(item.priority)}</span>
   {icons(item,name)}
   {(item.milestones.length>0||entry?.item.id===item.id)&&<TaskChecklist item={item} entry={entry?.item.id===item.id?entry:null} reveal={item.id===plan?.target||wanted!==''&&stepFound(item)} blocked={blocked} rowsBlocked={rowsBlocked} busy={busy} change={action=>changeStep(item,action)} begin={step=>beginStep(item,step)} type={title=>setEntry(x=>x&&{...x,title})} submit={()=>submitStep(item)} cancel={cancelStep}/>}
   {scheduledReminders&&item.status==='open'&&item.due&&<div className="pd-actions"><button type="button" disabled={blocked||!confirm} onClick={()=>change(item,{op:'arm',confirmDuplicateRisk:true})}>Schedule in-app reminder</button></div>}
   {taskNotes&&showNotes&&notes.get(item.id)?.added===null&&<TaskNoteEditor notes={taskNotes} id={item.id} note={notes.get(item.id)!}/>}
  </li>;
 };
 return <section aria-label="Productivity" className="pcc-productivity"><header className="pd-heading"><div><span className="pd-overline">Your private planner</span><h2>Tasks</h2><p className="pd-muted">Capture a thought, plan the next step, and keep track of progress.</p></div>{state!=='writable'&&<span className="pd-chip" role="status">{state==='checking'?'Checking access…':state==='read-only'?'View only':'Changes unavailable'}</span>}{!focus&&!formOpen&&<PlannerIconButton icon="add" action="Add task" id={addButtonId} disabled={blocked} onClick={()=>{clearMessage();openedBy.current=addButtonId;setAdding(true);}}/>}</header>{state==='read-only'&&<p role="status" className="pd-notice">You can view your saved items, but changes are turned off right now.</p>}{state==='unavailable'&&<p role="status" className="pd-notice">We couldn’t check whether changes can be saved. Choose Refresh to try again. Nothing will be changed in the meantime.</p>}
 {listError&&unreached&&<p role="alert" className="pd-notice">The server could not be reached, so your planner could not be read. {formOpen?'What you typed is still here. ':''}<button type="button" onClick={()=>{reload();refreshAdmission?.();}}>Try again</button></p>}
 {editing&&<form className="pd-card pd-capture" onSubmit={event=>{event.preventDefault();saveEdit();}}><fieldset disabled={blocked}><legend>Edit task</legend><p className="pd-muted">Update the selected task.</p>
  {/* The server repeats only what is stored as a task. */}
  <TaskFields titleRef={titleRef} form={form} change={change=>setForm(x=>({...x,...change}))} disabled={blocked} categories={items.map(item=>item.category)} repeats={editing.kind==='task'&&editing.status!=='complete'}/>
  <p className="pd-muted">Titles can hold **bold**, `code` and [links](https://…).{taskNotes?' For a longer description, use Notes on the saved task.':''}</p></fieldset><div className="pd-actions"><button type="submit" className="pd-primary" disabled={blocked||!form.title.trim()}>Save changes</button><button type="button" disabled={blocked} onClick={()=>{setForm(empty());setEditing(null);setNewer(null);setError('');}}>Cancel edit</button></div></form>}
 {adding&&!editing&&<AddTaskForm ref={addForm} categories={items.map(item=>item.category)} disabled={blocked} save={saveNew} onSaved={added} onClose={()=>setAdding(false)} notes={taskNotes&&{available:notesAvailable,shown:showNotes,checkAgain:taskNotes.refresh}}/>}
 {taskNotes&&showNotes&&waitingNotes.map(([id,note])=><section key={id} className="pd-card pd-waiting" aria-label="Note not saved yet"><h4>“{plainTitle(note.title)}” is saved, but its note is not yet</h4><p className="pd-muted">Don’t add it again. Only the note below still needs saving.</p><TaskNoteEditor notes={taskNotes} id={id} note={note}/></section>)}{sendingNote&&<p role="status" className="pd-notice">Saving the note…</p>}
 {busy&&!(checking&&recoveryMessage)&&<p role="status" className="pd-notice">{checking?'Checking…':'Saving…'}</p>}{error&&<p role="alert" className="pd-notice pd-error">{typeof error==='string'?error:clashText(error,stillTyped(error.id))}</p>}{newer&&<div className="pd-note-newer"><strong>Newer version</strong><p>{plainTitle(newer.title)}</p><p>{[formatPlannerStatus(newer.status),formatPlannerPriority(newer.priority),...(newer.due?[localDue(newer.due)]:[]),...(newer.repeat?[describeSeries(newer.repeat)]:[]),...(newer.category?[newer.category]:[]),...(newer.milestones.length?[stepsDone(newer)]:[])].join(' · ')}</p></div>}{original&&!busy&&<section aria-label="Unconfirmed change" className="pd-card pd-recovery"><p>Your last change may or may not have been saved.</p><details><summary>Technical details for recovery (keep private)</summary><p>{original.method} {original.kind} key: <code>{original.key}</code>{original.id?' · Record '+original.id:''} · Expected revision {original.expectedRevision}</p></details><button type="button" disabled={busy||!client.reconcile} onClick={()=>void recoverOriginal()}>Check whether it saved</button></section>}{recoveryMessage&&<p role="status" className="pd-notice">{recoveryMessage}</p>}<div className="pd-list-heading" ref={top}><div><h3>{plan?focusTitle(plan):'Your tasks'}</h3>{focus&&<p><a href={workspaceHref('productivity')!}>All tasks</a></p>}{!focus&&(!loading||items.length>0)&&!listError&&<p className="pd-muted">{open} open · {complete} complete on this page{loading?' · Updating…':''}</p>}</div><div className="pd-filters"><label hidden={!!focus}>Search this page <input type="search" maxLength={200} placeholder="Title, category or step" value={search} onChange={e=>setSearch(e.target.value)}/></label><label hidden={!!focus}>Status <select value={filter} onChange={e=>navigate(listHref(e.target.value as PlannerStatus))}><option value="all">All</option><option value="open">Open</option><option value="complete">Complete</option></select></label><button type="button" disabled={busy||loading||state==='checking'} onClick={()=>{if(!original){setError('');setNewer(null);}reload();refreshAdmission?.();taskNotes?.refresh();}}>Refresh</button></div></div>{taskNotes&&stray.map(([id,note])=><section key={id} className="pd-card" aria-label="Unsaved note"><h4>Unsaved note for “{plainTitle(note.title)}”</h4><TaskNoteEditor notes={taskNotes} id={id} note={note}/></section>)}{plan&&!loading&&loadedKey===focusKey&&!listError&&(plan.missing&&allListed?<p role="status" className="pd-notice">That task is no longer in your planner.</p>:!allListed&&<p role="status" className="pd-notice">Your planner is too large to list here in full. Check All tasks too.</p>)}{loading&&items.length===0?<div role="status" className="pd-card pd-loading"><span className="pd-skeleton"/><span className="pd-skeleton"/><p>Loading tasks…</p></div>:listError?<div role="alert" className="pd-card pd-empty"><h4>Tasks unavailable</h4><p>The current records could not be read. Refresh to try again; this is not an empty list.</p></div>:plan&&visible.length===0?alsoListed?null:<div className="pd-card pd-empty"><h4>{events.state==='loading'&&eventDate!==null?'Loading your calendar…':'Nothing open here.'}</h4></div>:items.length===0?<div className="pd-card pd-empty"><h4>No tasks on this page.</h4><p>Use the + button above to add your first task.</p></div>:visible.length===0?<p role="status" className="pd-notice">No tasks match these filters on this page.{next!==null&&' Your list has more than one page: press “Next page” below to see more.'}</p>:<>{partial&&<p className="pd-muted">Your list has more than one page. Each month shows only what is on this page.</p>}{focus?<ul className="pd-strips">{visible.map(strip)}</ul>:groupByMonth(visible).map(({month,rows},i)=><div key={month??'none'} className="pd-month"><h4 id={'pd-month-'+i}>{month??'No date'}</h4><ul className="pd-strips" aria-labelledby={'pd-month-'+i}>{rows.map(strip)}</ul></div>)}</>}{plan&&!listError&&upcoming.length>0&&<section className="pd-card" aria-label="Upcoming repeats"><h4>Upcoming repeats</h4><ul>{upcoming.map(item=><li key={item.id}><a href={workspaceHref('productivity',{view:item.kind,id:item.id})!}>{plainTitle(item.title)}</a> <span className="pd-muted">{item.repeat?describeSeries(item.repeat):''}</span></li>)}</ul></section>}{eventDate!==null&&(dayEvents.length>0||eventNotice)&&<section className="pd-card" aria-label="Calendar events"><h4>On your calendar</h4>{dayEvents.length>0&&<EventList events={dayEvents} date={eventDate}/>}{eventNotice&&<p className="calendar-notice" role="status">{eventNotice}</p>}</section>}
 {scheduledReminders?<label><input type="checkbox" checked={confirm} disabled={blocked} onChange={e=>setConfirm(e.target.checked)}/> I intend to schedule a reminder; reissuing may duplicate an earlier notification.</label>:<p className="pd-muted">Due dates appear in Notifications when enabled.</p>}<div className="pd-secondary" hidden={!!focus}><ProductivityMigrationPanel client={migrationClient} readOnly={readOnly||listError||original!==null} recoveryReady={migrationRecoveryReady} busy={busy||loading} runMutation={runMigration} {...(refreshAdmission?{onRecovered:refreshAdmission}:{})}/><details className="pd-card"><summary>Weekly and monthly review</summary>{!busy&&<WorkloadReviewPanel key={refresh} client={client}/>}</details></div>{next&&<button type="button" disabled={busy||loading} onClick={()=>{setPlace(next);reset()}}>Next page</button>}{place!==FIRST_PAGE&&!focus&&<button type="button" disabled={busy||loading} onClick={()=>{setPlace(FIRST_PAGE);reset()}}>First page</button>}</section>
}
