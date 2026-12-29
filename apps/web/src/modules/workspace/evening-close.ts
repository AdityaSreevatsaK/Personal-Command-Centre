import {comparePriorities} from '../../../../../packages/shared-core/daily-overview';
import {occurrenceOn} from '../../../../../packages/shared-core/recurrence';
import type {Detail} from '../../../../api/src/modules/productivity/handler';
import {plannerToday,validPlannerDate} from '../productivity/planner-fields';
import type {TaskActions,TaskOutcome,TaskStep} from '../productivity/task-actions';
import {keepsSchedule,withDue} from '../productivity/task-moves';
import {createStore,type Store} from './resilient-read';
// Closing the day. Nothing here changes a task the owner did not choose to change, and
// nothing is sent until the choices are saved.
const DAY=86400000,OFFER_FROM=20*60;
export const eveningOffered=(now:number)=>{const at=new Date(now+330*60000);return at.getUTCHours()*60+at.getUTCMinutes()>=OFFER_FROM;};
export const dayAfter=(date:string,days=1)=>plannerToday(Date.parse(date+'T12:00:00+05:30')+days*DAY);
// What is kept on this device: dates, task ids and the choices about them, never a title.
// `choices` holds 'tomorrow', 'later', 'drop' or a date. `firsts` holds each day's first task.
export type EveningMemory=Readonly<{date:string;state:'open'|'skipped'|'closed';choices:Readonly<Record<string,string>>;firsts:Readonly<Record<string,string>>}>;
const EVENING_KEY='pcc.home.evening.v1';
// The memory names no person, so signing out removes it: the next one on this browser starts with an open day.
export function forgetEvening(storage:()=>Readonly<{removeItem:(key:string)=>void}>=()=>localStorage){try{storage().removeItem(EVENING_KEY);}catch{/* nothing was kept */}}
const opaque=(x:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(x),validChoice=(x:unknown)=>x==='tomorrow'||x==='later'||x==='drop'||typeof x==='string'&&validPlannerDate(x);
const entries=(x:unknown,valid:(key:string,value:unknown)=>boolean):Record<string,string>=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([key,value])=>valid(key,value)).slice(0,400)) as Record<string,string>:{};
// Another day's choices are forgotten. A first task lasts until its own day is over.
export function parseEvening(raw:string|null,today:string):EveningMemory{
 let x:Record<string,unknown>={};try{const value:unknown=JSON.parse(raw??'');if(value&&typeof value==='object'&&!Array.isArray(value))x=value as Record<string,unknown>;}catch{/* nothing usable is kept */}
 const same=x.date===today,firsts=entries(x.firsts,(date,id)=>validPlannerDate(date)&&date>=today&&typeof id==='string'&&opaque(id));
 return {date:today,state:same&&(x.state==='closed'||x.state==='skipped')?x.state:'open',choices:same?entries(x.choices,(id,choice)=>opaque(id)&&validChoice(choice)):{},firsts};
}
// The homepage shows the days ahead only while the card that can open the day again is there too.
export const dayClosed=({date,state}:EveningMemory,now:number)=>state==='closed'&&date===plannerToday(now)&&eveningOffered(now);
export type OpenTask=Detail&Readonly<{due:string}>;
// The one change a choice stands for, or null when it cannot be made. A repeating task
// always needs a date, and is not moved when that would change its later dates.
export function closingStep(task:OpenTask,choice:string|undefined,today:string):TaskStep|null{
 if(choice===undefined)return null;
 if(choice==='drop')return {op:'delete'};
 if(choice==='later')return task.repeat?null:withDue(task,null);
 const date=choice==='tomorrow'?dayAfter(today):choice;if(!validPlannerDate(date)||date<=today)return null;
 const due=occurrenceOn(task.due,date);
 return task.repeat&&!keepsSchedule(task.repeat,task.due,due)?null:withDue(task,due);
}
// `choice` is null when the planner turned out to hold something else.
export type SavedChoice=Readonly<{task:OpenTask;choice:string|null}>;
export type EveningState=Readonly<{memory:EveningMemory;list:'idle'|'loading'|'failed'|'ready';left:readonly OpenTask[];ahead:readonly OpenTask[];goals:number;saved:readonly SavedChoice[];saving:boolean;stopped:Readonly<{id:string|null;title:string;reason:Exclude<TaskOutcome,'saved'>|'lost'|'unsure'}>|null}>;
export type EveningClose=Store<EveningState>&Readonly<{
 // Moves to a new day at midnight, and otherwise does nothing.
 turn:()=>void;open:()=>Promise<void>;choose:(id:string,choice:string|null)=>void;save:()=>Promise<void>;check:()=>Promise<void>;restore:(id:string)=>Promise<void>;
 first:(id:string|null)=>void;finish:(state:EveningMemory['state'])=>void;
}>;
type Storage=Readonly<{getItem:(key:string)=>string|null;setItem:(key:string,value:string)=>void}>;
export const waitingChoices=({left,memory}:Pick<EveningState,'left'|'memory'>)=>left.filter(task=>closingStep(task,memory.choices[task.id],memory.date)!==null);
export function createEveningClose(actions:TaskActions,storage:()=>Storage=()=>localStorage,clock:()=>number=Date.now):EveningClose{
 const recall=(today:string)=>{let raw:string|null=null;try{raw=storage().getItem(EVENING_KEY);}catch{/* kept for this visit only */}return parseEvening(raw,today);};
 const fresh=(today:string):EveningState=>({memory:recall(today),list:'idle',left:[],ahead:[],goals:0,saved:[],saving:false,stopped:null});
 const store=createStore<EveningState>(fresh(plannerToday(clock()))),get=store.getSnapshot,set=(change:Partial<EveningState>)=>store.set({...get(),...change});
 const remember=(change:Partial<EveningMemory>)=>{const memory={...get().memory,...change};set({memory});try{storage().setItem(EVENING_KEY,JSON.stringify(memory));}catch{/* kept for this visit only */}};
 const free=()=>['idle','refused','changed'].includes(actions.getSnapshot().phase);
 // What to record once a change that got no receipt is found to have been saved.
 let landed:(()=>void)|null=null,loading:AbortController|null=null;
 const without=(record:Readonly<Record<string,string>>,key:string)=>Object.fromEntries(Object.entries(record).filter(([k])=>k!==key));
 const byDue=(tasks:readonly OpenTask[])=>[...tasks].sort(comparePriorities),dated=(task:Detail):task is OpenTask=>task.due!==null;
 function choose(id:string,choice:string|null){const {memory}=get();remember({choices:choice===null?without(memory.choices,id):{...memory.choices,[id]:choice}});}
 function first(id:string|null){const {memory}=get(),day=dayAfter(memory.date);remember({firsts:id===null?without(memory.firsts,day):{...memory.firsts,[day]:id}});}
 async function load():Promise<boolean>{
  loading?.abort();const run=loading=new AbortController();set({list:'loading'});
  try{
   const {items,complete}=await actions.list(run.signal);if(run.signal.aborted)return false;if(!complete)throw Error('UNAVAILABLE');
   const {memory}=get(),until=(date:string)=>(task:Detail)=>task.status==='open'&&task.due!==null&&plannerToday(Date.parse(task.due))<=date;
   const open=items.filter(until(dayAfter(memory.date))),left=byDue(open.filter(dated).filter(task=>task.kind==='task'&&until(memory.date)(task)));
   const ahead=byDue(open.filter(dated).filter(task=>task.kind==='task'&&!until(memory.date)(task))),listed=(id:string)=>[...left,...ahead].some(task=>task.id===id);
   // A dropped task that is listed again was put back, so it has nothing left to undo.
   set({list:'ready',left,ahead,saved:get().saved.filter(x=>x.choice!=='drop'||!listed(x.task.id)),goals:open.filter(item=>item.kind==='goal'&&until(memory.date)(item)).length});
   // A choice about a task that is no longer left over has nothing to act on.
   remember({choices:Object.fromEntries(Object.entries(memory.choices).filter(([id])=>left.some(task=>task.id===id)))});
   return true;
  }catch{if(!run.signal.aborted)set({list:'failed'});return false;}
 }
 function record(task:OpenTask,choice:string,step:TaskStep){
  const {left,ahead,saved,memory}=get(),due=step.op==='edit'?step.due:task.due,moved={...task,due:due??task.due,revision:task.revision+1},tomorrow=dayAfter(memory.date);
  const next=step.op==='edit'&&due!==null&&plannerToday(Date.parse(due))===tomorrow;
  set({left:left.filter(x=>x.id!==task.id),ahead:next?byDue([...ahead,moved]):ahead,saved:[...saved,{task:moved,choice}]});choose(task.id,null);
  if(!next&&memory.firsts[tomorrow]===task.id)first(null);
 }
 async function change(task:OpenTask,step:TaskStep,done:()=>void):Promise<TaskOutcome>{
  const outcome=await actions.send(task,step,true);
  if(outcome==='saved')done();else{landed=outcome==='unconfirmed'?done:null;set({stopped:{id:task.id,title:task.title,reason:outcome==='refused'&&actions.getSnapshot().unknown?'unsure':outcome}});}
  return outcome;
 }
 // One at a time, in the order shown, and nothing after the first that is not confirmed.
 async function save(){
  if(get().saving||get().list!=='ready'||!free())return;
  set({saving:true,stopped:null});let sent=false;
  for(const task of waitingChoices(get())){
   const {choices,date}=get().memory,choice=choices[task.id],step=closingStep(task,choice,date);if(choice===undefined||!step)continue;
   const outcome=await change(task,step,()=>record(task,choice,step));sent||=outcome!=='refused';
   if(outcome==='changed')await reread(task.id,task.title,'changed');
   if(outcome!=='saved')break;
  }
  set({saving:false});if(sent)actions.announce();
 }
 async function check(){
  const {stopped}=get(),id=stopped?.id??null,title=stopped?.title??actions.getSnapshot().title,done=landed;
  if(await actions.check()){landed=null;done?.();set({stopped:null});return;}
  if(actions.getSnapshot().phase!=='idle')return;
  // No receipt either way, so the planner itself is read. A task it still holds unchanged keeps its choice.
  landed=null;await reread(id,title,'lost');
 }
 async function reread(id:string|null,title:string,reason:'lost'|'changed'){
  const {left:before}=get(),read=await load(),{left}=get();
  set({stopped:{id,title,reason},...(read?{saved:[...get().saved,...before.filter(task=>task.id===id&&!left.some(x=>x.id===task.id)).map(task=>({task,choice:null}))]}:{})});
 }
 async function restore(id:string){
  const entry=get().saved.find(x=>x.task.id===id&&x.choice==='drop');if(!entry||get().saving||!free())return;
  set({saving:true,stopped:null});
  const outcome=await change(entry.task,{op:'restore'},()=>set({saved:get().saved.filter(x=>x!==entry),left:byDue([...get().left,{...entry.task,revision:entry.task.revision+1}])}));
  if(outcome==='changed')await reread(id,entry.task.title,'changed');
  set({saving:false});if(outcome!=='refused')actions.announce();
 }
 return Object.freeze({getSnapshot:get,subscribe:store.subscribe,choose,save,check,restore,first,
  turn(){const today=plannerToday(clock());if(get().memory.date!==today&&!get().saving){loading?.abort();landed=null;store.set(fresh(today));}},
  // The list is read again each time, because tasks may have changed since.
  async open(){
   if(get().saving||get().list==='loading'||landed&&actions.getSnapshot().phase!=='idle')return;
   landed=null;set({stopped:null});await load();
  },
  finish:(state:EveningMemory['state'])=>remember({state})
 });
}
