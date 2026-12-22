import React,{useEffect,useRef,useState} from 'react';
import {boundedJson,type SessionClient} from './session-client';
const path='/api/v1/sensitive/enrol/',bad=()=>Error('SENSITIVE_UNAVAILABLE');
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,1366}$/.test(x);
const num=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const encode=(b:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode=(v:string)=>Uint8Array.from(atob(v.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-v.length%4)%4)),x=>x.charCodeAt(0));
type Plan={mode:'sensitive-enrolment-v1'|'sensitive-self-renewal-v1';domain:'wellness'|'documents';profileId:'self';read:true;write:boolean;import:boolean;expiresAtMs:number;validUntilMs:number};
function decodePlan(v:unknown):Plan|null{
 if(!exact(v,['mode','domain','profileId','read','write','import','expiresAtMs','validUntilMs'])||!(v.mode==='sensitive-enrolment-v1'||v.mode==='sensitive-self-renewal-v1')||!(v.domain==='wellness'||v.domain==='documents')||v.profileId!=='self'||v.read!==true||typeof v.write!=='boolean'||typeof v.import!=='boolean'||!num(v.expiresAtMs)||!num(v.validUntilMs)||v.validUntilMs<=Date.now()||v.expiresAtMs<=v.validUntilMs)return null;return v as Plan;
}
export function SensitiveConsentHost({session,instanceKey}:{session:SessionClient;instanceKey:string}){
 const [plan,setPlan]=useState<Plan|null>(null),[notice,setNotice]=useState('Checking authorised consent plan…'),[accepted,setAccepted]=useState(false),[busy,setBusy]=useState(false),[terminal,setTerminal]=useState(false);
 const ticket=useRef<HTMLInputElement>(null),lifetime=useRef<AbortController|null>(null);
 async function request(tail:string,signal:AbortSignal,body?:unknown){
  if(signal.aborted||!await session.verifyFeature(instanceKey,'sensitive-admin',signal))throw bad();
  const csrf=session.csrfFor(instanceKey);if(!csrf)throw bad();
  const r=await fetch(path+tail,{method:body===undefined?'GET':'POST',credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',signal,...(body===undefined?{}:{headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)})});
  if(!r.ok||!session.canAccess(instanceKey,'sensitive-admin')||signal.aborted)throw bad();const x=await boundedJson(r,8192);if(!exact(x,['ok','data'])||x.ok!==true)throw bad();return x.data;
 }
 useEffect(()=>{const c=new AbortController();lifetime.current=c;
  const hidden=()=>{if(document.hidden){c.abort();if(ticket.current)ticket.current.value='';setPlan(null);setTerminal(true);setNotice('Consent session ended. Check original ceremony status.');}};
  document.addEventListener('visibilitychange',hidden);
  void request('plan',c.signal).then(x=>{if(!c.signal.aborted){const p=decodePlan(x);setPlan(p);setNotice(p?'Review the exact self-consent permissions.':'Consent plan unavailable.');}}).catch(()=>{if(!c.signal.aborted)setNotice('No valid consent plan.');});
  return()=>{c.abort();document.removeEventListener('visibilitychange',hidden);if(ticket.current)ticket.current.value='';};
 },[session,instanceKey]);
 async function submit(){
  const p=plan,c=lifetime.current,token=ticket.current?.value.trim()??'';if(!p||!c||c.signal.aborted||busy||terminal||!accepted||!opaque(token)||token.length!==43||Date.now()>=p.validUntilMs)return;
  if(ticket.current)ticket.current.value='';setBusy(true);setTerminal(true);setNotice('Verify your passkey. Do not repeat this one-use ceremony.');
  const consent={domain:p.domain,profileId:p.profileId,read:true,write:p.write,import:p.import,expiresAtMs:p.expiresAtMs,accept:true},signal=AbortSignal.any([c.signal,AbortSignal.timeout(120000)]);
  try{
   const h=await request('begin',signal,{ticket:token,consent});let cred:Credential|null,response:unknown;
   if(p.mode==='sensitive-enrolment-v1'){
    if(!exact(h,['challengeId','challenge','rpId','userId','userVerification','attestation','alg','expiresAtMs'])||!opaque(h.challengeId)||!opaque(h.challenge)||!opaque(h.userId)||h.rpId!==location.hostname||h.userVerification!=='required'||h.attestation!=='none'||h.alg!==-7||!num(h.expiresAtMs)||h.expiresAtMs<=Date.now())throw bad();
    cred=await navigator.credentials.create({publicKey:{challenge:decode(h.challenge),rp:{id:location.hostname,name:'Taiyou Home'},user:{id:decode(h.userId),name:'PCC owner',displayName:'PCC owner'},pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{userVerification:'required'},attestation:'none',timeout:Math.min(120000,h.expiresAtMs-Date.now())},signal});
    if(!(cred instanceof PublicKeyCredential)||!(cred.response instanceof AuthenticatorAttestationResponse))throw bad();const x=cred.response;
    response={id:cred.id,rawId:encode(cred.rawId),type:'public-key',response:{clientDataJSON:encode(x.clientDataJSON),attestationObject:encode(x.attestationObject)},clientExtensionResults:cred.getClientExtensionResults()};
   }else{
    if(!exact(h,['challengeId','challenge','rpId','credentialId','userVerification','expiresAtMs'])||!opaque(h.challengeId)||!opaque(h.challenge)||!opaque(h.credentialId)||h.rpId!==location.hostname||h.userVerification!=='required'||!num(h.expiresAtMs)||h.expiresAtMs<=Date.now())throw bad();
    cred=await navigator.credentials.get({publicKey:{challenge:decode(h.challenge),rpId:location.hostname,allowCredentials:[{type:'public-key',id:decode(h.credentialId)}],userVerification:'required',timeout:Math.min(120000,h.expiresAtMs-Date.now())},signal});
    if(!(cred instanceof PublicKeyCredential)||!(cred.response instanceof AuthenticatorAssertionResponse))throw bad();const x=cred.response;
    response={id:cred.id,rawId:encode(cred.rawId),type:'public-key',response:{clientDataJSON:encode(x.clientDataJSON),authenticatorData:encode(x.authenticatorData),signature:encode(x.signature),userHandle:x.userHandle===null?null:encode(x.userHandle)},clientExtensionResults:cred.getClientExtensionResults()};
   }
   const result=await request('finish',signal,{ticket:token,consent,challengeId:h.challengeId,response});
   if(!exact(result,['fingerprint','consentRevision','domain','profileId','enabled'])||typeof result.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(result.fingerprint)||!num(result.consentRevision)||result.domain!==p.domain||result.profileId!=='self'||result.enabled!==false)throw bad();
   if(!c.signal.aborted)setNotice('Consent recorded. Domain remains disabled. Approved fingerprint: '+result.fingerprint);
  }catch{if(!c.signal.aborted)setNotice('Ceremony outcome not confirmed. Do not repeat; owner-attended reconciliation required.');}finally{if(!c.signal.aborted)setBusy(false);}
 }
 return <section className="pl-card" aria-label="Private consent ceremony"><h2>Private consent</h2><p role="status">{notice}</p>{plan&&!terminal&&<form onSubmit={e=>{e.preventDefault();void submit();}}><p>Domain: {plan.domain==='wellness'?'Wellness':'Documents'}. Self profile only. Read: yes. Write: {plan.write?'yes':'no'}. Import: {plan.import?'yes':'no'}. Consent expires {new Date(plan.expiresAtMs).toLocaleString('en-GB',{timeZone:'Asia/Kolkata'})} IST.</p><label>One-use owner ticket<input ref={ticket} type="password" autoComplete="off" maxLength={43} required/></label><label><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>I explicitly accept these permissions for myself. I understand that access remains disabled until independently approved.</label><button type="submit" disabled={!accepted||busy}>Verify passkey and record consent</button></form>}</section>;
}
