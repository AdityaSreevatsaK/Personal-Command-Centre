import {useEffect,useState} from 'react';
// Keeps routine loading quiet. True once a wait has failed, or has lasted `wait` ms
// (null: not counting yet), and then stays true until it resolves, so a manual retry
// does not make the message blink.
export function useWorthSaying(resolved:boolean,failed:boolean,wait:number|null):boolean{
 const [said,setSaid]=useState(false);
 useEffect(()=>{
  if(resolved||failed){setSaid(!resolved);return;}
  if(wait===null)return;
  const timer=setTimeout(()=>setSaid(true),wait);return()=>clearTimeout(timer);
 },[resolved,failed,wait]);
 return !resolved&&(failed||said);
}
