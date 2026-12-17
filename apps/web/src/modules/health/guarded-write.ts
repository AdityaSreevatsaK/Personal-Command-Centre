import {date,metric,opaque,validValue} from '../../../../api/src/modules/health/domain';
import type {Receipt} from '../../../../api/src/modules/health/service';
import type {HealthCommand,HealthWriteAdmission,HealthWriteStatus} from './client';
export type HealthAttempt=Readonly<Pick<HealthCommand,'profileId'|'day'|'metric'|'expected'>&{key:string;digest:string}>;
// S01 supplies the current request/session/profile gate and the SAME durable
// owner-wide admission/reconciliation service used by other domains. Not a ledger.
export interface HealthWriteBinding {
 verify(profileId:string,signal:AbortSignal):Promise<boolean>;
 csrf():string|null;
 invalidate():void;
 status(signal:AbortSignal):Promise<HealthWriteStatus>;
 // Null means reconcile any durable owner-wide barrier after reload. A clear
 // result must prove no unresolved/late execution, not just absence of a row.
 reconcile(attempt:HealthAttempt|null,signal:AbortSignal):Promise<HealthResolution>;
}
export type HealthResolution=Readonly<{kind:'unresolved'|'clear'}>|Readonly<{kind:'no-effect';attempt:HealthAttempt}>|Readonly<{kind:'committed';attempt:HealthAttempt;receipt:Receipt}>;
const same=(a:HealthAttempt,b:HealthAttempt)=>a.profileId===b.profileId&&a.day===b.day&&a.metric===b.metric&&a.expected===b.expected&&a.key===b.key&&a.digest===b.digest;
function receipt(x:unknown,a:Pick<HealthAttempt,'profileId'|'day'|'metric'|'expected'>):Receipt|null {
 if(!x||typeof x!=='object'||Array.isArray(x))return null;
 const r=x as Record<string,unknown>;
 if(Object.keys(r).length!==4||r.profileId!==a.profileId||r.date!==a.day||r.metric!==a.metric||r.revision!==(a.expected??0)+1)return null;
 return {profileId:a.profileId,date:a.day,metric:a.metric,revision:r.revision as number};
}
async function readReceipt(r:Response,a:HealthAttempt):Promise<Receipt>{
 if(r.status!==(a.expected===null?201:200)||r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw Error('WRITE_HELD');
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>1024){await reader.cancel();throw Error('WRITE_HELD')}chunks.push(x.value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
 const b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 const out=b&&Object.keys(b).length===2&&b.ok===true?receipt(b.data,a):null;if(!out)throw Error('WRITE_HELD');return out;
}
/** Existing health PUT only. Server independently derives scope and atomically
 * admits exact command, observation, terminal receipt and epoch. Missing binding
 * leaves HealthClient read-only. No status URL guessed, no browser persistence,
 * no retry. A local latch is supplemental to durable shared admission. */
export function createGuardedHealthWrite(profileId:string,binding:HealthWriteBinding,transport:typeof fetch=fetch):HealthWriteAdmission {
 if(!opaque(profileId))throw Error('INVALID_INPUT');
 let pending:HealthAttempt|null=null,busy=false;
 const timer=()=>AbortSignal.timeout(15000);
 async function fresh(signal:AbortSignal,csrf:string|null):Promise<boolean>{return !!csrf&&!signal.aborted&&await binding.verify(profileId,signal)===true&&!signal.aborted&&binding.csrf()===csrf}
 async function status():Promise<HealthWriteStatus>{
  if(busy||pending)return 'held';const signal=timer();
  try{const csrf=binding.csrf();if(!await fresh(signal,csrf))return 'unavailable';const s=await binding.status(signal);if(!await fresh(signal,csrf)||busy||pending)return 'held';return s==='ready'?'ready':s==='held'?'held':'unavailable'}catch{return 'unavailable'}
 }
 return {status,async submit(command){
  if(busy||pending)throw Error('WRITE_HELD');
  const c=Object.freeze({...command});if(c.profileId!==profileId||!date(c.day)||!metric(c.metric)||!validValue(c.metric,c.value)||(c.expected!==null&&(!Number.isSafeInteger(c.expected)||c.expected<1||c.expected>=Number.MAX_SAFE_INTEGER)))throw Error('INVALID_INPUT');
  busy=true;const signal=timer();
  try{const csrf=binding.csrf();
   if(!await fresh(signal,csrf)||await binding.status(signal)!=='ready'||!await fresh(signal,csrf))throw Error('WRITE_HELD');
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([c.day,c.metric,c.value,c.expected])))),n=>n.toString(16).padStart(2,'0')).join('');
   if(!await fresh(signal,csrf))throw Error('WRITE_HELD');
   const attempt=Object.freeze({profileId,day:c.day,metric:c.metric,expected:c.expected,key:crypto.randomUUID(),digest});pending=attempt;
   const headers=new Headers({'Content-Type':'application/json','X-CSRF-Token':csrf!,'Idempotency-Key':attempt.key,...(c.expected===null?{'If-None-Match':'*'}:{'If-Match':'"'+c.expected+'"'})});
   const r=await transport('/api/v1/health/'+profileId+'/manual/'+c.day+'/'+c.metric,{method:'PUT',headers,body:JSON.stringify({value:c.value}),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
   if(r.status===401||r.status===403)binding.invalidate();
   const result=await readReceipt(r,attempt);if(!await fresh(signal,csrf))throw Error('WRITE_HELD');
   pending=null;return result;
  }catch{throw Error('WRITE_HELD')}finally{busy=false}
 },async reconcile(){
  if(busy)return 'held';busy=true;const signal=timer();
  try{const csrf=binding.csrf();if(!await fresh(signal,csrf))return 'held';const a=pending,proof=await binding.reconcile(a,signal);
   const resolved=a===null?proof.kind==='clear':(proof.kind==='committed'||proof.kind==='no-effect')&&same(a,proof.attempt)&&(proof.kind==='no-effect'||receipt(proof.receipt,a)!==null);
   if(!resolved||!await fresh(signal,csrf)||await binding.status(signal)!=='ready'||!await fresh(signal,csrf))return 'held';pending=null;return 'ready';
  }catch{return 'held'}finally{busy=false}
 }};
}
