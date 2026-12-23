import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {dismissToast,toastStore,type Toast} from './toast-store';
import './toasts.css';
const VISIBLE_MS=4500;
function Item({toast}:{toast:Toast}){
 const [hovered,setHovered]=useState(false),[focused,setFocused]=useState(false),paused=hovered||focused;
 useEffect(()=>{if(paused)return;const timer=setTimeout(()=>dismissToast(toast.id),VISIBLE_MS);return()=>clearTimeout(timer);},[paused,toast.id]);
 return <div className="pcc-toast" onPointerEnter={()=>setHovered(true)} onPointerLeave={()=>setHovered(false)} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}>
  <span className="pcc-toast-mark" aria-hidden="true">✓</span><span className="pcc-toast-message">{toast.message}</span>
  <button type="button" className="pcc-toast-close" aria-label="Dismiss notification" onClick={()=>dismissToast(toast.id)}>×</button>
 </div>;
}
// The status region stays mounted while empty, so screen readers announce what is added.
export function Toasts(){
 const toasts=useSyncExternalStore(toastStore.subscribe,toastStore.getSnapshot,toastStore.getSnapshot);
 return <div className="pcc-toasts" role="status" aria-atomic="false">{toasts.map(toast=><Item key={toast.id} toast={toast}/>)}</div>;
}
