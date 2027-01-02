// Small pieces that the Workouts tabs share: marks, status words, choices and lists of facts.
import React,{useEffect,useId,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {mondayOf,type Circuit,type PlanContent,type PlanLine,type Saved,type Session,type SessionItem} from '../../../../api/src/modules/health/workouts';
import type {Daily} from '../../../../api/src/modules/health/workout-daily';
import type {Grow,ReadStep} from '../../../../api/src/modules/health/workout-step';
import {useToday as useClockDay} from '../../core/use-today';
import {useRouteFocus} from '../workspace/route-focus';
import {startedElsewhere} from './workout-complete';
import {createDay} from './workout-day';
import {currentLine,libraryOf,type LibraryEntry} from './workout-library';
import {ExercisePicture} from './ExercisePicture';
import {circuitText,groupLines,paceText,partsOf,planNote,shortTarget,spanText,startToFinish,type Entry} from './workout-lines';
import type {MonthsRead,WorkoutsClient,WorkoutsRead} from './workouts-client';
import {addDays} from './wellness-series';
import {DAYS,dayStatus,discomfortText,doneText,FELT,itemStatus,longDate,repeatedDiscomfort,replacement,STATUS,targetText,type Mark as MarkName,type Status} from './workout-model';
// What was read of one profile. Sessions are oldest first. `extras` are the workouts for every day, now and before.
export type WorkoutsData=Readonly<{plan:PlanContent|null;planRevision:number;library:readonly LibraryEntry[];sessions:readonly Saved<Session>[];today:string;step:ReadStep|null;grows:readonly Grow[];extras:Daily;dailyRevision:number}>;
export const workoutsData=({plan,exercises,months,step,daily}:Extract<WorkoutsRead,{state:'ready'}>,workouts:WorkoutsClient,today:string):WorkoutsData=>({plan:plan?.data??null,planRevision:plan?.revision??0,library:libraryOf(exercises),sessions:workouts.current(months).sessions,today,step:step??null,grows:step?.grows??[],extras:daily?.spans??[],dailyRevision:daily?.revision??0});
const day=createDay();
// Moves on by itself while the page stays open, and at once when it is seen again. `notice` says why a press did nothing,
// for the page to show among its own messages. The next press, or leaving the page, takes it away.
export function useToday():Readonly<{today:string;still:()=>boolean;notice:string;tell:(notice:string)=>void}>{
 const {active}=useRouteFocus(),clockDay=useClockDay(),today=useSyncExternalStore(day.subscribe,day.getSnapshot,day.getSnapshot),[notice,tell]=useState('');
 useEffect(()=>{if(active)day.refresh();else tell('');},[active,clockDay]);
 return {today,notice,tell,still:()=>{const same=day.still(today);tell(same?'':'A new day has started, so nothing was saved. Check the page and press again.');return same;}};
}
// Asked before a workout of today is started: reads the day again, so that a second one is never begun by accident.
// No answer is waited for without a connection. `starting` is the workout that is asked about, or an empty text for a blank one.
export function useStarting(workouts:WorkoutsClient,profileId:string,{still,tell}:Pick<ReturnType<typeof useToday>,'still'|'tell'>){
 const [starting,setStarting]=useState<string|null>(null);
 return {starting,free:async({sessions,today}:Pick<WorkoutsData,'sessions'|'today'>,months:Pick<MonthsRead,'from'|'to'>,templateId:string|null):Promise<boolean>=>{
  if(starting!==null||!still())return false;
  if(!navigator.onLine)return true;
  const at=window.location.pathname;setStarting(templateId??'');
  const there=await startedElsewhere({workouts,profileId,today,months,templateId,shown:sessions.filter(({data})=>data.date===today).map(({id})=>id)});
  setStarting(null);if(window.location.pathname!==at||!still())return false;
  if(there)tell('Today already has a workout, begun on another device or in another tab. It is shown here now.');
  return !there;
 }};
}
const SHAPES:Readonly<Record<MarkName,ReactNode>>={
 plan:<circle cx="12" cy="12" r="8" strokeDasharray="3.2 3.1"/>,
 done:<><circle cx="12" cy="12" r="9" fill="currentColor"/><path d="m8 12.4 2.8 2.8L16 9.6" className="wk-cut"/></>,
 part:<><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></>,
 skip:<><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/></>,
 stop:<><rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M9.5 9.5h5v5h-5z" fill="currentColor"/></>,
 swap:<path d="M5 9h13l-3.5-3.5M19 15H6l3.5 3.5"/>,
 none:<path d="M7 12h10"/>,
 rest:<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z"/>
};
export function Shape({name,size=20}:{name:MarkName;size?:number}){return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{SHAPES[name]}</svg>;}
export function Mark({name}:{name:MarkName}){return <span className="wk-mark" data-kind={name}><Shape name={name}/></span>;}
export function Pill({status,word}:{status:Status;word?:string}){const [name,mark]=STATUS[status];return <span className="wk-pill" data-kind={mark}><Shape name={mark} size={16}/>{word??name}</span>;}
const TICK='m6.5 12.6 3.7 3.7 7.3-8',PLAY='M8 5.5v13l10.5-6.5z';
export function Tick(){return <svg className="wk-tick" aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d={TICK}/></svg>;}
// The seven days of this week, round and with one letter. A done day has a tick and a planned one a dot. Each is a button that
// shows it: `day` is the one that is shown and has a filled ground, and today always has a short line below its letter.
export function WeekMarks({data:{plan,sessions,today,extras},day:shown,onPick}:{data:WorkoutsData;day:string;onPick:(date:string)=>void}){
 const monday=mondayOf(today);
 return <ol className="wk-plain wk-seven" aria-label="This week">{DAYS.map((name,i)=>{const date=addDays(monday,i),status=dayStatus(plan,sessions,date,today,extras),now=date===today;return <li key={name} data-kind={STATUS[status][1]} data-today={now||undefined}><button type="button" className="wk-day" aria-pressed={date===shown} aria-label={longDate(date)+': '+STATUS[status][0]+(now?', today':'')} onClick={()=>onPick(date)}><DayMark letter={name[0]!} kind={STATUS[status][1]}/></button></li>;})}</ol>;
}
export function DayMark({letter,kind}:{letter:string;kind:MarkName}){return <span className="wk-round" data-kind={kind} aria-hidden="true">{kind==='done'?<Tick/>:letter}</span>;}
const ARROWS={up:'M12 19V5m-6 6 6-6 6 6',down:'M12 5v14m-6-6 6 6 6-6',before:'M19 12H5m6-6-6 6 6 6',after:'M5 12h14m-6-6 6 6-6 6'} as const;
export function ArrowButton({to,label,disabled=false,onClick}:{to:keyof typeof ARROWS;label:string;disabled?:boolean;onClick:()=>void}){
 // Not `disabled`, which would drop the keyboard focus at the last step.
 return <button type="button" className="wk-square" aria-label={label} aria-disabled={disabled||undefined} onClick={()=>{if(!disabled)onClick();}}><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={ARROWS[to]}/></svg></button>;
}
// The round buttons of a workout: play goes into it, and the tick saves it as done. They differ in shape and not only in
// their green. Never `disabled`, which would drop the keyboard focus while something is on its way.
export function DoButton({to,label,disabled=false,waiting=false,onClick}:{to:'play'|'tick';label:string;disabled?:boolean;waiting?:boolean;onClick:()=>void}){
 return <button type="button" className="wk-do" data-do={to} data-waiting={waiting||undefined} aria-label={label} title={label} aria-disabled={disabled||undefined} onClick={()=>{if(!disabled)onClick();}}>{to==='tick'?<Tick/>:<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><path fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" d={PLAY}/></svg>}</button>;
}
// One choice out of a few. With `optional`, pressing the chosen one clears it.
export function Choices<T extends string>({title,items,value,optional=false,onPick}:{title:string;items:Readonly<Record<T,string>>;value:T|'';optional?:boolean;onPick:(value:T|'')=>void}){
 return <div className="wellness-tags" role="group" aria-label={title}><span aria-hidden="true">{title}</span>{(Object.keys(items) as T[]).map(key=><button key={key} type="button" aria-pressed={key===value} onClick={()=>onPick(optional&&key===value?'':key)}>{items[key]}</button>)}</div>;
}
// The lines of a workout under their headings, with the ones of a circuit together. `beside` puts
// something next to the name of a circuit.
export function Grouped<T extends PlanLine|SessionItem>({lines,circuits,list,beside,children}:{lines:readonly T[];circuits:readonly Circuit[];list:string;beside?:(circuit:Circuit)=>ReactNode;children:(entry:Entry<T>)=>ReactNode}){
 return <div className="wk-groups">{groupLines(lines,circuits).map(({title,blocks},i)=><div key={i} role={title?'group':undefined} aria-label={title||undefined}>{title&&<h4>{title}</h4>}{blocks.map(({circuit,entries},x)=>{const rows=<ul className={'wk-plain '+list}>{entries.map(children)}</ul>;
  return circuit?<div key={x} className="wk-circuit-lines" role="group" aria-label={'Circuit: '+circuit.name}><div className="wk-circuit-head"><p><strong>Circuit: {circuit.name}</strong><small>{circuitText(circuit)}</small></p>{beside?.(circuit)}</div>{rows}</div>:<React.Fragment key={x}>{rows}</React.Fragment>;})}</div>)}</div>;
}
// Opens in a tab of its own. Nothing of it is loaded before that.
export function VideoLink({address,name}:{address:string;name:string}){return <a className="wellness-link wk-tap" href={address} target="_blank" rel="noopener noreferrer" aria-label={'Watch '+name+' on YouTube, in a new tab'}>Watch it on YouTube</a>;}
type Shown=PlanLine|SessionItem;
// The picture at the start of a row. The name stands beside it.
export function LinePicture({line}:{line:{exerciseId:string|null;name:string}|undefined}){return line&&<span className="wk-row-picture" aria-hidden="true"><ExercisePicture exerciseId={line.exerciseId} name={line.name} size="row"/></span>;}
// How one exercise is done, on a sheet over the page: a larger picture, the video, and the words that the tile leaves out.
function ExerciseSheet({line,item,note,known,seen,onClose}:{line:Shown;item:SessionItem|undefined;note:string;known:LibraryEntry['data']|undefined;seen:string|undefined;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),title=useId(),close=()=>dialog.current?.close(),ways=([['How',known?.how],['Safety',known?.safety]] as const).filter(([,words])=>words);
 useEffect(()=>{if(!dialog.current?.open)dialog.current?.showModal();dialog.current?.querySelector<HTMLElement>('.wk-show-close')?.focus();},[]);
 // A press beside the sheet closes it too.
 return <dialog ref={dialog} className="wk-show" aria-labelledby={title} onClose={onClose} onClick={event=>{if(event.target===event.currentTarget)close();}}><div className="wk-show-in">
  <div className="wk-show-top"><ExercisePicture exerciseId={line.exerciseId} name={line.name} size="stage"/><button type="button" className="wk-glass wk-show-close" aria-label="Close" onClick={close}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
   {known?.video&&<a className="wk-glass" href={known.video} target="_blank" rel="noopener noreferrer" aria-label={'Video of '+line.name+' on YouTube, in a new tab'}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d={PLAY}/></svg>Video</a>}</div>
  <div className="wk-show-words"><div><h3 id={title}>{line.name}</h3><p className="wk-show-aim">{targetText(line)}</p></div>
   {item&&item.sets.some(set=>set.state==='done')&&<p><strong>Done</strong> {doneText(item)}</p>}
   {seen&&<p className="wk-care">You recorded {seen} discomfort here twice or more lately. You can swap or skip it.</p>}
   {line.pace&&<div><h4>Pace</h4><p>{paceText(line.pace)}</p></div>}{note&&<div><h4>Note</h4><p>{note}</p></div>}
   {ways.map(([word,words])=><div key={word}><h4>{word}</h4><p>{words}</p></div>)}</div></div></dialog>;
}
// The exercises of a workout as pictures under their headings. A press on one opens its sheet. With `session`, its own
// copy of them and what is logged so far.
export function Tiles({lines,circuits=[],data:{library,sessions,today},session}:{lines:readonly Shown[];circuits?:readonly Circuit[];data:WorkoutsData;session?:Session}){
 const [open,setOpen]=useState<number|null>(null),own=(at:number):Shown=>{const line=lines[at]!;return 'lineNote' in line?line:currentLine(line,library);},shown=open===null?undefined:lines[open]&&own(open);
 const status=(at:number)=>session&&STATUS[itemStatus(session,at,session.status==='open')];
 return <div className="wk-parts">{partsOf(lines,circuits).map(({title,note,entries},i)=><div key={i} role={title?'group':undefined} aria-label={title||undefined}>{title&&<div className="wk-part-head"><h4>{title}</h4>{note&&<span>{note}</span>}</div>}<ul className="wk-plain wk-tiles">{entries.map(({at})=>{
   const line=own(at),state=status(at),seen=repeatedDiscomfort(sessions,line.exerciseId,today);
   return <li key={at}><button type="button" className="wk-tile" data-kind={state?.[1]} aria-haspopup="dialog" onClick={()=>setOpen(at)}><span className="wk-tile-picture" aria-hidden="true"><ExercisePicture exerciseId={line.exerciseId} name={line.name} size="tile"/></span>
    {state&&state[1]!=='plan'&&<span className="wk-tile-mark">{state[1]==='done'?<Tick/>:<Shape name={state[1]}/>}<span className="wellness-hidden">{state[0]}. </span></span>}{seen&&<span className="wk-tile-care"><span aria-hidden="true">!</span><span className="wellness-hidden">Discomfort recorded lately. </span></span>}
    <span className="wk-tile-words"><strong>{line.name}</strong> <span aria-hidden="true">{shortTarget(line)}</span><span className="wellness-hidden">{targetText(line)}</span></span></button></li>;})}</ul></div>)}
  {shown&&<ExerciseSheet key={open} line={shown} item={session?.items[open!]} note={planNote(shown)} known={library.find(({id})=>id===shown.exerciseId)?.data} seen={repeatedDiscomfort(sessions,shown.exerciseId,today)?.places} onClose={()=>setOpen(null)}/>}</div>;
}
// The time since Start while a workout is open, with every break. It redraws only itself, so nothing that is typed is disturbed.
export function SinceStart({from}:{from:number}){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),5000);return()=>clearInterval(timer);},[]);
 return <>Since start <b>{spanText(Math.max(0,now-from))}</b></>;
}
// Both times of a finished workout, each by its name. Only one with a known finish has them: older minutes may be either.
export function Times({session}:{session:Session}){
 const whole=startToFinish(session);
 return whole&&<p className="wk-times">Start to finish <b>{whole}</b>{session.minutes!==null&&<> · Active <b>{session.minutes}{'\u00a0'}min</b></>}</p>;
}
// Everything one workout holds, each exercise with what was planned beside what was done.
export function SessionFacts({session}:{session:Session}){
 const fact=(name:string,text:string,key=name)=><div key={key}><dt>{name}</dt><dd>{text}</dd></div>;
 return <ul className="wk-plain wk-facts-list">{session.items.map((item,at)=>{const instead=replacement(session,at),status=itemStatus(session,at,session.status==='open');return <li key={at}><LinePicture line={item}/><div><div className="wk-item-head"><h5>{item.name}</h5>{status==='done'?<span className="wk-done"><Tick/><span className="wellness-hidden">Done</span></span>:<Pill status={status}/>}</div>
  <p>{doneText(item)}</p><dl>{doneText(item)!==targetText(item)&&fact(item.added?'Target':'Planned',targetText(item))}{item.swappedFrom&&fact('In place of',item.swappedFrom)}{instead&&fact('Instead',instead.name)}{item.effort&&fact('Felt',FELT[item.effort])}{item.note&&fact('Note',item.note)}{item.discomfort.map((entry,i)=>fact('Discomfort',discomfortText(entry),'d'+i))}</dl></div></li>;})}</ul>;
}
