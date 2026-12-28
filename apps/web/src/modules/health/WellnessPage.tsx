import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {wellnessToday,type WellnessDays,type WellnessMedical,type WellnessOverview,type WellnessProfile} from '../../../../api/src/modules/health/wellness';
import {createResilientRead,failureReason} from '../workspace/resilient-read';
import {HomeIcon} from '../workspace/HomeIcon';
import {profileSlugs,workspaceHref,type WorkoutView} from '../workspace/workspace-navigation';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {ViewLink} from '../workspace/ViewLink';
import type {WellnessRange} from './wellness-series';
import type {WorkspaceModule} from '../workspace/WorkspaceLayout';
import type {WellnessClient} from './wellness-client';
import {findProfile,type Asked} from './wellness-profile';
import {WellnessRecords} from './WellnessRecords';
import {WellnessEntries} from './WellnessEntries';
import {WellnessSetup} from './WellnessSetup';
import {PressureNotice} from './WellnessVitals';
import {WellnessAside} from './WellnessAside';
import {WellnessMedicalPanel} from './WellnessMedicalPanel';
import {WorkoutCardSlot} from './WorkoutCardSlot';
import type {WorkoutsEntry} from './workouts-entry';
import {blocked,ProfileForm,useCheckedSave,WriteNotice} from './WellnessForms';
import './wellness.css';
type Page='records'|'medical'|'entries'|'setup';
const HEADS:Readonly<Record<Page,readonly [string,string]>>={records:['Wellness','Weight, steps, blood sugar and blood pressure'],medical:['Ailments and medicines','Private records for each profile'],entries:['All entries','Every recorded day, logged reading and run of steps'],setup:['Height, targets and import','Used for BMI, the target lines and your own ranges']};
const PAGES:Readonly<Record<Page,string>>={records:'health',medical:'health-medical',entries:'health-entries',setup:'health-setup'};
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
// The person whose records a Wellness screen shows. Workouts uses it too, so one rule decides for all:
// never someone other than the address names. `href` is the screen's own address for a person.
export function usePerson(client:WellnessClient,href:(slug:string,range:WellnessRange,tab:WorkoutView|undefined)=>string|null){
 const {profileId,version:newest,write}=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot),[attempt,setAttempt]=useState(0),retry=()=>setAttempt(n=>n+1);
 // A hidden Wellness screen reads changed records when it is opened again, not after every save.
 const routed=useRouteFocus(),known=useRef(newest),version=routed.active?newest:known.current;
 useEffect(()=>{known.current=version;},[version]);
 // A list that does not know who is asked for is read again, although nothing changed here.
 const [again,setAgain]=useState(0),overview=useReading<WellnessOverview>(client.overview,'profiles',version+again,attempt),profiles=overview.data?.state==='ready'?overview.data.profiles:[];
 // The address names the profile and period. A save in progress keeps its own profile.
 const linked=routed.focus?.view==='profile'?routed.focus:null,slugs=profileSlugs(profiles),range=linked?.range??'all',tab=linked?.tab;
 const asked:Asked={slug:linked?.slug??null,profileId},put=useRef(asked),{wait,missing,profile:selected}=findProfile(profiles,asked,{fresh:overview.fresh,put:put.current,saving:write.phase==='saving'}),id=selected?.id??null,slug=selected?slugs.get(selected.id)!:null;
 useEffect(()=>{if(!routed.active||!overview.fresh)return;put.current=asked;if(wait)setAgain(n=>n+1);},[routed.active,overview.fresh,asked.slug,profileId]);
 // Only an up-to-date list may choose a person or correct the address. When the page inside has just
 // moved on to another address, this one is no longer the one to correct.
 const drawnAt=window.location.pathname;
 useEffect(()=>{
  if(!routed.active||!overview.fresh||id===null||slug===null)return;
  if(id!==profileId)client.choose(id);
  const next=href(slug,range,tab);
  if(next&&next!==drawnAt&&drawnAt===window.location.pathname)navigate(next,true);
 },[routed.active,overview.fresh,linked===null,linked?.slug,id,slug,range,tab,write.phase]);
 return {active:routed.active,version,write,attempt,retry,overview,profiles,slugs,range,tab,wait,missing,selected,id,slug};
}
// The list has just been read and has nobody of that name, so nobody else's records take the place.
export function NoProfile({profiles,slugs,href}:{profiles:readonly WellnessProfile[];slugs:ReadonlyMap<string,string>;href:(slug:string)=>string}){
 return <div className="wellness-panel wellness-empty"><h3>No such profile</h3><p role="status">Nobody here has the name in this address, so nothing is shown.</p><div className="wellness-actions">{profiles.map(({id,name})=><a key={id} className="wellness-link" href={href(slugs.get(id)!)}>{name}</a>)}{!profiles.length&&<a className="wellness-link" href={workspaceHref('health')!}>Open Wellness</a>}</div></div>;
}
export function WellnessPage({client,workouts,page}:{client:WellnessClient;workouts?:WorkoutsEntry;page:Page}){
 const address=(profile:string,period:WellnessRange=range,shown:Page=page)=>workspaceHref(PAGES[shown],{view:'profile',slug:profile,range:period});
 const {version,write,attempt,retry,overview,profiles,slugs,range,wait,missing,selected,id,slug}=usePerson(client,(profile,period)=>address(profile,period)),people=useRef<HTMLDivElement>(null),[adding,setAdding]=useState(false),save=useCheckedSave(client,write,()=>setAdding(false));
 const days=useReading<WellnessDays>(id?signal=>client.days(id,signal):null,page!=='medical'?id:null,version,attempt),medical=useReading<WellnessMedical>(id?signal=>client.medical(id,signal):null,page==='medical'?id:null,version,attempt);
 if(overview.data?.state==='unavailable')return <WellnessUnavailable retry={retry}/>;
 if(!overview.data||wait)return <div className="wellness">{overview.failure?<Failed reason={overview.failure} retry={retry}/>:<Loading/>}</div>;
 const free=([1,2] as const).find(slot=>!profiles.some(p=>p.slot===slot)),today=wellnessToday(Date.now()),busy=blocked(write)||!overview.fresh;
 // Only a profile that does not exist yet can be named here.
 const saveName=(slot:1|2,name:string)=>void save({command:'save-profile',profileId:null,slot,name,expected:0});
 const reading=page==='medical'?medical:days,[title,about]=HEADS[page];
 const shown=selected&&days.data&&{client,write,profile:selected,data:days.data,today,fresh:days.fresh},periods={range,rangeHref:(period:WellnessRange)=>address(slug!,period)!};
 return <div className="wellness"><header className="wellness-head"><div><h2>{title}</h2><p>{about}</p></div>{page!=='records'&&<a className="wellness-link" href={slug?address(slug,'all','records')!:workspaceHref('health')!}>Back to Wellness</a>}</header>
  <WriteNotice client={client} write={write}/>
  {missing?<NoProfile profiles={profiles} slugs={slugs} href={profile=>address(profile)!}/>:!selected?<div className="wellness-panel wellness-empty"><span className="wellness-mark" aria-hidden="true"><HomeIcon name="wellness"/></span><h3>Name the first profile</h3><p>Wellness keeps two separate profiles. Names and records are encrypted before they are stored.</p><ProfileForm slot={1} busy={busy} onSave={name=>saveName(1,name)}/></div>:<>
   <div ref={people} className="wellness-profiles"><div className="wellness-segment" role="group" aria-label="Profile">{profiles.map(profile=><ViewLink key={profile.id} href={address(slugs.get(profile.id)!)!} selected={profile.id===selected.id} onSelect={()=>{setAdding(false);client.choose(profile.id);}}>{profile.name}</ViewLink>)}</div>{free&&<button type="button" className="wellness-quiet" disabled={busy} onClick={()=>setAdding(true)}>Add second profile</button>}</div>
   <WellnessAside profile={selected} days={page==='records'&&shown?shown.data.days:null} today={today} setupHref={address(slug!,'all','setup')!} people={people}/>
   {adding&&free&&<div className="wellness-panel"><ProfileForm slot={free} busy={busy} onSave={name=>saveName(free,name)} onCancel={()=>setAdding(false)}/></div>}
   {reading.failure&&<Failed reason={reading.failure} retry={retry}/>}
   {page!=='medical'&&<PressureNotice days={days.data?.days??[]} own={selected} today={today}/>}
   {page==='records'&&workouts&&<WorkoutCardSlot key={'workouts'+selected.id} workouts={workouts} profileId={selected.id} slug={slug!} version={version} attempt={attempt} ready={!!days.data||!!days.failure} days={days.data?.days??null} heightMm={selected.heightMm}/>}
   {page==='medical'?medical.data?<WellnessMedicalPanel key={selected.id} client={client} write={write} data={medical.data} fresh={medical.fresh}/>:!medical.failure&&<Loading/>
    :!shown?!days.failure&&<Loading/>:page==='entries'?<WellnessEntries key={selected.id} {...shown} {...periods}/>:page==='setup'?<WellnessSetup key={selected.id} {...shown}/>:<WellnessRecords key={selected.id} {...shown} {...periods} setupHref={address(slug!,'all','setup')!}/>}
   {page==='records'&&(shown||days.failure)&&<nav className="wellness-links" aria-label="More in Wellness">{(['entries','medical'] as const).map(to=><a key={to} className="wellness-link" href={address(slug!,'all',to)!}>{HEADS[to][0]}</a>)}<a className="wellness-link" href={workspaceHref('health-doctor')!}>Doctor visit</a><a className="wellness-link" href={address(slug!,'all','setup')!}>{HEADS.setup[0]}</a></nav>}</>}
 </div>;
}
