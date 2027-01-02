import React,{useEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {dismissToast,toastStore,type Toast} from './toast-store';
import './toasts.css';
// One with an action stays long enough to be read and used. A problem stays until it is closed.
const VISIBLE_MS=4500,ACTION_MS=10000;
// A second press meant for what was under the pointer must not become an Undo.
const SETTLING_MS=600;
function Item({toast,leave}:{toast:Toast;leave:()=>void}){
 const {id,message,action,problem}=toast,[hovered,setHovered]=useState(false),[focused,setFocused]=useState(false),paused=hovered||focused||problem===true;
 const [shown]=useState(()=>performance.now());
 useEffect(()=>{if(paused)return;const timer=setTimeout(()=>dismissToast(id),action?ACTION_MS:VISIBLE_MS);return()=>clearTimeout(timer);},[paused,id,action]);
 const close=()=>{leave();dismissToast(id);};
 return <div className="pcc-toast" data-problem={problem} onPointerEnter={()=>setHovered(true)} onPointerLeave={()=>setHovered(false)} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}>
  <span className="pcc-toast-mark" aria-hidden="true">{problem?'!':'✓'}</span><span className="pcc-toast-message">{message}</span>
  {action&&<button type="button" className="pcc-toast-action" aria-keyshortcuts="F8" title={action.label+' (F8 moves here)'} onClick={()=>{if(performance.now()-shown<SETTLING_MS)return;close();action.run();}}>{action.label}</button>}
  <button type="button" className="pcc-toast-close" aria-label="Dismiss notification" onClick={close}>×</button>
 </div>;
}
// The status region stays mounted while empty, so screen readers announce what is added.
// `first` draws longer messages above the toasts, `waiting` says that it has one. Its `leave` returns the focus like a toast's.
export function Toasts({first,waiting=false}:{first?:((leave:()=>void)=>ReactNode)|undefined;waiting?:boolean}){
 const toasts=useSyncExternalStore(toastStore.subscribe,toastStore.getSnapshot,toastStore.getSnapshot),box=useRef<HTMLDivElement>(null),from=useRef<Element|null>(null);
 const offered=waiting||toasts.some(toast=>toast.action);
 // The region is the last thing on the page, too far to reach with Tab in time.
 useEffect(()=>{
  if(!offered)return;
  const jump=(event:KeyboardEvent)=>{if(event.key!=='F8'||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;const buttons=box.current?.querySelectorAll<HTMLElement>('.pcc-toast-action');if(buttons?.length){event.preventDefault();buttons[buttons.length-1]!.focus();}};
  window.addEventListener('keydown',jump);return()=>window.removeEventListener('keydown',jump);
 },[offered]);
 // A pressed button goes away with its toast, so the focus returns to where it was before.
 const leave=()=>{
  if(!box.current?.contains(document.activeElement))return;
  for(const next of [from.current,document.querySelector('main')])if(next instanceof HTMLElement&&next!==document.body){next.focus({preventScroll:true});if(document.activeElement===next)return;}
 };
 return <div ref={box} className="pcc-toasts" role="status" aria-atomic="false" onFocus={event=>{if(!event.currentTarget.contains(event.relatedTarget))from.current=event.relatedTarget;}}>{first?.(leave)}{toasts.map(toast=><Item key={toast.id} toast={toast} leave={leave}/>)}</div>;
}
