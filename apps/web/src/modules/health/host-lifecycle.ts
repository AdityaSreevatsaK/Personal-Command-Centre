// Actual LiveModules health lifetime. No storage, authority, retry or alternate route.
import type {SessionClient} from '../workspace/session-client';
import {createScopedReadTransport} from '../../core/scoped-read';
import {opaque} from '../../../../api/src/modules/health/domain';
import {createHealthClient,type HealthClient} from './client';
import {createGuardedHealthWrite} from './guarded-write';
import {createSharedHealthWriteBinding} from './shared-write-binding';
export type BoundHealthHost=Readonly<{instanceKey:string;profileId:string;client:HealthClient;current():boolean}>;
const profilePath='/api/v1/health/profile';
export type HealthGenerationGate=Readonly<{profileId:string;revision:number;verify(signal:AbortSignal):Promise<boolean>}>;
export function createHealthHostLifecycle(session:SessionClient,instanceKey:string,onRetire:()=>void,network:typeof fetch=fetch,selection?:HealthGenerationGate){
 const lifetime=new AbortController(),snapshot=session.getSnapshot(),token=session.csrfFor(instanceKey),deadline=snapshot.expiresAtMs??0;
 let profile:string|null=null,opened=false,unsubscribe:()=>void=()=>{};
 // Render-safe local check. SessionClient emits retirement synchronously.
 const current=()=>{const s=session.getSnapshot();return !lifetime.signal.aborted&&!!token&&s.status==='ready'&&s.instanceKey===instanceKey&&s.expiresAtMs===deadline&&deadline>Date.now()&&s.capabilities.includes('health')};
 const sameToken=()=>current()&&session.csrfFor(instanceKey)===token;
 function retire(notify:boolean){if(lifetime.signal.aborted)return;lifetime.abort();unsubscribe();if(notify)onRetire();}
 unsubscribe=session.subscribe(()=>{if(!sameToken())retire(true);});
 const invalidate=()=>{retire(true);session.invalidate(instanceKey);};
 function bounded(signal?:AbortSignal|null):AbortSignal{
  if(!sameToken())return AbortSignal.abort();
  return AbortSignal.any([lifetime.signal,signal??new AbortController().signal,AbortSignal.timeout(Math.max(1,Math.min(15000,deadline-Date.now())))]);
 }
 const wire:typeof fetch=async(input,init)=>{
  const signal=bounded(init?.signal);
  if(signal.aborted)throw Error('UNAVAILABLE');
  const headers=new Headers(init?.headers);
  if(selection)headers.set('X-PCC-Health-Selection',String(selection.revision));
  const response=await network(input,{...init,headers,credentials:'same-origin',cache:'no-store',redirect:'error',signal});
  // A response from a disposed host must not invalidate a newer host/session.
  if(signal.aborted||!sameToken()){void response.body?.cancel().catch(()=>{});throw Error('UNAVAILABLE');}
  if(response.status===401||response.status===403)invalidate();
  if(signal.aborted||!sameToken()){void response.body?.cancel().catch(()=>{});throw Error('UNAVAILABLE');}
  // A real browser fetch owns this signal for both response headers and body.
  return response;
 };
 const read=createScopedReadTransport({verify:async s=>sameToken()&&await session.verifyFeature(instanceKey,'health',s)&&!s.aborted&&sameToken(),invalidate},p=>p===profilePath||(profile!==null&&(p==='/api/v1/health/'+profile+'/summary?days=7'||p==='/api/v1/health/'+profile+'/summary?days=30')),wire);
 async function selected(signal:AbortSignal):Promise<string>{
  const r=await read(profilePath,{method:'GET',signal}),x:unknown=await r.json();
  if(signal.aborted||!sameToken()||!x||typeof x!=='object'||Array.isArray(x))throw Error('UNAVAILABLE');
  const e=x as Record<string,unknown>,d=e.data;
  if(Object.keys(e).length!==2||e.ok!==true||!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length!==1||!opaque((d as Record<string,unknown>).profileId))throw Error('UNAVAILABLE');
  return (d as {profileId:string}).profileId;
 }
 async function verify(id:string,signal:AbortSignal):Promise<boolean>{
  const s=bounded(signal);if(s.aborted||profile!==id)return false;
  try{if(await selected(s)!==id||(selection&&!await selection.verify(s))){if(!s.aborted&&sameToken())invalidate();return false;}return !s.aborted&&sameToken();}
  catch{if(!s.aborted)invalidate();return false;}
 }
 return Object.freeze({current,dispose:()=>retire(false),async open():Promise<BoundHealthHost>{
  if(opened||!sameToken())throw Error('UNAVAILABLE');opened=true;
  const signal=bounded();profile=await selected(signal);
  if(selection&&(profile!==selection.profileId||!await selection.verify(signal)))throw Error('UNAVAILABLE');
  if(signal.aborted||!sameToken())throw Error('UNAVAILABLE');
  const id=profile;
  const host={verify,csrf:()=>sameToken()?token:null,invalidate};
  const guarded=createGuardedHealthWrite(id,createSharedHealthWriteBinding(id,host,wire),wire);
  const summary:typeof fetch=async(input,init)=>{
   const s=bounded(init?.signal);
   if(!await verify(id,s))throw Error('UNAVAILABLE');
   const r=await read(input,{...init,signal:s});
   if(!await verify(id,s))throw Error('UNAVAILABLE');
   return r;
  };
  const base=createHealthClient(guarded,summary);
  // Also fence the complete client operation: its final status/read decode may
  // finish after the transport's receipt check but after the host retired.
  const client:HealthClient={
   async read(...args){
    const s=bounded(args[2]);
    const x=await base.read(args[0],args[1],s);
    if(!await verify(id,s)||s.aborted||!sameToken())throw Error('UNAVAILABLE');
    return x;
   },
   async record(...args){const x=await base.record(...args);if(!sameToken()||(selection&&!await verify(id,bounded())))throw Error('WRITE_HELD');return x;},
   async writeStatus(){const x=await base.writeStatus();return sameToken()&&(!selection||await verify(id,bounded()))?x:'unavailable';},
   async reconcileWrite(){const x=await base.reconcileWrite();return sameToken()&&(!selection||await verify(id,bounded()))?x:'held';}
  };
  return Object.freeze({instanceKey,profileId:id,client:Object.freeze(client),current});
 }});
}
