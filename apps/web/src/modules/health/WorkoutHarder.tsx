// "Ready for a bit more?": the card on Today, "Make it harder" on the Plan tab, and the sheet that both open. The
// person chooses what changes, and every step can be taken back. The rules are in workout-harder.ts.
import React,{useEffect,useRef,useState,type ReactNode} from 'react';
import type {PlanContent,Template} from '../../../../api/src/modules/health/workouts';
import {monthOf} from '../../../../api/src/modules/health/wellness';
import type {StepCommand} from '../../../../api/src/modules/health/workout-step';
import {blocked,ConfirmDelete,useCheckedSave,WriteNotice} from './WellnessForms';
import {ExercisePicture} from './ExercisePicture';
import {useReading} from './use-reading';
import {formatDay} from './wellness-series';
import {askNow,buildUpAhead,canUndo,changesFor,firstPicks,foldedPlan,forgottenPain,GROUP_NAMES,harderPlan,minutesOn,nextPick,offerFor,painGone,PART_NAMES,refusedWith,sameDays,slotsFor,suggested,wayBack,type Change,type Kind,type Offer,type OpenPain,type Setup,type Slot} from './workout-harder';
import {shortTarget} from './workout-lines';
import {CARE,differences,KINDS,longDate,plural,RESOLVED,setsText,targetText} from './workout-model';
import {Choices,type WorkoutsData} from './WorkoutParts';
import {SaveChoice,SaveLine} from './WorkoutSaving';
import {Sheet} from './WorkoutSheet';
import type {PlanProps} from './WorkoutsPlan';
import type {WorkoutsClient} from './workouts-client';
import './workout-harder.css';
type Props=Omit<PlanProps,'data'|'person'>&{data:WorkoutsData;workouts:Pick<WorkoutsClient,'hurt'|'hurtOn'|'history'|'past'|'unsaved'|'correct'>};
type Planned=Omit<Props,'data'>&{data:WorkoutsData&{plan:PlanContent}};
const hasPlan=(props:Props):props is Planned=>props.data.plan!==null;
const revisionOf=({step}:WorkoutsData)=>step?.revision??0;
const KIND_NAMES:Readonly<Record<Kind,string>>={reps:'More reps',sets:'More sets',new:'New exercises'};
const FEW='Choose at least one change.';
// Every workout there is, because pain that is still there counts however old it is and the page itself reads only the last
// months. Null until all of them are read, and older ones are read once at most.
function useAllSessions({profileId,data:{today},workouts}:Pick<Props,'profileId'|'data'|'workouts'>,wanted:boolean){
 const month=monthOf(today);useReading(wanted?signal=>workouts.history(profileId,'',month,signal):null,wanted?profileId:null,Number(month.replace('-','')),0);
 return workouts.past(profileId,'',month);
}
// Moves the focus to what took the place of a button that is gone.
const focusLost=()=>!document.activeElement||document.activeElement===document.body;

// "3 × 8–12, now 4 × 8–12": the arrow is for the eye, the words are for a screen reader.
function Move({line,to}:Pick<Change,'line'|'to'>){
 const next={...line,target:to};
 return <><span aria-hidden="true">{shortTarget(line)} → <b>{shortTarget(next)}</b></span><span className="wellness-hidden">{targetText(line)}, then {targetText(next)}</span></>;
}
// One new exercise, with how to do it. "Not this one" shows another in its place at once.
function NewExercise({offer,none,added,toggle,refuse,swap}:{offer:Offer|null;none:string;added:boolean;toggle:()=>void;refuse:()=>void;swap:()=>void}){
 if(!offer)return <li className="wk-harder-new"><p className="wellness-hint" tabIndex={-1} data-none>{none}</p></li>;
 const {choice:{entry:{id,data},spare},twin,line}=offer,{name,how,safety}=data;
 return <li className="wk-harder-new" data-added={added||undefined}><div className="wk-harder-what"><span className="wk-row-picture" aria-hidden="true"><ExercisePicture key={id} exerciseId={id} name={name} size="row"/></span><div><strong>{name}</strong><small><span aria-hidden="true">{shortTarget(line)}</span><span className="wellness-hidden">{targetText(line)}</span> · {GROUP_NAMES[spare.group]}, {PART_NAMES[spare.part]}</small></div></div>
  {(how||safety)&&<details key={id}><summary>How to do it</summary>{how&&<p>{how}</p>}{safety&&<p>{safety}</p>}</details>}
  <div className="wellness-actions"><button type="button" aria-pressed={added} aria-label={(added?'Added: ':'Add ')+name} onClick={toggle}>{added?'Added':'Add'}</button><button type="button" aria-label={'Not this one: '+name} onClick={refuse}>Not this one</button>
   {twin&&<button type="button" className="wellness-quiet" onClick={swap}>{spare.quieterOf===null?'Quieter version':'Version with jumps'}</button>}</div></li>;
}
// What the plan would become. Nothing is saved before "Use this plan", except that a refused exercise stays refused:
// `refusals` holds the whole list while some of it is not stored yet, for whatever closes the sheet. It starts from what
// is stored by now, so that nothing refused on another device meanwhile is lost.
function Choosing({data,profileId,client,write,fresh,refusals,onDone,onCancel}:Planned&{refusals:React.RefObject<readonly string[]|null>;onDone:()=>void;onCancel:()=>void}){
 const {plan,planRevision,step,today,grows}=data,setup:Setup=data,[advice]=useState(()=>suggested(setup,sameDays(data))),[kinds,setKinds]=useState<readonly Kind[]>(advice.kinds),[left,setLeft]=useState<readonly string[]>([]),[added,setAdded]=useState<readonly string[]>([]);
 const [picks,setPicks]=useState(()=>firstPicks(setup)),[here,setHere]=useState<readonly string[]>([]),refused=refusedWith(step,here),[said,setSaid]=useState(''),[opened]=useState(planRevision),box=useRef<HTMLDivElement>(null);
 const save=useCheckedSave(client,write,onDone),stale=planRevision!==opened;
 useEffect(()=>{refusals.current=refused.length>(step?.refused.length??0)?refused:null;});
 const changes=changesFor(setup,kinds),slots=kinds.includes('new')?slotsFor(setup,changes).filter(({key})=>picks[key]!==undefined):[],offers=new Map(slots.map(slot=>[slot.key,offerFor(setup,refused,picks,slot)])),kept=changes.filter(({key})=>!left.includes(key));
 const chosen=slots.flatMap(({key})=>{const offer=offers.get(key);return offer&&added.includes(key)?[offer]:[];}),folded=foldedPlan(plan,today),next=harderPlan(data,kept,chosen),busy=blocked(write)||!fresh||stale;
 const flip=<T,>(all:readonly T[],one:T)=>all.includes(one)?all.filter(x=>x!==one):[...all,one];
 function refuse(slot:Slot){
  const old=picks[slot.key],all=old?[...refused,old]:refused,pick=nextPick(setup,all,picks,slot),name=data.library.find(({id})=>id===pick)?.data.name;
  if(old)setHere([...here,old]);setPicks({...picks,[slot.key]:pick});setAdded(added.filter(key=>key!==slot.key));setSaid(name?'Now shown: '+name:'No other exercise is left.');
  if(!pick)requestAnimationFrame(()=>box.current?.querySelector<HTMLElement>('[data-slot="'+slot.key+'"] [data-none]')?.focus());
 }
 // One that another device refused meanwhile makes room for the next as well.
 useEffect(()=>{const lost=slots.find(({key})=>step?.refused.includes(picks[key]??''));if(lost)refuse(lost);});
 const place=(slot:Slot)=><ul className="wk-plain" key={slot.key} data-slot={slot.key}><NewExercise offer={offers.get(slot.key)??null} none="No other exercise is left for this place." added={added.includes(slot.key)} toggle={()=>setAdded(flip(added,slot.key))} refuse={()=>refuse(slot)} swap={()=>{const twin=offers.get(slot.key)?.twin;if(twin){setPicks({...picks,[slot.key]:twin.entry.id});setSaid('Now shown: '+twin.entry.data.name);}}}/></ul>;
 const spare=slots.filter(({extra})=>!extra),extras=slots.filter(({extra})=>extra),minutes=(templates:readonly Template[],id:string)=>minutesOn(templates.find(x=>x.id===id)!,grows,today);
 const groups=folded.templates.filter(({id})=>changes.some(x=>x.templateId===id)||slots.some(x=>x.templateId===id)),nothing:readonly ReactNode[]=[
  ...(kinds.includes('reps')&&!changes.some(({kind})=>kind==='reps')?['Your reps and times are high enough already.']:[]),...(kinds.includes('sets')&&!changes.some(({kind})=>kind==='sets')?['More sets would be too much for one week.']:[]),
  ...(kinds.includes('new')&&!spare.length?[step?.spares.length?'There is no new exercise to show, or no room for one this week.':'There are no spare exercises in your list yet.']:[])];
 function submit(){if(busy||!kept.length&&!chosen.length)return;void save({command:'raise-workout-plan',profileId,plan:next,refused,expected:planRevision,stepExpected:revisionOf(data)});}
 return <div ref={box} className="wk-harder-choose"><div className="wellness-tags" role="group" aria-label="What you want more of">{(Object.keys(KIND_NAMES) as Kind[]).map(kind=><button key={kind} type="button" aria-pressed={kinds.includes(kind)} onClick={()=>setKinds(flip(kinds,kind))}>{KIND_NAMES[kind]}</button>)}</div>
  {advice.why&&<p className="wellness-hint">Chosen for you, because {advice.why}. You can change it.</p>}
  {nothing.map((text,i)=><p key={i} className="wellness-hint">{text}</p>)}
  {groups.map(({id,name})=>{const own=changes.filter(x=>x.templateId===id),was=minutes(folded.templates,id),now=minutes(next.templates,id),fits=spare.filter(x=>x.templateId===id);return own.length+fits.length>0&&<section key={id} aria-label={name}><div className="wk-part-head"><h3>{name}</h3><span>{was===now?was+' min':<><span aria-hidden="true">{was} → {now} min</span><span className="wellness-hidden">{was} minutes, then {now} minutes</span></>}</span></div>
   {own.length>0&&<ul className="wk-plain wk-harder-lines">{own.map(({key,line,to})=><li key={key}><label><input type="checkbox" checked={!left.includes(key)} onChange={()=>setLeft(flip(left,key))}/><span><strong>{line.name}</strong><small><Move line={line} to={to}/></small></span></label></li>)}</ul>}{fits.map(place)}</section>;})}
  {extras.length>0&&<details className="wk-harder-extra"><summary>Add a few calm minutes</summary><p className="wellness-hint">Balance or mobility. It does not count as harder work.</p>{extras.map(slot=><section key={slot.key} aria-label={'Calm minutes, '+folded.templates.find(x=>x.id===slot.templateId)!.name}><h3>{folded.templates.find(x=>x.id===slot.templateId)!.name}</h3>{place(slot)}</section>)}</details>}
  {plan.buildUp&&<p className="wellness-hint">{buildUpAhead(plan,today)?'Your build-up by week still has stages to come. This plan takes its place, from the numbers of today.':'The numbers of your build-up become part of the plan.'}</p>}
  <p className="wellness-hidden" role="status">{said}</p>
  <div className="wk-harder-foot">{stale&&!blocked(write)?<p role="alert">Your plan was changed since you opened this. Close it and open it again.</p>:write.phase!=='idle'&&<WriteNotice client={client} write={write}/>}{!kept.length&&!chosen.length&&<p className="wellness-hint">{FEW}</p>}
   <div className="wellness-actions"><button type="button" className="wellness-primary" aria-disabled={busy||!kept.length&&!chosen.length||undefined} onClick={submit}>Use this plan</button><button type="button" onClick={onCancel}>Cancel</button></div></div></div>;
}
type Answer='yes'|'no';
type End='raised'|'hurts'|null;
const SAID={raised:'Your plan asks a bit more now.',hurts:'Your plan stays as it is.'} as const;
// The short question first, always. With pain there is no offer, wherever the sheet was opened.
function Harder({asked,onClose,...props}:Planned&{asked:boolean;onClose:(end:End)=>void}){
 const {data,profileId,client,write,workouts}=props,[stage,setStage]=useState<'question'|'hurts'|'enough'|'choose'>('question'),[more,setMore]=useState<Answer|''>(''),[hurts,setHurts]=useState<Answer|''>(''),body=useRef<HTMLDivElement>(null),first=useRef(true),refusals=useRef<readonly string[]|null>(null);
 useEffect(()=>{if(first.current){first.current=false;return;}body.current?.focus({preventScroll:true});body.current?.closest('dialog')?.scrollTo(0,0);},[stage]);
 const send=(command:StepCommand)=>void client.write(command),rest=(why:'not-now'|'hurts')=>send({command:'rest-workout-step',profileId,why,expected:revisionOf(data)});
 // An answer that something hurts is stored at once, because the page may be left before the calm note is closed.
 function goOn(){
  if(hurts==='yes'){workouts.hurt(profileId,data.today);rest('hurts');setStage('hurts');}
  else if(hurts&&more)setStage(more==='yes'?'choose':'enough');
 }
 // Closing the note that the plan is right, in whatever way, also keeps the card quiet for a while.
 function close(){
  if(stage==='enough'&&asked)rest('not-now');else if(refusals.current)send({command:'save-workout-refused',profileId,refused:refusals.current,expected:revisionOf(data)});
  onClose(stage==='hurts'?'hurts':null);
 }
 return <Sheet title={{question:'Two short questions',hurts:'Not now',enough:'Your plan is right as it is',choose:'A bit more'}[stage]} onClose={close}><div ref={body} tabIndex={-1} className="wk-harder">
  {stage==='question'&&<><Choices title="Could you have done about 2 more of each?" items={{yes:'Yes',no:'No'}} value={more} onPick={setMore}/><Choices title="Does anything hurt, or are you ill?" items={{no:'No',yes:'Yes'}} value={hurts} onPick={setHurts}/>
   <div className="wellness-actions"><button type="button" className="wellness-primary" aria-disabled={!hurts||hurts==='no'&&!more||undefined} onClick={goOn}>Go on</button></div></>}
  {stage==='hurts'&&<><p>Then your plan stays as it is. Rest as long as you need, or do an easier workout.</p><p>{CARE}</p>{write.phase!=='idle'&&write.phase!=='saving'&&<WriteNotice client={client} write={write}/>}<div className="wellness-actions"><button type="button" className="wellness-primary" onClick={close}>Close</button></div></>}
  {stage==='enough'&&<><p>It still asks enough of you. Stay with it for now.</p><div className="wellness-actions"><button type="button" className="wellness-primary" onClick={close}>Close</button><button type="button" onClick={()=>setStage('choose')}>Show me anyway</button></div></>}
  {stage==='choose'&&<Choosing {...props} refusals={refusals} onDone={()=>onClose('raised')} onCancel={close}/>}</div></Sheet>;
}
function useRestore({profileId,data,client}:Props){
 return ()=>client.write({command:'restore-workout-plan',profileId,expected:data.planRevision,stepExpected:revisionOf(data)});
}
// On Today, among the other notices and never over the page: the question, or the way back after a step.
export function HarderToday(props:Props&{begun:boolean}){return hasPlan(props)?<Today {...props} begun={props.begun}/>:null;}
function Today({begun,...props}:Planned&{begun:boolean}){
 const {data,profileId,client,write,fresh,workouts}=props,[open,setOpen]=useState(false),[gone,setGone]=useState(false),[said,setSaid]=useState(''),notice=useRef<HTMLDivElement>(null),status=useRef<HTMLParagraphElement>(null),restore=useRestore(props);
 const busy=blocked(write)||!fresh,undo=canUndo(data,begun),ask=(sessions:WorkoutsData['sessions'])=>askNow({...data,sessions},begun,workouts.hurtOn(profileId)),likely=!undo&&!gone&&ask(data.sessions)!==null,all=useAllSessions(props,likely),asking=likely&&all?ask(all):null;
 useEffect(()=>{if(said&&focusLost())(notice.current??status.current)?.focus({preventScroll:!notice.current});},[said,undo]);
 return <><p ref={status} tabIndex={-1} className="wellness-hidden" role="status">{said}</p>
  {undo&&<div ref={notice} tabIndex={-1} className="wellness-notice wk-harder-undo"><p>Your plan asks a bit more now.</p><button type="button" aria-label="Undo: use the plan from before" disabled={busy} onClick={()=>void restore().then(done=>{if(done)setSaid('Your plan is as it was before.');})}>Undo</button></div>}
  {(asking||open)&&<section className="wellness-panel wk-harder-card" aria-label="Ready for a bit more?"><h4>Ready for a bit more?</h4>{asking&&<p>You have done the same workouts for {plural(asking.weeks,'week')}.</p>}
   <div className="wellness-actions"><button type="button" className="wellness-primary" disabled={busy} onClick={()=>setOpen(true)}>Show me</button><button type="button" disabled={busy} onClick={()=>void client.write({command:'rest-workout-step',profileId,why:'not-now',expected:revisionOf(data)}).then(done=>{if(done){setGone(true);setSaid('You will not be asked for a while.');}})}>Not now</button></div></section>}
  {open&&<Harder {...props} asked onClose={end=>{setOpen(false);setSaid(end?SAID[end]:'');}}/>}</>;
}
// Why nothing more is suggested: an old pain that nobody marked as gone. One at a time, the newest first. The correction is
// saved like any other of a finished workout, and stands here until it is.
function PainWaits({found,busy,profileId,workouts,onMark}:Pick<Planned,'profileId'|'workouts'>&{found:OpenPain;busy:boolean;onMark:()=>void}){
 const {entry,pain}=found,day=formatDay(entry.data.date),what=KINDS[pain.kind].toLowerCase()+' noted on '+day+' ('+pain.place.toLowerCase()+')',keeper=workouts.unsaved(profileId).find(({id})=>id===entry.id),off=busy||!!keeper;
 return <div className="wk-saved"><div><p>Suggestions for more wait because of the {what}.</p>{keeper&&<SaveLine keeper={keeper}/>}</div><button type="button" aria-label={RESOLVED.yes+': '+what} aria-disabled={off||undefined} onClick={()=>{if(off)return;onMark();workouts.correct(profileId,entry,session=>painGone(session,found));}}>{RESOLVED.yes}</button>
  {keeper&&<SaveChoice keeper={keeper} what={'The workout of '+day} describe={other=>other?setsText(other):'deleted'} differs={(there,here)=>there&&here?differences(there,here):[]}/>}</div>;
}
// On the Plan tab at any time. The waiting time does not count here, the question about pain does.
export function HarderPlan(props:Props){return hasPlan(props)?<OnPlan {...props}/>:null;}
function OnPlan(props:Planned){
 const {data,profileId,client,write,fresh}=props,{step,library}=data,[open,setOpen]=useState(false),[asking,setAsking]=useState(false),[said,setSaid]=useState(''),head=useRef<HTMLHeadingElement>(null),restore=useRestore(props),busy=blocked(write)||!fresh,back=wayBack(data);
 const found=forgottenPain({today:data.today,sessions:useAllSessions(props,true)??data.sessions}),[marked,setMarked]=useState<OpenPain|null>(null),nameOf=(one:OpenPain|null)=>one&&[one.entry.id,one.at,one.nth].join(' ');
 useEffect(()=>{if(marked&&nameOf(found)!==nameOf(marked)){setMarked(null);setSaid('Marked as gone: '+marked.pain.place.toLowerCase()+', '+formatDay(marked.entry.data.date)+'.');}});
 const refused=(step?.refused??[]).flatMap(id=>{const known=library.find(entry=>entry.id===id);return known?[{id,name:known.data.name}]:[];});
 useEffect(()=>{if(said&&focusLost())head.current?.focus({preventScroll:true});},[said,refused.length]);
 return <section className="wellness-panel" aria-label="A bit more"><div className="wellness-heading"><h3 ref={head} tabIndex={-1}>A bit more</h3></div><p className="wellness-hint">More reps, more sets or a new exercise, in small steps.</p><p className="wellness-hidden" role="status">{said}</p>
  {asking&&back?<ConfirmDelete label="Go back" question={<>Go back to the plan from before {longDate(back.changedOn)}? Workouts you have logged stay as they are.</>} busy={busy} onCancel={()=>setAsking(false)} onDelete={()=>void restore().then(done=>{if(done){setAsking(false);setSaid('Your plan is as it was before.');}})}/>
   :<div className="wellness-actions"><button type="button" className="wellness-primary" disabled={busy} onClick={()=>setOpen(true)}>Make it harder</button>{back&&<button type="button" aria-label="Go back to the plan from before" disabled={busy} onClick={()=>setAsking(true)}>Go back</button>}</div>}
  {found&&<PainWaits found={found} busy={busy} profileId={profileId} workouts={props.workouts} onMark={()=>setMarked(found)}/>}
  {refused.length>0&&<details><summary>Exercises you did not want ({refused.length})</summary><ul className="wk-plain">{refused.map(({id,name})=><li key={id} className="wk-saved"><div>{name}</div><button type="button" aria-label={'Allow '+name+' again'} disabled={busy} onClick={()=>void client.write({command:'save-workout-refused',profileId,refused:step!.refused.filter(x=>x!==id),expected:step!.revision}).then(done=>{if(done)setSaid(name+' can be shown again.');})}>Allow again</button></li>)}</ul></details>}
  {open&&<Harder {...props} asked={false} onClose={end=>{setOpen(false);if(end)setSaid(SAID[end]);}}/>}</section>;
}
