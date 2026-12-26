// The Workouts page of one profile: the way back to Wellness, the profile switch, and below them the
// tabs, which come in a file of their own.
import React,{useEffect,useState,useSyncExternalStore} from 'react';
import type {WellnessOverview} from '../../../../api/src/modules/health/wellness';
import {profileSlugs,workspaceHref,type WorkoutView} from '../workspace/workspace-navigation';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {ViewLink} from '../workspace/ViewLink';
import type {WellnessClient} from './wellness-client';
import {WriteNotice} from './WellnessForms';
import {Failed,Loading,useReading,WellnessUnavailable} from './WellnessPage';
import {WorkoutsBoundary} from './WorkoutsBoundary';
import {useWorkouts,type WorkoutsEntry} from './workouts-entry';
const address=(slug:string,tab?:WorkoutView)=>workspaceHref('health-workouts',{view:'profile',slug,range:'all',...(tab?{tab}:{})})!;
export function WorkoutsScreen({client,workouts}:{client:WellnessClient;workouts:WorkoutsEntry}){
 const {profileId,version,write}=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot),[attempt,setAttempt]=useState(0),retry=()=>setAttempt(n=>n+1);
 const overview=useReading<WellnessOverview>(client.overview,'profiles',version,attempt),profiles=overview.data?.state==='ready'?overview.data.profiles:[],loaded=useWorkouts(workouts,true);
 // The address names the profile and the tab. A save in progress keeps its own profile.
 const routed=useRouteFocus(),linked=routed.focus?.view==='profile'?routed.focus:null,tab=linked?.tab,slugs=profileSlugs(profiles);
 const asked=write.phase==='saving'?undefined:profiles.find(p=>slugs.get(p.id)===linked?.slug.toLocaleLowerCase('en'));
 const selected=asked??profiles.find(p=>p.id===profileId)??profiles[0]??null,id=selected?.id??null,slug=selected?slugs.get(selected.id)!:null;
 useEffect(()=>{
  if(!routed.active||id===null||slug===null)return;
  if(id!==profileId)client.choose(id);
  const href=address(slug,tab);
  if(href!==window.location.pathname)navigate(href,true);
 },[routed.active,linked===null,linked?.slug,id,slug,tab,write.phase]);
 if(overview.data?.state==='unavailable')return <WellnessUnavailable retry={retry}/>;
 if(!overview.data)return <div className="wellness">{overview.failure?<Failed reason={overview.failure} retry={retry}/>:<Loading/>}</div>;
 const wellness=slug?workspaceHref('health',{view:'profile',slug,range:'all'})!:workspaceHref('health')!,logging=tab==='log'||undefined;
 return <div className="wellness workouts" data-logging={logging}>{!logging&&<header className="wellness-head"><div><h2>Workouts</h2><p>Your plan, and what you did</p></div><a className="wellness-link wk-tap" href={wellness}>Back to Wellness</a></header>}
  {!logging&&profiles.length>1&&<div className="wellness-profiles"><div className="wellness-segment" role="group" aria-label="Profile">{profiles.map(profile=><ViewLink key={profile.id} href={address(slugs.get(profile.id)!)} selected={profile.id===id} onSelect={()=>client.choose(profile.id)}>{profile.name}</ViewLink>)}</div></div>}
  <WriteNotice client={client} write={write}/>
  {!selected?<div className="wellness-panel wellness-empty"><p>There is no Wellness profile yet. <a href={wellness}>Open Wellness</a> to add one.</p></div>
   :loaded==='failed'?<div className="wellness-panel wellness-empty"><p role="status">Workouts could not be loaded just now.</p><button type="button" onClick={()=>window.location.reload()}>Load the page again</button></div>
   :!loaded?<Loading/>:<WorkoutsBoundary key={selected.id} instead={again=><div className="wellness-panel wellness-empty"><p role="alert">Workouts could not be shown. Sets that are not saved yet are still being saved while Taiyou Home stays open.</p><div className="wellness-actions"><button type="button" onClick={again}>Show it again</button><a className="wellness-link wk-tap" href={wellness}>Back to Wellness</a></div></div>}><loaded.views.WorkoutsPage workouts={loaded.client} client={client} write={write} version={version} attempt={attempt} retry={retry} profile={selected} tab={tab} active={routed.active} href={next=>address(slug!,next)} dailyHref={wellness}/></WorkoutsBoundary>}
 </div>;
}
