import {MAX_BATCH,validImportRow} from '../../../../api/src/modules/health/pacer-import';
import type {ImportCommand,ImportReceipt} from '../../../../api/src/modules/health/pacer-persistence';
// Scope is decoded from the actual authorised server status; no caller-generated profile grant.
export type PacerScope=Readonly<{profileId:string;zone:string;from:string;to:string;today:string;dataEpoch:number;expiresAtMs:number}>;
type Gate=Readonly<{current():boolean;subscribe(retire:()=>void):()=>void;verify(signal:AbortSignal):Promise<boolean>;csrf():string|null;send(path:string,init:RequestInit):Promise<Response>}>;
export type PacerImportSession=Readonly<PacerScope&{current():boolean;subscribe(retire:()=>void):()=>void;commit(command:ImportCommand,signal:AbortSignal):Promise<ImportReceipt>;reconcile(signal:AbortSignal):Promise<'ready'|'held'>}>;
const held=()=>Error('IMPORT_HELD');
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const int=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const day=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='1900-01-01'&&v<='9999-12-31'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function decodePacerScope(v:unknown,selectedProfile:string):PacerScope|null{
 if(!object(v)||Object.keys(v).length!==7||v.profileId!==selectedProfile||!opaque(v.profileId)||!day(v.from)||!day(v.to)||!day(v.today)||v.from>v.to||v.to>v.today||typeof v.zone!=='string'||!v.zone||v.zone.length>80||!int(v.dataEpoch)||!int(v.expiresAtMs)||v.expiresAtMs<=Date.now())return null;
 try{new Intl.DateTimeFormat('en-GB',{timeZone:v.zone}).format(0);}catch{return null;}
 return Object.freeze({profileId:v.profileId,zone:v.zone,from:v.from,to:v.to,today:v.today,dataEpoch:v.dataEpoch,expiresAtMs:v.expiresAtMs});
}
async function body(r:Response,s:AbortSignal){
 if(!r.ok||r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body||s.aborted)throw held();
 const reader=r.body.getReader();const parts:Uint8Array[]=[];let n=0;const cancel=()=>{void reader.cancel().catch(()=>{});};s.addEventListener('abort',cancel,{once:true});
 try{for(;;){const p=await reader.read();if(s.aborted)throw held();if(p.done)break;n+=p.value.length;if(n>4096){cancel();throw held();}parts.push(p.value);}}finally{s.removeEventListener('abort',cancel);reader.releaseLock();}
 const bytes=new Uint8Array(n);let i=0;for(const p of parts){bytes.set(p,i);i+=p.length;}const v:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!object(v)||Object.keys(v).length!==2||v.ok!==true)throw held();return v.data;
}
// Only mounted after a server-issued, current import-specific grant/step-up.
// Real route/controller allocation and server authority must be reviewed together.
export function createPacerImportSession(scope:PacerScope,gate:Gate):PacerImportSession{
 const token=gate.csrf();if(!token||!decodePacerScope(scope,scope.profileId))throw held();let epoch=scope.dataEpoch,busy=false,uncertain=false,pending:ImportCommand|null=null;
 const current=()=>gate.current()&&gate.csrf()===token&&Date.now()<scope.expiresAtMs;
 const path='/api/v1/health/'+scope.profileId+'/import/';
 async function request(operation:string,data:unknown,signal:AbortSignal){
  const s=AbortSignal.any([signal,AbortSignal.timeout(15000)]);if(!current()||s.aborted||!await gate.verify(s)||!current())throw held();
  const r=await gate.send(path+operation,{method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json','X-CSRF-Token':token!},credentials:'same-origin',redirect:'error',cache:'no-store',signal:s});
  const v=await body(r,s);if(s.aborted||!current()||!await gate.verify(s)||!current())throw held();return v;
 }
 return Object.freeze({...scope,current,subscribe:gate.subscribe,async commit(command,signal){
  if(busy||uncertain||!current()||!opaque(command.key)||command.expectedDataEpoch!==epoch||command.rows.length<1||command.rows.length>MAX_BATCH||command.rows.some(r=>!validImportRow(r)||r.date<scope.from||r.date>scope.to)||new Set(command.rows.map(r=>r.date+'_'+r.metric)).size!==command.rows.length)throw held();
  busy=true;uncertain=true;pending=structuredClone(command);try{const v=await request('importPacerBatch',command,signal);
   if(!object(v)||Object.keys(v).length!==6||v.key!==command.key||v.profileId!==scope.profileId||!int(v.inserted)||!int(v.duplicate)||!int(v.conflicts)||v.inserted+v.duplicate+v.conflicts!==command.rows.length||v.dataEpoch!==epoch+(v.inserted?1:0))throw held();
   epoch=v.dataEpoch as number;uncertain=false;pending=null;return Object.freeze({key:command.key,profileId:scope.profileId,inserted:v.inserted,duplicate:v.duplicate,conflicts:v.conflicts,dataEpoch:epoch});
  }finally{busy=false;}
 },async reconcile(signal){if(busy||!current()||!pending)return 'held';busy=true;try{const original=pending,v=await request('reconcilePacerImport',{key:original.key},signal);
  // A ready status is a server decision after authoritative terminal reconciliation.
  // No replay, receipt inference, or silent retry; the panel clears its local file.
  if(!object(v)||Object.keys(v).length!==6||v.profileId!==scope.profileId||v.key!==original.key||!int(v.inserted)||!int(v.duplicate)||!int(v.conflicts)||v.inserted+v.duplicate+v.conflicts!==original.rows.length||v.dataEpoch!==original.expectedDataEpoch+(v.inserted?1:0))return 'held';epoch=v.dataEpoch as number;uncertain=false;pending=null;return 'ready';
 }catch{return 'held';}finally{busy=false;}}});
}
