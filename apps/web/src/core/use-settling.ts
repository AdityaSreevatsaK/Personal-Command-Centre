import {useEffect,useState} from 'react';
// Longer than a double press takes.
const SETTLING_MS=600;
// True from the moment other rows are shown until a second press meant for the old ones can no longer
// arrive. Until then it could pay the next bill, or undo the change just made, so those buttons wait.
// `rows` names what is shown, and null stands for nothing: what then appears had no row in its place.
export function useSettling(rows:unknown):boolean{
 const [settled,setSettled]=useState(rows),settling=settled!==null&&rows!==null&&settled!==rows;
 useEffect(()=>{
  if(!settling){setSettled(rows);return;}
  const timer=setTimeout(()=>setSettled(rows),SETTLING_MS);return()=>clearTimeout(timer);
 },[rows]);
 return settling;
}
