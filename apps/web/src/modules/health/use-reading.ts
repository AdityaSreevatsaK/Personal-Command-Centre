// How the Wellness and Workouts screens read their records, and when they read them again.
import {useEffect,useState} from 'react';
import {createResilientRead,failureReason} from '../workspace/resilient-read';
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
// Goes up when the page is seen again or the connection is back, so that an old list is read again.
export function useSeenAgain(on:boolean):number{
 const [times,setTimes]=useState(0);
 useEffect(()=>{
  if(!on)return;const again=()=>{if(document.visibilityState==='visible')setTimes(n=>n+1);};
  document.addEventListener('visibilitychange',again);window.addEventListener('online',again);
  return()=>{document.removeEventListener('visibilitychange',again);window.removeEventListener('online',again);};
 },[on]);
 return times;
}
