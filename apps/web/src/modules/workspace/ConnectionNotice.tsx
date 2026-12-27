import React,{useEffect} from 'react';
import type {SessionClient} from './session-client';
import {useWorthSaying} from '../../core/use-worth-saying';
import {formatPlannerTime} from '../productivity/planner-presentation';
import './connection-notice.css';
const WAKES=['online','focus','pageshow'] as const;
// Said on every page while the server cannot be reached, and in time to copy unsaved text.
export function ConnectionNotice({session,closesAtMs}:{session:SessionClient;closesAtMs:number|null}){
 // Timers stand still while the device sleeps and are slow in a hidden tab, so a return asks at once.
 useEffect(()=>{
  const ask=()=>session.recheck();
  for(const wake of WAKES)window.addEventListener(wake,ask);document.addEventListener('visibilitychange',ask);
  return()=>{for(const wake of WAKES)window.removeEventListener(wake,ask);document.removeEventListener('visibilitychange',ask);};
 },[session]);
 // The place that failed already says so. A drop that is over in a moment needs no more than that.
 const said=useWorthSaying(closesAtMs===null,false,2000);
 if(closesAtMs===null||!said)return null;
 return <div className="ws-connection" role="alert"><p><strong>The server can’t be reached.</strong> Nothing can be loaded or saved until it answers. If it has not by {formatPlannerTime(closesAtMs)}, this workspace closes and anything not saved is lost, so copy text you want to keep.</p><button type="button" onClick={session.recheck}>Try again</button></div>;
}
