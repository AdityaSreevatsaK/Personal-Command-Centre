import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {SessionClient} from './session-client';
import {useWorthSaying} from '../../core/use-worth-saying';
import {formatPlannerTime} from '../productivity/planner-presentation';
import './connection-notice.css';
const WAKES=['online','focus','pageshow'] as const,BACK_MS=5000;
// Said on every page while the server cannot be reached, and in time to copy unsaved text.
export function ConnectionNotice({session,closesAtMs}:{session:SessionClient;closesAtMs:number|null}){
 // Timers stand still while the device sleeps and are slow in a hidden tab, so a return asks at once.
 useEffect(()=>{
  const ask=()=>session.recheck();
  for(const wake of WAKES)window.addEventListener(wake,ask);document.addEventListener('visibilitychange',ask);
  return()=>{for(const wake of WAKES)window.removeEventListener(wake,ask);document.removeEventListener('visibilitychange',ask);};
 },[session]);
 // The place that failed already says so. A drop that is over in a moment needs no more than that.
 const said=useWorthSaying(closesAtMs===null,false,2000),down=closesAtMs!==null&&said;
 const [back,setBack]=useState(false),left=useRef<{held:boolean;from:Element|null}|null>(null);
 const home=useRef<HTMLDivElement>(null),layer=useLayer(home,closesAtMs!==null||back);
 useLayoutEffect(()=>{
  const was=left.current;if(down||!was)return;
  left.current=null;setBack(true);if(was.held)refocus(was.from,layer);
 },[down,layer]);
 useEffect(()=>{if(!back)return;const timer=setTimeout(()=>setBack(false),BACK_MS);return()=>clearTimeout(timer);},[back]);
 return <><div ref={home}/>{createPortal(<><p className="ws-connection-back" role="status">{back&&closesAtMs===null?'Connected again.':''}</p>
  {down&&<Warning closesAtMs={closesAtMs} retry={session.recheck} leave={(held,from)=>{left.current={held,from};}}/>}</>,layer)}</>;
}
function Warning({closesAtMs,retry,leave}:{closesAtMs:number;retry:()=>void;leave:(held:boolean,from:Element|null)=>void}){
 const box=useRef<HTMLDivElement>(null),from=useRef<Element|null>(null);
 // Only here is the button still in the page, so only here can its focus be seen.
 useLayoutEffect(()=>{const node=box.current;from.current=document.activeElement;return()=>leave(node?.contains(document.activeElement)??false,from.current);},[]);
 // A press by mouse or touch comes straight from the last place. Tab passes others on the way, so there the
 // place where the warning appeared is kept.
 const entered=(event:React.FocusEvent)=>{const last=event.relatedTarget;if(last&&(!event.target.matches(':focus-visible')||!from.current||from.current===document.body))from.current=last;};
 return <div ref={box} className="ws-connection" role="alert" onFocus={entered}><p><strong>The server can’t be reached.</strong> Nothing can be loaded or saved until it answers. If it has not by {formatPlannerTime(closesAtMs)}, this workspace closes and anything not saved is lost, so copy text you want to keep.</p><button type="button" onClick={retry}>Try again</button></div>;
}
// An open modal dialog makes everything outside it unreachable, so the notice moves into it, whichever one it is.
function useLayer(home:React.RefObject<HTMLDivElement|null>,active:boolean):HTMLElement{
 const [layer]=useState(()=>{const node=document.createElement('div');node.className='ws-connection-layer';return node;});
 useLayoutEffect(()=>{
  const place=()=>{const at=[...document.querySelectorAll('dialog:modal')].at(-1)??home.current;if(at&&layer.parentElement!==at)at.prepend(layer);};
  place();if(!active)return;
  const watch=new MutationObserver(place);watch.observe(document.body,{subtree:true,childList:true,attributeFilter:['open']});return()=>watch.disconnect();
 },[home,layer,active]);
 return layer;
}
// Back to where the owner was, or else to the start of the open dialog or page.
function refocus(from:Element|null,layer:HTMLElement){
 for(const next of [from,layer.closest('dialog')?.querySelector('input,button,a[href]'),document.querySelector('main')]){
  if(next instanceof HTMLElement&&next!==document.body){next.focus({preventScroll:true});if(document.activeElement===next)return;}
 }
}
