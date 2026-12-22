import React,{useEffect,useMemo,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {SessionClient} from './session-client';
import type {FeatureId} from './application-scope';
import {instantiateModules,type ModuleFactories} from './module-factories';
import {createPreferencesClient,type PreferencesClient} from './preferences-client';
import {WorkspaceLayout,type WorkspaceModule} from './WorkspaceLayout';
import {createScopedReadTransport} from '../../core/scoped-read';
import {decodeDailyPriorities,workspaceOperations} from '../../../../../packages/shared-core/daily-overview';
import type {DailyOverviewPort,HomeBriefingPort} from './DailyOverview';
import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import {decodePublicIntelligence} from '../intelligence/public-intelligence-model';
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
 const dailyOverview=useMemo<DailyOverviewPort|undefined>(()=>{if(!capabilities.includes('productivity'))return undefined;
  const operation=workspaceOperations.getDailyPriorities,transport=createScopedReadTransport({verify:signal=>session.verifyFeature(instanceKey,'productivity',signal),invalidate:()=>session.invalidate(instanceKey)},path=>path===operation.path);
  return {async getDailyPriorities(signal){const response=await transport(operation.path,{method:operation.method,signal});const envelope:unknown=await response.json();if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||Object.keys(envelope).length!==2||!('ok' in envelope)||envelope.ok!==true||!('data' in envelope))throw Error('UNAVAILABLE');const summary=decodeDailyPriorities(envelope.data);if(!summary||signal.aborted||!session.canAccess(instanceKey,'productivity'))throw Error('UNAVAILABLE');return summary;}};
 },[session,instanceKey,capabilities]);
 // One cached read supplies both the news and festival cards. It never acquires news.
 const homeBriefing=useMemo<HomeBriefingPort|undefined>(()=>{if(!capabilities.includes('intelligence'))return undefined;
  const newsPath=controllerPath('getNews'),transport=createScopedReadTransport({verify:signal=>session.verifyFeature(instanceKey,'intelligence',signal),invalidate:()=>session.invalidate(instanceKey)},path=>path===newsPath);
  return {async read(signal){const response=await transport(newsPath,{method:'GET',signal});const envelope:unknown=await response.json();if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||Object.keys(envelope).length!==2||!('ok' in envelope)||envelope.ok!==true||!('data' in envelope))throw Error('UNAVAILABLE');const view=decodePublicIntelligence(envelope.data);if(!view||signal.aborted||!session.canAccess(instanceKey,'intelligence'))throw Error('UNAVAILABLE');return view;}};
 },[session,instanceKey,capabilities]);
 if(policy!==originalPolicy)return <p role="status">Verifying workspace…</p>;
 const livePort=port??pendingPreferences;
 return <WorkspaceLayout sessionKey={instanceKey} displayName={session.getSnapshot().displayName} preferences={livePort} dailyOverview={dailyOverview} homeBriefing={homeBriefing} refresh={()=>{if(port)void port.refresh();}} signOut={()=>{void session.logout().then(()=>{if(session.getSnapshot().status==='anonymous')window.location.replace('/');});}} modules={modules}/>;
}
