// The Workouts page of one profile: the way back to Wellness, the profile switch, and below them the
// tabs, which come in a file of their own.
import React from 'react';
import {openingPeriod,workspaceHref,type WorkoutView} from '../workspace/workspace-navigation';
import {ViewLink} from '../workspace/ViewLink';
import type {WellnessClient} from './wellness-client';
import {WriteNotice} from './WellnessForms';
import {Failed,Loading,NoProfile,usePerson,WellnessUnavailable} from './WellnessPage';
import {WorkoutsBoundary} from './WorkoutsBoundary';
import {useWorkouts,type WorkoutsEntry} from './workouts-entry';
const address=(slug:string,tab?:WorkoutView)=>workspaceHref('health-workouts',{view:'profile',slug,range:'all',...(tab?{tab}:{})})!;
export function WorkoutsScreen({client,workouts}:{client:WellnessClient;workouts:WorkoutsEntry}){
 const {active,version,write,attempt,retry,overview,profiles,slugs,tab,wait,missing,selected,id,slug}=usePerson(client,(profile,_,view)=>address(profile,view)),loaded=useWorkouts(workouts,true);
 if(overview.data?.state==='unavailable')return <WellnessUnavailable retry={retry}/>;
 if(!overview.data||wait)return <div className="wellness workouts" data-logging={tab==='log'||undefined}>{overview.failure?<Failed reason={overview.failure} retry={retry}/>:<Loading/>}</div>;
 const wellness=slug?workspaceHref('health',{view:'profile',slug,range:openingPeriod('health')})!:workspaceHref('health')!,logging=tab==='log'&&!missing||undefined;
 return <div className="wellness workouts" data-logging={logging}>{!logging&&<header className="wellness-head"><div><h2>Workouts</h2><p>Your plan, and what you did</p></div><a className="wellness-link wk-tap" href={wellness}>Back to Wellness</a></header>}
  {!logging&&selected&&profiles.length>1&&<div className="wellness-profiles"><div className="wellness-segment" role="group" aria-label="Profile">{profiles.map(profile=><ViewLink key={profile.id} href={address(slugs.get(profile.id)!)} selected={profile.id===id} onSelect={()=>client.choose(profile.id)}>{profile.name}</ViewLink>)}</div></div>}
  <WriteNotice client={client} write={write}/>
  {missing?<NoProfile profiles={profiles} slugs={slugs} href={profile=>address(profile)}/>:!selected?<div className="wellness-panel wellness-empty"><p>There is no Wellness profile yet. <a href={wellness}>Open Wellness</a> to add one.</p></div>
   :loaded==='failed'?<div className="wellness-panel wellness-empty"><p role="status">Workouts could not be loaded just now.</p><button type="button" onClick={()=>window.location.reload()}>Load the page again</button></div>
   :!loaded?<Loading/>:<WorkoutsBoundary key={selected.id} instead={again=><div className="wellness-panel wellness-empty"><p role="alert">Workouts could not be shown. Sets that are not saved yet are still being saved while Taiyou Home stays open.</p><div className="wellness-actions"><button type="button" onClick={again}>Show it again</button><a className="wellness-link wk-tap" href={wellness}>Back to Wellness</a></div></div>}><loaded.views.WorkoutsPage workouts={loaded.client} client={client} write={write} version={version} attempt={attempt} retry={retry} profile={selected} tab={tab} active={active} href={next=>address(slug!,next)} dailyHref={wellness}/></WorkoutsBoundary>}
 </div>;
}
