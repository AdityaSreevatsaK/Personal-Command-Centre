// Workouts come in a file of their own, so that no other page has to load them.
import {useEffect,useState} from 'react';
import type {FeatureSession} from '../workspace/feature-read';
import type * as Views from './WorkoutsPage';
import type {WorkoutsClient} from './workouts-client';
type Loaded=Readonly<{views:typeof Views;client:WorkoutsClient}>;
export type WorkoutsEntry=()=>Promise<Loaded>;
// One client for a session, so the page and the card on Wellness show the same workouts.
export function createWorkoutsEntry(session:FeatureSession,instanceKey:string):WorkoutsEntry{
 let loaded:Promise<Loaded>|null=null;
 return ()=>loaded??=import('./WorkoutsPage').then(views=>({views,client:views.createWorkoutsClient(session,instanceKey)})).catch(error=>{loaded=null;throw error;});
}
export function useWorkouts(entry:WorkoutsEntry,wanted:boolean):Loaded|'failed'|null{
 const [state,setState]=useState<Loaded|'failed'|null>(null);
 useEffect(()=>{if(!wanted)return;let gone=false;entry().then(loaded=>{if(!gone)setState(loaded);},()=>{if(!gone)setState('failed');});return()=>{gone=true;};},[entry,wanted]);
 return state;
}
