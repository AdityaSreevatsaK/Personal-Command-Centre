import React,{useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import type {SessionClient} from './session-client';
import {unsavedWork,watchUnsaved} from '../../core/unsaved-work';
import {useWorthSaying} from '../../core/use-worth-saying';
import {useOnline} from '../../offline/use-online';
import {formatPlannerTime} from '../productivity/planner-presentation';
import './connection-notice.css';
const WAKES=['online','focus','pageshow'] as const,BACK_MS=5000;
// Timers stand still while the device sleeps and are slow in a hidden tab, so a return asks at once.
export function useWakes(ask:()=>void){
 useEffect(()=>{
  for(const wake of WAKES)window.addEventListener(wake,ask);document.addEventListener('visibilitychange',ask);
  return()=>{for(const wake of WAKES)window.removeEventListener(wake,ask);document.removeEventListener('visibilitychange',ask);};
 },[ask]);
}
// Said on every page while the server cannot be reached, and in time to copy unsaved text.
export function ConnectionNotice({session,closesAtMs}:{session:SessionClient;closesAtMs:number|null}){
 useWakes(session.recheck);
 // The place that failed already says so. A drop that is over in a moment needs no more than that.
 const said=useWorthSaying(closesAtMs===null,false,2000),offline=!useOnline(),down=offline||closesAtMs!==null&&said;
 const [back,setBack]=useState(false),left=useRef<{held:boolean;from:Element|null}|null>(null);
 const home=useRef<HTMLDivElement>(null),{layer,inWorkout}=useLayer(home,down||closesAtMs!==null||back);
 useLayoutEffect(()=>{
  const was=left.current;if(down||!was)return;
  left.current=null;setBack(true);if(was.held)refocus(was.from,layer);
 },[down,layer]);
 useEffect(()=>{if(!back)return;const timer=setTimeout(()=>setBack(false),BACK_MS);return()=>clearTimeout(timer);},[back]);
 return <><div ref={home}/>{createPortal(<><p className="ws-connection-back" role="status">{back&&!down&&closesAtMs===null?'Connected again.':''}</p>
  {down&&<Warning closesAtMs={offline?null:closesAtMs} endsAtMs={session.getSnapshot().expiresAtMs} inWorkout={inWorkout} retry={session.recheck} leave={(held,from)=>{left.current={held,from};}}/>}</>,layer)}</>;
}
// `closesAtMs` is null while the device itself has no connection. Nothing closes then before the sign-in ends.
function Warning({closesAtMs,endsAtMs,inWorkout,retry,leave}:{closesAtMs:number|null;endsAtMs:number|null;inWorkout:boolean;retry:()=>void;leave:(held:boolean,from:Element|null)=>void}){
 const box=useRef<HTMLDivElement>(null),from=useRef<Element|null>(null);
 // Only here is the button still in the page, so only here can its focus be seen.
 useLayoutEffect(()=>{const node=box.current;from.current=document.activeElement;return()=>leave(node?.contains(document.activeElement)??false,from.current);},[]);
 // A press by mouse or touch comes straight from the last place. Tab passes others on the way, so there the
 // place where the warning appeared is kept.
 const entered=(event:React.FocusEvent)=>{const last=event.relatedTarget;if(last&&(!event.target.matches(':focus-visible')||!from.current||from.current===document.body))from.current=last;};
 const [small,setSmall]=useState(false),workoutWaits=useSyncExternalStore(watchUnsaved,()=>unsavedWork.size>0);
 if(closesAtMs===null)return <div ref={box} className={'ws-connection'+(small?' small':'')} role="status" onFocus={entered}><p><strong>Offline{!small&&'.'}</strong>{!small&&<> There is no connection, so nothing can be loaded, and only Outings and Expenses can keep changes to send later. This page and what you typed stay{endsAtMs!==null&&' until '+formatPlannerTime(endsAtMs)+', when your sign-in ends'}.</>}</p><button type="button" aria-expanded={!small} onClick={()=>setSmall(!small)}>{small?'Details':'Hide'}</button></div>;
 const time=formatPlannerTime(closesAtMs);
 return <div ref={box} className="ws-connection" role="alert" onFocus={entered}><p><strong>The server can’t be reached.</strong> {inWorkout&&workoutWaits?<>Leave Taiyou Home open: what you log is kept. After {time} your workout is hidden until it answers.</>:<>Nothing can be loaded or saved until it answers. If it has not by {time}, this workspace closes and anything not saved is lost, {workoutWaits&&'except your workout, '}so copy text you want to keep.</>}</p><button type="button" onClick={retry}>Try again</button></div>;
}
// An open modal dialog makes everything outside it unreachable, so the notice moves into it, whichever one it is.
// A workout fills the whole screen and has a place for it, where it covers nothing.
const WORKOUT='main>section:not([hidden]) .ws-connection-place';
function useLayer(home:React.RefObject<HTMLDivElement|null>,active:boolean):Readonly<{layer:HTMLElement;inWorkout:boolean}>{
 const [layer]=useState(()=>{const node=document.createElement('div');node.className='ws-connection-layer';return node;}),[inWorkout,setInWorkout]=useState(false);
 useLayoutEffect(()=>{
  const place=()=>{const at=[...document.querySelectorAll('dialog:modal')].at(-1)??document.querySelector(WORKOUT)??home.current;if(at&&layer.parentElement!==at)at.prepend(layer);setInWorkout(at?.matches('.ws-connection-place')??false);};
  place();if(!active)return;
  const watch=new MutationObserver(place);watch.observe(document.body,{subtree:true,childList:true,attributeFilter:['open','hidden']});return()=>watch.disconnect();
 },[home,layer,active]);
 return {layer,inWorkout};
}
// Back to where the owner was, or else to the start of the open dialog or page.
function refocus(from:Element|null,layer:HTMLElement){
 for(const next of [from,layer.closest('dialog')?.querySelector('input,button,a[href]'),document.querySelector('main')]){
  if(next instanceof HTMLElement&&next!==document.body){next.focus({preventScroll:true});if(document.activeElement===next)return;}
 }
}
