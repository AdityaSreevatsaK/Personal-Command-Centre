// Owner-attended one-use registration AND explicit initial self-consent.
// No implicit delegation, no HF-only bootstrap, no runtime enablement.
// External bootstrap plan is a narrowly scoped temporary secret, not browser input.
import type {ApplicationContext} from './application';
import type {PilotConfig} from '../auth/pilot-readiness';
import type {AuthDatabase} from '../auth/auth-storage';
import {canonicalIssuedAt,canonicalProductivityGuard} from './productivity-canonical-guard';
import {encode64,newSensitiveChallenge,sensitiveChallengeHash,sensitiveUserHandle,verifySensitiveRegistration} from './sensitive-webauthn';
import type {SensitiveDomain} from './sensitive-primary-read-admission';
type V=string|number|null;
const NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const id=()=>encode64(crypto.getRandomValues(new Uint8Array(32)));
const digest=async(x:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),v=>v.toString(16).padStart(2,'0')).join('');
const scope=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
type Plan=Readonly<{mode:'sensitive-enrolment-v1';origin:string;owner:string;recipient:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;generation:number;policyRevision:number;domain:SensitiveDomain;profileId:'self';ticketHash:string;validUntilMs:number;consentUntilMs:number;write:boolean;import:boolean}>;
function plan(raw:unknown,c:PilotConfig,now:number):Plan|null{
 try{
  if(c.mode!=='owner-read-only'||typeof raw!=='string'||raw.length>2048)return null;
  const p:unknown=JSON.parse(raw);
  if(!exact(p,['mode','origin','owner','recipient','authorityEpoch','recoveryEpoch','configRevision','generation','policyRevision','domain','profileId','ticketHash','validUntilMs','consentUntilMs','write','import'])||p.mode!=='sensitive-enrolment-v1'||p.origin!==c.origin||p.owner!==c.ownerId||p.recipient!==c.recipient||p.authorityEpoch!==c.authorityEpoch||p.recoveryEpoch!==c.recoveryEpoch||p.configRevision!==c.configRevision||!positive(p.generation)||!positive(p.policyRevision)||!(p.domain==='wellness'||p.domain==='documents')||p.profileId!=='self'||!hex(p.ticketHash)||!positive(p.validUntilMs)||p.validUntilMs<=now||p.validUntilMs-now>600000||!positive(p.consentUntilMs)||p.consentUntilMs<=p.validUntilMs||p.consentUntilMs-now>90*86400000||typeof p.write!=='boolean'||typeof p.import!=='boolean'||p.import&&(!p.write||p.domain!=='wellness')||!opaque(c.ownerId)||!opaque(c.recipient))return null;
  return Object.freeze({...p}) as Plan;
 }catch{return null;}
}
export function createSensitiveEnrolment(db:AuthDatabase,rawPlan:unknown,config:PilotConfig,clock:()=>number=Date.now){
 async function prepare(request:Request,initial:ApplicationContext,ticket:string,consent:unknown,resolve:()=>Promise<ApplicationContext|null>){
  const p=plan(rawPlan,config,clock()),b=structuredClone(initial),o=b.principal;
  if(!p||!exact(consent,['domain','profileId','read','write','import','expiresAtMs','accept'])||consent.domain!==p.domain||consent.profileId!=='self'||consent.read!==true||consent.write!==p.write||consent.import!==p.import||consent.expiresAtMs!==p.consentUntilMs||consent.accept!==true||request.method!=='POST'||new URL(request.url).origin!==p.origin||request.headers.get('Origin')!==p.origin||request.headers.get('X-CSRF-Token')!==o.csrf||o.csrf.length<32||!['same-origin','none',null].includes(request.headers.get('Sec-Fetch-Site'))||o.kind!=='owner'||o.revoked!==false||o.ownerId!==p.owner||o.subject!==config.subject||b.recipientScope!==p.recipient||b.authorityEpoch!==p.authorityEpoch||b.recoveryEpoch!==p.recoveryEpoch||b.configRevision!==p.configRevision||await sensitiveChallengeHash(ticket)!==p.ticketHash)return null;
  const deadline=Math.min(p.validUntilMs,b.scopeExpiresAtMs,o.expiresAtMs),key=scope(b);let last=b.requestNowMs;
  const now=()=>{const n=clock();if(request.signal.aborted||!positive(n)||n<last||n>=deadline)throw Error('SENSITIVE_UNAVAILABLE');last=n;return n;};
  const fresh=async()=>{now();const next=await resolve(),n=now();return !!next&&scope(next)===key&&next.requestNowMs>=b.requestNowMs&&next.requestNowMs<=n;};
  if(!await fresh())return null;const issued=await canonicalIssuedAt(db,b,deadline,now);if(issued===null||!await fresh())return null;
  const canonical=canonicalProductivityGuard(b,deadline,issued);
  // Bootstrap only into disabled, externally reconciled, empty domain.
  const auth="EXISTS(SELECT 1 FROM pcc_sensitive_authority WHERE owner=? AND recipient=? AND domain=? AND generation=? AND policy_revision=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=0 AND reconciled=1 AND mutation_epoch=0)";
  const authArgs:V[]=[p.owner,p.recipient,p.domain,p.generation,p.policyRevision,p.authorityEpoch,p.recoveryEpoch,p.configRevision];
  const empty="NOT EXISTS(SELECT 1 FROM pcc_sensitive_consent WHERE owner=? AND recipient=? AND domain=?)";
  const pre=auth+' AND '+empty+' AND '+canonical.sql,preArgs=[...authArgs,p.owner,p.recipient,p.domain,...canonical.args];
  const planDigest=await digest(JSON.stringify(p));
  const stmt=(sql:string,args:readonly V[]=[])=>{if(args.length>100)throw Error('SENSITIVE_UNAVAILABLE');return db.prepare(sql).bind(...args);};
  async function one(sql:string,args:readonly V[]){now();const r=await db.batch([stmt(sql,args)]);now();return r.length===1&&r[0]?.success===true&&r[0].results?.length===1?r[0].results[0]:null;}
  return {p,b,o,deadline,now,fresh,stmt,one,pre,preArgs,auth,authArgs,canonical,planDigest};
 }
 // Implementation uses a single INSERT SELECT, with no mutation if preflight fails.
 async function reserve(request:Request,b:ApplicationContext,ticket:string,consent:unknown,resolve:()=>Promise<ApplicationContext|null>){
  try{
   const v=await prepare(request,b,ticket,consent,resolve);if(!v)return null;const p=v.p,ch=await newSensitiveChallenge(),challengeId=id(),at=v.now(),expiry=Math.min(at+120000,v.deadline);if(expiry<=at||!await v.fresh())return null;
   const out=await db.batch([v.stmt('INSERT INTO pcc_sensitive_enrolment SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL WHERE '+v.pre+' AND '+NOW+'>=? AND '+NOW+'<?',[p.ticketHash,ch.hash,challengeId,p.owner,p.recipient,p.domain,p.profileId,v.o.sessionId,p.generation,p.policyRevision,v.planDigest,at,expiry,...v.preArgs,at,expiry])]);
   if(out.length!==1||out[0]?.success!==true||out[0].meta?.changes!==1||!await v.fresh())return null;
   return Object.freeze({challengeId,challenge:ch.challenge,rpId:new URL(p.origin).hostname,userId:await sensitiveUserHandle(p.owner,p.recipient),userVerification:'required' as const,attestation:'none' as const,alg:-7,expiresAtMs:expiry});
  }catch{return null;}
 }
 async function finish(request:Request,b:ApplicationContext,ticket:string,consent:unknown,challengeId:string,response:unknown,resolve:()=>Promise<ApplicationContext|null>){
  try{
   if(!opaque(challengeId)||challengeId.length!==43)return null;const v=await prepare(request,b,ticket,consent,resolve);if(!v)return null;
   const p=v.p,where='ticket_hash=? AND challenge_id=? AND owner=? AND recipient=? AND domain=? AND profile_id=? AND session_id=? AND generation=? AND policy_revision=? AND plan_digest=? AND consumed_ms IS NULL AND '+NOW+'<expires_ms',args:V[]=[p.ticketHash,challengeId,p.owner,p.recipient,p.domain,p.profileId,v.o.sessionId,p.generation,p.policyRevision,v.planDigest];
   const r=await v.one('SELECT challenge_hash AS hash,issued_ms AS issued,expires_ms AS expiry FROM pcc_sensitive_enrolment WHERE '+where+' AND '+v.pre,[...args,...v.preArgs]);
   if(!exact(r,['hash','issued','expiry'])||!hex(r.hash)||!positive(r.issued)||!positive(r.expiry)||r.expiry-r.issued>120000||!await v.fresh())return null;
   const credential=await verifySensitiveRegistration(p.origin,r.hash,response);if(!credential||!await v.fresh())return null;
   const at=v.now(),batchId=id();if(at>=r.expiry||at<r.issued)return null;
   const pre=v.pre+' AND EXISTS(SELECT 1 FROM pcc_sensitive_enrolment WHERE '+where+' AND challenge_hash=? AND issued_ms=? AND expires_ms=?)',preArgs=[...v.preArgs,...args,r.hash,r.issued,r.expiry];
   const post=v.auth+' AND '+v.canonical.sql+" AND EXISTS(SELECT 1 FROM pcc_sensitive_enrolment e JOIN pcc_sensitive_credential k ON k.owner=e.owner AND k.recipient=e.recipient AND k.generation=e.generation AND k.fingerprint=e.fingerprint JOIN pcc_sensitive_consent c ON c.owner=e.owner AND c.recipient=e.recipient AND c.domain=e.domain AND c.profile_id=e.profile_id AND c.generation=e.generation WHERE e.ticket_hash=? AND e.challenge_id=? AND e.consumed_ms=? AND e.fingerprint=? AND k.credential_id=? AND k.public_key_cose=? AND k.sign_count=? AND k.revoked=0 AND c.revision=1 AND c.kind='self' AND c.ceremony_ref=e.challenge_id AND c.issued_ms=? AND c.expires_ms=? AND c.read_allowed=1 AND c.write_allowed=? AND c.import_allowed=? AND c.revoked=0)";
   const postArgs:V[]=[...v.authArgs,...v.canonical.args,p.ticketHash,challengeId,at,credential.fingerprint,credential.id,credential.publicKey,credential.counter,at,p.consentUntilMs,p.write?1:0,p.import?1:0];
   const batch=[
    v.stmt('INSERT INTO pcc_sensitive_batch_guard VALUES(?,CASE WHEN '+pre+' THEN 1 ELSE 0 END)',[batchId,...preArgs]),
    v.stmt('INSERT INTO pcc_sensitive_credential VALUES(?,?,?,?,?,?,0,?)',[p.owner,p.recipient,credential.fingerprint,p.generation,credential.publicKey,credential.counter,credential.id]),
    v.stmt("INSERT INTO pcc_sensitive_consent VALUES(?,?,?,?,?,1,'self',?,?,?,1,?,?,0)",[p.owner,p.recipient,p.domain,p.profileId,p.generation,challengeId,at,p.consentUntilMs,p.write?1:0,p.import?1:0]),
    v.stmt('UPDATE pcc_sensitive_enrolment SET consumed_ms=?,fingerprint=? WHERE '+where,[at,credential.fingerprint,...args]),
    v.stmt('UPDATE pcc_sensitive_batch_guard SET passed=CASE WHEN '+post+' THEN 1 ELSE 0 END WHERE id=?',[...postArgs,batchId]),
    v.stmt('DELETE FROM pcc_sensitive_batch_guard WHERE id=?',[batchId])
   ];
   const out=await db.batch(batch);if(out.length!==batch.length||out.some(x=>x.success!==true||x.meta?.changes!==1)||!await v.fresh())return null;
   const final=await v.one('SELECT 1 AS ok WHERE '+post,postArgs);
   return exact(final,['ok'])&&final.ok===1&&await v.fresh()?Object.freeze({fingerprint:credential.fingerprint,consentRevision:1,domain:p.domain,profileId:p.profileId,enabled:false as const}):null;
  }catch{return null;}
 }
 return Object.freeze({begin:reserve,finish});
}
