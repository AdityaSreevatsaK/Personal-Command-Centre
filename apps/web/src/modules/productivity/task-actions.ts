import {nextDue} from '../../../../../packages/shared-core/recurrence';
import {controllerLegacyClientPath} from '../../../../../packages/shared-core/controller-routes';
import {createStore,type Store} from '../workspace/resilient-read';
import type {FeatureSession} from '../workspace/feature-read';
import type {Kind,Priority} from '../../../../api/src/modules/productivity/domain';
import type {Detail} from '../../../../api/src/modules/productivity/handler';
import {noAnswer} from '../../core/scoped-read';
import {WriteRefused} from '../../core/scoped-write';
import type {ProductivityClient,ReceiptLookup} from './client';
import {loadFocused} from './planner-focus';
import {createHomeProductivityClient} from './quick-add';
import {keepsSchedule,withDue,type TaskEdit} from './task-moves';
// Changes to tasks from the homepage, through the planner's own guarded write.
// `kind`: how the planner stores it, which every change must name. Left out, it is a task.
export type TaskTarget=Readonly<{id:string;kind?:Kind;title:string;due:string|null;priority:Priority;revision:number;repeat?:string}>;
export type TaskStep=TaskEdit|Readonly<{op:'complete'|'reopen'|'delete'|'restore'}>;
// The task as a confirmed write left it, except that a repeating one keeps the date it was
// ticked on, which is what an undo puts back. `settled`: the homepage summary was read since.
export type TaskResult=Readonly<{task:TaskTarget;state:'done'|'open'|'gone';at:number;next:string|null;settled:boolean}>;
// refused: nothing was saved; with `unknown`, an earlier try may have been. unconfirmed: it was sent and no receipt came back, so only a
// receipt check may follow. changed: someone else changed the task first, so the server
// saved nothing. `changed` rises whenever the saved list may differ.
export type TaskActionState=Readonly<{phase:'idle'|'saving'|'refused'|'changed'|'unconfirmed'|'checking';changed:number;title:string;last:TaskResult|null;unknown:boolean;results:readonly TaskResult[];
 // Refused only because the server could not be reached.
 unreached?:boolean;
 // Refused because the planner holds as many tasks as it can.
 full?:boolean}>;
export type TaskOutcome='saved'|'refused'|'changed'|'unconfirmed';
export type TaskActions=Store<TaskActionState>&Readonly<{
 tick:(task:TaskTarget)=>Promise<TaskOutcome>;undo:(task:TaskTarget)=>Promise<TaskOutcome>;
 // `quiet` leaves the homepage unread until `announce`, so a run of changes costs one read.
 send:(task:TaskTarget,step:TaskStep,quiet?:boolean)=>Promise<TaskOutcome>;announce:()=>void;
 // True when the receipt was found. False means it could not be, never that nothing was saved.
 check:()=>Promise<boolean>;dismiss:()=>void;reread:()=>void;
 list:(signal:AbortSignal)=>ReturnType<typeof loadFocused>;read:(id:string,signal:AbortSignal)=>Promise<Detail>;
}>;
const stateAfter=(step:TaskStep):TaskResult['state']=>step.op==='complete'?'done':step.op==='delete'||step.op==='edit'?'gone':'open';
export function createTaskActions(open:(onSend:()=>void)=>ProductivityClient,newKey:()=>string=()=>crypto.randomUUID(),clock:()=>number=Date.now):TaskActions{
 const store=createStore<TaskActionState>({phase:'idle',changed:0,title:'',last:null,unknown:false,results:[]});
 let sent=false,original:ReceiptLookup|null=null,attempted:TaskResult|null=null;
 // The newest revision this page has written; an older copy is never sent again. `item` is
 // the task as that save stored it, when the reply held it.
 const written=new Map<string,Readonly<{revision:number;item:Detail|undefined}>>(),stale=(task:TaskTarget)=>task.revision<(written.get(task.id)?.revision??0);
 // The revision named by a change that got no receipt. While the task still has it, that change may be stored.
 const unanswered=new Map<string,number>(),refuse=({id,revision}:TaskTarget,change:Partial<TaskActionState>)=>set({phase:'refused',unknown:(unanswered.get(id)??0)>=revision,full:false,...change});
 const client=open(()=>{sent=true;}),set=(change:Partial<TaskActionState>)=>store.set({...store.getSnapshot(),...change});
 const free=()=>['idle','refused','changed'].includes(store.getSnapshot().phase),changed=()=>store.getSnapshot().changed+1;
 function confirmed(result:TaskResult,quiet:boolean,item?:Detail){
  written.set(result.task.id,{revision:result.task.revision,item});original=null;
  set({phase:'idle',last:result,unknown:false,results:[...store.getSnapshot().results.filter(x=>x.task.id!==result.task.id),result],...(quiet?{}:{changed:changed()})});
 }
 async function send(task:TaskTarget,step:TaskStep,quiet=false,state=stateAfter(step)):Promise<TaskOutcome>{
  const {id,revision,kind='task'}=task;
  if(!free()||stale(task))return 'refused';
  const at=clock(),remove=step.op==='delete',next=step.op==='complete'&&task.repeat&&task.due?nextDue(task.repeat,task.due,at):null;
  sent=false;attempted={task:{...task,revision:revision+1},state,at,next,settled:false};set({phase:'saving',title:task.title,last:null,unknown:false});
  try{
   const reply:{item?:Detail}={},attempt={key:newKey(),signal:new AbortController().signal,saved:(stored:Detail)=>{reply.item=stored;}},item={id,kind,revision} as Detail;
   original={key:attempt.key,kind,method:remove?'DELETE':'PATCH',id,expectedRevision:revision+1};
   const receipt=await (step.op==='delete'?client.remove(item,attempt):client.change(item,step.op==='edit'?step:{op:step.op},attempt));
   if(receipt?.kind!==kind||receipt.id!==id||receipt.revision!==revision+1)throw Error('UNAVAILABLE');
   confirmed(attempted,quiet,reply.item);return 'saved';
  }catch(error){
   const refused=error instanceof WriteRefused?error.reason:null;
   if(refused==='changed'){original=null;set({phase:'changed',...(quiet?{}:{changed:changed()})});return 'changed';}
   if(sent&&!refused){unanswered.set(id,revision);set({phase:'unconfirmed',...(quiet?{}:{changed:changed()})});return 'unconfirmed';}
   original=null;refuse(task,{unreached:refused==='unreached',full:refused==='full'});return 'refused';
  }
 }
 // A ticked repeating task is already open on its next date, so `reopen` cannot undo it.
 // Its date is put back, but only while the planner still holds exactly what the tick left:
 // the save names that version, so the server refuses it over a newer one.
 async function undo(task:TaskTarget):Promise<TaskOutcome>{
  const {id,due,repeat}=task;
  if(!repeat||!due)return send(task,{op:'reopen'});
  if(!free()||stale(task)||!client.get)return 'refused';
  set({phase:'saving',title:task.title,last:null,unknown:false});
  let unreached=false;const kept=written.get(id)?.item,item=kept?.revision===task.revision?kept:await client.get('task',id,AbortSignal.timeout(20000)).catch(error=>{unreached=noAnswer(error);return null;});
  if(item?.id===id&&item.revision>task.revision){set({phase:'changed',changed:changed()});return 'changed';}
  if(!item||item.id!==id||item.revision!==task.revision||item.repeat!==repeat||!item.due||!keepsSchedule(repeat,item.due,due)){refuse(task,{unreached,changed:changed()});return 'refused';}
  set({phase:'idle'});return send(task,withDue(item,due),false,'open');
 }
 async function check():Promise<boolean>{
  if(!original||!attempted||!client.reconcile||store.getSnapshot().phase!=='unconfirmed')return false;
  set({phase:'checking'});
  try{await client.reconcile(original,AbortSignal.timeout(20000));confirmed(attempted,false);return true;}
  // Not asked at all, so the receipt can still be looked up.
  // No receipt: say so and reread. Any later change is checked against the revision just read.
  catch(error){if(error instanceof WriteRefused){set({phase:'unconfirmed'});return false;}original=null;set({phase:'idle',changed:changed(),unknown:true});return false;}
 }
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,
  tick:(task:TaskTarget)=>send(task,{op:'complete'}),undo,send:(task:TaskTarget,step:TaskStep,quiet?:boolean)=>send(task,step,quiet),announce:()=>set({changed:changed()}),check,
  dismiss:()=>set({last:null,unknown:false,...(['refused','changed'].includes(store.getSnapshot().phase)?{phase:'idle' as const}:{})}),
  // A new summary shows everything but a ticked repeat and a finished task that is stored as a goal, which only this page knows of.
  reread:()=>{const {results}=store.getSnapshot();if(results.length)set({results:results.filter(x=>x.state==='done'&&(x.task.repeat||x.task.kind==='goal')).map(x=>({...x,settled:true}))});},
  list:(signal:AbortSignal)=>loadFocused(client,signal),
  read:(id:string,signal:AbortSignal)=>client.get?client.get('task',id,signal):Promise.reject(Error('UNAVAILABLE'))
 });
}
const reads=(path:string)=>/^\/api\/v1\/(?:tasks\/[A-Za-z0-9_-]{1,128}|(?:tasks|goals)\?limit=25(?:&cursor=[A-Za-z0-9_.%-]+)?)$/.test(controllerLegacyClientPath(path,'GET'));
export function createHomeTaskActions(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):TaskActions{
 return createTaskActions(onSend=>createHomeProductivityClient(session,instanceKey,onSend,transport,reads));
}
