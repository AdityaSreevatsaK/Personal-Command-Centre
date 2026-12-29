import {useEffect,useState} from 'react';
import {indiaDateKey} from '../../../../packages/shared-core/daily-overview';
const MINUTE=60000,DAY=86400000,IST=330*MINUTE;
// Each minute, and at midnight in India itself.
const nextLook=(now:number)=>Math.min(MINUTE,DAY-(now+IST)%DAY);
const RETURNS=['focus','pageshow','online'] as const;
// Nothing runs while the page is hidden. Timers also stand still while the computer sleeps and in a page
// kept for Back, so every return looks at the clock at once.
function watchClock(look:()=>void):()=>void{
 let timer:ReturnType<typeof setTimeout>|undefined;
 const wait=()=>{clearTimeout(timer);if(document.visibilityState==='visible')timer=setTimeout(run,nextLook(Date.now()));};
 const run=()=>{if(document.visibilityState==='visible')look();wait();};
 for(const name of RETURNS)window.addEventListener(name,run);document.addEventListener('visibilitychange',run);wait();
 return()=>{clearTimeout(timer);for(const name of RETURNS)window.removeEventListener(name,run);document.removeEventListener('visibilitychange',run);};
}
export function useNow():number{
 const [now,setNow]=useState(Date.now);
 useEffect(()=>watchClock(()=>setNow(Date.now())),[]);
 return now;
}
// Today in India. The page is drawn again only when the day has changed.
export function useToday():string{
 const [today,setToday]=useState(()=>indiaDateKey(Date.now()));
 useEffect(()=>watchClock(()=>setToday(indiaDateKey(Date.now()))),[]);
 return today;
}
