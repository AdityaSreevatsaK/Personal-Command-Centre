import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {indiaDateKey,type DeadlinePriority} from '../../../../../packages/shared-core/daily-overview';
import {showToast} from '../../core/toast-store';
import type {HomeSummary} from '../workspace/home-priorities';
import {createStore,type ResilientRead,type Store} from '../workspace/resilient-read';
import {formatPlannerTime,isDateOnlyDeadline} from './planner-presentation';
import {onPlannerSave,type PlannerSave} from './planner-saves';
import type {TaskActions} from './task-actions';
// Says that a to-do is due while the app is open. The clock here decides when. The server is asked once as a
// to-do comes due, never by the minute, so that one finished or moved elsewhere gives no notice.
export const SNOOZE_MS=10*60000;
// Timers stand still while the computer sleeps, so the clock is looked at again this often.
const LOOK_MS=30000;
// A summary this young is not asked for again before a notice.
const FRESH_MS=60000;
// A notice waits this long for the planner's answer, and is then given from what the page holds.
const ANSWER_MS=20000;
// The homepage reads the summary itself. Another page lets its own reads go first.
const FIRST_READ_MS=5000;
// Another tab may save several to-dos at once, and this page then asks once.
const NEWS_MS=1000;
// Coming back to a page with an older summary reads it again, for what was added on another device.
const STALE_MS=30*60000;
export type DueTask=DeadlinePriority;
// What is kept on this device for each to-do: its time, when its notice is due (later than that after a snooze),
// and which notices were given. Never a title.
export type DueEntry=Readonly<{due:string;at:number;shown?:true;rung?:true}>;
export type DueMemory=Readonly<Record<string,DueEntry>>;
// shown: the message in the app. rung: the browser's notification.
export type DueChannel='shown'|'rung';
export const DUE_KEY='pcc.due.v1';
// The notes name no person, so signing out removes them.
export function forgetDue(storage:()=>Readonly<{removeItem:(key:string)=>void}>=()=>localStorage){try{storage().removeItem(DUE_KEY);}catch{/* nothing was kept */}}
const instant=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
// An entry is of use until its day is over: no notice is given for an earlier day.
export function parseDue(raw:string|null,now:number):DueMemory{
 let value:unknown;try{value=JSON.parse(raw??'');}catch{return {};}
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 const kept:Record<string,DueEntry>={};
 for(const [id,x] of Object.entries(value as Record<string,Partial<DueEntry>|null>).slice(0,400)){
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!x||!instant(x.due)||!Number.isSafeInteger(x.at)||indiaDateKey(x.at!)<indiaDateKey(now))continue;
  kept[id]={due:x.due,at:x.at!,...(x.shown===true?{shown:true}:{}),...(x.rung===true?{rung:true}:{})};
 }
 return kept;
}
// A to-do moved to another time is a new one here.
export const entryOf=({id,due}:DueTask,memory:DueMemory):DueEntry|undefined=>{const entry=Object.hasOwn(memory,id)?memory[id]:undefined;return entry?.due===due?entry:undefined;};
const momentOf=(task:DueTask,memory:DueMemory)=>entryOf(task,memory)?.at??Date.parse(task.due);
const timed=({kind,due}:DueTask)=>kind==='task'&&!isDateOnlyDeadline(due);
// The to-dos that a notice is now due for: those of today whose time has come, also while nobody looked.
export function dueTasks(tasks:readonly DueTask[],memory:DueMemory,now:number,channel:DueChannel):readonly DueTask[]{
 return tasks.filter(task=>{
  const at=momentOf(task,memory),entry=entryOf(task,memory);
  // What was shown in the app needs no browser notification any more.
  return timed(task)&&at<=now&&indiaDateKey(at)===indiaDateKey(now)&&!entry?.shown&&!(channel==='rung'&&entry?.rung);
 }).sort((a,b)=>momentOf(a,memory)-momentOf(b,memory));
}
export const nextDueMoment=(tasks:readonly DueTask[],memory:DueMemory,now:number):number=>Math.min(...tasks.filter(timed).map(task=>momentOf(task,memory)).filter(at=>at>now));
export function markDue(memory:DueMemory,tasks:readonly DueTask[],channel:DueChannel):DueMemory{
 return {...memory,...Object.fromEntries(tasks.map(task=>[task.id,{...entryOf(task,memory),due:task.due,at:momentOf(task,memory),[channel]:true as const}]))};
}
export const snoozeDue=(memory:DueMemory,task:DueTask,now:number):DueMemory=>({...memory,[task.id]:{due:task.due,at:now+SNOOZE_MS}});
export const dueClock=(at:string|number)=>formatPlannerTime(at).replace(/ IST$/,'').replace(/^0/,'');
// The browser around it. `exclusive` runs one tab at a time. `elsewhere`: another tab of the app is in view.
// From another tab: it saved a to-do, or it signed out.
export type DueNews='saved'|'ended';
export type DueDevice=Readonly<{
 storage:()=>Readonly<{getItem:(key:string)=>string|null;setItem:(key:string,value:string)=>void}>;clock:()=>number;online:()=>boolean;
 visible:()=>boolean;elsewhere:()=>Promise<boolean>;exclusive:<T>(run:()=>T)=>Promise<T>;
 canRing:()=>boolean;ring:(tasks:readonly DueTask[],memory:DueMemory)=>void;hush:(id:string)=>void;
 // Tells the other tabs that this one saved a to-do.
 tell:()=>void;
 // Calls back when the page comes into view or leaves it, is online again, or another tab kept something.
 watch:(changed:(back:boolean,news?:DueNews)=>void)=>()=>void;
}>;
// `cards`: the messages on screen. `told`: the to-dos that had a notice or are snoozed, for the Notifications page.
// `tried`: a Done from a message that is not confirmed yet.
export type DueState=Readonly<{cards:readonly DueTask[];told:readonly Readonly<{task:DueTask;at:number;given:boolean}>[];tried:string|null}>;
export type DueNotices=Store<DueState>&Readonly<{
 start:()=>()=>void;setHome:(home:boolean)=>void;close:(id:string)=>void;snooze:(id:string)=>void;
 // `leave` runs just before the message goes, while it still has the focus.
 done:(id:string,leave:()=>void)=>Promise<void>;
}>;
export function createDueNotices(port:ResilientRead<HomeSummary>,tasks:TaskActions|undefined,device:DueDevice):DueNotices{
 const store=createStore<DueState>({cards:[],told:[],tried:null}),get=store.getSnapshot,set=(change:Partial<DueState>)=>store.set({...get(),...change});
 // Saves of this page since the summary was asked for. A null task is done, deleted or without a date.
 const saves=new Map<string,Readonly<{at:number;task:DueTask|null}>>();
 let timer:ReturnType<typeof setTimeout>|undefined,first:ReturnType<typeof setTimeout>|undefined,later:ReturnType<typeof setTimeout>|undefined,stopped=true,home=true,looking=false,again=false,finishing:string|null=null,askedAt=-Infinity,newsAt=-Infinity,endedAt=-Infinity,unsaved=false,kept:DueMemory={},seen=port.getSnapshot().data;
 // Without storage the notes last as long as the page does.
 const memory=():DueMemory=>{if(!unsaved)try{kept=parseDue(device.storage().getItem(DUE_KEY),device.clock());}catch{/* the last one stands */}return kept;};
 const keep=(next:DueMemory)=>{kept=next;try{device.storage().setItem(DUE_KEY,JSON.stringify(next));unsaved=false;}catch{/* full or refused: kept for this visit only */unsaved=true;}};
 const heldAt=()=>port.getSnapshot().data?.askedAt??-Infinity;
 // Asked within the last minute, and after the latest news from another tab.
 const fresh=(at:number)=>{const age=device.clock()-at;return at>=newsAt&&age>=0&&age<FRESH_MS;};
 function current():readonly DueTask[]{
  const {data}=port.getSnapshot(),since=data?.askedAt??-Infinity,newer=new Map([...saves].filter(([,save])=>save.at>=since));
  return [...(data?[...data.overdue.items,...data.today.items,...data.upcoming.items].filter(task=>!newer.has(task.id)):[]),...[...newer.values()].flatMap(({task})=>task?[task]:[])];
 }
 // A message goes once its to-do is done, deleted or moved. The one being finished waits, so that it can hand on the focus.
 function refresh(cards=get().cards){
  const all=current(),notes=memory();
  set({cards:cards.flatMap(card=>card.id===finishing?card:all.find(task=>task.id===card.id&&task.due===card.due)??[]),told:all.flatMap(task=>{const entry=entryOf(task,notes);return entry?[{task,at:entry.at,given:entry.shown===true||entry.rung===true}]:[];})});
 }
 const load=()=>{askedAt=device.clock();port.load();};
 // One question for each time that comes up. Without an answer the notice is given from what is held.
 async function reread():Promise<void>{
  if(fresh(heldAt())||!device.online())return;
  // A question of this page that is still under way is waited for, not asked again.
  if(!fresh(askedAt))load();else if(!port.getSnapshot().pending)return;
  await new Promise<void>(done=>{
   const look=()=>{const {pending,failure}=port.getSnapshot();if(!pending||failure)finish();},finish=()=>{clearTimeout(limit);off();done();};
   const limit=setTimeout(finish,ANSWER_MS),off=port.subscribe(look);look();
  });
 }
 async function give(){
  // Signed out in another tab: nothing more until the planner answers this one again.
  if(heldAt()<endedAt)return;
  const channel:DueChannel=device.visible()?'shown':'rung';
  if(channel==='rung'&&!device.canRing()||!dueTasks(current(),memory(),device.clock(),channel).length)return;
  if(channel==='rung'&&await device.elsewhere())return;
  await reread();
  // The page may have come into view or left it meanwhile.
  if(stopped||device.visible()!==(channel==='shown')){again=true;return;}
  // Nor after the planner answered that this session is over, or another tab signed out meanwhile.
  if(port.getSnapshot().failure==='ended'||heldAt()<endedAt)return;
  const given=await device.exclusive(()=>{const notes=memory(),list=dueTasks(current(),notes,device.clock(),channel);if(list.length)keep(markDue(notes,list,channel));return list;});
  if(stopped||!given.length)return;
  if(channel==='shown')refresh([...get().cards.filter(card=>!given.some(task=>task.id===card.id)),...given]);else{device.ring(given,memory());refresh();}
 }
 async function look(){
  if(stopped)return;
  if(looking){again=true;return;}
  looking=true;clearTimeout(timer);
  try{do{again=false;await give();}while(again&&!stopped);}finally{looking=false;plan();}
 }
 function plan(){
  clearTimeout(timer);if(stopped)return;
  const now=device.clock();timer=setTimeout(()=>void look(),Math.max(50,Math.min(LOOK_MS,nextDueMoment(current(),memory(),now)-now)));
 }
 function saved({id,item}:PlannerSave){
  device.tell();
  // Only the planner knows what this save left, so it is asked. The homepage does that itself.
  if(item===undefined){if(!home)load();return;}
  if(item&&item.kind!=='task')return;
  const open=item?.status==='open'&&item.due!==null?item:null;
  saves.set(id,{at:device.clock(),task:open&&{id,kind:'task',title:open.title,due:open.due!,priority:open.priority,revision:open.revision,...(open.repeat?{repeat:open.repeat}:{})}});
  refresh();void look();
 }
 // The homepage and a page opened directly read for themselves, so news is only for a page that holds a summary.
 const behind=()=>port.getSnapshot().data!==null&&heldAt()<newsAt&&!fresh(askedAt);
 function returned(back:boolean,news?:DueNews){
  const now=device.clock();
  if(news)newsAt=now;
  // The answer shows whether this tab is signed out too, and a refusal closes its workspace.
  if(news==='ended'){endedAt=now;if(device.online())load();return;}
  if(news){clearTimeout(later);later=setTimeout(()=>{if(!stopped&&device.visible()&&device.online()&&behind())load();},NEWS_MS);}
  refresh();
  const {data,pending,failure}=port.getSnapshot();
  if(back&&device.online()&&(behind()||now-askedAt>=FRESH_MS&&(data?now-(data.askedAt??now)>=STALE_MS:!pending&&failure!==null)))load();
  void look();
 }
 // Without a connection at that moment it is tried again, since nothing else would ask.
 function askFirst(){if(stopped||port.getSnapshot().data)return;if(device.online())load();else first=setTimeout(askFirst,LOOK_MS);}
 const drop=(id:string)=>{set({cards:get().cards.filter(card=>card.id!==id)});device.hush(id);};
 return Object.freeze({getSnapshot:get,subscribe:store.subscribe,
  start(){
   stopped=false;
   const offs=[onPlannerSave(saved),device.watch(returned),port.subscribe(()=>{const {data}=port.getSnapshot();if(data===seen)return;seen=data;refresh();void look();}),
    ...(tasks?[tasks.subscribe(()=>{const {phase,unknown}=tasks.getSnapshot();if(get().tried!==null&&phase==='idle'&&!unknown)set({tried:null});})]:[])];
   refresh();void look();
   return()=>{stopped=true;clearTimeout(timer);clearTimeout(first);clearTimeout(later);for(const off of offs)off();};
  },
  setHome(next:boolean){home=next;clearTimeout(first);if(!home&&!port.getSnapshot().data)first=setTimeout(askFirst,FIRST_READ_MS);},
  close:drop,
  snooze(id:string){
   const card=get().cards.find(task=>task.id===id);if(!card)return;
   keep(snoozeDue(memory(),card,device.clock()));drop(id);refresh();if(!looking)plan();
  },
  async done(id:string,leave:()=>void){
   const card=get().cards.find(task=>task.id===id);if(!tasks||!card||card.revision===undefined)return;
   finishing=id;const sending=tasks.tick({...card,revision:card.revision});set({tried:id});
   const outcome=await sending;finishing=null;const title=plainTitle(card.title),last=tasks.getSnapshot().last;
   if(outcome==='saved'){
    leave();drop(id);
    const undo=async()=>{if(!last)return;const undoing=tasks.undo(last.task);set({tried:id});if(await undoing==='saved')showToast('Back on the list: '+title+'.');};
    showToast('Done: '+title+'.',{label:'Undo',run:()=>void undo()});
   }else{refresh();if(outcome==='changed'&&!home)load();}
  }
 });
}
