import {createMedicalClient,type MedicalClient} from '../health/medical-client';
import {WellnessMedicalPanel} from '../health/WellnessMedicalPanel';
import {TaskNotesHost} from '../productivity/TaskNotesHost';
import {createNotesTransport} from '../productivity/notes-transport';
import React,{useEffect,useRef,useState} from 'react';
import type {SessionClient} from './session-client';
import {createSensitiveBrowserSession,type SensitiveBrowserSession,type SensitiveScope} from './sensitive-browser';
import {NotesHost,type NotesDeviceHost} from '../productivity/NotesHost';
import {newWrappedDocumentKey,unlockDocumentKeys} from '../productivity/document-keyring';
import type {LibraryPage} from '../productivity/note-content';
import type {HealthClient,HealthWriteStatus} from '../health/client';
import type {Summary,Metric,Value} from '../../../../api/src/modules/health/domain';
import HealthAnalyticsPanel from '../health/HealthAnalyticsPanel';
import {createPacerImportSession,decodePacerScope,type PacerImportSession} from '../health/pacer-client';
import {PacerImportPanel} from '../health/PacerImportPanel';
type Host={session:SessionClient;instanceKey:string};
type Grant=Awaited<ReturnType<SensitiveBrowserSession['step']>>;
const unavailable=()=>Error('SENSITIVE_UNAVAILABLE');
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const validReceipt=(x:unknown):x is {profileId:string;revision:number;dataEpoch:number}=>obj(x)&&opaque(x.profileId)&&integer(x.revision)&&integer(x.dataEpoch);
function useRetirement(){
 const retire=useRef<(()=>void)|null>(null);
 useEffect(()=>{const hidden=()=>{if(document.hidden)retire.current?.();};document.addEventListener('visibilitychange',hidden);return()=>{document.removeEventListener('visibilitychange',hidden);retire.current?.();};},[]);
 return retire;
}
export function SensitiveDocumentsHost({session,instanceKey,page='notes',taskId}:Host&{page?:LibraryPage;taskId?:string}){
 const [authority,setAuthority]=useState<NotesDeviceHost|null>(null),[notice,setNotice]=useState('Locked'),[busy,setBusy]=useState(false);
 const fingerprintField=useRef<HTMLInputElement>(null),secretField=useRef<HTMLInputElement>(null),firstKey=useRef<HTMLInputElement>(null),rotateKey=useRef<HTMLInputElement>(null),life=useRetirement(),active=useRef<SensitiveBrowserSession|null>(null);
 function lock(){active.current?.retire();active.current=null;life.current=null;setAuthority(null);setNotice('Locked');setBusy(false);if(secretField.current)secretField.current.value='';}
 async function unlock(){
  if(busy||active.current)return;
  const raw=secretField.current?.value??'',create=firstKey.current?.checked===true,rotate=rotateKey.current?.checked===true;if(secretField.current)secretField.current.value='';
  if(!/^[a-f0-9]{64}$/.test(raw)||/^0+$/.test(raw)){setNotice('Enter the existing 256-bit recovery secret as 64 lowercase hexadecimal characters.');return;}
  const secret=Uint8Array.from(raw.match(/../g)!,x=>parseInt(x,16)),gate=createSensitiveBrowserSession(session,instanceKey,'documents','self');active.current=gate;setBusy(true);setNotice('Verify your passkey…');
  let keys:Awaited<ReturnType<typeof unlockDocumentKeys>>=null;
  const stop=()=>{keys?.retire();gate.retire();if(active.current===gate){active.current=null;life.current=null;setAuthority(null);setBusy(false);setNotice('Locked');}};
  life.current=stop;gate.subscribe(()=>{keys?.retire();if(active.current===gate){active.current=null;life.current=null;setAuthority(null);setBusy(false);setNotice('Access ended.');}});
  try{
   const scope=await gate.open(fingerprintField.current?.value),documentScope={ownerScope:scope.ownerScope,recipient:scope.recipient,profileId:'self',generation:scope.generation,instanceKey},clientScope={ownerScope:scope.ownerScope,instanceKey},s=new AbortController().signal;
   let ring=await gate.call('/api/v1/sensitive/documents/keyring');if(!Array.isArray(ring)||ring.length>8)throw unavailable();
   if(!ring.length){
    if(!create||scope.keyVersions.length!==1)throw unavailable();
    const grant=await gate.step('key-recovery'),wrapped=await newWrappedDocumentKey(documentScope,secret,scope.keyVersions[0]!,()=>gate.verify(s));if(!wrapped)throw unavailable();
    await gate.call('/api/v1/sensitive/documents/keyring',{key:crypto.randomUUID(),wrapped},grant);
    ring=await gate.call('/api/v1/sensitive/documents/keyring');if(!Array.isArray(ring)||ring.length!==1||JSON.stringify(ring[0])!==JSON.stringify(wrapped))throw unavailable();
   }
   if(!Array.isArray(ring)||!ring.every(x=>obj(x)&&opaque(x.keyRef)&&integer(x.keyVersion)))throw unavailable();
   // Append a policy-approved new version only after proving access to every retained DEK.
   // Existing encrypted records stay readable; no old key is retired automatically.
   if(rotate){
    if(taskId||create||ring.length>=8||!ring.length)throw unavailable();
    const currentVersions=ring.map(x=>Number(x.keyVersion)),target=Math.max(...scope.keyVersions);
    if(target<=Math.max(...currentVersions)||currentVersions.includes(target))throw unavailable();
    const old=await unlockDocumentKeys(documentScope,secret,ring,scope.keyVersions,null,()=>gate.verify(s));if(!old)throw unavailable();old.retire();
    const grant=await gate.step('key-recovery'),wrapped=await newWrappedDocumentKey(documentScope,secret,target,()=>gate.verify(s));if(!wrapped)throw unavailable();
    const prior=JSON.stringify(ring),result=await gate.call('/api/v1/sensitive/documents/keyring',{key:crypto.randomUUID(),wrapped},grant);
    if(!obj(result)||result.keyRef!==wrapped.keyRef||result.keyVersion!==target)throw unavailable();
    const next=await gate.call('/api/v1/sensitive/documents/keyring');if(!Array.isArray(next)||next.length!==ring.length+1||JSON.stringify(next.slice(0,-1))!==prior||JSON.stringify(next.at(-1))!==JSON.stringify(wrapped))throw unavailable();ring=next;
   }
   if(!Array.isArray(ring)||!ring.length||!ring.every(x=>obj(x)&&opaque(x.keyRef)&&integer(x.keyVersion)))throw unavailable();
   const pinned=JSON.stringify(ring),latest=ring.reduce((a,b)=>Number(a.keyVersion)>Number(b.keyVersion)?a:b),writeRef=String(latest.keyRef);
   // Existing decrypted key handle is useful only with a current retained
   // ring and live scope. Every client open/seal/release repeats verification.
   async function verify(s:AbortSignal){if(!await gate.verify(s))return false;try{const fresh=await gate.call('/api/v1/sensitive/documents/keyring',undefined,undefined,true,undefined,s);if(JSON.stringify(fresh)!==pinned)throw unavailable();return gate.current();}catch{stop();return false;}}
   let write:Grant|null=null;try{write=await gate.step('write');}catch{/* read-only */}
   keys=await unlockDocumentKeys(documentScope,secret,ring,scope.keyVersions,write?writeRef:null,()=>verify(s));if(!keys||!gate.current())throw unavailable();
   // Retire already-rendered private records if any retained wrapped key changes.
   const keyWatch=setInterval(()=>{if(gate.current())void verify(s);},30000);gate.subscribe(()=>clearInterval(keyWatch));
   async function send(url:string,init:RequestInit,task?:string){
    if(!gate.current())throw unavailable();const method=init.method??'GET';const g=method==='DELETE'?await gate.step('delete'):method==='GET'||url==='/api/v1/notes/reconcile'?undefined:write??undefined;
    if(method!=='GET'&&url!=='/api/v1/notes/reconcile'&&!g)throw unavailable();
    return gate.raw(url,init,g,true,{'X-PCC-Key-Ref':writeRef,...(task?{'X-PCC-Task-Note':task}:{})});
   }
   const device:NotesDeviceHost={
    async openTaskNote(key,task,signal){
     if(key!==instanceKey||!taskId||task!==taskId||!keys||!await verify(signal))return null;
     const port=createNotesTransport(clientScope,{verify:async(c,s)=>c.instanceKey===instanceKey&&c.ownerScope===clientScope.ownerScope&&await verify(s),csrf:()=>gate.csrf()},(url,init)=>send(url,init,task));
     return {scope:clientScope,keys,port:Object.freeze({...port,taskId:task}),current:gate.current};
    },
    open:async(key,signal)=>key===instanceKey&&await verify(signal)&&keys?{scope:clientScope,keys}:null,
    current:c=>c.instanceKey===instanceKey&&c.ownerScope===clientScope.ownerScope&&gate.current(),
    verify:async(c,signal)=>c.instanceKey===instanceKey&&c.ownerScope===clientScope.ownerScope&&await verify(signal),
    subscribe:gate.subscribe,retire:stop,
    send:(url,init)=>send(url,init)
   };
   if(active.current!==gate||!gate.current())throw unavailable();setAuthority(device);setNotice(write?'Unlocked':'Unlocked, read only');setBusy(false);
  }catch{stop();setNotice('Access or encryption key could not be verified. No automatic retry.');}finally{secret.fill(0);}
 }
 return <section aria-label={page==='prompts'?'Protected Prompt Library':'Protected Notes'}><div className="pl-card"><p role="status">{notice}</p>{authority?<><button type="button" onClick={lock}>Lock private documents</button>{!taskId&&<button type="button" onClick={()=>{const gate=active.current;if(gate&&window.confirm('Withdraw private document consent?'))void gate.revokeConsent().catch(()=>{lock();setNotice('Withdrawal outcome unconfirmed. Access locked.');});}}>Withdraw document consent</button>}</>:<form onSubmit={e=>{e.preventDefault();void unlock();}}><label>Approved passkey fingerprint (if more than one)<input ref={fingerprintField} maxLength={64} autoComplete="off" disabled={busy}/></label><label>Owner-held unlock secret<input ref={secretField} type="password" autoComplete="off" spellCheck={false} maxLength={64} disabled={busy}/></label><label><input ref={firstKey} type="checkbox" disabled={busy}/>Explicitly initialise a new wrapped key only if the verified keyring is empty</label>{!taskId&&<label><input ref={rotateKey} type="checkbox" disabled={busy}/>Append the next approved document key version (retain all older keys)</label>}<button type="submit" disabled={busy}>Unlock with passkey</button></form>}</div>{authority&&(taskId?<TaskNotesHost session={session} instanceKey={instanceKey} taskId={taskId} authority={authority}/>:<NotesHost session={session} instanceKey={instanceKey} authority={authority} page={page}/>)}</section>;
}
function makeHealthClient(gate:SensitiveBrowserSession,scope:SensitiveScope,write:Grant|null):HealthClient{
 const base='/api/v1/health/'+scope.profileId;let held=false,active=false;
 async function status():Promise<{state:HealthWriteStatus;dataEpoch:number|null}>{try{if(!gate.current()||!write||write.expiresAtMs<=Date.now())return {state:'unavailable',dataEpoch:null};const x=await gate.call(base+'/write-status');if(!obj(x)||!(x.state==='ready'||x.state==='held')||!(x.dataEpoch===null||integer(x.dataEpoch)))throw unavailable();return {state:x.state,dataEpoch:x.dataEpoch};}catch{return {state:'unavailable',dataEpoch:null};}}
 return Object.freeze({
  async read(profileId:string,days:7|30,signal:AbortSignal){if(profileId!==scope.profileId||!await gate.verify(signal))throw unavailable();const x=await gate.call(base+'/summary?days='+days,undefined,undefined,true,undefined,signal);if(!obj(x)||x.profileId!==profileId||!obj(x.window)||x.window.days!==days||!await gate.verify(signal))throw unavailable();return x as unknown as Summary;},
  async writeStatus(){if(active||held)return 'held';const s=await status();return s.dataEpoch===null?'unavailable':s.state;},
  async reconcileWrite(){return held?'held':(await status()).state;},
  async record(profileId:string,day:string,metric:Metric,value:Value,expected:number|null){
   if(profileId!==scope.profileId||active||held||!write||write.expiresAtMs<=Date.now())throw unavailable();active=true;
   try{const s=await status();if(s.state!=='ready'||s.dataEpoch===null)throw unavailable();held=true;
    const x=await gate.call(base+'/manual',{key:crypto.randomUUID(),day,metric,value,expected,expectedDataEpoch:s.dataEpoch},write);
    if(!validReceipt(x)||x.profileId!==profileId||x.revision!==(expected??0)+1||x.dataEpoch!==s.dataEpoch+1)throw unavailable();held=false;return {profileId,date:day,metric,revision:x.revision};
   }finally{active=false;}
  }
 });
}
type HealthBound={gate:SensitiveBrowserSession;scope:SensitiveScope;write:Grant|null;client:HealthClient;medical:MedicalClient;initialized:boolean};
export function SensitiveWellnessHost({session,instanceKey}:Host){
 const [bound,setBound]=useState<HealthBound|null>(null),[profile,setProfile]=useState('self'),[notice,setNotice]=useState('Locked'),[busy,setBusy]=useState(false),[pacer,setPacer]=useState<PacerImportSession|null>(null),[generation,setGeneration]=useState(0);
 const fingerprintField=useRef<HTMLInputElement>(null),from=useRef<HTMLInputElement>(null),to=useRef<HTMLInputElement>(null),zone=useRef<HTMLInputElement>(null),height=useRef<HTMLInputElement>(null),life=useRetirement(),active=useRef<SensitiveBrowserSession|null>(null);
 const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
 function lock(){active.current?.retire();active.current=null;life.current=null;setBound(null);setPacer(null);setBusy(false);setNotice('Locked');}
 async function unlock(){
  if(active.current||busy)return;setBusy(true);
  const gate=createSensitiveBrowserSession(session,instanceKey,'wellness',profile);active.current=gate;life.current=()=>gate.retire();
  gate.subscribe(()=>{if(active.current===gate){active.current=null;life.current=null;setBound(null);setPacer(null);setBusy(false);setNotice('Access ended.');}});
  try{const scope=await gate.open(fingerprintField.current?.value);let write:Grant|null=null;try{write=await gate.step('write');}catch{}const status=await gate.call('/api/v1/health/'+scope.profileId+'/write-status');if(!obj(status)||!(status.dataEpoch===null||integer(status.dataEpoch))||!gate.current())throw unavailable();setBound({gate,scope,write,initialized:status.dataEpoch!==null,client:makeHealthClient(gate,scope,write),medical:createMedicalClient(scope.profileId,{verify:gate.verify,csrf:gate.csrf,request:async(path,init)=>{if(init.method!=='GET'&&!path.includes('/reconcile')&&!write)throw unavailable();if(path.includes('WriteStatus')&&(!write||write.expiresAtMs<=Date.now()))return Response.json({ok:true,data:{state:'unavailable',pending:null}});return gate.raw(path,init,init.method==='DELETE'?await gate.step('delete'):init.method==='GET'||path.includes('/reconcile')?undefined:write??undefined);}})});setNotice(write?'Unlocked':'Unlocked, read only');}catch{lock();setNotice('Profile consent or passkey could not be verified.');}finally{setBusy(false);}
 }
 async function initialize(){
  const b=bound;if(!b||!b.write||busy||!b.gate.current())return;
  const h=height.current?.value.trim()??'',mm=h===''?null:Number(h)*10;
  if(mm!==null&&(!Number.isSafeInteger(mm)||mm<1||mm>3000)){setNotice('Enter a valid height in centimetres or leave empty.');return;}
  if(!window.confirm('Initialise an empty Wellness profile with these settings?'))return;
  setBusy(true);try{const native={status:'unavailable',refreshCoverage:'unknown',lastSuccessfulAt:null},settings={heightMm:mm,goals:{steps:null,waterMl:null,startWeightG:null,targetWeightG:null},nativeActivity:{steps:native,distanceMm:native}};
   const r=await b.gate.call('/api/v1/health/'+b.scope.profileId+'/settings/initialize',{key:crypto.randomUUID(),settings},b.write);if(!validReceipt(r)||r.profileId!==b.scope.profileId||r.revision!==1||r.dataEpoch!==0)throw unavailable();setBound(v=>v&&v.gate===b.gate?{...v,initialized:true}:v);setGeneration(n=>n+1);setNotice('Empty encrypted Wellness profile created.');
  }catch{setNotice('Initialisation not confirmed. Do not retry without reconciliation.');}finally{setBusy(false);}
 }
 async function approve(){
  const b=bound;if(!b||busy||!b.gate.current())return;
  const f=from.current?.value??'',t=to.current?.value??'',z=zone.current?.value??'';if(!f||!t||f>t||t>today||!z)return;setBusy(true);
  try{const grant=await b.gate.step('import'),result=await b.gate.call('/api/v1/health/'+b.scope.profileId+'/import/approve',{zone:z,from:f,to:t},grant);
   if(!obj(result)||!opaque(result.scopeId))throw unavailable();const {scopeId,...dto}=result,scope=decodePacerScope(dto,b.scope.profileId);if(!scope)throw unavailable();
   const p=createPacerImportSession(scope,{current:()=>b.gate.current()&&Date.now()<grant.expiresAtMs,subscribe:b.gate.subscribe,verify:b.gate.verify,csrf:b.gate.csrf,send:(path,init)=>b.gate.raw(path,init,grant,true,{'X-PCC-Import-Scope':scopeId})});setPacer(p);
  }catch{setNotice('Import scope not authorised. No file read.');}finally{setBusy(false);}
 }
 if(!bound)return <section className="ha-feature"><h2>Wellness is locked</h2><label>Profile<select value={profile} onChange={e=>setProfile(e.target.value)} disabled={busy}><option value="self">Self</option><option value="mother">Mother (separate verified consent required)</option></select></label><label>Approved passkey fingerprint (if more than one)<input ref={fingerprintField} maxLength={64} autoComplete="off" disabled={busy}/></label><button disabled={busy} type="button" onClick={()=>void unlock()}>Unlock with passkey</button><p role="status">{notice}</p></section>;
 if(pacer)return <PacerImportPanel session={pacer} profileLabel={profile==='self'?'Self':'Mother'} onOverview={()=>{setPacer(null);setGeneration(n=>n+1);}} onReconciled={()=>{setPacer(null);setGeneration(n=>n+1);}}/>;
 return <section className="ha-feature"><button type="button" onClick={lock}>Lock Wellness</button><button type="button" disabled={busy} onClick={()=>{if(window.confirm('Withdraw consent for this Wellness profile?'))void bound.gate.revokeConsent().catch(()=>{lock();setNotice('Withdrawal outcome unconfirmed. Access locked.');});}}>Withdraw Wellness consent</button><p role="status">{notice}</p>{bound.initialized?<HealthAnalyticsPanel key={generation} client={bound.client} profileId={bound.scope.profileId} profileLabel={profile==='self'?'Self':'Mother'} sessionKey={instanceKey+':'+generation}/>:<p>Initialise encrypted Wellness settings to view daily and historical measurements.</p>}<WellnessMedicalPanel client={bound.medical} kind="ailments"/><WellnessMedicalPanel client={bound.medical} kind="medicines"/>{!bound.initialized&&<details><summary>Initialise an empty profile</summary><label>Height (cm, optional)<input ref={height} type="number" min="1" max="300" step="0.1"/></label><button type="button" disabled={busy||!bound.write} onClick={()=>void initialize()}>Create encrypted settings</button></details>}<article className="ha-card"><h2>Historical Pacer import</h2><label>Export time zone<input ref={zone} defaultValue="Asia/Kolkata"/></label><label>From<input ref={from} type="date" max={today}/></label><label>Through<input ref={to} type="date" max={today} defaultValue={today}/></label><button type="button" disabled={busy||!bound.initialized} onClick={()=>void approve()}>Authorise local CSV preview</button></article></section>;
}
