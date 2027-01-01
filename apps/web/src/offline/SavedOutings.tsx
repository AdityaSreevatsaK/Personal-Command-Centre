import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {OutingsPage} from '../modules/outings/OutingsPage';
import {createOutings,draftChanged,type Outings} from '../modules/outings/outings-client';
import {ReadError} from '../core/scoped-read';
import type {FeatureSession} from '../modules/workspace/feature-read';
import {COPY_NEWS} from './copy-store';
import {outingsCopy,waitingPort} from './outings-keeper';
import type {Glance} from './outings-copy';
const LOOK_MS=60000;
export type Kept=Glance&Readonly<{news:number}>;
// When the copy was saved, and how many changes wait: undefined until that is known. A page can stay open for days, so
// it looks again each minute, when it is shown again and when another tab changes or clears something.
export function useKept():Kept|undefined{
 const [kept,setKept]=useState<Kept>();
 useEffect(()=>{
  let open=true,news=0;const wall=Date.now(),start=performance.now();
  const look=()=>{void outingsCopy.glance(Math.max(Date.now(),Math.round(wall+performance.now()-start))).then(next=>{if(open)setKept({...next,news});});};
  const told=new BroadcastChannel(COPY_NEWS),timer=setInterval(look,LOOK_MS),shown=()=>{if(document.visibilityState==='visible')look();};
  told.onmessage=()=>{news++;look();};document.addEventListener('visibilitychange',shown);window.addEventListener('pageshow',look);look();
  return()=>{open=false;told.close();clearInterval(timer);document.removeEventListener('visibilitychange',shown);window.removeEventListener('pageshow',look);};
 },[]);
 return kept;
}
const nothing=()=>{},none=()=>()=>{};
// There is no session to send with. Every change goes to the device.
export const noSession:FeatureSession={canAccess:()=>true,verifyFeature:async()=>{throw new ReadError('unreached');},csrfFor:()=>null,invalidate:nothing,subscribe:none,
 getSnapshot:()=>({status:'unavailable',instanceKey:null,expiresAtMs:null,capabilities:[],notice:'',closesAtMs:null,lapsedKey:null})};
type Held=Readonly<{profile:string;savedAtMs:number;outings:Outings}>;
// The page as it always is, over the copy on this device. `onTyping` says that leaving it would lose something typed.
export function SavedOutings({onTyping=nothing}:{onTyping?:(typing:boolean)=>void}){
 const kept=useKept(),savedAtMs=kept?.savedAtMs??null,news=kept?.news,[held,setHeld]=useState<Held|null>(null),now=useRef<Held|null>(null);
 useEffect(()=>{
  let open=true;const show=(next:Held|null)=>{if(now.current?.outings!==next?.outings)now.current?.outings.dispose();now.current=next;setHeld(next);};
  if(savedAtMs===null)show(null);
  else void outingsCopy.read().then(copy=>{
   if(!open)return;if(!copy)return show(null);
   // What is being typed stays when only the copy is a newer one.
   const {profile}=copy,outings=now.current?.profile===profile?now.current.outings:createOutings(noSession,'device',undefined,undefined,{port:waitingPort(profile),away:()=>true,saved:()=>outingsCopy.read().then(now=>now?.profile===profile?now.items:null)});
   outings.reading.accept({available:true,items:copy.items});show({profile,savedAtMs:copy.savedAtMs,outings});
  });
  return()=>{open=false;};
 },[savedAtMs,news]);
 useEffect(()=>()=>now.current?.outings.dispose(),[]);
 if(held&&savedAtMs!==null)return <Page held={held} onTyping={onTyping}/>;
 return <div className="wellness bills outings"><div className="wellness-head"><div><h2>Outings</h2></div></div><div className="wellness-panel wellness-empty"><p role="status">{kept===undefined||savedAtMs!==null?'Opening the copy on this device…':'There is no copy of your outings on this device. One is saved when you open Outings with a connection, if the browser has room for it. It is removed when you sign out, and after 30 days without signing in.'}</p>{savedAtMs===null&&<WaitingNote waiting={kept?.waiting??0} spending={0}/>}</div></div>;
}
function Page({held:{outings,savedAtMs},onTyping}:{held:Held;onTyping:(typing:boolean)=>void}){
 const {draft}=useSyncExternalStore(outings.editing.subscribe,outings.editing.getSnapshot),typing=draft!==null&&draftChanged(draft);
 useEffect(()=>{onTyping(typing);return()=>onTyping(false);},[typing,onTyping]);
 return <OutingsPage outings={outings} online={false} savedAtMs={savedAtMs}/>;
}
// Where the changes themselves are not shown.
export function WaitingNote({waiting,spending}:{waiting:number;spending:number}){
 const all=waiting+spending,one=all===1,parts=[[waiting,'outings'],[spending,'expenses']].filter(([n])=>n).map(([n,what],i)=>n+(i?'':n===1?' change':' changes')+' to '+what);
 return all>0?<p>{parts.join(' and ')} {one?'waits':'wait'} on this device. {one?'It is':'They are'} sent after a sign-in by the person who made {one?'it':'them'}.</p>:null;
}
