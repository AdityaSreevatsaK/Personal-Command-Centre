import React,{useLayoutEffect,useRef,useState} from 'react';
import type {SessionClient} from '../workspace/session-client';
import {createHealthHostLifecycle,type BoundHealthHost} from './host-lifecycle';
import {createHealthSelectionClient,type HealthSelection} from './profile-selection-client';
import HealthAnalyticsPanel from './HealthAnalyticsPanel';
type Props={session:SessionClient;instanceKey:string};
type Mounted=Readonly<{bound:BoundHealthHost;selection:HealthSelection|null}>;
export function HealthProfileHost({session,instanceKey}:Props){
 const [mounted,setMounted]=useState<Mounted|null>(null),[phase,setPhase]=useState<'loading'|'ready'|'switching'|'failed'>('loading');
 const action=useRef<{choose(id:string):void;reload():void}|null>(null);
 useLayoutEffect(()=>{
  const scope=new AbortController(),token=session.csrfFor(instanceKey);
  const live=()=>!scope.signal.aborted&&!!token&&session.canAccess(instanceKey,'health')&&session.csrfFor(instanceKey)===token;
  const selection=createHealthSelectionClient({current:live,verify:s=>session.verifyFeature(instanceKey,'health',s),csrf:()=>live()?token:null,invalidate:()=>session.invalidate(instanceKey)});
  let host:ReturnType<typeof createHealthHostLifecycle>|null=null,approved:HealthSelection|null=null,busy=false;
  const retire=()=>{host?.dispose();host=null;approved=null;setMounted(null);};
  const fail=()=>{retire();if(live())setPhase('failed');};
  async function mount(state:HealthSelection|null){
   if(!live())return;
   const next=createHealthHostLifecycle(session,instanceKey,fail,fetch,state?{profileId:state.profileId,revision:state.revision,verify:s=>selection.verify(state,s)}:undefined);
   host=next;const bound=await next.open();
   if(!live()||host!==next||!next.current()){next.dispose();return;}
   approved=state;setMounted({bound,selection:state});setPhase('ready');
  }
  async function reload(){
   if(busy||!live())return;busy=true;retire();setPhase('loading');
   try{await mount(await selection.load(scope.signal));}catch{fail();}finally{busy=false;}
  }
  async function choose(id:string){
   if(busy||!live()||!approved||id===approved.profileId||!approved.profiles.some(p=>p.profileId===id))return;
   const before=approved;busy=true;
   // Retire/abort the former host synchronously, before any network selection.
   // The panel never reappears from a lost ACK; an explicit reload reads only.
   retire();setPhase('switching');
   try{await mount(await selection.select(before,id,scope.signal));}catch{fail();}finally{busy=false;}
  }
  const unsubscribe=session.subscribe(()=>{if(!live()){scope.abort();retire();}});
  action.current={choose:id=>{void choose(id)},reload:()=>{void reload()}};
  void reload();
  return()=>{scope.abort();unsubscribe();host?.dispose();host=null;approved=null;action.current=null;};
 },[session,instanceKey]);
 const x=mounted;
 if(!x||x.bound.instanceKey!==instanceKey||!x.bound.current())return <section aria-label="Health profile"><p role="status">{phase==='failed'?'Health selection unavailable. Verify the current profile before continuing.':phase==='switching'?'Switching health profile…':'Verifying health profile…'}</p>{phase==='failed'&&<button type="button" onClick={()=>action.current?.reload()}>Verify health profile</button>}</section>;
 const label=x.selection?.profiles.find(p=>p.profileId===x.bound.profileId)?.label??'Authorised profile';
 const generation=JSON.stringify([instanceKey,x.bound.profileId,x.selection?.revision??null]);
 return <><div role="group" aria-label="Health profiles">{x.selection?.profiles.map(p=><button type="button" key={p.profileId} aria-pressed={p.profileId===x.bound.profileId} disabled={p.profileId===x.bound.profileId} onClick={()=>action.current?.choose(p.profileId)}>{p.label}</button>)}</div><HealthAnalyticsPanel key={generation} client={x.bound.client} profileId={x.bound.profileId} profileLabel={label} sessionKey={generation}/></>;
}
