// Shared sensitive-primary-v1 read admission. Explicit primary-authoritative
// semantics, NOT the independent HealthProofPort/NotesSharedProofPort contract.
// No route mount, grant issuance, WebAuthn implementation, write or key release.
// Until reviewed enrollment/consent/step-up writers and migration are installed,
// no sensitive domain may be enabled or granted real records.
import type {ApplicationContext} from './application';
import type {PilotConfig} from '../auth/pilot-readiness';
import type {AuthDatabase} from '../auth/auth-storage';
import {canonicalIssuedAt,canonicalProductivityGuard} from './productivity-canonical-guard';

type Value=string|number|null;
export type SensitiveDomain='wellness'|'documents';
export type SensitiveMutationPurpose='write'|'import'|'delete'|'key-recovery';
type Purpose='read'|SensitiveMutationPurpose;
type Policy=Readonly<{mode:'sensitive-primary-v1';origin:string;ownerId:string;recipient:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;recoveryGeneration:number;revision:number;validUntilMs:number;recoveryHold:boolean;domains:Readonly<Record<SensitiveDomain,boolean>>;allowedKeyVersions:Readonly<Record<SensitiveDomain,readonly number[]>>;enrolledFingerprints:readonly string[]}>;
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const int=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const pos=(x:unknown):x is number=>int(x)&&x>0;
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const domains=['wellness','documents'] as const;
const domain=(x:unknown):x is SensitiveDomain=>x==='wellness'||x==='documents';
const versions=(x:unknown):x is number[]=>Array.isArray(x)&&x.length<=8&&x.every(pos)&&new Set(x).size===x.length;
const MAX_POLICY_MS=90*86400000,MAX_READ_GRANT_MS=600000;
export function readSensitivePrimaryPolicy(raw:unknown,c:PilotConfig,now:number):Policy|null{
 try{
  if(c.mode!=='owner-read-only'||typeof raw!=='string'||raw.length>4096||!int(now))return null;
  const p:unknown=JSON.parse(raw);
  if(!exact(p,['mode','origin','ownerId','recipient','authorityEpoch','recoveryEpoch','configRevision','recoveryGeneration','revision','validUntilMs','recoveryHold','domains','allowedKeyVersions','enrolledFingerprints'])||p.mode!=='sensitive-primary-v1'||p.origin!==c.origin||p.ownerId!==c.ownerId||p.recipient!==c.recipient||p.authorityEpoch!==c.authorityEpoch||p.recoveryEpoch!==c.recoveryEpoch||p.configRevision!==c.configRevision||!pos(p.recoveryGeneration)||!pos(p.revision)||!pos(p.validUntilMs)||p.validUntilMs<=now||p.validUntilMs-now>MAX_POLICY_MS||typeof p.recoveryHold!=='boolean')return null;
  if(!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(c.origin)||!opaque(c.ownerId)||!opaque(c.recipient)||!pos(c.authorityEpoch)||!pos(c.recoveryEpoch)||!pos(c.configRevision))return null;
  if(!exact(p.domains,domains)||typeof p.domains.wellness!=='boolean'||typeof p.domains.documents!=='boolean'||!exact(p.allowedKeyVersions,domains)||!versions(p.allowedKeyVersions.wellness)||!versions(p.allowedKeyVersions.documents)||!Array.isArray(p.enrolledFingerprints)||p.enrolledFingerprints.length>8||!p.enrolledFingerprints.every(hex)||new Set(p.enrolledFingerprints).size!==p.enrolledFingerprints.length)return null;
  if((p.domains.wellness||p.domains.documents)&&p.enrolledFingerprints.length===0||p.domains.wellness&&!p.allowedKeyVersions.wellness.length||p.domains.documents&&!p.allowedKeyVersions.documents.length)return null;
  return Object.freeze({mode:'sensitive-primary-v1',origin:c.origin,ownerId:c.ownerId,recipient:c.recipient,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,recoveryGeneration:p.recoveryGeneration,revision:p.revision,validUntilMs:p.validUntilMs,recoveryHold:p.recoveryHold,domains:Object.freeze({wellness:p.domains.wellness,documents:p.domains.documents}),allowedKeyVersions:Object.freeze({wellness:Object.freeze([...p.allowedKeyVersions.wellness]),documents:Object.freeze([...p.allowedKeyVersions.documents])}),enrolledFingerprints:Object.freeze([...p.enrolledFingerprints] as string[])});
 }catch{return null;}
}
const DB_NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const contextKey=(b:ApplicationContext)=>JSON.stringify([b.principal,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
type Capture=Readonly<{issuedMs:number;expiresMs:number;consentRevision:number;selectionRevision:number;mutationEpoch:number;fingerprint:string}>;
export type SensitiveReadAdmission=Readonly<{
 domain:SensitiveDomain;ownerId:string;recipient:string;sessionId:string;recoveryGeneration:number;profileId:string;keyVersions:readonly number[];consentRevision:number;selectionRevision:number;mutationEpoch:number;expiresAtMs:number;
 // For the SAME read transaction only. It is not an independent witness,
 // a mutation reservation, or a substitute for the final current() check.
 readPredicate:Readonly<{sql:string;args:readonly Value[]}>;
 current():Promise<boolean>;
}>;
export type SensitiveMutationAdmission=SensitiveReadAdmission&Readonly<{purpose:SensitiveMutationPurpose;grantId:string;afterPredicate:Readonly<{sql:string;args:readonly Value[]}>;currentAfter():Promise<boolean>}>;
const joins=`FROM pcc_sensitive_stepup g
 JOIN pcc_sensitive_authority a ON a.owner=g.owner AND a.recipient=g.recipient AND a.domain=g.domain AND a.generation=g.generation
 JOIN pcc_sensitive_consent c ON c.owner=g.owner AND c.recipient=g.recipient AND c.domain=g.domain AND c.profile_id=g.profile_id AND c.generation=g.generation AND c.revision=g.consent_revision
 JOIN pcc_sensitive_selection s ON s.owner=g.owner AND s.recipient=g.recipient AND s.domain=g.domain AND s.session_id=g.session_id AND s.profile_id=g.profile_id AND s.generation=g.generation AND s.revision=g.selection_revision AND s.consent_revision=c.revision
 JOIN pcc_sensitive_credential k ON k.owner=g.owner AND k.recipient=g.recipient AND k.fingerprint=g.fingerprint AND k.generation=g.generation
 JOIN pcc_sensitive_challenge h ON h.id=g.challenge_id AND h.owner=g.owner AND h.recipient=g.recipient AND h.domain=g.domain AND h.profile_id=g.profile_id AND h.session_id=g.session_id AND h.generation=g.generation AND h.policy_revision=g.policy_revision AND h.consent_revision=g.consent_revision AND h.selection_revision=g.selection_revision AND h.purpose=g.purpose AND h.fingerprint=g.fingerprint`;
export function createSensitivePrimaryReadAdmission(db:AuthDatabase,rawPolicy:unknown,config:PilotConfig,clock:()=>number=Date.now){
 const p=readSensitivePrimaryPolicy(rawPolicy,config,clock());
 async function admit(initial:ApplicationContext,d:SensitiveDomain,profileId:string,stepUpId:string,purpose:Purpose,resolve:()=>Promise<ApplicationContext|null>,signal:AbortSignal){
  try{
   if(!p||p.recoveryHold||!domain(d)||p.domains[d]!==true||profileId!=='self'||!opaque(stepUpId)||signal.aborted)return null;
   const b=structuredClone(initial),owner=b.principal;
   if(owner.kind!=='owner'||owner.revoked!==false||owner.ownerId!==p.ownerId||owner.subject!==config.subject||b.recipientScope!==p.recipient||b.authorityEpoch!==p.authorityEpoch||b.recoveryEpoch!==p.recoveryEpoch||b.configRevision!==p.configRevision||!opaque(owner.sessionId)||!int(b.requestNowMs)||!pos(b.scopeExpiresAtMs)||b.scopeExpiresAtMs>owner.expiresAtMs)return null;
   const key=contextKey(b),limit=Math.min(b.scopeExpiresAtMs,owner.expiresAtMs,p.validUntilMs);let last=b.requestNowMs;
   const now=()=>{const t=clock();if(signal.aborted||!int(t)||t<last||t>=limit)throw Error('SENSITIVE_UNAVAILABLE');last=t;return t;};
   const fresh=async()=>{now();const next=await resolve(),t=now();return !!next&&contextKey(next)===key&&int(next.requestNowMs)&&next.requestNowMs>=b.requestNowMs&&next.requestNowMs<=t;};
   if(!await fresh())return null;
   const issued=await canonicalIssuedAt(db,b,limit,now);if(issued===null||!await fresh())return null;
   function guard(captured?:Capture){
    const deadline=captured?Math.min(limit,captured.expiresMs):limit,canon=canonicalProductivityGuard(b,deadline,issued!);
    const where=`g.id=? AND g.owner=? AND g.recipient=? AND g.domain=? AND g.profile_id=? AND g.session_id=? AND g.purpose=? AND g.generation=? AND g.policy_revision=? AND g.uv=1 AND g.revoked=0
     AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.policy_revision=g.policy_revision AND a.enabled=1 AND a.reconciled=1
     AND c.kind='self' AND c.read_allowed=1 ${purpose==='import'?'AND c.import_allowed=1':purpose==='write'||purpose==='delete'||purpose==='key-recovery'?'AND c.write_allowed=1':''} AND c.revoked=0 AND c.issued_ms<=g.issued_ms AND c.issued_ms<=${DB_NOW} AND c.expires_ms>${DB_NOW}
     AND s.revoked=0 AND s.expires_ms>${DB_NOW} AND k.revoked=0 AND k.fingerprint IN(${p!.enrolledFingerprints.map(()=>'?').join(',')})
     AND h.consumed_ms=g.issued_ms AND h.issued_ms<=h.consumed_ms AND h.consumed_ms<h.expires_ms
     AND h.issued_ms>=? AND g.issued_ms<=${DB_NOW} AND g.expires_ms>${DB_NOW} AND g.expires_ms<=? AND g.expires_ms<=c.expires_ms AND g.expires_ms<=s.expires_ms AND g.expires_ms-g.issued_ms BETWEEN 1 AND ${purpose==='delete'||purpose==='key-recovery'?120000:MAX_READ_GRANT_MS}
     AND (${canon.sql})`;
    const args:Value[]=[stepUpId,p!.ownerId,p!.recipient,d,profileId,owner.sessionId,purpose,p!.recoveryGeneration,p!.revision,p!.authorityEpoch,p!.recoveryEpoch,p!.configRevision,...p!.enrolledFingerprints,issued!,deadline,...canon.args];
    const fixed=captured?' AND g.issued_ms=? AND g.expires_ms=? AND g.consent_revision=? AND g.selection_revision=? AND a.mutation_epoch=? AND g.fingerprint=?':'';
    if(captured)args.push(captured.issuedMs,captured.expiresMs,captured.consentRevision,captured.selectionRevision,captured.mutationEpoch,captured.fingerprint);
    if(args.length>100)throw Error('SENSITIVE_UNAVAILABLE');
    return Object.freeze({where:where+fixed,args:Object.freeze(args)});
   }
   async function one(sql:string,args:readonly Value[]){
    now();const out=await db.batch([db.prepare(sql).bind(...args)]);now();
    if(out.length!==1||out[0]?.success!==true||!Array.isArray(out[0].results)||out[0].results.length!==1)return null;
    return out[0].results[0];
   }
   const initialGuard=guard(),r=await one('SELECT g.issued_ms AS issuedMs,g.expires_ms AS expiresMs,g.consent_revision AS consentRevision,g.selection_revision AS selectionRevision,a.mutation_epoch AS mutationEpoch,g.fingerprint AS fingerprint '+joins+' WHERE '+initialGuard.where,initialGuard.args);
   if(!exact(r,['issuedMs','expiresMs','consentRevision','selectionRevision','mutationEpoch','fingerprint'])||!int(r.issuedMs)||r.issuedMs>now()||!pos(r.expiresMs)||r.expiresMs<=now()||r.expiresMs>limit||r.expiresMs-r.issuedMs>MAX_READ_GRANT_MS||!pos(r.consentRevision)||!pos(r.selectionRevision)||!int(r.mutationEpoch)||!hex(r.fingerprint)||!p.enrolledFingerprints.includes(r.fingerprint))return null;
   const captured:Capture=Object.freeze({issuedMs:r.issuedMs,expiresMs:r.expiresMs,consentRevision:r.consentRevision,selectionRevision:r.selectionRevision,mutationEpoch:r.mutationEpoch,fingerprint:r.fingerprint});
   const fixed=guard(captured),readPredicate=Object.freeze({sql:'EXISTS(SELECT 1 '+joins+' WHERE '+fixed.where+')',args:fixed.args});
   // Once a captured request loses any scope or verification, it is terminally
   // retired. A new request must independently establish its own admission.
   let retired=false;
   async function current(){
    if(retired)return false;
    try{
     if(now()>=captured.expiresMs||!await fresh())throw Error('SENSITIVE_UNAVAILABLE');
     const row=await one('SELECT 1 AS admitted WHERE '+readPredicate.sql,readPredicate.args);
     if(!exact(row,['admitted'])||row.admitted!==1||now()>=captured.expiresMs||!await fresh()||retired)throw Error('SENSITIVE_UNAVAILABLE');
     return true;
    }catch{retired=true;return false;}
   }
   if(!await current())return null;
   if(captured.mutationEpoch>=Number.MAX_SAFE_INTEGER)return null;
   const next=guard({...captured,mutationEpoch:captured.mutationEpoch+1}),afterPredicate=Object.freeze({sql:'EXISTS(SELECT 1 '+joins+' WHERE '+next.where+')',args:next.args});
   let postRetired=false;
   async function currentAfter(){try{if(postRetired||now()>=captured.expiresMs||!await fresh())throw Error('SENSITIVE_UNAVAILABLE');const row=await one('SELECT 1 AS admitted WHERE '+afterPredicate.sql,afterPredicate.args);if(!exact(row,['admitted'])||row.admitted!==1||now()>=captured.expiresMs||!await fresh()||postRetired)throw Error('SENSITIVE_UNAVAILABLE');return true;}catch{postRetired=true;return false;}}
   return Object.freeze({purpose,grantId:stepUpId,afterPredicate,currentAfter,domain:d,ownerId:p.ownerId,recipient:p.recipient,sessionId:owner.sessionId,recoveryGeneration:p.recoveryGeneration,profileId,keyVersions:p.allowedKeyVersions[d],consentRevision:captured.consentRevision,selectionRevision:captured.selectionRevision,mutationEpoch:captured.mutationEpoch,expiresAtMs:captured.expiresMs,readPredicate,current});
  }catch{return null;}
 }
 async function admitRead(initial:ApplicationContext,d:SensitiveDomain,profileId:string,stepUpId:string,resolve:()=>Promise<ApplicationContext|null>,signal:AbortSignal):Promise<SensitiveReadAdmission|null>{
  const a=await admit(initial,d,profileId,stepUpId,'read',resolve,signal);
  if(!a)return null;
  const {purpose:_,grantId:__,afterPredicate:___,currentAfter:____,...read}=a;
  return Object.freeze(read);
 }
 async function admitMutation(request:Request,initial:ApplicationContext,d:SensitiveDomain,profileId:string,stepUpId:string,purpose:SensitiveMutationPurpose,resolve:()=>Promise<ApplicationContext|null>,signal:AbortSignal):Promise<SensitiveMutationAdmission|null>{
  if(!['write','import','delete','key-recovery'].includes(purpose)||purpose==='import'&&d!=='wellness'||request.method!=='POST'&&request.method!=='PATCH'&&request.method!=='DELETE'||new URL(request.url).origin!==config.origin||request.headers.get('Origin')!==config.origin||request.headers.get('X-CSRF-Token')!==initial.principal.csrf||initial.principal.csrf.length<32||!['same-origin','none',null].includes(request.headers.get('Sec-Fetch-Site'))||request.signal.aborted||signal.aborted)return null;
  const a=await admit(initial,d,profileId,stepUpId,purpose,resolve,AbortSignal.any([signal,request.signal]));
  return a&&a.purpose!=='read'?Object.freeze({...a,purpose:a.purpose}):null;
 }
 return Object.freeze({admitRead,admitMutation});
}
