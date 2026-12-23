import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {wellnessToday,type WellnessDays,type WellnessMedical,type WellnessOverview} from '../../../../api/src/modules/health/wellness';
import {readFailure} from '../../core/scoped-read';
import {failureReason} from '../workspace/resilient-read';
import {HomeIcon} from '../workspace/HomeIcon';
import {profileSlugs,workspaceHref} from '../workspace/workspace-navigation';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import type {WellnessRange} from './wellness-series';
import type {WorkspaceModule} from '../workspace/WorkspaceLayout';
import type {WellnessClient} from './wellness-client';
import {WellnessRecords} from './WellnessRecords';
import {WellnessMedicalPanel} from './WellnessMedicalPanel';
import {blocked,ProfileForm,useCheckedSave,WriteNotice} from './WellnessForms';
import './wellness.css';
type Page='records'|'medical';
type Reading<T>=Readonly<{data:T|null;failure:string|null;fresh:boolean}>;
// Reads again when the version changes and keeps the last values until then. A
// failed read never looks like an empty record.
function useReading<T>(read:((signal:AbortSignal)=>Promise<T>)|null,key:string|null,version:number,attempt:number):Reading<T>{
 const [state,setState]=useState<Reading<T>&{key:string|null;version:number}>({data:null,failure:null,fresh:false,key:null,version:-1});
 useEffect(()=>{
  if(!read||key===null)return;const stop=new AbortController();
  read(stop.signal).then(data=>{if(!stop.signal.aborted)setState({data,failure:null,fresh:true,key,version});},error=>{if(!stop.signal.aborted)setState(s=>({data:s.key===key?s.data:null,failure:failureReason(readFailure(error)),fresh:false,key,version}));});
  return()=>stop.abort();
 },[key,version,attempt]);
 return state.key===key?{data:state.data,failure:state.version===version?state.failure:null,fresh:state.fresh&&state.version===version}:{data:null,failure:null,fresh:false};
}
export function WellnessUnavailable({retry}:{retry?:()=>void}){
 return <div className="wellness"><div className="wellness-panel wellness-empty"><span className="wellness-mark" aria-hidden="true"><HomeIcon name="wellness"/></span><h2>{retry?'Wellness is not ready':'Wellness is not set up'}</h2><p>{retry?'Its private storage is not set up, or could not be opened just now. No record is shown or changed until it can be.':'It has not been switched on yet. The rest of Taiyou Home works as usual.'}</p>{retry&&<button type="button" onClick={retry}>Try again</button>}</div></div>;
}
// Keeps Wellness findable while its key is missing. A sign-in without any module
// still shows only the overview.
export const withWellnessPage=(modules:readonly WorkspaceModule[]):readonly WorkspaceModule[]=>modules.length===0||modules.some(module=>module.id==='health')?modules:[...modules,{id:'health',title:'Wellness',content:<WellnessUnavailable/>}];
function Failed({reason,retry}:{reason:string;retry:()=>void}){return <div className="wellness-panel wellness-empty"><p role="status">These records could not be loaded: {reason}.</p><button type="button" onClick={retry}>Try again</button></div>;}
function Loading(){return <div className="wellness-panel wellness-loading"><p role="status">Loading your records…</p></div>;}
export function WellnessPage({client,page}:{client:WellnessClient;page:Page}){
 const {profileId,version,write}=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot),[attempt,setAttempt]=useState(0),[adding,setAdding]=useState(false),save=useCheckedSave(client,write,()=>setAdding(false)),retry=()=>setAttempt(n=>n+1);
 const overview=useReading<WellnessOverview>(client.overview,'profiles',version,attempt),profiles=overview.data?.state==='ready'?overview.data.profiles:[];
 // The address names the profile and period. A save in progress keeps its own profile.
 const routed=useRouteFocus(),linked=routed.focus?.view==='profile'?routed.focus:null,slugs=profileSlugs(profiles),range=linked?.range??'all';
 const asked=write.phase==='saving'?undefined:profiles.find(p=>slugs.get(p.id)===linked?.slug.toLocaleLowerCase('en'));
 const selected=asked??profiles.find(p=>p.id===profileId)??profiles[0]??null,id=selected?.id??null,slug=selected?slugs.get(selected.id)!:null;
 const address=(profile:string,period:WellnessRange=range,shown:Page=page)=>workspaceHref(shown==='records'?'health':'health-medical',{view:'profile',slug:profile,range:period});
 const show=(profile:string,period?:WellnessRange)=>{const href=address(profile,period);if(href)navigate(href);};
 useEffect(()=>{
  if(!routed.active||id===null||slug===null)return;
  if(id!==profileId)client.choose(id);
  const href=address(slug);
  if(href&&href!==window.location.pathname)navigate(href,true);
 },[routed.active,linked===null,linked?.slug,id,slug,range,write.phase]);
 const days=useReading<WellnessDays>(id?signal=>client.days(id,signal):null,page==='records'?id:null,version,attempt),medical=useReading<WellnessMedical>(id?signal=>client.medical(id,signal):null,page==='medical'?id:null,version,attempt);
 if(overview.data?.state==='unavailable')return <WellnessUnavailable retry={retry}/>;
 if(!overview.data)return <div className="wellness">{overview.failure?<Failed reason={overview.failure} retry={retry}/>:<Loading/>}</div>;
 const free=([1,2] as const).find(slot=>!profiles.some(p=>p.slot===slot)),today=wellnessToday(Date.now()),busy=blocked(write)||!overview.fresh;
 // Only a profile that does not exist yet can be named here.
 const saveName=(slot:1|2,name:string)=>void save({command:'save-profile',profileId:null,slot,name,expected:0});
 const reading=page==='records'?days:medical;
 return <div className="wellness"><header className="wellness-head"><div><h2>{page==='records'?'Wellness':'Ailments and medicines'}</h2><p>{page==='records'?'Weight, steps, blood sugar and blood pressure':'Private records for each profile'}</p></div><a className="wellness-link" href={slug?address(slug,'all',page==='records'?'medical':'records')!:workspaceHref(page==='records'?'health-medical':'health')!}>{page==='records'?'Ailments and medicines':'Daily records'}</a></header>
  <WriteNotice client={client} write={write}/>
  {!selected?<div className="wellness-panel wellness-empty"><span className="wellness-mark" aria-hidden="true"><HomeIcon name="wellness"/></span><h3>Name the first profile</h3><p>Wellness keeps two separate profiles. Names and records are encrypted before they are stored.</p><ProfileForm slot={1} busy={busy} onSave={name=>saveName(1,name)}/></div>:<>
   <div className="wellness-profiles"><div className="wellness-segment" role="group" aria-label="Profile">{profiles.map(profile=><button key={profile.id} type="button" aria-pressed={profile.id===selected.id} onClick={()=>{setAdding(false);client.choose(profile.id);show(slugs.get(profile.id)!);}}>{profile.name}</button>)}</div>{free&&<button type="button" className="wellness-quiet" disabled={busy} onClick={()=>setAdding(true)}>Add second profile</button>}</div>
   {adding&&free&&<div className="wellness-panel"><ProfileForm slot={free} busy={busy} onSave={name=>saveName(free,name)} onCancel={()=>setAdding(false)}/></div>}
   {reading.failure&&<Failed reason={reading.failure} retry={retry}/>}
   {page==='records'?days.data?<WellnessRecords key={selected.id} range={range} onRange={period=>show(slug!,period)} client={client} write={write} profile={selected} data={days.data} today={today} fresh={days.fresh}/>:!days.failure&&<Loading/>:medical.data?<WellnessMedicalPanel key={selected.id} client={client} write={write} data={medical.data} fresh={medical.fresh}/>:!medical.failure&&<Loading/>}</>}
 </div>;
}
