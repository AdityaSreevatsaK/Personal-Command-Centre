// The place of the workout card on Wellness. All that Wellness has to know is this component:
// it loads the card, keeps its place meanwhile, and leaves the records alone whatever goes wrong.
import React,{useState} from 'react';
import {workspaceHref,type WorkoutView} from '../workspace/workspace-navigation';
import {keptSpace} from './workout-card-space';
import {useWorkouts,type WorkoutsEntry} from './workouts-entry';
class Aside extends React.Component<{children:React.ReactNode},{failed:boolean}>{
 override state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 override render(){return this.state.failed?null:this.props.children;}
}
// `ready` is false while the records are read for the first time. The card then stays out of sight,
// so that a blood pressure notice above it never pushes it away under a finger.
type Props={workouts:WorkoutsEntry;profileId:string;slug:string;version:number;attempt:number;ready:boolean};
export function WorkoutCardSlot({workouts,profileId,slug,ready,...reading}:Props){
 const loaded=useWorkouts(workouts,true),[kept]=useState(()=>keptSpace(profileId));
 const space=ready&&kept!==null?<div aria-hidden="true" style={{minHeight:kept}}/>:null;
 if(loaded==='failed')return null;
 if(!loaded)return space;
 const href=(tab?:WorkoutView)=>workspaceHref('health-workouts',{view:'profile',slug,range:'all',...(tab?{tab}:{})})!;
 return <Aside><loaded.views.WorkoutCard workouts={loaded.client} profileId={profileId} ready={ready} space={space} href={href} {...reading}/></Aside>;
}
