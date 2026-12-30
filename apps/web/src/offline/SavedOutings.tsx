import React,{useEffect,useMemo,useState} from 'react';
import {OutingsPage} from '../modules/outings/OutingsPage';
import type {Outings,OutingsEditing,OutingsView} from '../modules/outings/outings-client';
import {createStore,type Reading} from '../modules/workspace/resilient-read';
import {COPY_NEWS} from './copy-store';
import {outingsCopy} from './outings-keeper';
import type {SavedCopy} from './outings-copy';
const LOOK_MS=60000;
// When the copy was saved: undefined until that is known, and null without one. A page can stay open for days, so it
// looks again each minute, when it is shown again and when another tab clears the copy.
export function useSavedAt():number|null|undefined{
 const [at,setAt]=useState<number|null>();
 useEffect(()=>{
  let open=true;const wall=Date.now(),start=performance.now();
  const look=()=>{void outingsCopy.savedAt(Math.max(Date.now(),Math.round(wall+performance.now()-start))).then(next=>{if(open)setAt(next);});};
  const news=new BroadcastChannel(COPY_NEWS),timer=setInterval(look,LOOK_MS),shown=()=>{if(document.visibilityState==='visible')look();};
  news.onmessage=look;document.addEventListener('visibilitychange',shown);window.addEventListener('pageshow',look);look();
  return()=>{open=false;news.close();clearInterval(timer);document.removeEventListener('visibilitychange',shown);window.removeEventListener('pageshow',look);};
 },[]);
 return at;
}
const nothing=()=>{};
// The page as it always is, over records that cannot be read again or changed.
function readOnly(items:SavedCopy['items']):Outings{
 const reading=createStore<Reading<OutingsView>>({data:{available:true,items},pending:false,failure:null});
 const editing=createStore<OutingsEditing>({draft:null,notice:{phase:'idle',text:'',undo:false},done:null});
 return {reading:{...reading,load:nothing,cancel:nothing,accept:nothing},editing,add:nothing,edit:nothing,change:nothing,discard:nothing,takeSaved:nothing,keepTyped:nothing,save:nothing,remove:nothing,undo:nothing,check:nothing,dismiss:nothing};
}
export function SavedOutings(){
 const at=useSavedAt(),[copy,setCopy]=useState<SavedCopy|null>(null);
 useEffect(()=>{let open=true;setCopy(null);if(at)void outingsCopy.read().then(found=>{if(open)setCopy(found);});return()=>{open=false;};},[at]);
 const outings=useMemo(()=>copy&&readOnly(copy.items),[copy]);
 if(copy&&outings&&at)return <OutingsPage outings={outings} online={false} savedAtMs={copy.savedAtMs}/>;
 return <div className="wellness bills outings"><div className="wellness-head"><div><h2>Outings</h2></div></div><div className="wellness-panel wellness-empty"><p role="status">{at===null?'There is no copy of your outings on this device. One is saved when you open Outings with a connection, if the browser has room for it. It is removed when you sign out, and after 30 days without signing in.':'Opening the copy on this device…'}</p></div></div>;
}
