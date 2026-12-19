// Opt-in synthetic initialisation probe, independent of the app key/config/DB.
// No public stage, endpoint, logs, credentials in URLs or durable writes.
// A short-lived capability is supplied privately in the existing diagnostic
// binding, not an app credential. All ordinary auth is blocked while armed.
// A captured proof is replayable only inside its brief window; it reveals no
// plaintext, grants no authority and performs only the same read-only checks.
import {PILOT_CONFIG_STAGES,integer,type PilotConfigStage,type PilotInitialisationFailure,pilotDenied} from './pilot-readiness';
export const INIT_PROOF='X-PCC-Init-Proof',INIT_RESULT='X-PCC-Init-Result';
const enc=new TextEncoder();
const hex=(x:Uint8Array)=>Array.from(x,b=>b.toString(16).padStart(2,'0')).join('');
const bytes=(x:string)=>Uint8Array.from(x.match(/../g)!,b=>parseInt(b,16));
export const INIT_STAGES=[...PILOT_CONFIG_STAGES,'DB_BINDING_UNAVAILABLE','ASSETS_BINDING_UNAVAILABLE','D1_QUERY_UNAVAILABLE','D1_RESULT_UNVERIFIED','D1_AUTHORITY_NOT_READY','D1_CLOCK_UNVERIFIED','COMPOSITION_UNAVAILABLE','ROOT_RESPONSE_UNVERIFIED','ROOT_READY','CONFIG_UNAVAILABLE','BINDINGS_UNAVAILABLE','KEY_UNAVAILABLE','CLIENT_UNAVAILABLE','CRYPTO_UNAVAILABLE','CONFIG_EXPIRED','REQUEST_FORBIDDEN','INITIALISATION_UNAVAILABLE'] as const;
export type InitStage=PilotConfigStage|PilotInitialisationFailure|typeof INIT_STAGES[number];
export function diagnosticMode(value:unknown):boolean{return value!==undefined&&value!=='1';}
export async function beginInitialisationProbe(request:Request,value:unknown,clock:()=>number){
 try{
  if(typeof value!=='string'||value.length>128||request.method!=='GET'||request.url.length>512||request.headers.has('Cookie')||request.headers.has('Authorization')||request.headers.has('Origin'))return null;
  const u=new URL(request.url);if(u.protocol!=='https:'||u.href!==u.origin+'/'||u.username||u.password)return null;
  const config=/^init-v1\.([a-f0-9]{64})\.([0-9]{13})\.([0-9]{13})$/.exec(value);
  const proof=/^([0-9]{13})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(request.headers.get(INIT_PROOF)??'');
  if(!config||!proof||config[1]==='0'.repeat(64))return null;
  const issued=Number(config[2]),expires=Number(config[3]),at=Number(proof[1]),start=clock();
  if(!integer(start,0)||!integer(issued)||!integer(expires)||expires<=issued||expires-issued>300000||start<issued||start>=expires||at<issued||at>=expires||Math.abs(start-at)>30000)return null;
  const raw=bytes(config[1]!);let material:CryptoKey;
  try{material=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);}finally{raw.fill(0);}
  const derive={name:'HKDF',hash:'SHA-256',salt:enc.encode('PCC-init-v1'),info:enc.encode('request')};
  const hmac=await crypto.subtle.deriveKey(derive,material,{name:'HMAC',hash:'SHA-256',length:256},false,['verify']);
  const aad=enc.encode(JSON.stringify(['PCC-init-v1','GET',u.href,proof[1],proof[2]]));
  if(!await crypto.subtle.verify('HMAC',hmac,bytes(proof[3]!),aad))return null;
  const key=await crypto.subtle.deriveKey({...derive,info:enc.encode('response')},material,{name:'AES-GCM',length:256},false,['encrypt']);
  const stillValid=()=>{const now=clock();return integer(now,0)&&now>=start&&now<expires&&Math.abs(now-at)<=30000&&!request.signal.aborted;};
  if(!stillValid())return null;
  return Object.freeze({async finish(stage:InitStage){
   const response=pilotDenied(request);
   try{
    if(!stillValid()||!INIT_STAGES.includes(stage))return response;
    // All encrypted results are identical length; only the capability holder
    // can recover the closed stage, and only for this request's AAD.
    const plain=new Uint8Array(64);plain.set(enc.encode(stage));
    const iv=crypto.getRandomValues(new Uint8Array(12));
    let cipher:ArrayBuffer;try{cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,plain);}finally{plain.fill(0);}
    if(stillValid())response.headers.set(INIT_RESULT,hex(iv)+'.'+hex(new Uint8Array(cipher)));
   }catch{/* identical generic denial, no logging */}
   return response;
  }});
 }catch{return null;}
}
