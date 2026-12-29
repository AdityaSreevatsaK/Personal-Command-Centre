// Today: the workout of the day as pictures, with one bar to start it or to say that it was done. The workout for every
// day has a card of its own, and neither of the two ever counts for the other.
import React,{useEffect,useRef,useState,type ReactNode} from 'react';
import {plannedOn,type Saved,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import {isExtra,usualMinutes} from '../../../../api/src/modules/health/workout-daily';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {blocked,ConfirmDelete} from './WellnessForms';
import {ExercisePicture} from './ExercisePicture';
import type {Keeper} from './workout-keeper';
import {lineOf} from './workout-library';
import {canReopen,completeToday,reopenMarked,undoComplete,type NotCompleted} from './workout-complete';
import {kcalText,workoutKcal,type Body} from './workout-energy';
import {minutesOf,sessionChips,shortSets} from './workout-lines';
import {completeSession,extraOn,longDate,markedWhole,plannedTemplate,plural,sessionStatus,shortDate,STATUS,templateSets} from './workout-model';
import {createPress} from './workout-press';
import {DailyCard,type Face} from './WorkoutDaily';
import {Tick,Tiles,WeekMarks,type WorkoutsData} from './WorkoutParts';
import {SaveChoice,SaveLine} from './WorkoutSaving';
import {isNeedless,type MonthsRead,type SessionKeeper,type WorkoutsClient} from './workouts-client';
export type OpenActions=Readonly<{start:(template:Template|null,date:string)=>void|Promise<void>;resume:(session:Saved<Session>,finish:boolean)=>void;deleting:(id:string)=>boolean;see:(id:string)=>void}>;
// What "Done" and "Undo" need. `edit` opens a saved workout to correct it.
type Marking=Readonly<{profileId:string;starting:string|null;workouts:WorkoutsClient;months:Pick<MonthsRead,'from'|'to'>;still:()=>boolean;weighed:()=>Promise<unknown>;edit:(session:Saved<Session>)=>void;retry:()=>void}>;
// Workouts of today that were started and left before their first set.
type Begun=Readonly<{begun:readonly SessionKeeper[];back:(keeper:SessionKeeper)=>void}>;
type Props=OpenActions&Marking&Begun&{data:WorkoutsData;body:Body|null;climbs:Keeper<number>;client:WellnessClient;write:WellnessWrite;fresh:boolean;discard:(id:string)=>boolean;newWorkout:()=>void;notices:ReactNode};
export function Chooser({templates,date,start}:{templates:readonly Template[];date:string;start:OpenActions['start']}){
 return <div className="wk-choose" role="group" aria-label={'Choose a workout for '+longDate(date)}>{templates.map(template=><button key={template.id} type="button" onClick={()=>void start(template,date)}>{template.name}</button>)}<button type="button" onClick={()=>void start(null,date)}>Blank workout</button></div>;
}
// What happened when nothing was recorded.
const NOT_MARKED:Readonly<Record<Exclude<NotCompleted,'late'>,string>>={there:'Today already has this workout, or another one in its place, from another device or tab, so nothing was added.',saving:'A workout of today is still being saved or removed, so nothing was added. Try again in a moment.',changed:'Your plan was changed elsewhere, so nothing was recorded. Check today\'s workout and press again.',unread:'Nothing was recorded, because your workouts could not be checked. See if you are online, then press again.'};
// Marks a workout of today as complete, and takes that back. `adding` is the one that is on its way.
function useMarking(data:WorkoutsData,{profileId,workouts,months,still,starting,weighed,retry}:Marking){
 const {today,library,plan,extras}=data,[asking,setAsking]=useState<string|null>(null),[notice,setNotice]=useState(''),[said,setSaid]=useState(''),box=useRef<HTMLElement>(null),card=useRef<HTMLElement>(null),next=useRef<Readonly<{said:string;of:Session|Template;keeper?:SessionKeeper}>|null>(null);
 const waiting=workouts.unsaved(profileId).filter(({date})=>date===today),made=waiting.map(keeper=>keeper.getSnapshot()).find(({data:made,stored})=>stored.revision===0&&made?.status==='finished')?.data,adding=asking??(made?made.templateId??'':null);
 // Said once it is stored, and not before. The pressed button is gone then, so the focus moves to what took its place.
 useEffect(()=>{
  if(!next.current||adding!==null||waiting.length)return;const {said,of,keeper}=next.current,extra=isExtra(extras,plan,{templateId:'templateId' in of?of.templateId:of.id,date:today});next.current=null;
  if(keeper&&isNeedless(keeper))setNotice(NOT_MARKED.there);else setSaid(said);
  const {activeElement}=document;if(!activeElement||activeElement===document.body)(extra?card.current??box.current:box.current)?.focus({preventScroll:true});
 });
 async function complete(template:Template){
  if(adding!==null||starting!==null||!still())return;
  setAsking(template.id);setNotice('');
  const outcome=await completeToday({workouts,profileId,today,months,shown:completeSession(template,today,library,usualMinutes(extras,template.id)),still,weighed});
  setAsking(null);if(typeof outcome==='object'){next.current={said:template.name+' is marked as complete.',of:template,keeper:outcome};return;}
  if(outcome!=='late')setNotice(NOT_MARKED[outcome]);
  // The list on the screen is out of date.
  if(outcome==='there'||outcome==='changed')retry();
 }
 const undo=(entry:Saved<Session>)=>{next.current={said:entry.data.name+' is not marked as complete any more.',of:entry.data};setNotice('');undoComplete(workouts,profileId,entry,usualMinutes(extras,entry.data.templateId));};
 const reopen=(entry:Saved<Session>)=>{next.current={said:entry.data.name+' is open again.',of:entry.data};setNotice('');reopenMarked(workouts,profileId,entry);};
 return {box,card,adding,notice,said,complete,undo,reopen,removing:(id:string)=>waiting.some(keeper=>keeper.id===id&&keeper.getSnapshot().data===null)};
}
function Hero({at,face:{state,title,chips,lines=[]},today}:{at:React.Ref<HTMLElement>;face:Face;today:string}){
 const line=lines.find(({section})=>section==='main')??lines[0];
 return <section ref={at} tabIndex={-1} className="wk-hero" aria-label="Today">{line&&<div className="wk-hero-picture" aria-hidden="true"><ExercisePicture exerciseId={line.exerciseId} name={line.name} size="tile"/></div>}
  <div className="wk-hero-words"><p><span>{longDate(today)}</span>{state&&<span>{state}</span>}</p><h3>{title}</h3>{chips.length>0&&<ul className="wk-plain wk-chips">{chips.map(chip=><li key={chip}>{chip}</li>)}</ul>}</div></section>;
}
function useFaces({data,body,begun,back,start,resume,deleting,see,newWorkout,...marking}:OpenActions&Marking&Begun&{data:WorkoutsData;body:Body|null;newWorkout:()=>void}){
 const mark=useMarking(data,marking),{adding,removing}=mark,busy=adding!==null||marking.starting!==null,{plan,library,sessions,today,extras}=data,[press]=useState(createPress),{once}=press;
 const here=sessions.filter(x=>x.data.date===today),template=plannedTemplate(plan,today,data.grows),extra=extraOn(plan,extras,today,data.grows),beside=(session:Session)=>isExtra(extras,plan,session);
 // Two cards can ask for the same thing, so a button of the second one is named after its workout.
 const named=(label:string,session:Session)=>beside(session)?{'aria-label':label+' '+session.name}:{};
 const main=(label:string,act:()=>void,more:React.ButtonHTMLAttributes<HTMLButtonElement>={})=><button type="button" className="wellness-primary" {...more} onClick={once(act)}>{label}</button>;
 const kept=(entry:Saved<Session>):Face=>{
  const {id,data:session}=entry,{name}=session,undo=markedWhole(session,usualMinutes(extras,session.templateId));
  return {key:'saved '+id,status:sessionStatus(session),state:STATUS[sessionStatus(session)][0],title:name,chips:sessionChips(session),lines:session.items,circuits:session.circuits,session,
   bar:removing(id)?<span role="status">Removing…</span>:<>{undo?<button type="button" aria-label={'Undo: '+name+' was not done today'} disabled={deleting(id)} onClick={once(()=>mark.undo(entry))}>Undo</button>:canReopen(entry)?<button type="button" aria-label={'Undo mark as done: open '+name+' again as it was'} disabled={deleting(id)} onClick={once(()=>mark.reopen(entry))}>Undo</button>:<button type="button" aria-label={'Open '+name+', '+longDate(session.date)} onClick={once(()=>see(id))}>Open</button>}
    <button type="button" aria-label={'Change '+name+' of today'} disabled={deleting(id)} onClick={once(()=>marking.edit(entry))}>Change</button></>};
 };
 // What there is of today for the card of the day, or for the one of every day.
 const facesOf=(own:(session:Session)=>boolean):readonly Face[]=>[
  ...here.filter(({data:session})=>session.status==='open'&&own(session)).map((entry):Face=>({key:'open '+entry.id,status:'doing',state:'Open',title:entry.data.name,chips:[shortSets(entry.data)],lines:entry.data.items,circuits:entry.data.circuits,session:entry.data,bar:main('Continue',()=>resume(entry,false),{disabled:deleting(entry.id),...named('Continue',entry.data)})})),
  ...begun.filter(keeper=>own(keeper.getSnapshot().data!)).map((keeper):Face=>{const session=keeper.getSnapshot().data!;return {key:'begun '+keeper.opening,status:'doing',state:'Open',title:keeper.name,chips:[shortSets(session)],lines:session.items,circuits:session.circuits,session,bar:main('Continue',()=>back(keeper),named('Continue',session))};}),
  ...here.filter(({data:session})=>session.status==='finished'&&own(session)).map(kept)];
 const toDo=(template:Template):Face=>{
  const session=completeSession(template,today,library,usualMinutes(extras,template.id)),kcal=workoutKcal(session,body),saving=adding===template.id;
  return {key:'plan '+template.id,title:template.name,chips:[minutesOf(template,extras)+' min',plural(template.lines.length,'exercise'),...(kcal===null?[]:[kcalText(kcal)])],lines:template.lines,circuits:template.circuits,
   bar:<>{main(marking.starting===template.id?'Starting…':'Start',()=>{if(!busy)void start(template,today);},{'aria-disabled':busy||undefined,...named(marking.starting===template.id?'Starting':'Start',session)})}{templateSets(template)>0&&<button type="button" className="wk-go-done" aria-label={saving?'Saving…':'Done: save '+template.name+' with its planned numbers'} aria-disabled={busy||undefined} onClick={once(()=>void mark.complete(template))}>{saving?'Saving…':<><Tick/>Done</>}</button>}</>};
 };
 const day=():Face=>{
  if(template)return toDo(template);
  if(plannedOn(plan,today)?.kind==='rest')return {key:'rest',title:'Recovery',chips:[]};
  if(plan?.templates.length)return {key:'free',title:'Nothing planned',chips:[]};
  return {key:'new',title:library.length?'Your exercises':'No workouts yet',chips:[],lines:library.map(lineOf),bar:<>{main(library.length?'Log a workout':'New workout',()=>{if(library.length)void start(null,today);else newWorkout();})}{library.length?<button type="button" onClick={once(newWorkout)}>Make one</button>:<button type="button" aria-label="Log a workout without a plan" onClick={once(()=>void start(null,today))}>Log one</button>}</>};
 };
 const [face=day(),...others]=facesOf(session=>!beside(session)),[daily=extra&&toDo(extra),...more]=facesOf(beside),keys=face.key+' '+daily?.key;
 // What has just changed under a thumb is not pressed by the tap before it.
 const shown=useRef(keys);useEffect(()=>{if(shown.current!==keys){shown.current=keys;press.drawn();}});
 return {mark,face,daily,others:[...others,...more],ongoing:here.some(({data:session})=>session.status==='open'&&!beside(session))||begun.some(keeper=>!beside(keeper.getSnapshot().data!)),extra};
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
 const {data,profileId,still,start}=own,{plan,sessions,today}=data,{mark,face,daily,others,ongoing,extra}=useFaces(own),[choosing,setChoosing]=useState(false),earlier=sessions.filter(x=>x.data.status==='open'&&x.data.date<today),templates=(plan?.templates??[]).filter(({id})=>id!==extra?.id),free=face.key==='rest'||face.key==='free';
 return <div className="wk-today"><p className="wk-mini" aria-hidden="true"><b>{face.title}</b><span>{longDate(today)}</span></p>
  <Hero at={mark.box} face={face} today={today}/><WeekMarks data={data}/><p className="wellness-hidden" role="status">{mark.said}</p>{mark.notice&&<p className="wk-care" role="alert">{mark.notice}</p>}{notices}
  {earlier.length>0&&<Unfinished profileId={profileId} entries={earlier} client={client} write={write} fresh={fresh} resume={own.resume} discard={discard}/>}
  {daily&&<DailyCard at={mark.card} face={daily} data={data}/>}
  {free&&<Chooser templates={templates} date={today} start={start}/>}
  {face.lines&&face.lines.length>0&&<Tiles key={'tiles '+face.key} lines={face.lines} circuits={face.circuits??[]} data={data} {...(face.session?{session:face.session}:{})}/>}
  {others.length>0&&<section className="wellness-panel" aria-label="Also today"><h4>Also today</h4><ul className="wk-plain">{others.map(({key,title,chips,bar})=><li key={key} className="wk-saved"><div><strong>{title}</strong><small>{chips.join(' · ')}</small></div><div className="wellness-actions">{bar}</div></li>)}</ul></section>}
  {(plannedOn(plan,today)?.kind!=='rest'||climbs.getSnapshot().data!==0||climbs.unsaved())&&face.key!=='new'&&<Stairs climbs={climbs} still={still}/>}
  {!free&&!ongoing&&face.key!=='new'&&(choosing?<Chooser templates={templates} date={today} start={start}/>:<button type="button" className="wellness-quiet wk-other" aria-expanded={false} onClick={()=>setChoosing(true)}>Another workout</button>)}
  {face.bar&&<div className="wk-go" key={'bar '+face.key}>{face.bar}</div>}</div>;
}
