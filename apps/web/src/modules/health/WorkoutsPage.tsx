// The Workouts page below its header: four tabs, or the workout that is being logged.
import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {type Saved,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import {monthOf,type WellnessDays,type WellnessProfile} from '../../../../api/src/modules/health/wellness';
import {showToast} from '../../core/toast-store';
import {HomeIcon} from '../workspace/HomeIcon';
import {goBack} from '../workspace/PageBar';
import {askBeforeLeaving,navigate} from '../workspace/route-focus';
import {ViewLink} from '../workspace/ViewLink';
import type {WorkoutView} from '../workspace/workspace-navigation';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {blocked} from './WellnessForms';
import {Failed,Loading,useReading} from './WellnessPage';
import {createLeaving} from './workout-leaving';
import {dailyLine,shortDate,startSession} from './workout-model';
import {WorkoutLog} from './WorkoutLog';
import {useToday,workoutsData} from './WorkoutParts';
import {SaveLine} from './WorkoutSaving';
import {WorkoutsHistory} from './WorkoutsHistory';
import {WorkoutsPlan} from './WorkoutsPlan';
import {WorkoutsToday} from './WorkoutsToday';
import {WorkoutsWeek} from './WorkoutsWeek';
import {isOver,newestRead,shiftMonth,type SessionKeeper,type WorkoutsClient,type WorkoutsRead} from './workouts-client';
import './workouts.css';
export {createWorkoutsClient} from './workouts-client';
export {WorkoutCard} from './WorkoutCard';
const LEAVE='This workout is not saved yet. It is tried again while Taiyou Home stays open, and is lost if you close it before that. Leave the workout?';
const TABS=[[undefined,'Today'],['week','Week'],['history','History'],['plan','Plan']] as const;
type Props={workouts:WorkoutsClient;client:WellnessClient;write:WellnessWrite;version:number;attempt:number;retry:()=>void;profile:WellnessProfile;tab:WorkoutView|undefined;active:boolean;href:(tab?:WorkoutView)=>string;dailyHref:string};
// Workouts left with changes that are not stored. Those being saved right now are not worth a word.
function Waiting({keepers,back}:{keepers:readonly SessionKeeper[];back:(keeper:SessionKeeper)=>void}){
 return <section className="wellness-panel" aria-label="Not saved yet"><ul className="wk-plain">{keepers.map(keeper=>{const {id,name,date}=keeper;return <li key={id} className="wk-saved"><div><strong>{name}</strong><small>{shortDate(date)}. {keeper.getSnapshot().data===null&&'Being deleted. '}{keeper.auto?<SaveLine keeper={keeper}/>:'Your changes are not saved yet.'}</small></div><button type="button" aria-label={'Go back to '+name+', '+shortDate(date)} onClick={()=>back(keeper)}>Go back to it</button></li>;})}</ul></section>;
}
export function WorkoutsPage({workouts,client,write,version,attempt,retry,profile,tab,active,href,dailyHref}:Props){
 useSyncExternalStore(workouts.subscribe,workouts.getSnapshot,workouts.getSnapshot);
 const profileId=profile.id,[today,still]=useToday(),month=monthOf(today),[back,setBack]=useState(2),from=shiftMonth(month,-back),view=useRef<HTMLDivElement>(null),logged=useRef(false),firstForm=useRef(false),[leaving]=useState(()=>createLeaving({address:()=>window.location.pathname,close:workouts.close,say:showToast,back:goBack,replace:to=>navigate(to,true)}));
 // One number for everything that asks for another read: a retry, a new month, or older months.
 const round=attempt*1e8+Number(month.replace('-',''))*100+back;
 const reading=useReading<WorkoutsRead>(signal=>workouts.load(profileId,from,month,signal),profileId,version,round),read=newestRead(reading.data,workouts.latest(profileId),from,month),ready=read?.state==='ready',data=ready?workoutsData(read,workouts,today):null;
 // Weight and steps come after the workouts, and are left out when they cannot be read.
 const days=useReading<WellnessDays>(signal=>client.days(profileId,signal),ready?profileId:null,version,attempt);
 const held=workouts.opened(profileId),opened=tab==='log'?held:null;
 // The address of a workout says nothing about which one, so a reload goes on with the one that this
 // tab was logging, or else with today's open one.
 useEffect(()=>{
  const onLog=active&&tab==='log';leaving.drawn(onLog);
  // One that ended after it was left is not opened again by Back or Forward.
  if(!onLog&&held&&isOver(held.keeper))workouts.close();
  if(!onLog||opened||leaving.going()||!data)return;
  const [unsaved]=workouts.unsaved(profileId);if(unsaved){returnTo(unsaved);return;}
  // A list from before a deletion still holds that workout, so only an up-to-date one opens anything.
  if(write.phase==='saving'||write.phase==='checking'||!reading.fresh&&!reading.failure)return;
  const open=reading.fresh&&!blocked(write)?data.sessions.filter(x=>x.data.status==='open'):[],last=workouts.lastLogged(),found=open.find(x=>x.id===last)??open.filter(x=>x.data.date===today).at(-1);
  if(found)workouts.open(profileId,found,true);else navigate(href(),true);
 });
 useEffect(()=>{const again=()=>{if(document.visibilityState==='visible')workouts.retry();};window.addEventListener('online',again);document.addEventListener('visibilitychange',again);return()=>{window.removeEventListener('online',again);document.removeEventListener('visibilitychange',again);};},[workouts]);
 useEffect(()=>{if(tab!=='log'||!active||!opened)return;const log=window.location.pathname;return askBeforeLeaving(to=>to===log||leaving.going()||!workouts.anyUnsaved()||window.confirm(LEAVE));},[tab,active,opened===null,workouts]);
 // Back among the tabs, the focus and the view start at the top again.
 useEffect(()=>{if(opened)logged.current=true;else if(logged.current&&tab!=='log'){logged.current=false;if(active){view.current?.focus({preventScroll:true});window.scrollTo(0,0);}}},[opened===null,tab,active]);
 useEffect(()=>{if(tab==='plan')firstForm.current=false;if(tab!=='history')workouts.show(null);},[tab]);
 const go=(next?:WorkoutView)=>navigate(href(next));
 function returnTo(keeper:SessionKeeper){workouts.reopen(keeper);if(tab!=='log')go('log');}
 const start=(template:Template|null,date:string)=>{if(date===today&&!still())return;workouts.open(profileId,startSession(template,date,date===today?Date.now():null,data!.library),true);go('log');};
 const resume=(entry:Saved<Session>,finish:boolean)=>{workouts.open(profileId,entry,true,finish);go('log');},edit=(entry:Saved<Session>)=>{workouts.open(profileId,entry,false);go('log');};
 const see=(id:string)=>{workouts.show(id);go('history');};
 const leave=(notice:string)=>leaving.leave(notice,href('log'),href());
 if(read?.state==='unavailable'&&!opened)return <div className="wellness-panel wellness-empty"><span className="wellness-mark" aria-hidden="true"><HomeIcon name="workouts"/></span><h3>Workouts is not set up yet</h3><p>Its private storage has not been switched on. Your other Wellness records work as usual.</p><button type="button" onClick={retry}>Try again</button></div>;
 if(opened)return <WorkoutLog key={opened.keeper.opening} keeper={opened.keeper} auto={opened.keeper.auto} library={data&&(reading.fresh||data.library.length>0)?data.library:null} retry={reading.failure||read?.state==='unavailable'?retry:null} planHref={href('plan')} sessions={data?.sessions??[]} today={today} finish={opened.finish} onLeave={leave}/>;
 const failed=reading.failure&&<Failed reason={reading.failure} retry={retry}/>;
 if(!data||!ready||tab==='log')return failed||<Loading/>;
 // An earlier week may start in the month before, and its comparison needs the week before it.
 const older=(date:string)=>{const wanted=monthOf(date);setBack(now=>{let next=now;while(shiftMonth(month,-next)>wanted)next++;return next;});};
 const props={profileId,person:profile.name,data,client,write,fresh:reading.fresh,discard:workouts.discard},waiting=workouts.unsaved(profileId).filter(({auto,getSnapshot})=>!auto||!['idle','saving'].includes(getSnapshot().phase));
 const line=days.data?dailyLine(days.data.days,profile.targetSteps,today):'',first=read.months.from+'-01';
 return <><nav className="wellness-segment wk-tabs" aria-label="Workouts">{TABS.map(([id,label])=><ViewLink key={label} href={href(id)} selected={tab===id}>{label}</ViewLink>)}</nav><div ref={view} className="wk-view" tabIndex={-1}>{failed}
  {waiting.length>0&&<Waiting keepers={waiting} back={returnTo}/>}
  {tab==='week'?<WorkoutsWeek data={data} stairs={workouts.current(read.months).stairs.flatMap(x=>x.days)} from={first} failed={!!reading.failure} older={older} start={start} see={see}/>
   :tab==='history'?<WorkoutsHistory {...props} from={first} looking={read.months.from>from&&!reading.failure} opened={workouts.shown()} older={()=>setBack(back+3)} edit={edit} resume={resume}/>
   :tab==='plan'?<WorkoutsPlan {...props} first={firstForm.current}/>
   :<WorkoutsToday {...props} climbs={workouts.stairs(profileId,today,read.months)} still={still} weekHref={href('week')} newWorkout={()=>{firstForm.current=true;go('plan');}} start={start} resume={resume} see={see} daily={line&&<p className="wk-daily"><span>{line}</span> <a className="wellness-link wk-tap" href={dailyHref}>Daily records</a></p>}/>}</div></>;
}
