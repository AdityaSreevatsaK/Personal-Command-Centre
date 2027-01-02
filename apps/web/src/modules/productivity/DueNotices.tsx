import React,{createContext,useContext,useEffect,useId,useState,useSyncExternalStore} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {useNow} from '../../core/use-today';
import type {HomeSummary} from '../workspace/home-priorities';
import {TaskNotice} from '../workspace/PriorityTasks';
import type {ResilientRead} from '../workspace/resilient-read';
import {workspaceHref} from '../workspace/workspace-navigation';
import {browserDevice,browserNotices,setBrowserNotices,type BrowserNotices} from './due-device';
import {createDueNotices,dueClock,type DueNotices,type DueState,type DueTask} from './due-notices';
import type {TaskActions} from './task-actions';
import {canTick} from './task-moves';
import './due-notices.css';
const none:DueState=Object.freeze({cards:[],told:[],tried:null}),idle=()=>()=>{};
export const DueNoticesContext=createContext<DueNotices|null>(null);
export const useDue=(notices:DueNotices|null):DueState=>useSyncExternalStore(notices?.subscribe??idle,notices?.getSnapshot??(()=>none));
// One for each signed-in workspace, whichever page is open.
export function useDueNotices(port:ResilientRead<HomeSummary>|undefined,tasks:TaskActions|undefined,home:boolean):DueNotices|null{
 const [notices]=useState(()=>port?createDueNotices(port,tasks,browserDevice):null);
 useEffect(()=>notices?.start(),[notices]);useEffect(()=>notices?.setHome(home),[notices,home]);
 return notices;
}
const LISTED=2,SETTLING_MS=600;
function Card({task,notices,busy,tick,leave}:{task:DueTask;notices:DueNotices;busy:boolean;tick:boolean;leave:()=>void}){
 const id=useId(),[shown]=useState(()=>performance.now()),name=plainTitle(task.title);
 // A press meant for what was under the pointer must not finish a to-do.
 const press=(run:()=>void)=>()=>{if(performance.now()-shown>=SETTLING_MS)run();};
 return <div className="due-card" role="group" aria-labelledby={id}>
  <p className="due-time"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>Due at <time dateTime={task.due}>{dueClock(task.due)}</time></p>
  <p className="due-title"><a id={id} title={name} href={workspaceHref('productivity',{view:'task',id:task.id})!}>{name}</a></p>
  <div className="due-actions">
   {tick?<button type="button" className="due-done pcc-toast-action" aria-describedby={id} aria-disabled={busy} aria-keyshortcuts="F8" title="Done (F8 moves here)" onClick={press(()=>{if(!busy)void notices.done(task.id,leave);})}>Done</button>:<a className="due-open pcc-toast-action" aria-describedby={id} href={workspaceHref('productivity',{view:'task',id:task.id})!}>Open</a>}
   <button type="button" aria-describedby={id} onClick={press(()=>{leave();notices.snooze(task.id);})}>Snooze 10 minutes</button>
   <button type="button" aria-describedby={id} onClick={press(()=>{leave();notices.close(task.id);})}>Close</button>
  </div>
 </div>;
}
// Inside the toasts' status region, so each message is announced politely and never takes the focus.
// They stay until they are answered. The homepage says by itself when a Done did not work.
export function DueCards({notices,tasks,home,leave}:{notices:DueNotices;tasks:TaskActions|undefined;home:boolean;leave:()=>void}){
 const {cards,tried}=useDue(notices),state=useSyncExternalStore(tasks?.subscribe??idle,tasks?.getSnapshot??(()=>null)),now=Date.now();
 const phase=state?.phase??'idle',busy=!['idle','refused','changed'].includes(phase),trouble=tasks&&state&&tried!==null&&!home&&phase!=='saving'&&(phase!=='idle'||state.unknown),more=cards.length-LISTED;
 if(!cards.length&&!trouble)return null;
 return <div className="due-cards">
  {trouble&&<div className="due-card"><TaskNotice tasks={tasks} state={state} cleared={false}/></div>}
  {cards.slice(0,LISTED).map(task=><Card key={task.id+task.due} task={task} notices={notices} busy={busy} tick={tasks!==undefined&&task.revision!==undefined&&canTick(task,now)} leave={leave}/>)}
  {more>0&&<p className="due-card due-more"><a href={workspaceHref('automation')!}>{more} more due</a></p>}
 </div>;
}
const SAYS:Readonly<Record<BrowserNotices,string>>={on:'On in this browser.',off:'Off in this browser.',blocked:'Blocked in this browser. Allow notifications for this site in the browser’s settings, then come back here.',unsupported:'This browser cannot show notifications for this page. On an iPhone or iPad, add Taiyou Home to the Home Screen first.'};
export function DueSetting(){
 const notices=useContext(DueNoticesContext),[answer,setAnswer]=useState(''),id=useId();useNow();
 if(!notices)return null;
 const state=browserNotices();
 const change=async()=>{const next=await setBrowserNotices(state!=='on').catch(()=>browserNotices());setAnswer(state==='off'&&next==='off'?'The browser did not allow it, so nothing was turned on.':SAYS[next]);};
 return <section className="pa-stat due-setting" aria-labelledby={id}><div><h3 id={id}>When a to-do is due</h3>
  <p>Taiyou Home shows a message on any page that is open. It can also show a notification of this browser while it is open in the background. Nothing comes while it is closed.</p>
  <p>The notification holds the to-do’s title and time, and can be read on a locked screen.</p><p role="status"><strong>{answer||SAYS[state]}</strong></p></div>
  {(state==='on'||state==='off')&&<button type="button" onClick={()=>void change()}>{state==='on'?'Turn off notifications':'Turn on notifications'}</button>}</section>;
}
