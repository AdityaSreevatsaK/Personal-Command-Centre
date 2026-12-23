import {controllerPath,controllerLegacyClientPath} from '../../../../../packages/shared-core/controller-routes';
import {NotesHost,type NotesDeviceHost} from '../productivity/NotesHost';
import FinancePanel,{type FinancePanelGate} from '../finance/FinancePanel';
import React,{useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session-client';
import type {FeatureId} from './application-scope';
import type {ModuleFactories} from './module-factories';
import type {WorkspaceModule} from './WorkspaceLayout';
import {featureTransport,readData} from './feature-read';
import {createPublicNews} from './public-news';
import {createScopedProductivityWrite} from '../../core/scoped-write';
import {createGatewayTransport} from '../gateway/transport';
import {bindShortcutScope} from '../gateway/shortcut-scope';
import {ConnectedGateway} from '../gateway/ConnectedGateway';
import {projectDirectory,type ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import {createProductivityClient,createProductivityDispatch,decodeProductivityWriteStatus} from '../productivity/client';
import {ProductivityPanel} from '../productivity/ProductivityPanel';
import {createHomeQuickAdd,type QuickAdd} from '../productivity/quick-add';
import {createHomeTaskActions,type TaskActions} from '../productivity/task-actions';
import {createHomeShortcuts} from './home-shortcuts';
import {createLibrary} from '../library/library-client';
import {LibraryPage} from '../library/LibraryPage';
import {createWellnessClient} from '../health/wellness-client';
import {WellnessPage} from '../health/WellnessPage';
import {createAutomationClient,type AdmittedReadPort} from '../automation/client';
import {ConnectedPublicIntelligence} from '../intelligence/ConnectedPublicIntelligence';
import AutomationPanel from '../automation/AutomationPanel';
type Host={session:SessionClient;instanceKey:string};
const equal=(a:ViewScope,b:ViewScope)=>a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch&&a.visibility===b.visibility;
const transport=(h:Host,id:FeatureId,allowed:(path:string)=>boolean)=>featureTransport(h.session,h.instanceKey,id,allowed);
function GatewayHost({session,instanceKey}:Host){
 const [scope,setScope]=useState<ViewScope|null>(null),[failed,setFailed]=useState(false);
 const scoped=useMemo(()=>transport({session,instanceKey},'gateway',p=>p==='/api/v1/launcher/scope'),[session,instanceKey]);
 async function current(signal:AbortSignal):Promise<ViewScope>{
  const x=await readData(scoped,'/api/v1/launcher/scope',signal);
  if(!projectDirectory(x,{scope:x,complete:true,categories:[],links:[]})||signal.aborted)throw Error('UNAVAILABLE');
  return Object.freeze({...x as ViewScope});
 }
 useEffect(()=>{const c=new AbortController();void current(c.signal).then(s=>{if(!c.signal.aborted)setScope(s)}).catch(()=>{if(!c.signal.aborted)setFailed(true)});return()=>c.abort();},[scoped]);
 const directoryBinding=useMemo(()=>scope?{
  currentScope:()=>session.canAccess(instanceKey,'gateway')?scope:null,subscribeScope:session.subscribe,
  verifyCurrent:async(s:ViewScope,signal:AbortSignal)=>{try{if(equal(s,await current(signal)))return true;}catch{}if(!signal.aborted)session.invalidate(instanceKey);return false;},
  csrfFor:(s:ViewScope)=>equal(s,scope)&&session.canAccess(instanceKey,'gateway')?session.csrfFor(instanceKey):null,invalidate:()=>session.invalidate(instanceKey)
 }:null,[scope,session,instanceKey,scoped]);
 const port=useMemo(()=>directoryBinding?createGatewayTransport(directoryBinding):null,[directoryBinding]);
 const shortcutScope=useMemo(()=>scope&&directoryBinding&&session.canAccess(instanceKey,'gateway-shortcuts')?bindShortcutScope({
  ...directoryBinding,
  currentScope:()=>session.canAccess(instanceKey,'gateway-shortcuts')?directoryBinding.currentScope():null,
  verifyCurrent:async(s,signal)=>await session.verifyFeature(instanceKey,'gateway-shortcuts',signal)&&await directoryBinding.verifyCurrent(s,signal),
  csrfFor:()=>session.canAccess(instanceKey,'gateway-shortcuts')?session.csrfFor(instanceKey):null
 },scope):undefined,[scope,directoryBinding,session,instanceKey]);
 return port?<ConnectedGateway port={port} sessionKey={instanceKey} shortcutScope={shortcutScope}/>:<p role="status">{failed?'Directory unavailable.':'Loading directory…'}</p>;
}
function ProductivityHost({session,instanceKey,quickAdd,taskActions}:Host&{quickAdd:QuickAdd;taskActions:TaskActions}){
 // The planner stays mounted once visited, so it rereads after a homepage addition.
 const {saved}=useSyncExternalStore(quickAdd.subscribe,quickAdd.getSnapshot),{changed}=useSyncExternalStore(taskActions.subscribe,taskActions.getSnapshot);
 const read=useMemo(()=>transport({session,instanceKey},'productivity',p=>{const canonical=controllerLegacyClientPath(p,'GET');return canonical==='/api/v1/productivity/write-status'||/^\/api\/v1\/(tasks|goals)\?limit=25(?:&cursor=[A-Za-z0-9_.%-]+)?$/.test(canonical);}),[session,instanceKey]);
 const gate=useMemo(()=>({enabled:false,migration:false}),[read]);
 const [admitted,setAdmitted]=useState<typeof gate|null>(null),[migrationReady,setMigrationReady]=useState<typeof gate|null>(null),[admissionRefresh,setAdmissionRefresh]=useState(0);
 const [admissionState,setAdmissionState]=useState<'checking'|'writable'|'read-only'|'unavailable'>('checking');
 const writable=admitted===gate&&gate.enabled;
 const check=async(signal:AbortSignal)=>{try{const x=await readData(read,controllerPath('getProductivityWriteStatus'),signal);return signal.aborted?null:decodeProductivityWriteStatus(x);}catch{return null;}};
 const loseMigration=()=>{gate.migration=false;setMigrationReady(a=>a===gate?null:a);};
 const deny=()=>{gate.enabled=false;loseMigration();setAdmitted(a=>a===gate?null:a);setAdmissionState('unavailable');};
 useEffect(()=>{const c=new AbortController();deny();setAdmissionState('checking');void check(c.signal).then(status=>{
  if(c.signal.aborted)return;
  if(status?.writable){gate.enabled=true;gate.migration=status.migration;setAdmitted(gate);if(status.migration)setMigrationReady(gate);setAdmissionState('writable');}
  else setAdmissionState(status?'read-only':'unavailable');
 });return()=>{c.abort();gate.enabled=false;gate.migration=false}},[read,gate,admissionRefresh]);
 const write=useMemo(()=>createScopedProductivityWrite({verify:s=>session.verifyFeature(instanceKey,'productivity',s),csrf:()=>session.csrfFor(instanceKey),invalidate:()=>session.invalidate(instanceKey)}),[session,instanceKey]);
 // Both clients use the exact same current scoped read/write transports.
 // Batch readiness is evaluated in the single mutation dispatch, not twice.
 const clients=useMemo(()=>{
  const options={read,write,check,current:()=>gate,deny,loseMigration};
  const csrf=()=>gate.enabled?session.csrfFor(instanceKey)??'':'';
  const recoveryCsrf=()=>session.canAccess(instanceKey,'productivity')?session.csrfFor(instanceKey)??'':'';
  const ordinary=createProductivityClient(csrf,createProductivityDispatch(options),recoveryCsrf);
  const batch=createProductivityClient(csrf,createProductivityDispatch(options,true),recoveryCsrf);
  const migrationClient={...batch,create:async(kind:Parameters<typeof batch.create>[0],form:Parameters<typeof batch.create>[1],attempt?:Parameters<typeof batch.create>[2])=>{if(!attempt)throw Error('UNAVAILABLE');return batch.create(kind,form,attempt);},remove:async(item:Parameters<typeof batch.remove>[0],attempt?:Parameters<typeof batch.remove>[1])=>{if(!attempt)throw Error('UNAVAILABLE');return batch.remove(item,attempt);},change:async()=>{throw Error('UNAVAILABLE');}};
  return {ordinary,migrationClient};
 },[read,write,gate,session,instanceKey]);
 return <ProductivityPanel externalChanges={saved+changed} client={clients.ordinary} migrationClient={clients.migrationClient} readOnly={!writable} admissionState={admissionState} migrationRecoveryReady={writable&&migrationReady===gate&&gate.migration} scheduledReminders={false} refreshAdmission={()=>setAdmissionRefresh(n=>n+1)}/>;
}

const noAdmission:AdmittedReadPort={status:async()=>({status:'unavailable'}),markRead:async()=>{throw Error('UNAVAILABLE');},reconcile:async()=>null};
function AutomationHost({session,instanceKey}:Host){
 const client=useMemo(()=>createAutomationClient(noAdmission,transport({session,instanceKey},'automation',p=>/^\/api\/v1\/notifications\?limit=25(?:&cursor=[A-Za-z0-9_-]+)?$/.test(p))),[session,instanceKey]);
 return <AutomationPanel client={client}/>;
}
function FinanceHost({session,instanceKey}:Host){
 const gate=useMemo<FinancePanelGate>(()=>({
  verify:signal=>session.verifyFeature(instanceKey,'finance',signal),
  csrf:()=>session.canAccess(instanceKey,'finance')?session.csrfFor(instanceKey):null,
  invalidate:()=>session.invalidate(instanceKey),
  current:()=>session.canAccess(instanceKey,'finance'),
  subscribe:session.subscribe
 }),[session,instanceKey]);
 const [today]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 return <FinancePanel today={today} gate={gate}/>;
}
// Pure factories: SessionGate selects the approved capability before invocation.
export function createLiveModuleFactories(session:SessionClient,notes?:NotesDeviceHost):ModuleFactories<FeatureId,WorkspaceModule>{
 return Object.freeze({
  intelligence:(key:string)=>{const news=createPublicNews(session,key);return {id:'intelligence',title:'News',content:<ConnectedPublicIntelligence news={news}/>,briefing:news,secondary:{id:'calendar',title:'Festivals',content:<ConnectedPublicIntelligence news={news} page="calendar"/>}};},
  productivity:(key:string)=>{const quickAdd=createHomeQuickAdd(session,key),taskActions=createHomeTaskActions(session,key);return {id:'productivity',title:'Tasks and goals',quickAdd,taskActions,content:<><ProductivityHost session={session} instanceKey={key} quickAdd={quickAdd} taskActions={taskActions}/>{notes?<NotesHost key={key} session={session} instanceKey={key} authority={notes}/>:null}</>};},
  notes:(key:string)=>{const note=createLibrary(session,key,'note'),prompt=createLibrary(session,key,'prompt');return {id:'notes',title:'Notes',content:<LibraryPage library={note}/>,secondary:{id:'prompts',title:'Prompt Library',content:<LibraryPage library={prompt}/>}};},
  gateway:(key:string)=>({id:'gateway',title:'Applications',content:<GatewayHost session={session} instanceKey={key}/>,shortcuts:createHomeShortcuts(session,key)}),
  health:(key:string)=>{const client=createWellnessClient(session,key);return {id:'health',title:'Wellness',content:<WellnessPage client={client} page="records"/>,secondary:{id:'health-medical',title:'Ailments and medicines',content:<WellnessPage client={client} page="medical"/>}};},
  finance:(key:string)=>({id:'finance',title:'Finance and deadlines',content:<FinanceHost session={session} instanceKey={key}/>}),
  automation:(key:string)=>({id:'automation',title:'Notifications',content:<AutomationHost session={session} instanceKey={key}/>})
 });
}
