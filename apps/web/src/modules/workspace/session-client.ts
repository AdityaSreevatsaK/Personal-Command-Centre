import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import {decodeScope,sameCapabilities,type FeatureId,type ScopeStatus} from './application-scope';
// Browser transport for the reviewed auth HTTP contract. No identity or authority claims.
export type SessionState=Readonly<{status:'checking'|'anonymous'|'ready'|'unavailable'|'signing-out';instanceKey:string|null;expiresAtMs:number|null;capabilities:readonly FeatureId[];notice:string;displayName?:string;remembered?:true}>;
type Credential=Readonly<ScopeStatus&{instanceKey:string}>;
export async function boundedJson(response:Response,limit=4096):Promise<unknown>{
 if(response.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json')throw Error('UNAVAILABLE');
 const reader=response.body?.getReader();if(!reader)throw Error('UNAVAILABLE');
 const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('UNAVAILABLE');}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function decode(x:unknown,now:number):Readonly<{csrf:string;expiresAtMs:number}>|null{
 if(!x||typeof x!=='object'||Array.isArray(x))return null;const r=x as Record<string,unknown>;
 if(Object.keys(r).length!==3||r.authenticated!==true||typeof r.csrf!=='string'||r.csrf.length<32||r.csrf.length>128||/[^A-Za-z0-9_-]/.test(r.csrf)||typeof r.expiresAtMs!=='number'||!Number.isSafeInteger(r.expiresAtMs)||r.expiresAtMs<=now)return null;
 return {csrf:r.csrf,expiresAtMs:r.expiresAtMs};
}
export function createSessionClient(transport:typeof fetch=fetch,clock=Date.now,newKey=()=>crypto.randomUUID(),verifyTimeoutMs=15000){
 let credential:Credential|null=null,closed=false,operation:AbortController|null=null,timer:ReturnType<typeof setTimeout>|null=null,verifying:Promise<void>|null=null;
 // Only callers queued before the same network dispatch share a fresh scope check.
 // A later pre/post check must never join an already-dispatched request.
 type Waiter={signal:AbortSignal;finish:(ok:boolean)=>void};
 type ScopeBatch={key:string;prior:Credential;abort:AbortController;waiters:Set<Waiter>};
 let queued:ScopeBatch|null=null;const scopeBatches=new Set<ScopeBatch>();
 function cancelScopeBatches(){queued=null;for(const b of scopeBatches){b.abort.abort();for(const w of [...b.waiters])w.finish(false);}scopeBatches.clear();}
 let snapshot:SessionState=Object.freeze({status:'checking',instanceKey:null,expiresAtMs:null,capabilities:Object.freeze([]),notice:''});
 const listeners=new Set<()=>void>();
 function emit(status:SessionState['status'],notice=''){snapshot=Object.freeze({...(credential?.displayName===undefined?{}:{displayName:credential.displayName}),...(credential?.remembered?{remembered:true as const}:{}),status,instanceKey:credential?.instanceKey??null,expiresAtMs:credential?.expiresAtMs??null,capabilities:credential?.capabilities??Object.freeze([]),notice});for(const fn of listeners)fn();}
 function clear(){credential=null;cancelScopeBatches();if(timer!==null)clearTimeout(timer);timer=null;}
 function retire(status:'anonymous'|'unavailable',notice:string){operation?.abort();operation=null;clear();emit(status,notice);}
 function current(key:string){if(closed||credential?.instanceKey!==key)return false;if(credential.expiresAtMs<=clock()){retire('anonymous','Session expired. Sign in again.');return false;}return true;}
 function schedule(key:string){if(!current(key))return;timer=setTimeout(()=>{if(current(key))schedule(key);},Math.min(2147483647,Math.max(1,credential!.expiresAtMs-clock())));}
 const call=(path:string,init:RequestInit)=>transport(path,{...init,credentials:'same-origin',cache:'no-store',redirect:'error'});
 function verify():Promise<void>{
  if(closed||snapshot.status==='signing-out')return Promise.resolve();
  if(verifying)return verifying;
  const pending=verifyOnce();verifying=pending;void pending.finally(()=>{if(verifying===pending)verifying=null;});return pending;
 }
 async function verifyOnce(){
  if(closed||snapshot.status==='signing-out')return;
  operation?.abort();clear();const abort=new AbortController();operation=abort;emit('checking');
  // A stalled check ends as unavailable (retryable); it can never admit a session.
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(verifyTimeoutMs)]);
  try{const [r,me]=await Promise.all([call('/api/v1/auth/session',{method:'GET',signal}),call(controllerPath('getSessionScope'),{method:'GET',signal})]);if(closed||operation!==abort)return;
   if(r.status===401){retire('anonymous','Sign in to continue.');return;}
   if(r.status!==200)throw Error('UNAVAILABLE');const data=decode(await boundedJson(r),clock());if(closed||operation!==abort)return;
   if(!data)throw Error('UNAVAILABLE');if(me.status!==200)throw Error('UNAVAILABLE');const scope=decodeScope(await boundedJson(me),data,clock());if(closed||operation!==abort)return;if(!scope)throw Error('UNAVAILABLE');const instanceKey=newKey();if(!/^[A-Za-z0-9_-]{1,128}$/.test(instanceKey))throw Error('UNAVAILABLE');
   credential=Object.freeze({...scope,instanceKey});operation=null;emit('ready');schedule(instanceKey);
  }catch{if(!closed&&operation===abort)retire('unavailable','Session could not be verified.');}
 }
 // Recheck the exact status credential; never rebind an existing protected view.
 function verifyCurrent(key:string,signal:AbortSignal):Promise<boolean>{
  if(signal.aborted||!current(key))return Promise.resolve(false);
  const prior=credential!;
  let batch=queued;
  if(!batch||batch.prior!==prior||batch.key!==key||batch.abort.signal.aborted){
   batch={key,prior,abort:new AbortController(),waiters:new Set()};queued=batch;scopeBatches.add(batch);
   const captured=batch;queueMicrotask(()=>{void dispatchScope(captured);});
  }
  const shared=batch;
  return new Promise<boolean>(resolve=>{
   const waiter:Waiter={signal,finish(ok){signal.removeEventListener('abort',onAbort);shared.waiters.delete(waiter);resolve(ok);if(shared.waiters.size===0){shared.abort.abort();scopeBatches.delete(shared);if(queued===shared)queued=null;}}};
   const onAbort=()=>waiter.finish(false);
   shared.waiters.add(waiter);signal.addEventListener('abort',onAbort,{once:true});
   if(signal.aborted)onAbort();
  });
 }
 async function dispatchScope(batch:ScopeBatch){
  if(queued===batch)queued=null;
  const {key,prior,abort}=batch,signal=AbortSignal.any([abort.signal,AbortSignal.timeout(15000)]);
  let valid=false;
  try{
   if(signal.aborted||batch.waiters.size===0||!current(key)||credential!==prior)return;
   const me=await call(controllerPath('getSessionScope'),{method:'GET',signal});
   if(signal.aborted||!current(key)||credential!==prior)return;
   if(me.status!==200)throw Error('UNAVAILABLE');
   const scope=decodeScope(await boundedJson(me),prior,clock());
   if(signal.aborted||!current(key)||credential!==prior)return;
   if(!scope||scope.preferencesWritable!==prior.preferencesWritable||scope.displayName!==prior.displayName||!sameCapabilities(scope.capabilities,prior.capabilities))throw Error('UNAVAILABLE');
   valid=true;
  }catch{if(!abort.signal.aborted&&current(key)&&credential===prior)retire('unavailable','Session changed or could not be verified.');}
  finally{
   const approved=valid&&!signal.aborted&&current(key)&&credential===prior;
   for(const waiter of [...batch.waiters])waiter.finish(approved&&!waiter.signal.aborted);
   scopeBatches.delete(batch);
  }
 }
 // True only when the server confirmed it. On a remembered computer an expired session cannot
 // sign out, and opening a page would sign it in again, so that must not look like success.
 async function logout():Promise<boolean>{
  const key=credential?.instanceKey,remembered=credential?.remembered===true;if(!key)return false;
  if(!current(key)){if(!closed&&remembered)emit('anonymous','Your session had already ended, so this computer is not signed out yet. Open Taiyou Home again, then sign out.');return false;}
  const csrf=credential!.csrf;operation?.abort();clear();const abort=new AbortController();operation=abort;emit('signing-out');
  try{const r=await call('/api/v1/auth/logout',{method:'POST',headers:{'X-CSRF-Token':csrf},signal:abort.signal});if(closed||operation!==abort)return r.status===204;
   if(r.status!==204)throw Error('UNAVAILABLE');retire('anonymous','Signed out.');return true;
  }catch{if(!closed&&operation===abort)retire('unavailable','Sign-out could not be confirmed. Verify session again.');return false;}
 }
 return Object.freeze({getSnapshot:()=>snapshot,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},verify,verifyCurrent,logout,current,canAccess:(key:string,id:FeatureId)=>current(key)&&credential!.capabilities.includes(id),verifyFeature:async(key:string,id:FeatureId,signal:AbortSignal)=>current(key)&&credential!.capabilities.includes(id)&&await verifyCurrent(key,signal)&&current(key),canWritePreferences:(key:string)=>current(key)&&credential!.preferencesWritable,csrfFor:(key:string)=>current(key)?credential!.csrf:null,invalidate:(key:string)=>{if(current(key))retire('unavailable','Access ended or could not be verified.');},dispose:()=>{if(!closed){closed=true;retire('unavailable','Session closed.');listeners.clear();}}});
}
export type SessionClient=ReturnType<typeof createSessionClient>;
