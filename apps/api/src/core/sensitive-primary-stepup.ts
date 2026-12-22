// Actual shared D1 step-up issuer. Uses the maintained verifier, not a client
// UV claim or independent-proof echo. Enrollment and initial consent remain
// separate owner-attended operations; absent approved records always deny.
import type {ApplicationContext} from './application';
import type {PilotConfig} from '../auth/pilot-readiness';
import type {AuthDatabase} from '../auth/auth-storage';
import {canonicalProductivityGuard,canonicalIssuedAt} from './productivity-canonical-guard';
import {readSensitivePrimaryPolicy,type SensitiveDomain} from './sensitive-primary-read-admission';
import {newSensitiveChallenge,encode64,sensitiveUserHandle,verifySensitiveAssertion} from './sensitive-webauthn';
type Value=string|number|null;
type Purpose='read'|'write'|'import'|'delete'|'consent'|'key-recovery';
type Pred={sql:string;args:Value[]};
const DB_NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const num=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const positive=(x:unknown):x is number=>num(x)&&x>0;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=()=>encode64(crypto.getRandomValues(new Uint8Array(32)));
const purposeOK=(x:unknown):x is Purpose=>typeof x==='string'&&['read','write','import','delete','consent','key-recovery'].includes(x);
const contextKey=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
const scopeFrom=`FROM pcc_sensitive_authority a
 JOIN pcc_sensitive_consent c ON c.owner=a.owner AND c.recipient=a.recipient AND c.domain=a.domain AND c.generation=a.generation
 JOIN pcc_sensitive_selection s ON s.owner=c.owner AND s.recipient=c.recipient AND s.domain=c.domain AND s.profile_id=c.profile_id AND s.generation=c.generation AND s.consent_revision=c.revision
 JOIN pcc_sensitive_credential k ON k.owner=a.owner AND k.recipient=a.recipient AND k.generation=a.generation`;
const columns='a.mutation_epoch AS mutationEpoch,c.revision AS consentRevision,s.revision AS selectionRevision,c.expires_ms AS consentExpiry,s.expires_ms AS selectionExpiry,k.credential_id AS credentialId,k.public_key_cose AS publicKey,k.sign_count AS counter';
type Snapshot={mutationEpoch:number;consentRevision:number;selectionRevision:number;consentExpiry:number;selectionExpiry:number;credentialId:string;publicKey:string;counter:number};
function snapshot(x:unknown):Snapshot|null{
 if(!obj(x)||!num(x.mutationEpoch)||!positive(x.consentRevision)||!positive(x.selectionRevision)||!positive(x.consentExpiry)||!positive(x.selectionExpiry)||typeof x.credentialId!=='string'||typeof x.publicKey!=='string'||!num(x.counter)||x.counter>4294967295)return null;
 return {mutationEpoch:x.mutationEpoch,consentRevision:x.consentRevision,selectionRevision:x.selectionRevision,consentExpiry:x.consentExpiry,selectionExpiry:x.selectionExpiry,credentialId:x.credentialId,publicKey:x.publicKey,counter:x.counter};
}
export function createSensitivePrimaryStepup(db:AuthDatabase,rawPolicy:unknown,config:PilotConfig,clock:()=>number=Date.now){
 async function context(request:Request,initial:ApplicationContext,d:SensitiveDomain,profile:string,fingerprint:string,purpose:Purpose,resolve:()=>Promise<ApplicationContext|null>){
  const p=readSensitivePrimaryPolicy(rawPolicy,config,clock()),b=structuredClone(initial),o=b.principal;
  if(!p||p.recoveryHold||(d!=='wellness'&&d!=='documents')||!p.domains[d]||profile!=='self'||!hex(fingerprint)||!p.enrolledFingerprints.includes(fingerprint)||!purposeOK(purpose)||(purpose==='import'&&d!=='wellness')||request.method!=='POST'||new URL(request.url).origin!==p.origin||request.headers.get('Origin')!==p.origin||request.headers.get('X-CSRF-Token')!==o.csrf||o.csrf.length<32||!['same-origin','none',null].includes(request.headers.get('Sec-Fetch-Site'))||request.signal.aborted||o.kind!=='owner'||o.revoked!==false||o.ownerId!==p.ownerId||o.subject!==config.subject||b.recipientScope!==p.recipient||b.authorityEpoch!==p.authorityEpoch||b.recoveryEpoch!==p.recoveryEpoch||b.configRevision!==p.configRevision)return null;
  const deadline=Math.min(p.validUntilMs,b.scopeExpiresAtMs,o.expiresAtMs),key=contextKey(b);let last=b.requestNowMs;
  const now=()=>{const n=clock();if(request.signal.aborted||!num(n)||n<last||n>=deadline)throw Error('SENSITIVE_UNAVAILABLE');last=n;return n;};
  const fresh=async()=>{now();const c=await resolve(),n=now();return !!c&&contextKey(c)===key&&c.requestNowMs>=b.requestNowMs&&c.requestNowMs<=n;};
  if(!await fresh())return null;const issued=await canonicalIssuedAt(db,b,deadline,now);if(issued===null||!await fresh())return null;
  const canonical=()=>canonicalProductivityGuard(b,deadline,issued);
  const condition=(s?:Snapshot,counter=s?.counter):Pred=>{
   const c=canonical(),cap=purpose==='import'?' AND c.import_allowed=1':purpose==='write'||purpose==='delete'||purpose==='key-recovery'?' AND c.write_allowed=1':'';
   let sql=`a.owner=? AND a.recipient=? AND a.domain=? AND a.generation=? AND a.policy_revision=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.enabled=1 AND a.reconciled=1 AND c.profile_id=? AND c.kind='self' AND c.read_allowed=1 AND c.revoked=0 AND c.issued_ms<=${DB_NOW} AND c.expires_ms>${DB_NOW} AND s.session_id=? AND s.revoked=0 AND s.expires_ms>${DB_NOW} AND k.fingerprint=? AND k.revoked=0${cap} AND (${c.sql})`;
   const args:Value[]=[p.ownerId,p.recipient,d,p.recoveryGeneration,p.revision,p.authorityEpoch,p.recoveryEpoch,p.configRevision,profile,o.sessionId,fingerprint,...c.args];
   if(s){sql+=' AND a.mutation_epoch=? AND c.revision=? AND s.revision=? AND c.expires_ms=? AND s.expires_ms=? AND k.credential_id=? AND k.public_key_cose=? AND k.sign_count=?';args.push(s.mutationEpoch,s.consentRevision,s.selectionRevision,s.consentExpiry,s.selectionExpiry,s.credentialId,s.publicKey,counter!);}
   return {sql,args};
  };
  const stmt=(sql:string,args:readonly Value[]=[])=>{if(args.length>100)throw Error('SENSITIVE_UNAVAILABLE');return db.prepare(sql).bind(...args);};
  async function row(sql:string,args:readonly Value[]){now();const r=await db.batch([stmt(sql,args)]);now();return r.length===1&&r[0]?.success===true&&r[0].results?.length===1?r[0].results[0]:null;}
  return {p,b,o,deadline,now,fresh,canonical,condition,stmt,row};
 }
 async function begin(request:Request,b:ApplicationContext,d:SensitiveDomain,profile:string,fingerprint:string,purpose:Purpose,resolve:()=>Promise<ApplicationContext|null>){
  try{
   const v=await context(request,b,d,profile,fingerprint,purpose,resolve);if(!v)return null;
   const g=v.condition(),s=snapshot(await v.row('SELECT '+columns+' '+scopeFrom+' WHERE '+g.sql,g.args));if(!s||!await v.fresh())return null;
   const ch=await newSensitiveChallenge(),challengeId=id(),at=v.now(),expiresAtMs=Math.min(at+120000,v.deadline,s.consentExpiry,s.selectionExpiry),p=v.p,q=v.condition(s);
   if(expiresAtMs<=at)return null;
   const result=await db.batch([v.stmt(`INSERT INTO pcc_sensitive_challenge(id,challenge_hash,owner,recipient,domain,profile_id,session_id,generation,policy_revision,consent_revision,selection_revision,purpose,issued_ms,expires_ms,consumed_ms,fingerprint)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,? ${scopeFrom} WHERE ${q.sql} AND ${DB_NOW}>=? AND ${DB_NOW}<? AND (SELECT COUNT(*) FROM pcc_sensitive_challenge WHERE owner=? AND recipient=? AND session_id=? AND consumed_ms IS NULL AND expires_ms>${DB_NOW})<4`,[challengeId,ch.hash,p.ownerId,p.recipient,d,profile,v.o.sessionId,p.recoveryGeneration,p.revision,s.consentRevision,s.selectionRevision,purpose,at,expiresAtMs,fingerprint,...q.args,at,expiresAtMs,p.ownerId,p.recipient,v.o.sessionId])]);
   if(result.length!==1||result[0]?.success!==true||result[0].meta?.changes!==1||v.now()>=expiresAtMs||!await v.fresh())return null;
   return Object.freeze({challengeId,challenge:ch.challenge,rpId:new URL(p.origin).hostname,credentialId:s.credentialId,expiresAtMs,userVerification:'required' as const});
  }catch{return null;}
 }
 async function finish(request:Request,b:ApplicationContext,d:SensitiveDomain,profile:string,fingerprint:string,purpose:Purpose,challengeId:string,assertion:unknown,resolve:()=>Promise<ApplicationContext|null>){
  try{
   if(!opaque(challengeId)||challengeId.length!==43)return null;
   const v=await context(request,b,d,profile,fingerprint,purpose,resolve);if(!v)return null;
   const p=v.p,g=v.condition(),join=scopeFrom+' JOIN pcc_sensitive_challenge h ON h.owner=c.owner AND h.recipient=c.recipient AND h.domain=c.domain AND h.profile_id=c.profile_id AND h.session_id=s.session_id AND h.generation=a.generation AND h.policy_revision=a.policy_revision AND h.consent_revision=c.revision AND h.selection_revision=s.revision AND h.fingerprint=k.fingerprint';
   const hsql="h.id=? AND h.purpose=? AND h.consumed_ms IS NULL AND h.issued_ms<= "+DB_NOW+" AND h.expires_ms>"+DB_NOW;
   const r=await v.row('SELECT '+columns+',h.challenge_hash AS hash,h.issued_ms AS issued,h.expires_ms AS expiry '+join+' WHERE '+g.sql+' AND '+hsql,[...g.args,challengeId,purpose]),s=snapshot(r);
   if(!s||!obj(r)||!hex(r.hash)||!num(r.issued)||!positive(r.expiry)||r.expiry-r.issued>120000||v.now()>=r.expiry||!await v.fresh())return null;
   const next=await verifySensitiveAssertion(p.origin,r.hash,await sensitiveUserHandle(p.ownerId,p.recipient),{id:s.credentialId,publicKey:s.publicKey,fingerprint,counter:s.counter},assertion);
   if(next===null||!await v.fresh())return null;
   const at=v.now(),expiresAtMs=Math.min(v.deadline,s.consentExpiry,s.selectionExpiry,at+(['delete','consent','key-recovery'].includes(purpose)?120000:600000)),grantId=id(),batchId=id(),q=v.condition(s);
   if(at>=r.expiry||expiresAtMs<=at)return null;
   const exactChallenge=hsql+' AND h.challenge_hash=? AND h.issued_ms=? AND h.expires_ms=? AND h.issued_ms<=? AND h.expires_ms>? AND '+DB_NOW+'>=?';
   const cargs:Value[]=[challengeId,purpose,r.hash,r.issued,r.expiry,at,at,at],pre='EXISTS(SELECT 1 '+join+' WHERE '+q.sql+' AND '+exactChallenge+')';
   const updated=v.condition(s,next),post='EXISTS(SELECT 1 '+join+' JOIN pcc_sensitive_stepup u ON u.challenge_id=h.id AND u.owner=h.owner AND u.recipient=h.recipient AND u.domain=h.domain AND u.profile_id=h.profile_id AND u.session_id=h.session_id AND u.generation=h.generation AND u.policy_revision=h.policy_revision AND u.consent_revision=h.consent_revision AND u.selection_revision=h.selection_revision AND u.fingerprint=h.fingerprint AND u.purpose=h.purpose WHERE '+updated.sql+' AND h.id=? AND h.challenge_hash=? AND h.consumed_ms=? AND u.id=? AND u.issued_ms=? AND u.expires_ms=? AND u.uv=1 AND u.revoked=0 AND '+DB_NOW+'<u.expires_ms)';
   const postArgs:Value[]=[...updated.args,challengeId,r.hash,at,grantId,at,expiresAtMs];
   const batch=[
    v.stmt('INSERT INTO pcc_sensitive_batch_guard VALUES(?,CASE WHEN '+pre+' THEN 1 ELSE 0 END)',[batchId,...q.args,...cargs]),
    v.stmt('UPDATE pcc_sensitive_credential SET sign_count=? WHERE owner=? AND recipient=? AND fingerprint=? AND generation=? AND sign_count=? AND credential_id=? AND public_key_cose=? AND revoked=0',[next,p.ownerId,p.recipient,fingerprint,p.recoveryGeneration,s.counter,s.credentialId,s.publicKey]),
    v.stmt('UPDATE pcc_sensitive_challenge SET consumed_ms=? WHERE id=? AND challenge_hash=? AND consumed_ms IS NULL AND expires_ms>?',[at,challengeId,r.hash,at]),
    v.stmt('INSERT INTO pcc_sensitive_stepup VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)',[grantId,challengeId,p.ownerId,p.recipient,d,profile,v.o.sessionId,p.recoveryGeneration,p.revision,s.consentRevision,s.selectionRevision,fingerprint,purpose,1,at,expiresAtMs]),
    v.stmt('UPDATE pcc_sensitive_batch_guard SET passed=CASE WHEN '+post+' THEN 1 ELSE 0 END WHERE id=?',[...postArgs,batchId]),
    v.stmt('DELETE FROM pcc_sensitive_batch_guard WHERE id=?',[batchId])
   ];
   const out=await db.batch(batch);if(out.length!==batch.length||out.some(x=>x.success!==true||x.meta?.changes!==1)||!await v.fresh())return null;
   const retained=await v.row('SELECT 1 AS ok WHERE '+post,postArgs);
   return obj(retained)&&retained.ok===1&&v.now()<expiresAtMs&&await v.fresh()?Object.freeze({grantId,expiresAtMs,domain:d,profileId:profile,purpose}):null;
  }catch{return null;}
 }
 // A fresh verified consent-purpose grant may revoke existing consent. It
 // never issues initial self-consent or delegated consent; those require their
 // separately verified ceremony and explicit owner review.
 async function revokeConsent(request:Request,b:ApplicationContext,d:SensitiveDomain,profile:string,fingerprint:string,grantId:string,resolve:()=>Promise<ApplicationContext|null>){
  try{
   if(!opaque(grantId)||grantId.length!==43)return false;
   const v=await context(request,b,d,profile,fingerprint,'consent',resolve);if(!v)return false;
   const p=v.p,g=v.condition(),join=scopeFrom+" JOIN pcc_sensitive_stepup u ON u.owner=c.owner AND u.recipient=c.recipient AND u.domain=c.domain AND u.profile_id=c.profile_id AND u.session_id=s.session_id AND u.generation=a.generation AND u.policy_revision=a.policy_revision AND u.consent_revision=c.revision AND u.selection_revision=s.revision AND u.fingerprint=k.fingerprint JOIN pcc_sensitive_challenge h ON h.id=u.challenge_id AND h.owner=u.owner AND h.recipient=u.recipient AND h.domain=u.domain AND h.profile_id=u.profile_id AND h.session_id=u.session_id AND h.generation=u.generation AND h.policy_revision=u.policy_revision AND h.consent_revision=u.consent_revision AND h.selection_revision=u.selection_revision AND h.fingerprint=u.fingerprint AND h.purpose=u.purpose";
   const freshGrant="u.id=? AND u.purpose='consent' AND u.uv=1 AND u.revoked=0 AND h.consumed_ms=u.issued_ms AND h.issued_ms<=h.consumed_ms AND h.consumed_ms<h.expires_ms AND u.issued_ms<="+DB_NOW+" AND u.expires_ms>"+DB_NOW+" AND u.expires_ms-u.issued_ms BETWEEN 1 AND 120000";
   const captured=snapshot(await v.row('SELECT '+columns+' '+join+' WHERE '+g.sql+' AND '+freshGrant,[...g.args,grantId]));
   if(!captured||captured.consentRevision>=Number.MAX_SAFE_INTEGER||captured.mutationEpoch>=Number.MAX_SAFE_INTEGER||!await v.fresh())return false;
   const fixed=v.condition(captured),pre='EXISTS(SELECT 1 '+join+' WHERE '+fixed.sql+' AND '+freshGrant+')',canon=v.canonical(),batchId=id();
   const post="EXISTS(SELECT 1 FROM pcc_sensitive_consent c JOIN pcc_sensitive_authority a ON a.owner=c.owner AND a.recipient=c.recipient AND a.domain=c.domain AND a.generation=c.generation JOIN pcc_sensitive_stepup u ON u.owner=c.owner AND u.recipient=c.recipient AND u.domain=c.domain AND u.profile_id=c.profile_id AND u.generation=c.generation WHERE c.owner=? AND c.recipient=? AND c.domain=? AND c.profile_id=? AND c.generation=? AND c.revision=? AND c.revoked=1 AND a.policy_revision=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.enabled=1 AND a.reconciled=1 AND a.mutation_epoch=? AND u.id=? AND u.revoked=1 AND ("+canon.sql+"))";
   const args:Value[]=[p.ownerId,p.recipient,d,profile,p.recoveryGeneration,captured.consentRevision+1,p.revision,p.authorityEpoch,p.recoveryEpoch,p.configRevision,captured.mutationEpoch+1,grantId,...canon.args];
   const batch=[
    v.stmt('INSERT INTO pcc_sensitive_batch_guard VALUES(?,CASE WHEN '+pre+' THEN 1 ELSE 0 END)',[batchId,...fixed.args,grantId]),
    v.stmt('UPDATE pcc_sensitive_consent SET revoked=1,revision=revision+1 WHERE owner=? AND recipient=? AND domain=? AND profile_id=? AND generation=? AND revision=? AND revoked=0',[p.ownerId,p.recipient,d,profile,p.recoveryGeneration,captured.consentRevision]),
    v.stmt('UPDATE pcc_sensitive_authority SET mutation_epoch=mutation_epoch+1 WHERE owner=? AND recipient=? AND domain=? AND generation=? AND mutation_epoch=?',[p.ownerId,p.recipient,d,p.recoveryGeneration,captured.mutationEpoch]),
    v.stmt('UPDATE pcc_sensitive_stepup SET revoked=1 WHERE id=? AND purpose=\'consent\' AND revoked=0',[grantId]),
    v.stmt('UPDATE pcc_sensitive_batch_guard SET passed=CASE WHEN '+post+' THEN 1 ELSE 0 END WHERE id=?',[...args,batchId]),
    v.stmt('DELETE FROM pcc_sensitive_batch_guard WHERE id=?',[batchId])
   ];
   const out=await db.batch(batch);if(out.length!==batch.length||out.some(x=>x.success!==true||x.meta?.changes!==1)||!await v.fresh())return false;
   const final=await v.row('SELECT 1 AS ok WHERE '+post,args);return obj(final)&&final.ok===1&&await v.fresh();
  }catch{return false;}
 }
 return Object.freeze({begin,finish,revokeConsent});
}
