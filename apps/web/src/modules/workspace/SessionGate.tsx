import React,{useEffect,useMemo,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {SessionClient} from './session-client';
import type {FeatureId} from './application-scope';
import {instantiateModules,type ModuleFactories} from './module-factories';
import {createPreferencesClient,type PreferencesClient} from './preferences-client';
import {WorkspaceLayout,type WorkspaceModule} from './WorkspaceLayout';
// Root composition owns the stable client, verified registry and provider enablement.
export function SessionGate({session,allowSignIn=false,embeddedControls=false,children}:{session:SessionClient;allowSignIn?:boolean;embeddedControls?:boolean;children:(instanceKey:string,capabilities:readonly FeatureId[])=>ReactNode}){
 const state=useSyncExternalStore(session.subscribe,session.getSnapshot,session.getSnapshot);
 useEffect(()=>{void session.verify();},[session]);
 if(state.status==='ready'&&state.instanceKey)return <React.Fragment key={state.instanceKey}>{!embeddedControls&&<div className="ws-session-controls"><button type="button" onClick={()=>void session.logout()}>Sign out</button></div>}{children(state.instanceKey,state.capabilities)}</React.Fragment>;
 return <main className="ws-bootstrap theme-midnight" aria-label="Workspace access"><div className="ws-bootstrap-mark" aria-hidden="true">✦</div><strong>Taiyou Home</strong><p role="status">{state.notice||(state.status==='signing-out'?'Confirming sign-out…':'Verifying your private workspace…')}</p>{state.status==='anonymous'&&allowSignIn&&<a href="/">Return to sign in</a>}{(state.status==='anonymous'||state.status==='unavailable')&&<button type="button" onClick={()=>void session.verify()}>Verify session</button>}</main>;
}

// Reuse the real workspace layout, not the standalone preview registry. Core owns
// verified module factories, session lifetime and the current durable write gate.
export type WorkspacePolicy=Readonly<{canWritePreferences(instanceKey:string):boolean}>;
type WorkspaceProps={session:SessionClient;allowSignIn?:boolean;policy?:WorkspacePolicy;moduleFactories:ModuleFactories<FeatureId,WorkspaceModule>};
export function ConnectedWorkspace({session,allowSignIn=false,policy,moduleFactories}:WorkspaceProps){
 return <SessionGate session={session} allowSignIn={allowSignIn} embeddedControls>{(instanceKey,capabilities)=><BoundWorkspace key={instanceKey} session={session} instanceKey={instanceKey} capabilities={capabilities} policy={policy} moduleFactories={moduleFactories}/>}</SessionGate>;
}
const pendingSnapshot=Object.freeze({preferences:null,pending:true,writeBlocked:true,notice:''});
const pendingPreferences=Object.freeze({subscribe:(_fn:()=>void)=>()=>{},getSnapshot:()=>pendingSnapshot,change:()=>{}});
function BoundWorkspace({session,instanceKey,capabilities,policy,moduleFactories}:{session:SessionClient;instanceKey:string;capabilities:readonly FeatureId[];policy:WorkspacePolicy|undefined;moduleFactories:WorkspaceProps['moduleFactories']}){
 const [originalPolicy]=useState(()=>policy);
 const [port,setPort]=useState<PreferencesClient|null>(null);
 useEffect(()=>{const client=createPreferencesClient(session,instanceKey,()=>session.canWritePreferences(instanceKey)&&(originalPolicy?.canWritePreferences(instanceKey)??true));setPort(client);void client.refresh();return()=>client.dispose();},[session,instanceKey,originalPolicy]);
 useEffect(()=>{if(policy!==originalPolicy)session.invalidate(instanceKey);},[policy,originalPolicy,session,instanceKey]);
 const modules=useMemo(()=>instantiateModules(instanceKey,capabilities,moduleFactories,()=>{const s=session.getSnapshot();return s.status==='ready'&&s.instanceKey===instanceKey&&s.capabilities===capabilities&&s.expiresAtMs!==null&&s.expiresAtMs>Date.now();}),[instanceKey,capabilities,moduleFactories,session]);
 if(policy!==originalPolicy)return <p role="status">Verifying workspace…</p>;
 const livePort=port??pendingPreferences;
 return <WorkspaceLayout sessionKey={instanceKey} preferences={livePort} refresh={()=>{if(port)void port.refresh();}} signOut={()=>{void session.logout().then(()=>{if(session.getSnapshot().status==='anonymous')window.location.replace('/');});}} modules={modules}/>;
}
