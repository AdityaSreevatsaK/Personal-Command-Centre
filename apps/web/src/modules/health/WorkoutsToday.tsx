// Today: the workout of the day as pictures, with one bar to start it or to say that it was done. The workout for every
// day has a card of its own, and neither of the two ever counts for the other.
import React,{useEffect,useRef,useState,type ReactNode} from 'react';
import {plannedOn,type PlanContent,type Saved,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import {isExtra,usualMinutes,usualMinutesOn} from '../../../../api/src/modules/health/workout-daily';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {blocked,ConfirmDelete} from './WellnessForms';
import {ExercisePicture} from './ExercisePicture';
import type {Keeper} from './workout-keeper';
import {lineOf} from './workout-library';
import {kcalText,workoutKcal,type Body} from './workout-energy';
import {minutesOf,sessionChips,shortSets} from './workout-lines';
import {completeSession,extraOn,longDate,plannedTemplate,plural,sameNameDays,sessionStatus,shortDate,STATUS,templateSets} from './workout-model';
import {createPress} from './workout-press';
import {DailyCard,type Face} from './WorkoutDaily';
import {markLabel,useMarking,type Marking} from './WorkoutMarking';
import {DoButton,Tick,Tiles,WeekMarks,type WorkoutsData} from './WorkoutParts';
import {SaveChoice,SaveLine} from './WorkoutSaving';
import type {SessionKeeper} from './workouts-client';
export type OpenActions=Readonly<{start:(template:Template|null,date:string)=>void|Promise<void>;resume:(session:Saved<Session>,finish:boolean)=>void;deleting:(id:string)=>boolean;see:(id:string)=>void}>;
// `edit` opens a saved workout to correct it.
type Editing=Marking&Readonly<{edit:(session:Saved<Session>)=>void}>;
// Workouts of today that were started and left before their first set.
type Begun=Readonly<{begun:readonly SessionKeeper[];back:(keeper:SessionKeeper)=>void}>;
type Props=OpenActions&Editing&Begun&{data:WorkoutsData;body:Body|null;climbs:Keeper<number>;client:WellnessClient;write:WellnessWrite;fresh:boolean;discard:(id:string)=>boolean;newWorkout:()=>void;notices:ReactNode};
export function Chooser({templates,week,date,start}:{templates:readonly Template[];week:PlanContent['week'];date:string;start:OpenActions['start']}){
 const days=sameNameDays(templates,week);
 return <div className="wk-choose" role="group" aria-label={'Choose a workout for '+longDate(date)}>{templates.map(template=><button key={template.id} type="button" onClick={()=>void start(template,date)}>{template.name}{days.has(template.id)&&<> <small>{days.get(template.id)}</small></>}</button>)}<button type="button" onClick={()=>void start(null,date)}>Blank workout</button></div>;
}
function Hero({at,face:{state,title,chips,lines=[]},today}:{at:React.Ref<HTMLElement>;face:Face;today:string}){
 const line=lines.find(({section})=>section==='main')??lines[0];
 return <section ref={at} tabIndex={-1} className="wk-hero" aria-label="Today">{line&&<div className="wk-hero-picture" aria-hidden="true"><ExercisePicture exerciseId={line.exerciseId} name={line.name} size="tile"/></div>}
  <div className="wk-hero-words"><p><span>{longDate(today)}</span>{state&&<span>{state}</span>}</p><h3>{title}</h3>{chips.length>0&&<ul className="wk-plain wk-chips">{chips.map(chip=><li key={chip}>{chip}</li>)}</ul>}</div></section>;
}
function useFaces({data,body,begun,back,start,resume,deleting,see,newWorkout,...marking}:OpenActions&Editing&Begun&{data:WorkoutsData;body:Body|null;newWorkout:()=>void}){
 const mark=useMarking(data,marking),{adding,removing}=mark,busy=adding!==null||marking.starting!==null,{plan,library,sessions,today,extras}=data,[press]=useState(createPress),{once}=press;
 const here=sessions.filter(x=>x.data.date===today),template=plannedTemplate(plan,today,data.grows),extra=extraOn(plan,extras,today,data.grows),beside=(session:Session)=>isExtra(extras,plan,session);
 const main=(label:string,act:()=>void,more:React.ButtonHTMLAttributes<HTMLButtonElement>={})=><button type="button" className="wellness-primary" {...more} onClick={once(act)}>{label}</button>;
 // The workout for every day has round buttons beside its name instead.
 const goOn=(session:Session,act:()=>void,disabled=false):Pick<Face,'quick'|'bar'>=>beside(session)?{quick:<DoButton to="play" label={'Continue '+session.name} disabled={disabled} onClick={once(act)}/>}:{bar:main('Continue',act,{disabled})};
 const kept=(entry:Saved<Session>):Face=>{
  const {id,data:session}=entry,{name}=session,takeBack=mark.takeBack(entry);
  return {key:'saved '+id,status:sessionStatus(session),state:STATUS[sessionStatus(session)][0],title:name,chips:sessionChips(session),lines:session.items,circuits:session.circuits,session,
   bar:removing(id)?<span role="status">Removing…</span>:<>{takeBack?<button type="button" aria-label={takeBack.label} disabled={deleting(id)} onClick={once(takeBack.act)}>Undo</button>:<button type="button" aria-label={'Open '+name+', '+longDate(session.date)} onClick={once(()=>see(id))}>Open</button>}
    <button type="button" aria-label={'Change '+name+' of today'} disabled={deleting(id)} onClick={once(()=>marking.edit(entry))}>Change</button></>};
 };
 // What there is of today for the card of the day, or for the one of every day.
 const facesOf=(own:(session:Session)=>boolean):readonly Face[]=>[
  ...here.filter(({data:session})=>session.status==='open'&&own(session)).map((entry):Face=>({key:'open '+entry.id,status:'doing',state:'Open',title:entry.data.name,chips:[shortSets(entry.data)],lines:entry.data.items,circuits:entry.data.circuits,session:entry.data,...goOn(entry.data,()=>resume(entry,false),deleting(entry.id))})),
  ...begun.filter(keeper=>own(keeper.getSnapshot().data!)).map((keeper):Face=>{const session=keeper.getSnapshot().data!;return {key:'begun '+keeper.opening,status:'doing',state:'Open',title:keeper.name,chips:[shortSets(session)],lines:session.items,circuits:session.circuits,session,...goOn(session,()=>back(keeper))};}),
  ...here.filter(({data:session})=>session.status==='finished'&&own(session)).map(kept)];
 const toDo=(template:Template):Face=>{
  const session=completeSession(template,today,library,usualMinutes(extras,template.id)),kcal=workoutKcal(session,body,usualMinutesOn(extras,session)),saving=adding===template.id;
  const begin=()=>{if(!busy)void start(template,today);},done=()=>void mark.complete(template),starting=marking.starting===template.id,whole=templateSets(template)>0;
  // The card of the workout for every day says how many exercises it has below them.
  const own=beside(session),face={key:'plan '+template.id,title:template.name,chips:[minutesOf(template,extras)+' min',...(own?[]:[plural(template.lines.length,'exercise')]),...(kcal===null?[]:[kcalText(kcal)])],lines:template.lines,circuits:template.circuits};
  if(own)return {...face,saving,quick:<><DoButton to="play" label={(starting?'Starting ':'Start ')+template.name} disabled={busy} onClick={once(begin)}/>{whole&&<DoButton to="tick" label={saving?'Saving '+template.name:markLabel(template)} waiting={saving} disabled={busy} onClick={once(done)}/>}</>};
  return {...face,bar:<>{main(starting?'Starting…':'Start',begin,{'aria-disabled':busy||undefined})}{whole&&<button type="button" className="wk-go-done" aria-label={saving?'Saving…':markLabel(template)} aria-disabled={busy||undefined} onClick={once(done)}>{saving?'Saving…':<><Tick/>Done</>}</button>}</>};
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
  {free&&<Chooser templates={templates} week={plan?.week??[]} date={today} start={start}/>}
  {face.lines&&face.lines.length>0&&<Tiles key={'tiles '+face.key} lines={face.lines} circuits={face.circuits??[]} data={data} {...(face.session?{session:face.session}:{})}/>}
  {others.length>0&&<section className="wellness-panel" aria-label="Also today"><h4>Also today</h4><ul className="wk-plain">{others.map(({key,title,chips,quick,bar})=><li key={key} className="wk-saved"><div><strong>{title}</strong><small>{chips.join(' · ')}</small></div><div className="wellness-actions">{quick}{bar}</div></li>)}</ul></section>}
  {(plannedOn(plan,today)?.kind!=='rest'||climbs.getSnapshot().data!==0||climbs.unsaved())&&face.key!=='new'&&<Stairs climbs={climbs} still={still}/>}
  {!free&&!ongoing&&face.key!=='new'&&(choosing?<Chooser templates={templates} week={plan?.week??[]} date={today} start={start}/>:<button type="button" className="wellness-quiet wk-other" aria-expanded={false} onClick={()=>setChoosing(true)}>Another workout</button>)}
  {face.bar&&<div className="wk-go" key={'bar '+face.key}>{face.bar}</div>}</div>;
}
