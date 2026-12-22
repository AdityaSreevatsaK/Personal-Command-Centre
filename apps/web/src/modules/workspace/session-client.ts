import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import {decodeScope,sameCapabilities,type FeatureId,type ScopeStatus} from './application-scope';
// Browser transport for the reviewed auth HTTP contract. No identity or authority claims.
export type SessionState=Readonly<{status:'checking'|'anonymous'|'ready'|'unavailable'|'signing-out';instanceKey:string|null;expiresAtMs:number|null;capabilities:readonly FeatureId[];notice:string;displayName?:string}>;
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
export function createSessionClient(transport:typeof fetch=fetch,clock=Date.now,newKey=()=>crypto.randomUUID()){
 let credential:Credential|null=null,closed=false,operation:AbortController|null=null,timer:ReturnType<typeof setTimeout>|null=null,verifying:Promise<void>|null=null;
 let snapshot:SessionState=Object.freeze({status:'checking',instanceKey:null,expiresAtMs:null,capabilities:Object.freeze([]),notice:''});
 const listeners=new Set<()=>void>();
 function emit(status:SessionState['status'],notice=''){snapshot=Object.freeze({...(credential?.displayName===undefined?{}:{displayName:credential.displayName}),status,instanceKey:credential?.instanceKey??null,expiresAtMs:credential?.expiresAtMs??null,capabilities:credential?.capabilities??Object.freeze([]),notice});for(const fn of listeners)fn();}
 function clear(){credential=null;if(timer!==null)clearTimeout(timer);timer=null;}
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
  try{const [r,me]=await Promise.all([call('/api/v1/auth/session',{method:'GET',signal:abort.signal}),call(controllerPath('getSessionScope'),{method:'GET',signal:abort.signal})]);if(closed||operation!==abort)return;
   if(r.status===401){retire('anonymous','Sign in to continue.');return;}
   if(r.status!==200)throw Error('UNAVAILABLE');const data=decode(await boundedJson(r),clock());if(closed||operation!==abort)return;
   if(!data)throw Error('UNAVAILABLE');if(me.status!==200)throw Error('UNAVAILABLE');const scope=decodeScope(await boundedJson(me),data,clock());if(closed||operation!==abort)return;if(!scope)throw Error('UNAVAILABLE');const instanceKey=newKey();if(!/^[A-Za-z0-9_-]{1,128}$/.test(instanceKey))throw Error('UNAVAILABLE');
   credential=Object.freeze({...scope,instanceKey});operation=null;emit('ready');schedule(instanceKey);
  }catch{if(!closed&&operation===abort)retire('unavailable','Session could not be verified.');}
 }
 // Recheck the exact status credential; never rebind an existing protected view.
 async function verifyCurrent(key:string,signal:AbortSignal):Promise<boolean>{
  if(signal.aborted||!current(key))return false;const prior=credential!;
  try{const me=await call(controllerPath('getSessionScope'),{method:'GET',signal});if(signal.aborted||!current(key))return false;
   // /me independently resolves the same owner session + scope and returns exact
   // csrf, expiry, capabilities and write admission. Recheck against prior, not
   // a caller claim; no TTL reuse or skipping pre/post verification.
   if(me.status!==200)throw Error('UNAVAILABLE');const scope=decodeScope(await boundedJson(me),prior,clock());if(signal.aborted||!current(key))return false;if(!scope||scope.preferencesWritable!==prior.preferencesWritable||scope.displayName!==prior.displayName||!sameCapabilities(scope.capabilities,prior.capabilities))throw Error('UNAVAILABLE');return true;
  }catch{if(!signal.aborted&&current(key))retire('unavailable','Session changed or could not be verified.');return false;}
 }
 async function logout(){
  const key=credential?.instanceKey;if(!key||!current(key))return;
  const csrf=credential!.csrf;operation?.abort();clear();const abort=new AbortController();operation=abort;emit('signing-out');
  try{const r=await call('/api/v1/auth/logout',{method:'POST',headers:{'X-CSRF-Token':csrf},signal:abort.signal});if(closed||operation!==abort)return;
   if(r.status!==204)throw Error('UNAVAILABLE');retire('anonymous','Signed out.');
  }catch{if(!closed&&operation===abort)retire('unavailable','Sign-out could not be confirmed. Verify session again.');}
 }
 return Object.freeze({getSnapshot:()=>snapshot,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},verify,verifyCurrent,logout,current,canAccess:(key:string,id:FeatureId)=>current(key)&&credential!.capabilities.includes(id),verifyFeature:async(key:string,id:FeatureId,signal:AbortSignal)=>current(key)&&credential!.capabilities.includes(id)&&await verifyCurrent(key,signal)&&current(key),canWritePreferences:(key:string)=>current(key)&&credential!.preferencesWritable,csrfFor:(key:string)=>current(key)?credential!.csrf:null,invalidate:(key:string)=>{if(current(key))retire('unavailable','Access ended or could not be verified.');},dispose:()=>{if(!closed){closed=true;retire('unavailable','Session closed.');listeners.clear();}}});
}
export type SessionClient=ReturnType<typeof createSessionClient>;
