// The Workouts page below its header: four tabs, or the workout that is being logged.
import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {Saved,Session,Template} from '../../../../api/src/modules/health/workouts';
import {monthOf,type WellnessDays,type WellnessProfile} from '../../../../api/src/modules/health/wellness';
import {showToast} from '../../core/toast-store';
import {HomeIcon} from '../workspace/HomeIcon';
import {goBack} from '../workspace/PageBar';
import {askBeforeLeaving,navigate} from '../workspace/route-focus';
import {ViewLink} from '../workspace/ViewLink';
import type {WorkoutView} from '../workspace/workspace-navigation';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {blocked} from './WellnessForms';
import {useReading,useSeenAgain} from './use-reading';
import {Failed,Loading} from './WellnessPage';
import {isExtra,usualMinutesOn} from '../../../../api/src/modules/health/workout-daily';
import {Pictures} from './ExercisePicture';
import {createLeaving} from './workout-leaving';
import {bodies} from './day-energy';
import {plural,shortDate,startSession,templateOn} from './workout-model';
import {HarderToday} from './WorkoutHarder';
import {WorkoutLog} from './WorkoutLog';
import {useStarting,useToday,workoutsData} from './WorkoutParts';
import {SaveChoice,SaveLine} from './WorkoutSaving';
import {AddedWaiting,WorkoutWaiting} from './WorkoutWaiting';
import {WorkoutsHistory} from './WorkoutsHistory';
import {WorkoutsPlan} from './WorkoutsPlan';
import {WorkoutsToday} from './WorkoutsToday';
import {WorkoutsWeek} from './WorkoutsWeek';
import {isOver,newestRead,shiftMonth,type SessionKeeper,type StairKeeper,type WorkoutsClient,type WorkoutsRead} from './workouts-client';
import './workouts.css';
import './workouts-look.css';
export {createWorkoutsClient} from './workouts-client';
export {WorkoutCard} from './WorkoutCard';
const LEAVE='This workout is not saved yet. It is tried again while Taiyou Home stays open, and is lost if you close it before that. Leave the workout?',LEAVE_CHANGES='Your changes to this workout are not saved yet. They are only saved when you press “Save workout”, and are lost if you close Taiyou Home before that. Leave the workout?';
const TABS=[[undefined,'Today'],['week','Week'],['history','History'],['plan','Plan']] as const;
// How long "Done" waits for the weight before it saves a workout without its calories.
const WEIGHT_MS=3000;
// A correction that nobody has asked to save yet, so nothing is on its way.
const heldBack=(keeper:SessionKeeper|undefined)=>!!keeper&&!keeper.auto&&keeper.unsaved()&&!['saving','waiting'].includes(keeper.getSnapshot().phase);
type Props={workouts:WorkoutsClient;client:WellnessClient;write:WellnessWrite;version:number;attempt:number;retry:()=>void;profile:WellnessProfile;tab:WorkoutView|undefined;active:boolean;href:(tab?:WorkoutView)=>string;dailyHref:string};
// Workouts left with changes that are not stored, or before their first set. Those being saved right now are not worth a word.
// Also climbs of a day that is over, which stand nowhere else.
function Waiting({keepers,climbs,begun,back}:{keepers:readonly SessionKeeper[];climbs:readonly StairKeeper[];begun:readonly SessionKeeper[];back:(keeper:SessionKeeper)=>void}){
 return <section className="wellness-panel" aria-label="Not saved yet">{keepers.length>0&&<ul className="wk-plain">{keepers.map(keeper=>{const {id,name,date}=keeper;return <li key={id} className="wk-saved"><div><strong>{name}</strong><small>{shortDate(date)} · {keeper.getSnapshot().data===null&&'Being deleted. '}{keeper.auto?begun.includes(keeper)?'Nothing logged yet':<SaveLine keeper={keeper}/>:'Changes not saved yet'}</small></div><button type="button" aria-label={'Go back to '+name+', '+shortDate(date)} onClick={()=>back(keeper)}>Go back</button></li>;})}</ul>}
  {climbs.map(keeper=>{const {date}=keeper,day=shortDate(date);return <div key={date}><strong>Extra stairs</strong><p>{day} · {plural(keeper.getSnapshot().data??0,'climb')}. <SaveLine keeper={keeper}/></p><SaveChoice keeper={keeper} what={'The extra stairs of '+day} describe={total=>plural(total??0,'climb')}/></div>;})}</section>;
}
// Its pictures are forgotten when the page is left, although the page itself is kept.
export function WorkoutsPage(props:Props){return <Pictures source={props.workouts.pictures} profileId={props.profile.id} active={props.active}><Page {...props}/></Pictures>;}
function Page({workouts,client,write,version,attempt,retry,profile,tab,active,href,dailyHref}:Props){
 useSyncExternalStore(workouts.subscribe,workouts.getSnapshot,workouts.getSnapshot);
 const profileId=profile.id,{today,still,notice,tell}=useToday(),month=monthOf(today),[back,setBack]=useState(2),from=shiftMonth(month,-back),view=useRef<HTMLDivElement>(null),logged=useRef(false),firstForm=useRef(false),[leaving]=useState(()=>createLeaving({address:()=>window.location.pathname,close:workouts.close,say:showToast,back:goBack,replace:to=>navigate(to,true)}));
 // One number for everything that asks for another read: a retry, a new month, or older months.
 const seen=useSeenAgain(active&&tab!=='log'&&tab!=='plan'),{starting,free}=useStarting(workouts,profileId,{still,tell}),round=seen*1e11+attempt*1e8+Number(month.replace('-',''))*100+back;
 const reading=useReading<WorkoutsRead>(signal=>workouts.load(profileId,from,month,signal),profileId,version,round),read=newestRead(reading.data,workouts.latest(profileId),from,month),ready=read?.state==='ready',data=ready?workoutsData(read,workouts,today):null;
 // The weight comes after the workouts, and only for the calories. Without it they are left out.
 const weighing=useRef<Promise<unknown>>(Promise.resolve()),height=useRef(profile.heightMm);height.current=profile.heightMm;
 useReading<WellnessDays>(signal=>{const read=client.days(profileId,signal).then(found=>{const bodyFor=bodies(found.days);workouts.weigh(profileId,date=>bodyFor(date,height.current));return found;});weighing.current=read.catch(()=>null);return read;},ready?profileId:null,version,attempt);
 const weighed=()=>Promise.race([weighing.current,new Promise(done=>setTimeout(done,WEIGHT_MS))]);
 const begun=workouts.begun(profileId),held=workouts.opened(profileId),opened=tab==='log'?held:null;
 // The address of a workout says nothing about which one, so a reload goes on with the one that this
 // tab was logging, or else with today's open one.
 useEffect(()=>{
  const onLog=active&&tab==='log';leaving.drawn(onLog);
  // One that ended after it was left, here or on another device, is not opened again by Back or Forward.
  if(!onLog&&held&&(isOver(held.keeper)||ready&&workouts.endedElsewhere(read.months)))workouts.close();
  if(!onLog||opened||leaving.going()||!data)return;
  const [unsaved]=workouts.unsaved(profileId);if(unsaved){returnTo(unsaved);return;}
  // A list from before a deletion still holds that workout, so only an up-to-date one opens anything.
  if(write.phase==='saving'||write.phase==='checking'||!reading.fresh&&!reading.failure)return;
  const open=reading.fresh&&!blocked(write)?data.sessions.filter(x=>x.data.status==='open'):[],last=workouts.lastLogged(),found=open.find(x=>x.id===last)??open.filter(x=>x.data.date===today).at(-1);
  if(found)workouts.open(profileId,found,true);else navigate(href(),true);
 });
 useEffect(()=>{const again=()=>{if(document.visibilityState==='visible')workouts.retry();};window.addEventListener('online',again);document.addEventListener('visibilitychange',again);return()=>{window.removeEventListener('online',again);document.removeEventListener('visibilitychange',again);};},[workouts]);
 useEffect(()=>{if(tab!=='log'||!active||!opened)return;const log=window.location.pathname;return askBeforeLeaving(to=>to===log||leaving.going()||!workouts.anyUnsaved()||window.confirm(heldBack(workouts.opened(profileId)?.keeper)?LEAVE_CHANGES:LEAVE));},[tab,active,opened===null,workouts]);
 // Back among the tabs, the focus and the view start at the top again.
 useEffect(()=>{if(opened)logged.current=true;else if(logged.current&&tab!=='log'){logged.current=false;if(active){view.current?.focus({preventScroll:true});window.scrollTo(0,0);}}},[opened===null,tab,active]);
 useEffect(()=>{if(tab==='plan')firstForm.current=false;if(tab!=='history')workouts.show(null);},[tab]);
 const go=(next?:WorkoutView)=>navigate(href(next));
 function returnTo(keeper:SessionKeeper){workouts.reopen(keeper);if(tab!=='log')go('log');}
 const start=async(template:Template|null,date:string)=>{
  if(!data||read?.state!=='ready')return;
  const session=startSession(template&&templateOn(data.plan!,template,date,data.grows),date,date===today?Date.now():null,data.library),same=begun.find(x=>x.date===date&&x.name===session.name&&x.getSnapshot().data?.templateId===session.templateId);
  // The same one was started before and left, so it goes on with what was entered in it.
  if(same){returnTo(same);return;}
  if(date===today&&!await free(data,read.months,session.templateId))return;
  workouts.open(profileId,session,true);go('log');
 };
 const resume=(entry:Saved<Session>,finish:boolean)=>{if(workouts.deleting(entry.id))return;workouts.open(profileId,entry,true,finish);go('log');},edit=(entry:Saved<Session>)=>{workouts.open(profileId,entry,false);go('log');};
 // A deletion that the Wellness client sends is followed, so that no older list offers the workout again.
 const discard=(id:string)=>{const here=workouts.discard(id);if(!here)workouts.follow(id,client);return here;};
 const see=(id:string)=>{workouts.show(id);go('history');};
 const leave=(notice:string)=>leaving.leave(notice,href('log'),href());
 if(read?.state==='unavailable'&&!opened)return <div className="wellness-panel wellness-empty"><span className="wellness-mark" aria-hidden="true"><HomeIcon name="workouts"/></span><h3>Workouts is not set up yet</h3><p>Its private storage has not been switched on. Your other Wellness records work as usual.</p><button type="button" onClick={retry}>Try again</button></div>;
 // The end of a workout shows the week of its own kind: the planned ones, or the one for every day.
 const running=opened?.keeper.getSnapshot().data,kind=(session:Session)=>!!data&&isExtra(data.extras,data.plan,session);
 if(opened)return <WorkoutLog key={opened.keeper.opening} keeper={opened.keeper} workouts={workouts} auto={opened.keeper.auto} library={data&&(reading.fresh||data.library.length>0)?data.library:null} retry={reading.failure||read?.state==='unavailable'?retry:null} planHref={href('plan')} listHref={href()} sessions={data?.sessions??[]} grows={data?.grows??[]} usual={data&&running?usualMinutesOn(data.extras,running):undefined} alike={running?(data?.sessions??[]).filter(x=>kind(x.data)===kind(running)):[]} today={today} finish={opened.finish} onLeave={leave}/>;
 const failed=reading.failure&&<Failed reason={reading.failure} retry={retry}/>;
 if(!data||!ready||tab==='log')return failed||(tab==='log'?<Loading/>:<div className="wk-look wk-page"><Loading/></div>);
 // An earlier week may start in the month before, and its comparison needs the week before it.
 const older=(date:string)=>{const wanted=monthOf(date);setBack(now=>{let next=now;while(shiftMonth(month,-next)>wanted)next++;return next;});};
 const props={profileId,person:profile.name,data,client,write,fresh:reading.fresh,discard},waiting=[...workouts.unsaved(profileId).filter(({auto,getSnapshot})=>{const {phase}=getSnapshot();return phase!=='saving'&&(!auto||phase!=='idle');}),...begun.filter(({date})=>date!==today||tab!==undefined)];
 const first=read.months.from+'-01',climbs=workouts.unsavedStairs(profileId).filter(({date})=>date!==today);
 const notices=<>{failed}{notice&&<p className="wk-care" role="alert">{notice}</p>}{waiting.length+climbs.length>0&&<Waiting keepers={waiting} climbs={climbs} begun={begun} back={returnTo}/>}{read.waiting&&(tab===undefined||tab==='plan')&&<WorkoutWaiting key={read.waiting.id} {...props} waiting={read.waiting} retry={retry}/>}{(tab===undefined||tab==='plan')&&([['spares',read.waitingSpares],['daily',read.waitingDaily],['names',read.waitingNames],['changes',read.waitingChanges]] as const).map(([what,file])=>file&&<AddedWaiting key={what} what={what} person={profile.name} wrong={file.wrong} retry={retry}/>)}{tab===undefined&&data.plan&&<HarderToday {...props} workouts={workouts} begun={begun.length>0||workouts.unsaved(profileId).length>0}/>}</>;
 return <div className="wk-look wk-page" data-tab={tab??'today'}><nav className="wk-tabs" aria-label="Workouts">{TABS.map(([id,label])=><ViewLink key={label} href={href(id)} selected={tab===id}>{label}</ViewLink>)}</nav><div ref={view} className="wk-view" tabIndex={-1}>
  {tab===undefined?<WorkoutsToday {...props} begun={begun.filter(({date})=>date===today)} back={returnTo} workouts={workouts} months={read.months} body={workouts.body(profileId,today)??null} weighed={weighed} notices={notices} starting={starting} edit={edit} retry={retry} climbs={workouts.stairs(profileId,today,read.months)} still={still} newWorkout={()=>{firstForm.current=true;go('plan');}} start={start} resume={resume} deleting={workouts.deleting} see={see}/>
   :<>{notices}{tab==='week'?<WorkoutsWeek data={data} stairs={workouts.current(read.months).stairs.flatMap(x=>x.days)} from={first} failed={!!reading.failure} older={older} start={start} see={see}/>
    :tab==='history'?<WorkoutsHistory {...props} from={first} looking={read.months.from>from&&!reading.failure} opened={workouts.shown()} older={()=>setBack(back+3)} edit={edit} resume={resume} deleting={workouts.deleting}/>
    :<WorkoutsPlan {...props} workouts={workouts} first={firstForm.current}/>}</>}</div>
  <a className="wk-daily" href={dailyHref}>Wellness</a></div>;
}
