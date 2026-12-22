// Browser-only WebAuthn and request-scoped grants. No persistent bearer,
// secret, raw CSV, credential data or decrypted cache.
import type {SessionClient} from '../workspace/session-client';
import {boundedJson} from '../workspace/session-client';
type Domain='wellness'|'documents';
type Purpose='read'|'write'|'import'|'delete'|'consent'|'key-recovery';
type Grant=Readonly<{grantId:string;expiresAtMs:number;domain:Domain;profileId:string;purpose:Purpose}>;
export type SensitiveScope=Readonly<{ownerScope:string;recipient:string;profileId:string;generation:number;selectionRevision:number;consentRevision:number;keyVersions:readonly number[];expiresAtMs:number}>;
const unavailable=()=>Error('SENSITIVE_UNAVAILABLE');
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const pos=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const exact=(x:unknown,k:string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===k.length&&k.every(s=>Object.hasOwn(x,s));
const base='/api/v1/sensitive/';
const encode=(b:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function decode(s:string){if(!opaque(s)&&!/^[A-Za-z0-9_-]{1,1366}$/.test(s))throw unavailable();return Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
const readScope=(v:unknown,profile:string):SensitiveScope|null=>{
 if(!exact(v,['ownerScope','recipient','profileId','generation','selectionRevision','consentRevision','keyVersions','expiresAtMs'])||!opaque(v.ownerScope)||!opaque(v.recipient)||v.profileId!==profile||!pos(v.generation)||!pos(v.selectionRevision)||!pos(v.consentRevision)||!Array.isArray(v.keyVersions)||v.keyVersions.length<1||v.keyVersions.length>8||!v.keyVersions.every(pos)||new Set(v.keyVersions).size!==v.keyVersions.length||!pos(v.expiresAtMs)||v.expiresAtMs<=Date.now())return null;
 return Object.freeze({...v,keyVersions:Object.freeze([...v.keyVersions])}) as SensitiveScope;
};
export function createSensitiveBrowserSession(session:SessionClient,instanceKey:string,domain:Domain,profileId:string){
 const feature=domain==='wellness'?'health':'documents',controller=new AbortController(),signal=controller.signal,listeners=new Set<()=>void>();
 let fingerprint:string|null=null,read:Grant|null=null,scope:SensitiveScope|null=null,closed=false,timer:ReturnType<typeof setTimeout>|null=null,watch:ReturnType<typeof setInterval>|null=null,checking=false,unsub=()=>{};
 const baseCurrent=()=>!closed&&!signal.aborted&&session.canAccess(instanceKey,feature)&&!!session.csrfFor(instanceKey);
 const current=()=>baseCurrent()&&!!scope&&!!read&&Date.now()<Math.min(scope.expiresAtMs,read.expiresAtMs);
 function retire(){if(closed)return;closed=true;controller.abort();read=null;scope=null;fingerprint=null;if(timer!==null)clearTimeout(timer);if(watch!==null)clearInterval(watch);unsub();for(const f of listeners)f();listeners.clear();}
 unsub=session.subscribe(()=>{if(!baseCurrent())retire();});
 async function raw(path:string,init:RequestInit,grant?:Grant,protectedRead=true,extra?:Record<string,string>){
  if(!baseCurrent()||protectedRead&&!current()||grant&&grant.expiresAtMs<=Date.now())throw unavailable();
  const s=AbortSignal.any([signal,...(init.signal?[init.signal]:[]),AbortSignal.timeout(15000)]),headers=new Headers(init.headers);
  headers.set('Accept','application/json');headers.set('X-PCC-Profile',profileId);headers.set('X-PCC-Sensitive-Domain',domain);
  if(read)headers.set('X-PCC-Sensitive-Read',read.grantId);if(grant)headers.set('X-PCC-Sensitive-Write',grant.grantId);
  if((init.method??'GET')!=='GET')headers.set('X-CSRF-Token',session.csrfFor(instanceKey)!);
  for(const [k,v] of Object.entries(extra??{}))headers.set(k,v);
  const r=await fetch(path,{...init,headers,signal:s,credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store'});
  if(!baseCurrent()||s.aborted||protectedRead&&!current())throw unavailable();return r;
 }
 async function call(path:string,body?:unknown,grant?:Grant,protectedRead=true,extra?:Record<string,string>,requestSignal?:AbortSignal){
  const r=await raw(path,{method:body===undefined?'GET':'POST',...(requestSignal?{signal:requestSignal}:{}),...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})},grant,protectedRead,extra);
  if(!r.ok){if(protectedRead&&body===undefined)retire();throw unavailable();}const x=await boundedJson(r,200000);if(!exact(x,['ok','data'])||x.ok!==true||!baseCurrent()||protectedRead&&!current())throw unavailable();return x.data;
 }
 async function step(purpose:Purpose):Promise<Grant>{
  if(!fingerprint||!baseCurrent()||!await session.verifyFeature(instanceKey,feature,signal))throw unavailable();
  const args={domain,profileId,fingerprint,purpose},h=await call(base+'stepup/begin',args,undefined,false);
  if(!exact(h,['challengeId','challenge','rpId','credentialId','expiresAtMs','userVerification'])||!opaque(h.challengeId)||typeof h.challenge!=='string'||h.rpId!==location.hostname||typeof h.credentialId!=='string'||!pos(h.expiresAtMs)||h.expiresAtMs<=Date.now()||h.userVerification!=='required')throw unavailable();
  const cred=await navigator.credentials.get({publicKey:{challenge:decode(h.challenge),rpId:location.hostname,allowCredentials:[{type:'public-key',id:decode(h.credentialId)}],userVerification:'required',timeout:Math.min(120000,h.expiresAtMs-Date.now())},signal});
  if(!(cred instanceof PublicKeyCredential)||!(cred.response instanceof AuthenticatorAssertionResponse)||!baseCurrent())throw unavailable();
  const x=cred.response,response={id:cred.id,rawId:encode(cred.rawId),type:'public-key',response:{clientDataJSON:encode(x.clientDataJSON),authenticatorData:encode(x.authenticatorData),signature:encode(x.signature),userHandle:x.userHandle===null?null:encode(x.userHandle)},clientExtensionResults:cred.getClientExtensionResults()};
  const result=await call(base+'stepup/finish',{...args,challengeId:h.challengeId,response},undefined,false);
  if(!exact(result,['grantId','expiresAtMs','domain','profileId','purpose'])||!opaque(result.grantId)||!pos(result.expiresAtMs)||result.expiresAtMs<=Date.now()||result.domain!==domain||result.profileId!==profileId||result.purpose!==purpose)throw unavailable();
  return Object.freeze(result) as Grant;
 }
 async function open(selectedFingerprint?:string){
  try{
   const p=await call(base+'config',undefined,undefined,false);
   if(!exact(p,['domains','fingerprints'])||!object(p.domains)||p.domains[domain]!==true||!Array.isArray(p.fingerprints)||p.fingerprints.length<1||p.fingerprints.length>8||!p.fingerprints.every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x))||new Set(p.fingerprints).size!==p.fingerprints.length)throw unavailable();
   const selected=selectedFingerprint?.trim()|| (p.fingerprints.length===1?p.fingerprints[0]:null);if(typeof selected!=='string'||!p.fingerprints.includes(selected))throw unavailable();fingerprint=selected;await call(base+'select',{domain,profileId},undefined,false);
   read=await step('read');const response=await call(base+'scope',undefined,undefined,false),s=readScope(response,profileId);if(!s||s.expiresAtMs>read.expiresAtMs||!baseCurrent())throw unavailable();
   scope=s;timer=setTimeout(retire,Math.max(0,s.expiresAtMs-Date.now()));
   // Only while unlocked; no polling inactive modules or background tabs.
   watch=setInterval(()=>{if(checking||closed)return;if(document.hidden){retire();return;}checking=true;void verify(signal).finally(()=>{checking=false;});},30000);return s;
  }catch(e){retire();throw e;}
 }
 async function verify(requestSignal:AbortSignal){try{if(requestSignal.aborted||!current()||!await session.verifyFeature(instanceKey,feature,requestSignal))throw unavailable();const n=readScope(await call(base+'scope',undefined,undefined,true,undefined,requestSignal),profileId);if(!n||JSON.stringify(n)!==JSON.stringify(scope)||!current())throw unavailable();return true;}catch{if(!requestSignal.aborted)retire();return false;}}
 async function revokeConsent(){if(!current()||!fingerprint)throw unavailable();const g=await step('consent');const result=await call(base+'consent/revoke',{domain,profileId,fingerprint,grantId:g.grantId});if(!exact(result,['revoked'])||result.revoked!==true)throw unavailable();retire();}
 return Object.freeze({open,step,call,raw,current,verify,retire,revokeConsent,subscribe:(f:()=>void)=>{listeners.add(f);return()=>{listeners.delete(f);};},csrf:()=>current()?session.csrfFor(instanceKey):null});
}
export type SensitiveBrowserSession=ReturnType<typeof createSensitiveBrowserSession>;
