import {NotesHost,type NotesDeviceHost} from '../productivity/NotesHost';
import FinancePanel,{type FinancePanelGate} from '../finance/FinancePanel';
import React,{useEffect,useMemo,useState} from 'react';
import type {SessionClient} from './session-client';
import type {FeatureId} from './application-scope';
import type {ModuleFactories} from './module-factories';
import type {WorkspaceModule} from './WorkspaceLayout';
import {createScopedReadTransport} from '../../core/scoped-read';
import {createScopedProductivityWrite} from '../../core/scoped-write';
import {createGatewayTransport} from '../gateway/transport';
import {bindShortcutScope} from '../gateway/shortcut-scope';
import {ConnectedGateway} from '../gateway/ConnectedGateway';
import {projectDirectory,type ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import {createProductivityClient,createProductivityDispatch,decodeProductivityWriteStatus} from '../productivity/client';
import {ProductivityPanel} from '../productivity/ProductivityPanel';
import {HealthProfileHost} from '../health/HealthProfileHost';
import {createAutomationClient,type AdmittedReadPort} from '../automation/client';
import {ConnectedPublicIntelligence} from '../intelligence/ConnectedPublicIntelligence';
import AutomationPanel from '../automation/AutomationPanel';
import {isUtcInstant} from '../../../../../packages/shared-core/contracts';
type Host={session:SessionClient;instanceKey:string};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const equal=(a:ViewScope,b:ViewScope)=>a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch&&a.visibility===b.visibility;
const transport=(h:Host,id:FeatureId,allowed:(path:string)=>boolean)=>createScopedReadTransport({verify:s=>h.session.verifyFeature(h.instanceKey,id,s),invalidate:()=>h.session.invalidate(h.instanceKey)},allowed);
async function data(read:typeof fetch,path:string,signal:AbortSignal):Promise<unknown>{
 const r=await read(path,{method:'GET',signal}),x:unknown=await r.json();
 if(!object(x)||x.ok!==true||Object.keys(x).length!==2||!Object.hasOwn(x,'data'))throw Error('UNAVAILABLE');
 return x.data;
}
function GatewayHost({session,instanceKey}:Host){
 const [scope,setScope]=useState<ViewScope|null>(null),[failed,setFailed]=useState(false);
 const scoped=useMemo(()=>transport({session,instanceKey},'gateway',p=>p==='/api/v1/launcher/scope'),[session,instanceKey]);
 async function current(signal:AbortSignal):Promise<ViewScope>{
  const x=await data(scoped,'/api/v1/launcher/scope',signal);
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
function ProductivityHost({session,instanceKey}:Host){
 const read=useMemo(()=>transport({session,instanceKey},'productivity',p=>p==='/api/v1/productivity/write-status'||/^\/api\/v1\/(tasks|goals)\?limit=25(?:&cursor=[A-Za-z0-9_.%-]+)?$/.test(p)),[session,instanceKey]);
 const gate=useMemo(()=>({enabled:false,migration:false}),[read]);
 const [admitted,setAdmitted]=useState<typeof gate|null>(null),[migrationReady,setMigrationReady]=useState<typeof gate|null>(null),[admissionRefresh,setAdmissionRefresh]=useState(0);
 const [admissionState,setAdmissionState]=useState<'checking'|'writable'|'read-only'|'unavailable'>('checking');
 const writable=admitted===gate&&gate.enabled;
 const check=async(signal:AbortSignal)=>{try{const x=await data(read,'/api/v1/productivity/write-status',signal);return signal.aborted?null:decodeProductivityWriteStatus(x);}catch{return null;}};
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
 return <ProductivityPanel client={clients.ordinary} migrationClient={clients.migrationClient} readOnly={!writable} admissionState={admissionState} migrationRecoveryReady={writable&&migrationReady===gate&&gate.migration} scheduledReminders={false} refreshAdmission={()=>setAdmissionRefresh(n=>n+1)}/>;
}

const noAdmission:AdmittedReadPort={status:async()=>({status:'unavailable'}),markRead:async()=>{throw Error('UNAVAILABLE');},reconcile:async()=>null};
function AutomationHost({session,instanceKey}:Host){
 const client=useMemo(()=>createAutomationClient(noAdmission,transport({session,instanceKey},'automation',p=>/^\/api\/v1\/notifications\?limit=25(?:&cursor=[A-Za-z0-9_-]+)?$/.test(p))),[session,instanceKey]);
 return <AutomationPanel client={client}/>;
}
type IntelligenceRow={id:string;title:string;publisher:string;date:string};
type IntelligenceView={status:'fresh'|'stale'|'unavailable';observedAt:string|null;items:readonly IntelligenceRow[]};
function projection(value:unknown,kind:'briefing'|'calendar'):IntelligenceView{
 if(!object(value)||!object(value.freshness))throw Error('UNAVAILABLE');
 const f=value.freshness;if(f.status==='unavailable'&&f.observedAt===null&&value.coverage==='unknown'&&value.data===null)return {status:'unavailable',observedAt:null,items:[]};
 if((f.status!=='fresh'&&f.status!=='stale')||!isUtcInstant(f.observedAt)||value.coverage!=='partial'||!Array.isArray(value.data)||value.data.length>100)throw Error('UNAVAILABLE');
 const items:IntelligenceRow[]=value.data.map((x:unknown)=>{
  if(!object(x)||typeof x.id!=='string'||x.id.length>512||typeof x.title!=='string'||x.title.length>512||typeof x.publisher!=='string'||x.publisher.length>128)throw Error('UNAVAILABLE');
  const date=kind==='briefing'?x.submittedAt:x.date;
  if(typeof date!=='string'||!(kind==='briefing'?isUtcInstant(date):/^\d{4}-\d{2}-\d{2}$/.test(date)))throw Error('UNAVAILABLE');
  return {id:x.id,title:x.title,publisher:x.publisher,date};
 });
 if(new Set(items.map(x=>x.id)).size!==items.length)throw Error('UNAVAILABLE');
 return {status:f.status,observedAt:f.observedAt,items};
}
function LegacyIntelligenceHost({session,instanceKey}:Host){
 const [kind,setKind]=useState<'briefing'|'calendar'>('briefing'),[view,setView]=useState<IntelligenceView|null>(null),[failed,setFailed]=useState(false),[refresh,setRefresh]=useState(0);
 const read=useMemo(()=>transport({session,instanceKey},'intelligence',p=>p==='/api/v1/briefing'||p==='/api/v1/calendar'),[session,instanceKey]);
 useEffect(()=>{const c=new AbortController();setView(null);setFailed(false);void data(read,'/api/v1/'+kind,c.signal).then(x=>{const v=projection(x,kind);if(!c.signal.aborted)setView(v);}).catch(()=>{if(!c.signal.aborted)setFailed(true);});return()=>c.abort();},[read,kind,refresh]);
 return <section aria-label="Intelligence"><h2>Briefing and calendar</h2><div role="group" aria-label="Choose intelligence view"><button aria-pressed={kind==='briefing'} onClick={()=>{setView(null);setKind('briefing')}}>Briefing</button><button aria-pressed={kind==='calendar'} onClick={()=>{setView(null);setKind('calendar')}}>Calendar</button><button onClick={()=>setRefresh(x=>x+1)}>Refresh</button></div>{failed?<p role="alert">Intelligence unavailable.</p>:!view?<p role="status">Loading verified sources…</p>:view.status==='unavailable'?<p role="status">No independently admitted source coverage.</p>:<><p>{view.status==='fresh'?'Fresh':'Stale'} · Partial coverage · {view.observedAt}</p>{view.items.length===0?<p>No items in the available source coverage.</p>:<ul>{view.items.map(x=><li key={x.id}><strong>{x.title}</strong><p>{x.publisher} · {x.date}</p></li>)}</ul>}</>}</section>;
}
function IntelligenceHost({session,instanceKey,page='briefing'}:Host&{page?:'briefing'|'calendar'}){
 const path=page==='calendar'?'/api/v1/intelligence/calendar':'/api/v1/intelligence/v2';
 const read=useMemo(()=>transport({session,instanceKey},'intelligence',p=>p===path),[session,instanceKey,path]);
 const port=useMemo(()=>({read:(signal:AbortSignal)=>data(read,path,signal),refresh:async(signal:AbortSignal)=>{
  if(!await session.verifyFeature(instanceKey,'intelligence',signal)||signal.aborted)throw Error('UNAVAILABLE');
  const csrf=session.csrfFor(instanceKey);if(!csrf)throw Error('UNAVAILABLE');
  const r=await fetch('/api/v1/intelligence/v2',{method:'POST',headers:{'X-CSRF-Token':csrf},credentials:'same-origin',cache:'no-store',redirect:'error',signal});
  if(!r.ok||!await session.verifyFeature(instanceKey,'intelligence',signal)||signal.aborted)throw Error('UNAVAILABLE');
  const x:unknown=await r.json();if(!object(x)||x.ok!==true||Object.keys(x).length!==3||!Object.hasOwn(x,'data')||!object(x.refresh)||Object.keys(x.refresh).length!==2||typeof x.refresh.claimed!=='number'||!Number.isSafeInteger(x.refresh.claimed)||x.refresh.claimed<0||x.refresh.claimed>5||typeof x.refresh.published!=='number'||!Number.isSafeInteger(x.refresh.published)||x.refresh.published<0||x.refresh.published>x.refresh.claimed||!session.canAccess(instanceKey,'intelligence'))throw Error('UNAVAILABLE');
  return {data:x.data,claimed:x.refresh.claimed,published:x.refresh.published};
 },current:()=>session.canAccess(instanceKey,'intelligence'),subscribe:session.subscribe}),[read,session,instanceKey,path]);
 return <ConnectedPublicIntelligence port={port} sessionKey={instanceKey} page={page}/>;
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
  intelligence:(key:string)=>({id:'intelligence',title:'News',content:<IntelligenceHost session={session} instanceKey={key}/>,secondary:{id:'calendar',title:'Calendar & festivals',content:<IntelligenceHost session={session} instanceKey={key} page="calendar"/>}}),
  productivity:(key:string)=>({id:'productivity',title:'Tasks and goals',content:<><ProductivityHost session={session} instanceKey={key}/>{notes?<NotesHost key={key} session={session} instanceKey={key} authority={notes}/>:<section aria-label="Notes and journal"><h2>Notes and journal</h2><p role="status">Encrypted notes are unavailable until an independently authorised device and retention service are configured. No notes are loaded or changed.</p></section>}</>}),
  gateway:(key:string)=>({id:'gateway',title:'Applications',content:<GatewayHost session={session} instanceKey={key}/>}),
  health:(key:string)=>({id:'health',title:'Health and analytics',content:<HealthProfileHost session={session} instanceKey={key}/>}),
  finance:(key:string)=>({id:'finance',title:'Finance and deadlines',content:<FinanceHost session={session} instanceKey={key}/>}),
  automation:(key:string)=>({id:'automation',title:'Notifications',content:<AutomationHost session={session} instanceKey={key}/>})
 });
}
