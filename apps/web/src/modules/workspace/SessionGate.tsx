import React,{useCallback,useEffect,useMemo,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {SessionClient} from './session-client';
import type {FeatureId} from './application-scope';
import {instantiateModules,type ModuleFactories} from './module-factories';
import {createPreferencesClient,type PreferencesClient} from './preferences-client';
import {WorkspaceLayout,startingPalette,type WorkspaceModule} from './WorkspaceLayout';
import {ReadError} from '../../core/scoped-read';
import {ConnectionNotice,useWakes} from './ConnectionNotice';
import {useWorthSaying} from '../../core/use-worth-saying';
import {holdsUnsavedText,signOutQuestion,unsavedWork} from '../../core/unsaved-work';
import {useKept,WaitingNote} from '../../offline/SavedOutings';
import {featureTransport,readData} from './feature-read';
import {createResilientRead} from './resilient-read';
import {decodeDailyPriorities,DAILY_PRIORITIES_FORM,workspaceOperations} from '../../../../../packages/shared-core/daily-overview';
import type {DailyOverviewPort} from './DailyOverview';
import type {HomeSummary} from './home-priorities';
import {createEveningClose,forgetEvening} from './evening-close';
import {createClosingSteps} from './closing-steps';
import {forgetDue} from '../productivity/due-notices';
import {closeDueNotifications} from '../productivity/due-device';
import type {WellnessClient} from '../health/wellness-client';
import {createComputerAccess} from './computer-access';
import {withWellnessPage} from '../health/WellnessPage';
import {withGitHubPage} from '../github/GitHubPage';
import {createGitHubClient} from '../github/github-client';
import {withCalendarPage} from '../calendar/CalendarViews';
import {withoutOldFinance} from '../bills/bills-client';
const ASK_AGAIN_MS=10000;
// The same check as the button's, made without a press: while a workout waits in memory, or a sign-out waits for
// the server's answer.
function AskAgain({session}:{session:SessionClient}){
 const ask=useCallback(()=>void session.verify(),[session]);useWakes(ask);
 useEffect(()=>{const timer=setInterval(ask,ASK_AGAIN_MS);return()=>clearInterval(timer);},[ask]);
 return null;
}
// The sign-in ended while changes wait on this device.
function ToSend(){const kept=useKept();return <WaitingNote waiting={kept?.waiting??0} spending={kept?.spending??0}/>;}
// Root composition owns the stable client, verified registry and provider enablement.
export function SessionGate({session,allowSignIn=false,embeddedControls=false,children}:{session:SessionClient;allowSignIn?:boolean;embeddedControls?:boolean;children:(instanceKey:string,capabilities:readonly FeatureId[])=>ReactNode}){
 const state=useSyncExternalStore(session.subscribe,session.getSnapshot,session.getSnapshot);
 useEffect(()=>{void session.verify();},[session]);
 // The check on every load is usually over at once, so only a slow or requested one is put into words.
 const kept=state.lapsedKey!==null&&state.status!=='ready'&&unsavedWork.size>0;
 const slow=useWorthSaying(state.status!=='checking',false,2000),[asked,setAsked]=useState(false);
 if(state.status==='ready'&&state.instanceKey)return <React.Fragment key={state.instanceKey}>{!embeddedControls&&<div className="ws-session-controls"><button type="button" onClick={()=>void session.logout()}>Sign out</button></div>}<ConnectionNotice session={session} closesAtMs={state.closesAtMs}/>{children(state.instanceKey,state.capabilities)}</React.Fragment>;
 return <main className={'ws-bootstrap theme-'+(startingPalette()??'midnight')} aria-label="Workspace access"><div className="ws-bootstrap-mark" aria-hidden="true">✦</div><strong>Taiyou Home</strong><p role="status">{state.notice||(state.status==='signing-out'?'Confirming sign-out…':slow||asked?'Verifying your private workspace…':'\u00a0')}</p>{kept&&<p role="status">Your workout is kept. Leave this page open and stay signed in. Once the server confirms your session, Taiyou Home opens again by itself and you can go on.</p>}{(kept||state.status==='signing-out')&&<AskAgain session={session}/>}{state.status==='anonymous'&&<ToSend/>}{state.status==='anonymous'&&allowSignIn&&<a href={window.location.pathname}>Return to sign in</a>}{(state.status==='anonymous'||state.status==='unavailable'||kept)&&<button type="button" onClick={()=>{setAsked(true);void session.verify();}}>Verify session</button>}</main>;
}

// Reuse the real workspace layout, not the standalone preview registry. Core owns
// verified module factories, session lifetime and the current durable write gate.
// `wellness` lets the evening close ask for the day's missing steps.
export type HomeModule=WorkspaceModule&Readonly<{wellness?:WellnessClient}>;
export type WorkspacePolicy=Readonly<{canWritePreferences(instanceKey:string):boolean}>;
type WorkspaceProps={session:SessionClient;allowSignIn?:boolean;policy?:WorkspacePolicy;moduleFactories:ModuleFactories<FeatureId,HomeModule>};
export function ConnectedWorkspace({session,allowSignIn=false,policy,moduleFactories}:WorkspaceProps){
 return <SessionGate session={session} allowSignIn={allowSignIn} embeddedControls>{(instanceKey,capabilities)=><BoundWorkspace key={instanceKey} session={session} instanceKey={instanceKey} capabilities={capabilities} policy={policy} moduleFactories={moduleFactories}/>}</SessionGate>;
}
const pendingSnapshot=Object.freeze({preferences:null,pending:true,writeBlocked:true,notice:''});
const pendingPreferences=Object.freeze({subscribe:(_fn:()=>void)=>()=>{},getSnapshot:()=>pendingSnapshot,change:()=>{}});
function BoundWorkspace({session,instanceKey,capabilities,policy,moduleFactories}:{session:SessionClient;instanceKey:string;capabilities:readonly FeatureId[];policy:WorkspacePolicy|undefined;moduleFactories:WorkspaceProps['moduleFactories']}){
 const [originalPolicy]=useState(()=>policy);
 const [port,setPort]=useState<PreferencesClient|null>(null),[github]=useState(()=>createGitHubClient());
 useEffect(()=>{const client=createPreferencesClient(session,instanceKey,()=>session.canWritePreferences(instanceKey)&&(originalPolicy?.canWritePreferences(instanceKey)??true));setPort(client);void client.refresh();return()=>client.dispose();},[session,instanceKey,originalPolicy]);
 useEffect(()=>{if(policy!==originalPolicy)session.invalidate(instanceKey);},[policy,originalPolicy,session,instanceKey]);
 const modules=useMemo(()=>instantiateModules(instanceKey,capabilities,moduleFactories,()=>{const s=session.getSnapshot();return s.status==='ready'&&s.instanceKey===instanceKey&&s.capabilities===capabilities&&s.expiresAtMs!==null&&s.expiresAtMs>Date.now();}),[instanceKey,capabilities,moduleFactories,session]);
 // Owned here, not by the homepage, so the last good summary survives page changes
 // and is dropped with this session instance. It is never written to storage.
 const dailyOverview=useMemo<DailyOverviewPort|undefined>(()=>{if(!capabilities.includes('productivity'))return undefined;
  const {path}=workspaceOperations.getDailyPriorities,read=featureTransport(session,instanceKey,'productivity',p=>p===path,(input,init)=>fetch(input,{...init,headers:{[DAILY_PRIORITIES_FORM]:'3'}})),current=()=>session.canAccess(instanceKey,'productivity');
  return createResilientRead<HomeSummary>(async signal=>{const askedAt=Date.now(),summary=decodeDailyPriorities(await readData(read,path,signal));if(!summary||signal.aborted||!current())throw new ReadError('failed');return {...summary,askedAt};},current);
 },[session,instanceKey,capabilities]);
 // Carried by the summary they change, so the layout between them need not know of them.
 const tasks=modules.find(module=>module.tasks)?.tasks,wellness=modules.find(module=>module.wellness)?.wellness;
 // Only the owner is asked for steps. Today the server admits nobody else. Once it does, it must mark such
 // a session as remembered. Without the Wellness permission there is no client to ask with.
 const steps=useMemo(()=>wellness&&session.getSnapshot().remembered!==true?createClosingSteps(wellness):undefined,[wellness,session]);
 const overview=useMemo(()=>dailyOverview&&tasks?{...dailyOverview,tasks,evening:createEveningClose(tasks),...(steps?{steps}:{})}:dailyOverview,[dailyOverview,tasks,steps]);
 const homeBriefing=modules.find(module=>module.briefing)?.briefing,quickAdd=modules.find(module=>module.quickAdd)?.quickAdd,shortcuts=modules.find(module=>module.shortcuts)?.shortcuts;
 // A remembered computer never sees who else has access, and its sign-out asks first.
 const remembered=session.getSnapshot().remembered===true,access=useMemo(()=>remembered?undefined:createComputerAccess(session,instanceKey),[session,instanceKey,remembered]);
 const signOut=()=>{
  const question=signOutQuestion(holdsUnsavedText());if(question!==null&&!window.confirm(question))return;
  closeDueNotifications();
  void session.logout().then(confirmed=>{forgetEvening();forgetDue();if(session.getSnapshot().status==='anonymous'&&(confirmed||!remembered))window.location.replace('/');});
 };
 if(policy!==originalPolicy)return <p role="status">Verifying workspace…</p>;
 const livePort=port??pendingPreferences;
 return <WorkspaceLayout sessionKey={instanceKey} displayName={session.getSnapshot().displayName} remembered={remembered} access={access} preferences={livePort} dailyOverview={overview} homeBriefing={homeBriefing} quickAdd={quickAdd} shortcuts={shortcuts} refresh={()=>{if(port)void port.refresh();}} signOut={signOut} modules={withGitHubPage(withCalendarPage(withWellnessPage(withoutOldFinance(modules))),github)}/>;
}
