// Explicit profile selection is not consent or a step-up. Existing approved
// consent must match the current authority. Switching invalidates old grants.
import type {ApplicationContext} from './application';
import type {PilotConfig} from '../auth/pilot-readiness';
import type {AuthDatabase} from '../auth/auth-storage';
import {canonicalIssuedAt,canonicalProductivityGuard} from './productivity-canonical-guard';
import {readSensitivePrimaryPolicy,type SensitiveDomain} from './sensitive-primary-read-admission';
const NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const pos=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const scope=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
export async function selectSensitiveProfile(db:AuthDatabase,rawPolicy:unknown,config:PilotConfig,request:Request,initial:ApplicationContext,domain:SensitiveDomain,profile:string,resolve:()=>Promise<ApplicationContext|null>,clock:()=>number=Date.now){
 try{
  const p=readSensitivePrimaryPolicy(rawPolicy,config,clock()),b=structuredClone(initial),o=b.principal;
  if(!p||p.recoveryHold||!['wellness','documents'].includes(domain)||!p.domains[domain]||!opaque(profile)||domain==='documents'&&profile!=='self'||request.method!=='POST'||new URL(request.url).origin!==p.origin||request.headers.get('Origin')!==p.origin||request.headers.get('X-CSRF-Token')!==o.csrf||o.csrf.length<32||!['same-origin','none',null].includes(request.headers.get('Sec-Fetch-Site'))||o.kind!=='owner'||o.revoked!==false||o.ownerId!==p.ownerId||o.subject!==config.subject||b.recipientScope!==p.recipient||b.authorityEpoch!==p.authorityEpoch||b.recoveryEpoch!==p.recoveryEpoch||b.configRevision!==p.configRevision)return null;
  const deadline=Math.min(p.validUntilMs,b.scopeExpiresAtMs,o.expiresAtMs),key=scope(b);let last=b.requestNowMs;
  const now=()=>{const n=clock();if(request.signal.aborted||!pos(n)||n<last||n>=deadline)throw Error('SENSITIVE_UNAVAILABLE');last=n;return n;};
  const fresh=async()=>{now();const c=await resolve(),n=now();return !!c&&scope(c)===key&&c.requestNowMs>=b.requestNowMs&&c.requestNowMs<=n;};
  if(!await fresh())return null;const issued=await canonicalIssuedAt(db,b,deadline,now);if(issued===null||!await fresh())return null;
  const canon=canonicalProductivityGuard(b,deadline,issued),condition="a.owner=? AND a.recipient=? AND a.domain=? AND a.generation=? AND a.policy_revision=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.enabled=1 AND a.reconciled=1 AND c.profile_id=? AND c.read_allowed=1 AND c.revoked=0 AND c.issued_ms<="+NOW+" AND c.expires_ms>"+NOW+" AND ("+canon.sql+")";
  const args=[p.ownerId,p.recipient,domain,p.recoveryGeneration,p.revision,p.authorityEpoch,p.recoveryEpoch,p.configRevision,profile,...canon.args],from=' FROM pcc_sensitive_authority a JOIN pcc_sensitive_consent c ON c.owner=a.owner AND c.recipient=a.recipient AND c.domain=a.domain AND c.generation=a.generation';
  const read=async(sql:string,values:(string|number|null)[])=>{now();const r=await db.batch([db.prepare(sql).bind(...values)]);now();return r.length===1&&r[0]?.success===true&&r[0].results?.length===1?r[0].results[0]:null;};
  const selected=await read('SELECT c.revision,c.expires_ms'+from+' WHERE '+condition,args);
  if(!obj(selected)||!pos(selected.revision)||!pos(selected.expires_ms)||!await fresh())return null;
  const expiry=Math.min(deadline,selected.expires_ms),at=now();
  if(expiry<=at)return null;
  const out=await db.batch([db.prepare('INSERT INTO pcc_sensitive_selection SELECT ?,?,?,?,?,?,1,?,?,0 WHERE EXISTS(SELECT 1'+from+' WHERE '+condition+' AND c.revision=? AND c.expires_ms=?) AND '+NOW+'<? ON CONFLICT(owner,recipient,domain,session_id) DO UPDATE SET profile_id=excluded.profile_id,revision=pcc_sensitive_selection.revision+1,consent_revision=excluded.consent_revision,expires_ms=excluded.expires_ms,revoked=0 WHERE pcc_sensitive_selection.generation=excluded.generation AND pcc_sensitive_selection.revision<9007199254740991').bind(p.ownerId,p.recipient,domain,o.sessionId,profile,p.recoveryGeneration,selected.revision,expiry,...args,selected.revision,selected.expires_ms,expiry)]);
  if(out.length!==1||out[0]?.success!==true||out[0].meta?.changes!==1||!await fresh())return null;
  const row=await read('SELECT s.revision,s.expires_ms'+from+' JOIN pcc_sensitive_selection s ON s.owner=a.owner AND s.recipient=a.recipient AND s.domain=a.domain AND s.profile_id=c.profile_id AND s.generation=a.generation AND s.consent_revision=c.revision WHERE '+condition+' AND s.session_id=? AND s.revoked=0 AND s.expires_ms=? AND s.consent_revision=?',[...args,o.sessionId,expiry,selected.revision]);
  return obj(row)&&pos(row.revision)&&row.expires_ms===expiry&&await fresh()?Object.freeze({profileId:profile,selectionRevision:row.revision,consentRevision:selected.revision,expiresAtMs:expiry}):null;
 }catch{return null;}
}
