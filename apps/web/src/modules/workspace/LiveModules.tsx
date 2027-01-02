import {controllerPath,controllerLegacyClientPath} from '../../../../../packages/shared-core/controller-routes';
import {NotesHost,type NotesDeviceHost} from '../productivity/NotesHost';
import FinancePanel,{type FinancePanelGate} from '../finance/FinancePanel';
import React,{useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session-client';
import type {FeatureId} from './application-scope';
import type {ModuleFactories} from './module-factories';
import type {HomeModule} from './SessionGate';
import {readFailure,type ReadFailure} from '../../core/scoped-read';
import {featureTransport,readData} from './feature-read';
import {failureReason} from './resilient-read';
import {createPublicNews} from './public-news';
import {createScopedProductivityWrite} from '../../core/scoped-write';
import {createGatewayTransport} from '../gateway/transport';
import {createGatewayHost,type Opening} from '../gateway/gateway-host';
import {ConnectedGateway} from '../gateway/ConnectedGateway';
import {OwnPages} from '../gateway/OwnPages';
import {createLinkIconStore,type LinkIconStore} from '../gateway/link-icons';
import {createProductivityClient,createProductivityDispatch,decodeProductivityWriteStatus} from '../productivity/client';
import {ProductivityPanel} from '../productivity/ProductivityPanel';
import {createTaskNotes,type TaskNotes} from '../productivity/task-note-client';
import {createHomeQuickAdd,type QuickAdd} from '../productivity/quick-add';
import {createHomeTaskActions,type TaskActions} from '../productivity/task-actions';
import {createHomeShortcuts} from './home-shortcuts';
import {createLibrary} from '../library/library-client';
import {AddressedLibrary} from '../library/AddressedLibrary';
import {createBills,type Bills} from '../bills/bills-client';
import {BillsPage} from '../bills/BillsPage';
import {createOutings,type Outings} from '../outings/outings-client';
import {OutingsPage} from '../outings/OutingsPage';
import {SavedOutings} from '../../offline/SavedOutings';
import {deviceOf,keepOutings} from '../../offline/outings-keeper';
import {expensesDeviceOf,keepExpenses} from '../../offline/expenses-keeper';
import {useOnline} from '../../offline/use-online';
import {createExpenses,type ExpensesClient} from '../expenses/expenses-client';
import {ExpensesPage} from '../expenses/ExpensesPage';
import {createLearning} from '../learning/learning-client';
import {LearningPage} from '../learning/LearningPage';
import {createWellnessClient} from '../health/wellness-client';
import {computerPerson} from '../health/wellness-profile';
import {WellnessPage} from '../health/WellnessPage';
import {WorkoutsScreen} from '../health/WorkoutsScreen';
import {createWorkoutsEntries} from '../health/workouts-entry';
import {DoctorVisitPage} from '../health/DoctorVisitPage';
import {createAutomationClient,type AdmittedReadPort} from '../automation/client';
import {ConnectedPublicIntelligence} from '../intelligence/ConnectedPublicIntelligence';
import AutomationPanel from '../automation/AutomationPanel';
import {BackupNotice} from '../backup/BackupNotice';
import {isBackupPath} from '../backup/backup-client';
type Host={session:SessionClient;instanceKey:string};
const transport=(h:Host,id:FeatureId,allowed:(path:string)=>boolean)=>featureTransport(h.session,h.instanceKey,id,allowed);
function GatewayHost({session,instanceKey,icons}:Host&{icons:LinkIconStore}){
 const host=useMemo(()=>createGatewayHost(session,instanceKey),[session,instanceKey]);
 // Kept with the host that read it, so one session's answer can never appear under another.
 const [opened,setOpened]=useState<{host:typeof host;opening:Opening}|null>(null),[failed,setFailed]=useState<ReadFailure|null>(null),[attempt,setAttempt]=useState(0);
 useEffect(()=>{const c=new AbortController();setFailed(null);void host.open(c.signal).then(opening=>{if(!c.signal.aborted)setOpened({host,opening})}).catch((error:unknown)=>{if(!c.signal.aborted)setFailed(readFailure(error))});return()=>c.abort();},[host,attempt]);
 const opening=opened?.host===host?opened.opening:null;
 const bound=useMemo(()=>opening?host.bind(opening.scope):null,[opening,host]);
 const port=useMemo(()=>bound?createGatewayTransport(bound.directory):null,[bound]);
 return port&&opening?<ConnectedGateway port={port} sessionKey={instanceKey} shortcutScope={bound?.shortcuts} first={opening.first} icons={{store:icons,scope:opening.scope}}/>:<div className="gateway"><p role="status">{failed?'Applications couldn’t be loaded: '+failureReason(failed)+'.':'Loading directory…'}</p>{failed&&<button type="button" onClick={()=>setAttempt(n=>n+1)}>Try again</button>}</div>;
}
function ProductivityHost({session,instanceKey,quickAdd,tasks,taskNotes}:Host&{quickAdd:QuickAdd;tasks:TaskActions;taskNotes:TaskNotes|undefined}){
 // The planner stays mounted once visited, so it rereads after a homepage addition or change.
 const {saved}=useSyncExternalStore(quickAdd.subscribe,quickAdd.getSnapshot),{changed}=useSyncExternalStore(tasks.subscribe,tasks.getSnapshot);
 const read=useMemo(()=>transport({session,instanceKey},'productivity',p=>{const canonical=controllerLegacyClientPath(p,'GET');return canonical==='/api/v1/productivity/write-status'||/^\/api\/v1\/(tasks|goals)(?:\/[A-Za-z0-9_-]{1,128}|\?limit=25(?:&cursor=[A-Za-z0-9_.%-]+)?)$/.test(canonical);}),[session,instanceKey]);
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
 return <ProductivityPanel {...(taskNotes?{taskNotes}:{})} externalChanges={saved+changed} client={clients.ordinary} migrationClient={clients.migrationClient} readOnly={!writable} admissionState={admissionState} migrationRecoveryReady={writable&&migrationReady===gate&&gate.migration} scheduledReminders={false} refreshAdmission={()=>setAdmissionRefresh(n=>n+1)}/>;
}

// Without a connection and before any answer, the page shows the copy on this device. An answer always replaces it.
function OutingsHost({outings}:{outings:Outings}){
 const online=useOnline(),{data}=useSyncExternalStore(outings.reading.subscribe,outings.reading.getSnapshot),[typing,setTyping]=useState(false);
 // The copy stays while something is typed over it, also when the connection is back.
 return !typing&&(online||data)?<OutingsPage outings={outings} online={online}/>:<SavedOutings onTyping={setTyping}/>;
}
function ExpensesHost({expenses,bills}:{expenses:ExpensesClient;bills:Bills}){return <ExpensesPage expenses={expenses} bills={bills} online={useOnline()}/>;}
const noAdmission:AdmittedReadPort={status:async()=>({status:'unavailable'}),markRead:async()=>{throw Error('UNAVAILABLE');},reconcile:async()=>null};
function AutomationHost({session,instanceKey}:Host){
 const client=useMemo(()=>createAutomationClient(noAdmission,transport({session,instanceKey},'automation',p=>/^\/api\/v1\/notifications\?limit=25(?:&cursor=[A-Za-z0-9_-]+)?$/.test(p))),[session,instanceKey]);
 const backup=useMemo(()=>({read:transport({session,instanceKey},'automation',isBackupPath),current:()=>session.canAccess(instanceKey,'automation')}),[session,instanceKey]);
 return <><BackupNotice {...backup}/><AutomationPanel client={client}/></>;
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
export function createLiveModuleFactories(session:SessionClient,notes?:NotesDeviceHost):ModuleFactories<FeatureId,HomeModule>{
 const workoutsOf=createWorkoutsEntries(session);
 return Object.freeze({
  intelligence:(key:string)=>{const news=createPublicNews(session,key);return {id:'intelligence',title:'News',content:<ConnectedPublicIntelligence news={news}/>,briefing:news,secondary:{id:'calendar',title:'Festivals',content:<ConnectedPublicIntelligence news={news} page="calendar"/>}};},
  productivity:(key:string)=>{const quickAdd=createHomeQuickAdd(session,key),tasks=createHomeTaskActions(session,key),taskNotes=session.canAccess(key,'notes')?createTaskNotes(session,key):undefined;return {id:'productivity',title:'Tasks and goals',quickAdd,tasks,content:<><ProductivityHost session={session} instanceKey={key} quickAdd={quickAdd} tasks={tasks} taskNotes={taskNotes}/>{notes?<NotesHost key={key} session={session} instanceKey={key} authority={notes}/>:null}</>};},
  notes:(key:string)=>{const note=createLibrary(session,key,'note'),prompt=createLibrary(session,key,'prompt'),bills=createBills(session,key),outings=createOutings(session,key,undefined,undefined,deviceOf(session)),learning=createLearning(session,key),expenses=createExpenses(session,key,undefined,undefined,undefined,expensesDeviceOf(session));keepOutings(session,key,outings);keepExpenses(session,key,expenses);return {id:'notes',title:'Notes',content:<AddressedLibrary library={note}/>,secondary:{id:'prompts',title:'Prompt Library',content:<AddressedLibrary library={prompt}/>},bills,additional:[{id:'bills',title:'Bills and renewals',content:<BillsPage bills={bills}/>},{id:'learning',title:'Learning corner',content:<LearningPage learning={learning}/>},{id:'expenses',title:'Expenses',content:<ExpensesHost expenses={expenses} bills={bills}/>},{id:'outings',title:'Outings',content:<OutingsHost outings={outings}/>}]};},
  gateway:(key:string)=>{const icons=createLinkIconStore(session,key);return {id:'gateway',title:'Applications',content:<><OwnPages/><GatewayHost session={session} instanceKey={key} icons={icons}/></>,shortcuts:createHomeShortcuts(session,key,icons)};},
  health:(key:string)=>{const client=createWellnessClient(session,key,undefined,undefined,computerPerson(session.getSnapshot())),workouts=workoutsOf(key);return {id:'health',title:'Wellness',wellness:client,content:<WellnessPage client={client} workouts={workouts} page="records"/>,secondary:{id:'health-medical',title:'Ailments and medicines',content:<WellnessPage client={client} page="medical"/>},additional:[{id:'health-workouts',title:'Workouts',content:<WorkoutsScreen client={client} workouts={workouts}/>},{id:'health-entries',title:'All entries',unlisted:true,content:<WellnessPage client={client} page="entries"/>},{id:'health-setup',title:'Height, targets and import',unlisted:true,content:<WellnessPage client={client} page="setup"/>},{id:'health-doctor',title:'Doctor visit',unlisted:true,content:<DoctorVisitPage client={client}/>}]};},
  finance:(key:string)=>({id:'finance',title:'Finance and deadlines',content:<FinanceHost session={session} instanceKey={key}/>}),
  automation:(key:string)=>({id:'automation',title:'Notifications',content:<AutomationHost session={session} instanceKey={key}/>})
 });
}
