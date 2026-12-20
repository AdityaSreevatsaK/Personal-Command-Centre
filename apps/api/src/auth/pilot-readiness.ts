// Shared hosted pilot initialisation. No credentials are logged, persisted or returned publicly.
type OwnerConfig=Readonly<{origin:string;clientId:string;ownerId:string;subject:string;recipient:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number}>;
export type PilotConfig=OwnerConfig & (Readonly<{mode:'synthetic-read-only';issuedAtMs:number;expiresAtMs:number;publicV2?:unknown}>|Readonly<{mode:'owner-read-only';issuedAtMs?:never;expiresAtMs?:never;publicV2?:never}>);
export const CIMD_PATH='/.well-known/oauth-cimd';
export const PILOT_CALLBACK_PATH='/api/v1/auth/callback';
const stableFields=['mode','origin','ownerId','subject','recipient','authorityEpoch','recoveryEpoch','configRevision'] as const;
const fields=[...stableFields,'issuedAtMs','expiresAtMs'] as const;
const legacyFields=['mode','origin','clientId','ownerId','subject','recipient','authorityEpoch','recoveryEpoch','configRevision','issuedAtMs','expiresAtMs'] as const;
// Optional independently supplied, short-lived *synthetic recorded* inventory.
// No default grant, feed acquisition assertion, policy issuance or D1-derived digest.
// The existing V2 reader verifies the full admission against the actual session.
const configFields=(q:Record<string,unknown>)=>{
 if(q.mode==='owner-read-only')return stableFields;
 const selected=Object.hasOwn(q,'clientId')?legacyFields:fields;
 return Object.hasOwn(q,'publicV2')?[...selected,'publicV2'] as const:selected;
};
// New leases omit clientId: registration is stable and derived solely from
// the privately configured canonical origin. Existing opaque IDs remain
// explicitly confidential for backwards compatibility; never guess a mode.
function resolvedClientId(q:Record<string,unknown>):string|null{
 if(typeof q.origin!=='string')return null;
 const cimd=q.origin+CIMD_PATH;
 if(!Object.hasOwn(q,'clientId')||q.clientId===cimd)return cimd;
 return typeof q.clientId==='string'&&/^[A-Za-z0-9_-]{1,512}$/.test(q.clientId)?q.clientId:null;
}
function recordedInventory(q:Record<string,unknown>,now:number):boolean{
 if(!Object.hasOwn(q,'publicV2'))return true;
 const a=q.publicV2;
 return object(a)&&a.ownerScope===q.ownerId&&a.recipientScope===q.recipient&&a.authorityEpoch===q.authorityEpoch&&a.recoveryEpoch===q.recoveryEpoch&&a.configRevision===q.configRevision&&a.reconciled===true&&a.revoked===false&&integer(a.authorityExpiresAtMs)&&a.authorityExpiresAtMs>now&&typeof q.expiresAtMs==='number'&&a.authorityExpiresAtMs<=q.expiresAtMs&&Array.isArray(a.news)&&a.news.length<=4&&a.news.every(n=>object(n)&&n.acquisition==='recorded_public'&&object(n.policy)&&n.policy.allowFetch===false);
}
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
export const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=512&&!/[\x00-\x20\x7f]/.test(v);
export const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function readPilotConfig(raw:unknown,now:number):PilotConfig|null{
 try{
 if(typeof raw!=='string'||raw.length>4096||!integer(now,0))return null;
 const q:unknown=JSON.parse(raw);
 if(!object(q)||Object.keys(q).length!==configFields(q).length||!configFields(q).every(k=>Object.hasOwn(q,k))||JSON.stringify(Object.fromEntries(configFields(q).map(k=>[k,q[k]])))!==raw)return null;
 const clientId=resolvedClientId(q);
 if((q.mode!=='synthetic-read-only'&&q.mode!=='owner-read-only')||typeof q.origin!=='string'||q.origin.length>253||!q.origin.startsWith('https://')||new URL(q.origin).origin!==q.origin||!clientId||!text(q.subject)||!opaque(q.ownerId)||!opaque(q.recipient)||!integer(q.authorityEpoch)||!integer(q.recoveryEpoch)||!integer(q.configRevision))return null;
 const identity={origin:q.origin,clientId,ownerId:q.ownerId,subject:q.subject,recipient:q.recipient,authorityEpoch:q.authorityEpoch,recoveryEpoch:q.recoveryEpoch,configRevision:q.configRevision};
 // Explicit durable owner-only identity mode: no expiry bypass for legacy
 // leases, no manual client ID, no recorded inventory or domain grant.
 if(q.mode==='owner-read-only')return Object.freeze({...identity,mode:q.mode});
 if(!recordedInventory(q,now)||!integer(q.issuedAtMs,0)||!integer(q.expiresAtMs)||q.issuedAtMs>now||now>=q.expiresAtMs||q.expiresAtMs-q.issuedAtMs>3600000)return null;
 return Object.freeze({...identity,mode:q.mode,issuedAtMs:q.issuedAtMs,expiresAtMs:q.expiresAtMs,...(Object.hasOwn(q,'publicV2')?{publicV2:structuredClone(q.publicV2)}:{})});
 }catch{return null;}
}
export const PILOT_CONFIG_STAGES=['CONFIG_MISSING','CONFIG_SIZE','CONFIG_JSON','CONFIG_FIELDS','CONFIG_CANONICAL','CONFIG_VALUES','CLOCK_INVALID','LEASE_INVALID','LEASE_NOT_YET_VALID','LEASE_EXPIRED','CONFIG_READY'] as const;
export type PilotConfigStage=typeof PILOT_CONFIG_STAGES[number];
// Private diagnostic classification only. The actual authorisation parser remains
// the final gate, and no stage is ever returned by an unauthenticated response.
export function classifyPilotConfig(raw:unknown,now:number):PilotConfigStage{
 if(typeof raw!=='string'||raw.length===0)return 'CONFIG_MISSING';
 if(raw.length>4096)return 'CONFIG_SIZE';
 if(!integer(now,0))return 'CLOCK_INVALID';
 let q:unknown;
 try{q=JSON.parse(raw);}catch{return 'CONFIG_JSON';}
 if(!object(q)||Object.keys(q).length!==configFields(q).length||!configFields(q).every(k=>Object.hasOwn(q,k)))return 'CONFIG_FIELDS';
 if(JSON.stringify(Object.fromEntries(configFields(q).map(k=>[k,q[k]])))!==raw)return 'CONFIG_CANONICAL';
 try{
  if(q.mode==='owner-read-only')return readPilotConfig(raw,now)?'CONFIG_READY':'CONFIG_VALUES';
  if(!recordedInventory(q,now)||q.mode!=='synthetic-read-only'||typeof q.origin!=='string'||q.origin.length>253||!q.origin.startsWith('https://')||new URL(q.origin).origin!==q.origin||!resolvedClientId(q)||!text(q.subject)||!opaque(q.ownerId)||!opaque(q.recipient)||!integer(q.authorityEpoch)||!integer(q.recoveryEpoch)||!integer(q.configRevision))return 'CONFIG_VALUES';
 }catch{return 'CONFIG_VALUES';}
 if(!integer(q.issuedAtMs,0)||!integer(q.expiresAtMs)||q.expiresAtMs<=q.issuedAtMs||q.expiresAtMs-q.issuedAtMs>3600000)return 'LEASE_INVALID';
 if(q.issuedAtMs>now)return 'LEASE_NOT_YET_VALID';
 if(now>=q.expiresAtMs)return 'LEASE_EXPIRED';
 return readPilotConfig(raw,now)?'CONFIG_READY':'CONFIG_VALUES';
}
// Durable identity configuration does not extend a session or mint a domain grant.
export function configCurrent(c:PilotConfig,now:number):boolean{
 return integer(now,0)&&(c.mode==='owner-read-only'||now>=c.issuedAtMs&&now<c.expiresAtMs);
}
export type PilotInitialisationFailure='CONFIG_UNAVAILABLE'|'BINDINGS_UNAVAILABLE'|'KEY_UNAVAILABLE'|'CLIENT_UNAVAILABLE'|'CRYPTO_UNAVAILABLE'|'CONFIG_EXPIRED'|'REQUEST_FORBIDDEN';
type Credentials=Readonly<{PCC_PILOT_CONFIG?:unknown;PCC_AUTH_KEY_HEX?:unknown;PCC_OIDC_CLIENT_SECRET?:unknown}>;
export type PilotInitialisation=Readonly<{ok:false;stage:PilotInitialisationFailure}>|Readonly<{ok:true;config:PilotConfig;authKey:CryptoKey;secret?:string}>;
// The caller may use a fixed enum in a PRIVATE local preflight only. Never expose
// the stage in a public response, Worker log, URL or untrusted deployment summary.
export async function initialisePilot(env:Credentials,bindingsPresent:boolean,clock:()=>number=Date.now,request?:Request):Promise<PilotInitialisation>{
 const deny=(stage:PilotInitialisationFailure)=>Object.freeze({ok:false as const,stage});
 const c=readPilotConfig(env.PCC_PILOT_CONFIG,clock()),key=env.PCC_AUTH_KEY_HEX;
 let secret:string|undefined;
 if(!c)return deny('CONFIG_UNAVAILABLE');
 if(!bindingsPresent)return deny('BINDINGS_UNAVAILABLE');
 if(typeof key!=='string'||key.length!==64||/[^a-f0-9]/.test(key)||key==='0'.repeat(64))return deny('KEY_UNAVAILABLE');
 if(c.clientId!==c.origin+CIMD_PATH){
  const configured=env.PCC_OIDC_CLIENT_SECRET;
  if(typeof configured!=='string'||configured.length<1||configured.length>4096||/[\x00-\x20\x7f]/.test(configured))return deny('CLIENT_UNAVAILABLE');
  secret=configured;
 }
 if(request&&(new URL(request.url).origin!==c.origin||request.url.length>8192))return deny('REQUEST_FORBIDDEN');
 const bytes=Uint8Array.from(key.match(/../g)!,x=>parseInt(x,16));
 let authKey:CryptoKey;
 try{authKey=await crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt']);}
 catch{return deny('CRYPTO_UNAVAILABLE');}
 finally{bytes.fill(0);}
 if(!configCurrent(c,clock()))return deny('CONFIG_EXPIRED');
 return Object.freeze({ok:true as const,config:c,authKey,...(secret===undefined?{}:{secret})});
}
// Novel-style fixed entry page, not a public private-application asset. All
// failed initialisation states look identical. No sign-in, JS or retry loop.
export function pilotDenied(request:Request,status=503):Response{
 const headers=new Headers({'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'});
 if(status===503&&request.method==='GET'&&request.url.length<=8192){
  try{const u=new URL(request.url);if(u.protocol==='https:'&&u.pathname==='/'&&!u.search&&!u.hash&&!u.username&&!u.password){headers.set('Content-Type','text/html; charset=utf-8');return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Personal Command Centre</title><main><h1>Personal Command Centre</h1><p>Sign-in is temporarily unavailable.</p></main></html>',{status,headers});}}catch{/* generic denial */}
 }
 return new Response(null,{status,headers});
}
