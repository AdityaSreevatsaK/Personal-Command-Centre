import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {eventCoversDay} from '../../../../../packages/shared-core/calendar';
import {indiaDateKey,type DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import {eventTime} from '../calendar/CalendarViews';
import type {CalendarView} from '../calendar/calendar-client';
import {isDateOnlyDeadline} from '../productivity/planner-presentation';
import type {TaskActionState} from '../productivity/task-actions';
import {closingStep,dayAfter,eveningOffered,waitingChoices,type EveningClose,type EveningState,type OpenTask} from './evening-close';
import {finishedToday} from './home-day';
import {ClosingStepsForm} from './ClosingSteps';
import type {ClosingSteps} from './closing-steps';
import {HomeIcon} from './HomeIcon';
import {civil,clockTime,dueDay} from './PriorityTasks';
import './evening-close.css';
const idle=()=>()=>{},STEPS=['What got done','What is left','First thing tomorrow','That’s the day'] as const;
const chipDay=civil({weekday:'short',day:'numeric'}),longDay=civil({weekday:'long',day:'numeric',month:'long'});
const count=(n:number,one:string,many:string)=>n+' '+(n===1?one:many);
export const useEvening=(evening:EveningClose|undefined)=>useSyncExternalStore<EveningState|null>(evening?.subscribe??idle,evening?.getSnapshot??(()=>null));
// Says what the choice does before it is saved. The app keeps one date, so the old one is lost.
function outcome(task:OpenTask,choice:string|undefined,today:string,picking:boolean):string{
 const step=closingStep(task,choice,today),old=dueDay(task.due);
 if(choice==='drop')return 'Will be dropped.'+(task.repeat?' Every later repeat goes with it.':'')+' You can undo it here.';
 if(!step)return choice!==undefined?'That date would change when it repeats. Choose another, or change it in your planner.':picking?'Choose a day. Until you do, it stays as it is.':'Stays as it is, and carries over to tomorrow.';
 return step.op==='edit'&&step.due!==null?'Moves to '+dueDay(step.due)+'. This replaces its date, '+old+'.':'Kept in your planner without a date. Its date, '+old+', is removed.';
}
function Leftover({task,choice,today,locked,choose}:{task:OpenTask;choice:string|undefined;today:string;locked:boolean;choose:(choice:string|null)=>void}){
 const date=choice&&!['tomorrow','later','drop'].includes(choice)?choice:null,[picking,setPicking]=useState(date!==null),name=plainTitle(task.title);
 const can=(next:string)=>closingStep(task,next,today)!==null,tomorrow=dayAfter(today);
 const option=(id:string,label:string)=><button type="button" aria-pressed={choice===id} disabled={locked||!can(id)} onClick={()=>{setPicking(false);choose(choice===id?null:id);}}>{label}</button>;
 return <li className="evening-left"><p><strong>{name}</strong><small>{indiaDateKey(Date.parse(task.due))<today?'Carried over from ':'Due today, '}{dueDay(task.due)}{task.repeat?' · Repeats':''}</small></p>
  <div className="evening-options" role="group" aria-label={'What to do with '+name}>{option('tomorrow','Tomorrow')}<button type="button" aria-pressed={picking} disabled={locked} onClick={()=>{setPicking(!picking);if(picking?date!==null:choice!==undefined)choose(null);}}>Pick a day</button>{option('later','Later')}{option('drop','Drop')}</div>
  {picking&&<div className="evening-days" role="group" aria-label={'Day for '+name}>{[2,3,4,5,6].map(days=>dayAfter(today,days)).map(day=><button key={day} type="button" aria-pressed={date===day} aria-label={longDay(day)} disabled={locked||!can(day)} onClick={()=>choose(day)}>{chipDay(day)}</button>)}<input type="date" aria-label={'Another date for '+name} min={tomorrow} max="2099-12-31" value={date??''} disabled={locked} onChange={event=>choose(event.target.value>=tomorrow?event.target.value:null)}/></div>}
  <small className="evening-outcome">{outcome(task,choice,today,picking)}{!task.repeat?'':can('tomorrow')?' It repeats, so it always needs a date.':' It repeats, so moving it would change its later dates.'}</small></li>;
}
const savedText=({task,choice}:EveningState['saved'][number])=>choice===null?'Your planner has changed this one':choice==='drop'?'Dropped':choice==='later'?'Later, with no date':'Moved to '+dueDay(task.due);
// `steps` is there only for the owner: nobody else is asked for them.
type PanelProps={steps?:ClosingSteps|undefined;evening:EveningClose;state:EveningState;changes:TaskActionState;data:DailyPriorities|null;events:CalendarView;now:number};
export function EveningPanel(props:PanelProps){
 const {evening,state,now}=props,{memory}=state,[step,setStep]=useState<number|null>(null),panel=useRef<HTMLElement>(null),shown=useRef(props);
 // An open dialog belongs to the day it began on, so after midnight it keeps what that day's summary said.
 if(step===null||indiaDateKey(now)===memory.date)shown.current=props;
 // Midnight starts a new evening, but never under an open dialog.
 useEffect(()=>{if(step===null)evening.turn();},[evening,now,step]);
 if(step===null&&!eveningOffered(now))return null;
 const start=()=>{setStep(0);void evening.open();};
 const first=memory.firsts[dayAfter(memory.date)],name=[...state.left,...state.ahead].find(task=>task.id===first)?.title;
 return <><section ref={panel} tabIndex={-1} className="home-panel evening-panel" aria-label="Close the day"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>
   {memory.state==='closed'?<><h3>Day closed. Good night.</h3><p>{name?'Tomorrow starts with: '+plainTitle(name)+'.':first?'Tomorrow’s first task is chosen.':'Tomorrow can decide for itself.'}</p><p><button type="button" onClick={()=>{evening.finish('open');panel.current?.focus({preventScroll:true});}}>Open it again</button></p></>
   :memory.state==='skipped'?<><h3>Not closed tonight</h3><p>And that is fine. Nothing was changed.</p><p><button type="button" onClick={start}>Close the day</button></p></>
   :<><h3>Close the day</h3><p>Look back, sort what is left, choose tomorrow’s first task. About two minutes, and you can skip any part.</p><p><button type="button" className="evening-primary" onClick={start}>Start</button><button type="button" onClick={()=>{evening.finish('skipped');panel.current?.focus({preventScroll:true});}}>Not tonight</button></p></>}
  </section>{step!==null&&<EveningDialog {...props} data={shown.current.data} now={shown.current.now} step={step} go={setStep} closed={()=>{setStep(null);panel.current?.focus({preventScroll:true});}}/>}</>;
}
function EveningDialog({steps,evening,state,changes,data,events,now,step,go,closed}:PanelProps&{step:number;go:(step:number)=>void;closed:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),title=useRef<HTMLHeadingElement>(null);
 const {memory,list,left,ahead,goals,saved,saving,stopped}=state,today=memory.date,tomorrow=dayAfter(today),waiting=waitingChoices(state).length;
 const unsure=changes.phase==='unconfirmed'||changes.phase==='checking',locked=saving||unsure,last=step===STEPS.length-1;
 useEffect(()=>{if(!dialog.current?.open)dialog.current?.showModal();},[]);
 const [asking,setAsking]=useState(false);
 useEffect(()=>{title.current?.focus();},[step]);
 // Read while the other steps are gone through, so that "Good night" rarely waits. The day stays the
 // one this evening began on, also after midnight.
 useEffect(()=>{void steps?.read(today);return()=>steps?.leave();},[]);
 const close=()=>{evening.finish('closed');dialog.current?.close();};
 const goodNight=()=>{const known=steps?.getSnapshot();if(!known||known.phase==='ready'&&known.missing.length===0)close();else setAsking(true);};
 const done=data?[...finishedToday(data,changes.results,now)].sort((a,b)=>a.doneAt<b.doneAt?-1:1):[];
 const unlisted=(data?.done?.total??0)-(data?.done?.items.length??0),event=events.data?.events.find(item=>eventCoversDay(item,tomorrow)),first=memory.firsts[tomorrow]??null,choices=[...left,...ahead];
 const body=()=>{
  if(step===0)return data?.done===undefined?<p>What got done can’t be shown right now.</p>:done.length===0?<p>Nothing was ticked off today. Some days are like that.</p>:<><p>{count(done.length+unlisted,'thing','things')} off your list today.</p><ul className="evening-done">{done.map(item=><li key={item.id}><span>{plainTitle(item.title)}</span><small>{clockTime(item.doneAt)}</small></li>)}</ul>{unlisted>0&&<p>And {unlisted} more in your planner.</p>}</>;
  if(list==='loading'||list==='idle')return <p role="status">Reading your planner…</p>;
  if(list==='failed')return <><p role="alert">Your planner couldn’t be read, so nothing can be sorted right now. Nothing was changed, and your choices are kept.</p><p><button type="button" onClick={()=>void evening.open()}>Try again</button></p></>;
  if(step===1)return <>
   <p>{left.length>0?'Choose for the ones you want to. The rest are not changed.':saved.length>0?'Everything is sorted.':'Nothing is left over. This part is already done.'}{goals>0?' '+count(goals,'goal is','goals are')+' also due, and can be changed in your planner.':''}</p>
   {left.length>0&&<ul>{left.map(task=><Leftover key={task.id} task={task} choice={memory.choices[task.id]} today={today} locked={locked} choose={choice=>evening.choose(task.id,choice)}/>)}</ul>}
   {saved.length>0&&<><h3>Saved</h3><ul className="evening-done">{saved.map(item=><li key={item.task.id+':'+item.task.revision}><span>{plainTitle(item.task.title)}</span><small>{savedText(item)}</small>{item.choice==='drop'&&<button type="button" disabled={locked} aria-label={'Undo drop: '+plainTitle(item.task.title)} onClick={()=>void evening.restore(item.task.id)}>Undo</button>}</li>)}</ul></>}</>;
  if(step===2)return choices.length===0?<p>Tomorrow’s list is empty. Enjoy that.</p>:<><p>It comes first in tomorrow’s list. Only this device remembers it.</p><div className="evening-firsts" role="radiogroup" aria-label="First thing tomorrow">{[...choices,null].map(task=><label key={task?.id??'none'}><input type="radio" name="evening-first" checked={first===(task?.id??null)} onChange={()=>evening.first(task?.id??null)}/><span><strong>{task?plainTitle(task.title):'Decide in the morning'}</strong><small>{!task?'No first task':indiaDateKey(Date.parse(task.due))===tomorrow?isDateOnlyDeadline(task.due)?'Tomorrow, any time':'Tomorrow, '+clockTime(task.due):'Carried over from '+dueDay(task.due)}</small></span></label>)}</div></>;
  return <><p className="evening-tomorrow">Tomorrow, {longDay(tomorrow)}</p><ul className="evening-done"><li><span>First thing</span><small>{plainTitle(choices.find(task=>task.id===first)?.title??'You can decide in the morning')}</small></li><li><span>On your list</span><small>{choices.length===0?'Nothing yet':count(choices.length,'task','tasks')}</small></li>{(events.state==='ready'||events.state==='stale')&&<li><span>First event</span><small>{event?event.title+(event.allDay?'':', '+eventTime(event,tomorrow)):'No events'}</small></li>}</ul>
   {waiting===0&&!stopped&&<p>Nothing more to do tonight.</p>}</>;
 };
 const problem=unsure?<div className="evening-problem" role="alert"><p>“{plainTitle(changes.title)}” was sent, but the planner hasn’t confirmed it. It won’t be sent twice, and nothing was sent after it.</p><button type="button" disabled={changes.phase==='checking'} onClick={()=>void evening.check()}>{changes.phase==='checking'?'Checking…':'Check if it was saved'}</button></div>
  :stopped?<div className="evening-problem" role="alert"><p>{stopped.reason==='changed'?'“'+plainTitle(stopped.title)+'” was changed or deleted in another tab or device, so nothing was overwritten.'+(list==='ready'?' This list now shows what the planner has.':''):stopped.reason==='refused'?'“'+plainTitle(stopped.title)+'” wasn’t changed: nothing was saved for it, or for anything after it.':stopped.reason==='unsure'?'“'+plainTitle(stopped.title)+'” may already be changed: an earlier try was never confirmed, and this one didn’t go through. Nothing was sent after it.':'“'+plainTitle(stopped.title)+'” couldn’t be confirmed. This list now shows what the planner has.'}{waiting>0?' Your other choices are kept. You can save again, or leave them.':''}</p></div>
  :last&&waiting>0?<div className="evening-problem"><p>{count(waiting,'choice is','choices are')} not saved, so nothing was changed for {waiting===1?'it':'them'}.</p><button type="button" onClick={()=>go(1)}>Go back to {waiting===1?'it':'them'}</button></div>:null;
 const primary=step===1&&waiting>0?<button type="button" className="evening-primary" aria-disabled={locked} onClick={()=>{if(!locked)void evening.save();}}>{saving?'Saving…':'Save '+count(waiting,'change','changes')}</button>
  :last?<button type="button" className="evening-primary" onClick={goodNight}>Good night</button>:<button type="button" className="evening-primary" aria-disabled={saving} onClick={()=>{if(!saving)go(step+1);}}>Next</button>;
 return <dialog ref={dialog} className="evening-close" aria-labelledby="evening-title" onClose={closed}>
  <div className="evening-head"><div><small>{asking?'Before the day closes':'Step '+(step+1)+' of '+STEPS.length}</small><h2 ref={title} id="evening-title" tabIndex={-1}>{asking?'How many steps?':STEPS[step]}</h2></div><button type="button" className="evening-x" aria-label="Close, and keep my choices" onClick={()=>dialog.current?.close()}><HomeIcon name="close"/></button></div>
  <div className="evening-progress" aria-hidden="true">{STEPS.map((name,index)=><i key={name} data-on={index<=step}/>)}</div>
  {asking&&steps?<ClosingStepsForm steps={steps} dayName={longDay(today)} finish={close}/>:<><div className="evening-body">{body()}</div>{problem}
  <p className="home-hidden" role="status">{saving?'Saving…':saved.length>0&&!problem?count(saved.length,'task','tasks')+' sorted.':''}</p>
  <div className="evening-foot">{step>0&&<button type="button" disabled={saving} onClick={()=>go(step-1)}>Back</button>}<span/>{!last&&<button type="button" className="evening-link" disabled={saving} onClick={()=>go(STEPS.length-1)}>Skip to the end</button>}{primary}</div></>}
 </dialog>;
}
