import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {wellnessToday,type WellnessDays,type WellnessMedical,type WellnessOverview} from '../../../../api/src/modules/health/wellness';
import {createResilientRead,failureReason} from '../workspace/resilient-read';
import {HomeIcon} from '../workspace/HomeIcon';
import {profileSlugs,workspaceHref,type WorkoutView} from '../workspace/workspace-navigation';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {ViewLink} from '../workspace/ViewLink';
import type {WellnessRange} from './wellness-series';
import type {WorkspaceModule} from '../workspace/WorkspaceLayout';
import {useWorkouts,type WorkoutsEntry} from './workouts-entry';
import type {WellnessClient} from './wellness-client';
import {WellnessRecords} from './WellnessRecords';
import {WellnessRecap} from './WellnessRecap';
import {PressureNotice} from './WellnessVitals';
import {WellnessMedicalPanel} from './WellnessMedicalPanel';
import {blocked,ProfileForm,useCheckedSave,WriteNotice} from './WellnessForms';
import './wellness.css';
type Page='records'|'medical'|'workouts';
const HEADS:Readonly<Record<Page,readonly [string,string]>>={records:['Wellness','Weight, steps, blood sugar and blood pressure'],medical:['Ailments and medicines','Private records for each profile'],workouts:['Workouts','Your plan, and what you did']};
const PAGES:Readonly<Record<Page,string>>={records:'health',medical:'health-medical',workouts:'health-workouts'};
// Whatever goes wrong in the workout card, the records around it stay.
class Aside extends React.Component<{children:React.ReactNode},{failed:boolean}>{
 override state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 override render(){return this.state.failed?null:this.props.children;}
}
type Reading<T>=Readonly<{data:T|null;failure:string|null;fresh:boolean}>;
// Reads again when the version changes and keeps the last values until then. A
// failed read is retried a bounded number of times and never looks like an empty
// record.
export function useReading<T>(read:((signal:AbortSignal)=>Promise<T>)|null,key:string|null,version:number,attempt:number):Reading<T>{
 const [state,setState]=useState<Reading<T>&{key:string|null;version:number}>({data:null,failure:null,fresh:false,key:null,version:-1});
 useEffect(()=>{
  if(!read||key===null)return;const reading=createResilientRead(read,()=>true);
  setState(s=>s.failure?{...s,failure:null}:s);
  const unsubscribe=reading.subscribe(()=>{
   const {data,pending,failure}=reading.getSnapshot();if(pending)return;
   setState(s=>failure?{data:s.key===key?s.data:null,failure:failureReason(failure),fresh:false,key,version}:{data,failure:null,fresh:true,key,version});
  });
  reading.load();
  return()=>{unsubscribe();reading.cancel();};
 },[key,version,attempt]);
 return state.key===key?{data:state.data,failure:state.version===version?state.failure:null,fresh:state.fresh&&state.version===version}:{data:null,failure:null,fresh:false};
}
export function WellnessUnavailable({retry}:{retry?:()=>void}){
 return <div className="wellness"><div className="wellness-panel wellness-empty"><span className="wellness-mark" aria-hidden="true"><HomeIcon name="wellness"/></span><h2>Wellness is not set up</h2><p>{retry?'Its private storage has not been set up. No record is shown or changed until it is.':'It has not been switched on yet. The rest of Taiyou Home works as usual.'}</p>{retry&&<button type="button" onClick={retry}>Try again</button>}</div></div>;
}
// Keeps Wellness findable while its key is missing. A sign-in without any module
// still shows only the overview.
export const withWellnessPage=(modules:readonly WorkspaceModule[]):readonly WorkspaceModule[]=>modules.length===0||modules.some(module=>module.id==='health')?modules:[...modules,{id:'health',title:'Wellness',content:<WellnessUnavailable/>}];
export function Failed({reason,retry}:{reason:string;retry:()=>void}){return <div className="wellness-panel wellness-empty"><p role="status">These records could not be loaded just now: {reason}.</p><button type="button" onClick={retry}>Try again</button></div>;}
export function Loading(){return <div className="wellness-panel wellness-loading"><p role="status">Loading your records…</p></div>;}
export function WellnessPage({client,workouts,page}:{client:WellnessClient;workouts:WorkoutsEntry;page:Page}){
 const {profileId,version,write}=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot),[attempt,setAttempt]=useState(0),[adding,setAdding]=useState(false),save=useCheckedSave(client,write,()=>setAdding(false)),retry=()=>setAttempt(n=>n+1);
 const overview=useReading<WellnessOverview>(client.overview,'profiles',version,attempt),profiles=overview.data?.state==='ready'?overview.data.profiles:[];
 // The address names the profile and period. A save in progress keeps its own profile.
 const routed=useRouteFocus(),linked=routed.focus?.view==='profile'?routed.focus:null,slugs=profileSlugs(profiles),range=linked?.range??'all';
 const asked=write.phase==='saving'?undefined:profiles.find(p=>slugs.get(p.id)===linked?.slug.toLocaleLowerCase('en'));
 const selected=asked??profiles.find(p=>p.id===profileId)??profiles[0]??null,id=selected?.id??null,slug=selected?slugs.get(selected.id)!:null;
 const tab=page==='workouts'?linked?.tab:undefined,address=(profile:string,period:WellnessRange=range,shown:Page=page,view:WorkoutView|undefined=undefined)=>workspaceHref(PAGES[shown],{view:'profile',slug:profile,range:shown==='workouts'?'all':period,...(view?{tab:view}:{})});
 useEffect(()=>{
  if(!routed.active||id===null||slug===null)return;
  if(id!==profileId)client.choose(id);
  const href=address(slug,range,page,tab);
  if(href&&href!==window.location.pathname)navigate(href,true);
 },[routed.active,linked===null,linked?.slug,id,slug,range,tab,write.phase]);
 const extra=useWorkouts(workouts,page!=='medical'&&id!==null),workoutsHref=(view?:WorkoutView)=>address(slug!,'all','workouts',view)!;
 const days=useReading<WellnessDays>(id?signal=>client.days(id,signal):null,page==='records'?id:null,version,attempt),medical=useReading<WellnessMedical>(id?signal=>client.medical(id,signal):null,page==='medical'?id:null,version,attempt);
 if(overview.data?.state==='unavailable')return <WellnessUnavailable retry={retry}/>;
 if(!overview.data)return <div className="wellness">{overview.failure?<Failed reason={overview.failure} retry={retry}/>:<Loading/>}</div>;
 const free=([1,2] as const).find(slot=>!profiles.some(p=>p.slot===slot)),today=wellnessToday(Date.now()),busy=blocked(write)||!overview.fresh;
 // Only a profile that does not exist yet can be named here.
 const saveName=(slot:1|2,name:string)=>void save({command:'save-profile',profileId:null,slot,name,expected:0});
 const reading=page==='records'?days:medical,[title,about]=HEADS[page],logging=tab==='log';
 const people=<div className="wellness-segment" role="group" aria-label="Profile">{profiles.map(profile=><ViewLink key={profile.id} href={address(slugs.get(profile.id)!)!} selected={profile.id===selected?.id} onSelect={()=>{setAdding(false);client.choose(profile.id);}}>{profile.name}</ViewLink>)}</div>;
 return <div className={page==='workouts'?'wellness workouts':'wellness'} data-logging={logging||undefined}>{!logging&&<header className="wellness-head"><div><h2>{title}</h2><p>{about}</p></div>{page==='workouts'?selected&&people:<div className="wellness-links">{page==='records'&&selected&&<a className="wellness-link" href={workspaceHref('health-doctor')!}>Doctor visit page</a>}<a className="wellness-link" href={slug?address(slug,'all',page==='records'?'medical':'records')!:workspaceHref(page==='records'?'health-medical':'health')!}>{page==='records'?'Ailments and medicines':'Daily records'}</a></div>}</header>}
  <WriteNotice client={client} write={write}/>
  {!selected?<div className="wellness-panel wellness-empty"><span className="wellness-mark" aria-hidden="true"><HomeIcon name="wellness"/></span><h3>Name the first profile</h3><p>Wellness keeps two separate profiles. Names and records are encrypted before they are stored.</p><ProfileForm slot={1} busy={busy} onSave={name=>saveName(1,name)}/></div>:<>
   {page!=='workouts'&&<div className="wellness-profiles">{people}{free&&<button type="button" className="wellness-quiet" disabled={busy} onClick={()=>setAdding(true)}>Add second profile</button>}</div>}
   {adding&&free&&<div className="wellness-panel"><ProfileForm slot={free} busy={busy} onSave={name=>saveName(free,name)} onCancel={()=>setAdding(false)}/></div>}
   {page!=='workouts'&&reading.failure&&<Failed reason={reading.failure} retry={retry}/>}
   {page==='records'&&<PressureNotice days={days.data?.days??[]} own={selected} today={today}/>}
   {page==='records'&&extra&&extra!=='failed'&&<Aside key={'workouts'+selected.id}><extra.views.WorkoutCard workouts={extra.client} profileId={selected.id} version={version} attempt={attempt} href={workoutsHref}/></Aside>}
   {page==='records'&&days.data&&<WellnessRecap key={'recap'+selected.id} days={days.data.days} own={selected} today={today}/>}
   {page==='workouts'?extra==='failed'?<div className="wellness-panel wellness-empty"><p role="status">Workouts could not be loaded just now.</p><button type="button" onClick={()=>window.location.reload()}>Load the page again</button></div>:extra?<extra.views.WorkoutsPage key={selected.id} workouts={extra.client} client={client} write={write} version={version} attempt={attempt} retry={retry} profile={selected} tab={tab} active={routed.active} href={workoutsHref} dailyHref={address(slug!,'all','records')!}/>:<Loading/>
    :page==='records'?days.data?<WellnessRecords key={selected.id} range={range} rangeHref={period=>address(slug!,period)!} client={client} write={write} profile={selected} data={days.data} today={today} fresh={days.fresh}/>:!days.failure&&<Loading/>:medical.data?<WellnessMedicalPanel key={selected.id} client={client} write={write} data={medical.data} fresh={medical.fresh}/>:!medical.failure&&<Loading/>}</>}
 </div>;
}
