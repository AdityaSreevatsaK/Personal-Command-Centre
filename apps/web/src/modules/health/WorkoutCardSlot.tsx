// The place of the workout card on Wellness. All that Wellness has to know is this component:
// it loads the card, keeps its place meanwhile, and leaves the records alone whatever goes wrong.
import React,{useState} from 'react';
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {workspaceHref,type WorkoutView} from '../workspace/workspace-navigation';
import {keptSpace} from './workout-card-space';
import {useWorkouts,type WorkoutsEntry} from './workouts-entry';
import {WorkoutsBoundary} from './WorkoutsBoundary';
// `ready` is false while the records are read for the first time. The card then stays out of sight,
// so that a blood pressure notice above it never pushes it away under a finger.
type Props={workouts:WorkoutsEntry;profileId:string;slug:string;version:number;attempt:number;ready:boolean;days:readonly WellnessDay[]|null;heightMm:number|null;corner:HTMLElement|null};
export function WorkoutCardSlot({workouts,profileId,slug,ready,...reading}:Props){
 const loaded=useWorkouts(workouts,true),[kept]=useState(()=>keptSpace(profileId));
 const space=ready&&kept!==null?<div aria-hidden="true" style={{minHeight:kept}}/>:null;
 if(loaded==='failed')return null;
 if(!loaded)return space;
 const href=(tab?:WorkoutView)=>workspaceHref('health-workouts',{view:'profile',slug,range:'all',...(tab?{tab}:{})})!;
 return <WorkoutsBoundary><loaded.views.WorkoutCard workouts={loaded.client} profileId={profileId} ready={ready} space={space} href={href} {...reading}/></WorkoutsBoundary>;
}
