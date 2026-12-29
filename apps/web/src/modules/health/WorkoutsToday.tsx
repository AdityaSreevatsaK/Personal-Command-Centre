// Today: the workout of the day as pictures, with one bar to start it or to say that it was done.
import React,{useEffect,useRef,useState,type ReactNode} from 'react';
import {plannedOn,type Circuit,type PlanLine,type Saved,type Session,type SessionItem,type Template} from '../../../../api/src/modules/health/workouts';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {blocked,ConfirmDelete} from './WellnessForms';
import {ExercisePicture} from './ExercisePicture';
import type {Keeper} from './workout-keeper';
import {lineOf} from './workout-library';
import {canReopen,completeToday,reopenMarked,undoComplete,type NotCompleted} from './workout-complete';
import {kcalText,workoutKcal,type Body} from './workout-energy';
import {plannedMinutes,sessionChips,shortSets} from './workout-lines';
import {completeSession,longDate,markedWhole,plannedTemplate,plural,sessionStatus,shortDate,STATUS,templateSets} from './workout-model';
import {createPress} from './workout-press';
import {Tick,Tiles,WeekMarks,type WorkoutsData} from './WorkoutParts';
import {SaveChoice,SaveLine} from './WorkoutSaving';
import {isNeedless,type MonthsRead,type SessionKeeper,type WorkoutsClient} from './workouts-client';
export type OpenActions=Readonly<{start:(template:Template|null,date:string)=>void|Promise<void>;resume:(session:Saved<Session>,finish:boolean)=>void;deleting:(id:string)=>boolean;see:(id:string)=>void}>;
// What "Done" and "Undo" need. `edit` opens a saved workout to correct it.
type Marking=Readonly<{profileId:string;starting:boolean;workouts:WorkoutsClient;months:Pick<MonthsRead,'from'|'to'>;still:()=>boolean;weighed:()=>Promise<unknown>;edit:(session:Saved<Session>)=>void;retry:()=>void}>;
// Workouts of today that were started and left before their first set.
type Begun=Readonly<{begun:readonly SessionKeeper[];back:(keeper:SessionKeeper)=>void}>;
type Props=OpenActions&Marking&Begun&{data:WorkoutsData;body:Body|null;climbs:Keeper<number>;client:WellnessClient;write:WellnessWrite;fresh:boolean;discard:(id:string)=>boolean;newWorkout:()=>void;notices:ReactNode};
export function Chooser({templates,date,start}:{templates:readonly Template[];date:string;start:OpenActions['start']}){
 return <div className="wk-choose" role="group" aria-label={'Choose a workout for '+longDate(date)}>{templates.map(template=><button key={template.id} type="button" onClick={()=>void start(template,date)}>{template.name}</button>)}<button type="button" onClick={()=>void start(null,date)}>Blank workout</button></div>;
}
// What happened when nothing was recorded.
const NOT_MARKED:Readonly<Record<Exclude<NotCompleted,'late'>,string>>={there:'Today already has a workout, saved on another device or in another tab, so nothing was added.',saving:'A workout of today is still being saved or removed, so nothing was added. Try again in a moment.',changed:'Your plan was changed elsewhere, so nothing was recorded. Check today\'s workout and press again.',unread:'Nothing was recorded, because your workouts could not be checked. See if you are online, then press again.'};
// Marks today's workout as complete, and takes that back.
function useMarking(data:WorkoutsData,{profileId,workouts,months,still,starting,weighed,retry}:Marking){
 const {today,library}=data,[asking,setAsking]=useState(false),[notice,setNotice]=useState(''),[said,setSaid]=useState(''),box=useRef<HTMLElement>(null),next=useRef<Readonly<{said:string;keeper?:SessionKeeper}>|null>(null);
 const waiting=workouts.unsaved(profileId).filter(({date})=>date===today),adding=asking||waiting.some(keeper=>{const {data:made,stored}=keeper.getSnapshot();return stored.revision===0&&made?.status==='finished';});
 // Said once it is stored, and not before. The pressed button is gone then, so the focus moves to what took its place.
 useEffect(()=>{
  if(!next.current||adding||waiting.length)return;const {said,keeper}=next.current;next.current=null;
  if(keeper&&isNeedless(keeper))setNotice(NOT_MARKED.there);else setSaid(said);
  const {activeElement}=document;if(!activeElement||activeElement===document.body)box.current?.focus({preventScroll:true});
 });
 async function complete(template:Template){
  if(adding||starting||!still())return;
  setAsking(true);setNotice('');
  const outcome=await completeToday({workouts,profileId,today,months,shown:completeSession(template,today,library),still,weighed});
  setAsking(false);if(typeof outcome==='object'){next.current={said:template.name+' is marked as complete.',keeper:outcome};return;}
  if(outcome!=='late')setNotice(NOT_MARKED[outcome]);
  // The list on the screen is out of date.
  if(outcome==='there'||outcome==='changed')retry();
 }
 const undo=(entry:Saved<Session>)=>{next.current={said:entry.data.name+' is not marked as complete any more.'};setNotice('');undoComplete(workouts,profileId,entry);};
 const reopen=(entry:Saved<Session>)=>{next.current={said:entry.data.name+' is open again.'};setNotice('');reopenMarked(workouts,profileId,entry);};
 return {box,adding,notice,said,complete,undo,reopen,removing:(id:string)=>waiting.some(keeper=>keeper.id===id&&keeper.getSnapshot().data===null)};
}
// What stands at the top: a picture, a name and a few numbers, with its exercises and its buttons.
type Face=Readonly<{key:string;state?:string;title:string;chips:readonly string[];lines?:readonly (PlanLine|SessionItem)[];circuits?:readonly Circuit[];session?:Session;bar?:ReactNode}>;
function Hero({at,face:{state,title,chips,lines=[]},today}:{at:React.Ref<HTMLElement>;face:Face;today:string}){
 const line=lines.find(({section})=>section==='main')??lines[0];
 return <section ref={at} tabIndex={-1} className="wk-hero" aria-label="Today">{line&&<div className="wk-hero-picture" aria-hidden="true"><ExercisePicture exerciseId={line.exerciseId} name={line.name} size="tile"/></div>}
  <div className="wk-hero-words"><p><span>{longDate(today)}</span>{state&&<span>{state}</span>}</p><h3>{title}</h3>{chips.length>0&&<ul className="wk-plain wk-chips">{chips.map(chip=><li key={chip}>{chip}</li>)}</ul>}</div></section>;
}
function useFaces({data,body,begun,back,start,resume,deleting,see,newWorkout,...marking}:OpenActions&Marking&Begun&{data:WorkoutsData;body:Body|null;newWorkout:()=>void}){
 const mark=useMarking(data,marking),{adding,removing}=mark,busy=adding||marking.starting,{plan,library,sessions,today}=data,[press]=useState(createPress),{once}=press;
 const here=sessions.filter(x=>x.data.date===today),open=here.filter(x=>x.data.status==='open'),saved=here.filter(x=>x.data.status==='finished'),template=plannedTemplate(plan,today,data.grows);
 const main=(label:string,act:()=>void,more:React.ButtonHTMLAttributes<HTMLButtonElement>={})=><button type="button" className="wellness-primary" {...more} onClick={once(act)}>{label}</button>;
 const kept=(entry:Saved<Session>):Face=>{
  const {id,data:session}=entry,{name}=session,undo=markedWhole(session);
  return {key:'saved '+id,state:STATUS[sessionStatus(session)][0],title:name,chips:sessionChips(session),lines:session.items,circuits:session.circuits,session,
   bar:removing(id)?<span role="status">Removing…</span>:<>{undo?<button type="button" aria-label={'Undo: '+name+' was not done today'} disabled={deleting(id)} onClick={once(()=>mark.undo(entry))}>Undo</button>:canReopen(entry)?<button type="button" aria-label={'Undo mark as done: open '+name+' again as it was'} disabled={deleting(id)} onClick={once(()=>mark.reopen(entry))}>Undo</button>:<button type="button" aria-label={'Open '+name+', '+longDate(session.date)} onClick={once(()=>see(id))}>Open</button>}
    <button type="button" aria-label={'Change '+name+' of today'} disabled={deleting(id)} onClick={once(()=>marking.edit(entry))}>Change</button></>};
 };
 const faces:readonly Face[]=[
  ...open.map((entry):Face=>({key:'open '+entry.id,state:'Open',title:entry.data.name,chips:[shortSets(entry.data)],lines:entry.data.items,circuits:entry.data.circuits,session:entry.data,bar:main('Continue',()=>resume(entry,false),{disabled:deleting(entry.id)})})),
  ...begun.map((keeper):Face=>{const session=keeper.getSnapshot().data!;return {key:'begun '+keeper.opening,state:'Open',title:keeper.name,chips:[shortSets(session)],lines:session.items,circuits:session.circuits,session,bar:main('Continue',()=>back(keeper))};}),
  ...saved.map(kept)];
 const day=():Face=>{
  if(template){
   const kcal=workoutKcal(completeSession(template,today,library),body);
   return {key:'plan '+template.id,title:template.name,chips:[plannedMinutes(template)+' min',plural(template.lines.length,'exercise'),...(kcal===null?[]:[kcalText(kcal)])],lines:template.lines,circuits:template.circuits,
    bar:<>{main(marking.starting?'Starting…':'Start',()=>{if(!busy)void start(template,today);},{'aria-disabled':busy||undefined})}{templateSets(template)>0&&<button type="button" className="wk-go-done" aria-label={adding?'Saving…':'Done: save '+template.name+' with its planned numbers'} aria-disabled={busy||undefined} onClick={once(()=>void mark.complete(template))}>{adding?'Saving…':<><Tick/>Done</>}</button>}</>};
  }
  if(plannedOn(plan,today)?.kind==='rest')return {key:'rest',title:'Recovery',chips:[]};
  if(plan?.templates.length)return {key:'free',title:'Nothing planned',chips:[]};
  return {key:'new',title:library.length?'Your exercises':'No workouts yet',chips:[],lines:library.map(lineOf),bar:<>{main(library.length?'Log a workout':'New workout',()=>{if(library.length)void start(null,today);else newWorkout();})}{library.length?<button type="button" onClick={once(newWorkout)}>Make one</button>:<button type="button" aria-label="Log a workout without a plan" onClick={once(()=>void start(null,today))}>Log one</button>}</>};
 };
 const [face=day(),...others]=faces;
 // What has just changed under a thumb is not pressed by the tap before it.
 const shown=useRef(face.key);useEffect(()=>{if(shown.current!==face.key){shown.current=face.key;press.drawn();}});
 return {mark,face,others,ongoing:open.length+begun.length>0};
}
function Stairs({climbs,still}:{climbs:Keeper<number>;still:()=>boolean}){
 const {data,phase}=climbs.getSnapshot(),count=data??0,change=(by:number)=>{if(still())climbs.change(count+by,600);};
 return <section className="wellness-panel wk-stairs" aria-label="Stairs outside a workout"><div><h4>Extra stairs</h4>{(phase!=='idle'||climbs.unsaved())&&<SaveLine keeper={climbs}/>}</div>
  <div className="wk-count"><button type="button" aria-label="Remove 1 climb" aria-disabled={count===0||undefined} onClick={()=>{if(count>0)change(-1);}}>−</button><strong role="status">{count}<span className="wellness-hidden"> {count===1?'climb':'climbs'}</span></strong><button type="button" aria-label="Add 1 climb" aria-disabled={count>=200||undefined} onClick={()=>{if(count<200)change(1);}}>+</button></div>
  <SaveChoice keeper={climbs} what="These climbs" describe={total=>plural(total??0,'climb')}/></section>;
}
// An open workout of an earlier day is never finished by itself.
function Unfinished({entries,profileId,client,write,fresh,resume,discard}:{profileId:string;discard:(id:string)=>boolean;entries:readonly Saved<Session>[];client:WellnessClient;write:WellnessWrite;fresh:boolean;resume:OpenActions['resume']}){
 const [asking,setAsking]=useState<string|null>(null),busy=blocked(write)||!fresh;
 return <section className="wellness-panel" aria-label="Not finished"><h4>Not finished</h4><ul className="wk-plain">{entries.map(entry=>{const {id,data:session}=entry,name=session.name+', '+shortDate(session.date);return <li key={id} className="wk-saved"><div><strong>{session.name}</strong><small>{shortDate(session.date)} · {shortSets(session)}</small></div>
  {asking===id?<ConfirmDelete label="Delete workout" question={<>Delete {name}? Its sets, notes and discomfort records go with it.</>} busy={busy} onCancel={()=>setAsking(null)} onDelete={()=>{if(discard(id))setAsking(null);else void client.write({command:'delete-workout-session',profileId,id,expected:entry.revision}).then(done=>{if(done)setAsking(null);});}}/>
   :<div className="wellness-actions"><button type="button" aria-label={'Finish '+name} onClick={()=>resume(entry,true)}>Finish</button><button type="button" aria-label={'Delete '+name} disabled={busy} onClick={()=>setAsking(id)}>Delete</button></div>}</li>;})}</ul></section>;
}
export function WorkoutsToday({climbs,client,write,fresh,discard,notices,...own}:Props){
 const {data,profileId,still,start}=own,{plan,sessions,today}=data,{mark,face,others,ongoing}=useFaces(own),[choosing,setChoosing]=useState(false),earlier=sessions.filter(x=>x.data.status==='open'&&x.data.date<today),templates=plan?.templates??[],free=face.key==='rest'||face.key==='free';
 return <div className="wk-today"><p className="wk-mini" aria-hidden="true"><b>{face.title}</b><span>{longDate(today)}</span></p>
  <Hero at={mark.box} face={face} today={today}/><WeekMarks data={data}/><p className="wellness-hidden" role="status">{mark.said}</p>{mark.notice&&<p className="wk-care" role="alert">{mark.notice}</p>}{notices}
  {earlier.length>0&&<Unfinished profileId={profileId} entries={earlier} client={client} write={write} fresh={fresh} resume={own.resume} discard={discard}/>}
  {free&&<Chooser templates={templates} date={today} start={start}/>}
  {face.lines&&face.lines.length>0&&<Tiles key={'tiles '+face.key} lines={face.lines} circuits={face.circuits??[]} data={data} {...(face.session?{session:face.session}:{})}/>}
  {others.length>0&&<section className="wellness-panel" aria-label="Also today"><h4>Also today</h4><ul className="wk-plain">{others.map(({key,title,chips,bar})=><li key={key} className="wk-saved"><div><strong>{title}</strong><small>{chips.join(' · ')}</small></div><div className="wellness-actions">{bar}</div></li>)}</ul></section>}
  {(plannedOn(plan,today)?.kind!=='rest'||climbs.getSnapshot().data!==0||climbs.unsaved())&&face.key!=='new'&&<Stairs climbs={climbs} still={still}/>}
  {!free&&!ongoing&&face.key!=='new'&&(choosing?<Chooser templates={templates} date={today} start={start}/>:<button type="button" className="wellness-quiet wk-other" aria-expanded={false} onClick={()=>setChoosing(true)}>Another workout</button>)}
  {face.bar&&<div className="wk-go" key={'bar '+face.key}>{face.bar}</div>}</div>;
}
