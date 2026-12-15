// Inactive synthetic terminal no-effect boundary. No issuer, production key,
// route or independent recovery journal is provisioned by this module.
import {authorize} from '../auth/context';
import {deriveOwnerPrincipal} from '../security/session-guard';
import type {AdmissionDatabase} from './productivity-admission';
import type {CapturedAttempt,CurrentBinding} from './productivity-reconciliation';
import {captureBindingDigest,noBlockingAttempts,validDigest} from './productivity-attempt-integrity';
type Value=string|number|null;
type Row=Record<string,unknown>;
export type FinalityClaim=Readonly<{ledgerId:string;evidenceId:string;attempt:CapturedAttempt;captureBindingDigest:string;configRevision:number;sessionId:string;issuedAtMs:number;expiresAtMs:number}>;
export type FinalityOutcome=Readonly<{status:'unresolved'}>|Readonly<{status:'terminal_no_effect'}>;
const unresolved=Object.freeze({status:'unresolved'} as const),terminal=Object.freeze({status:'terminal_no_effect'} as const);
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const record=(v:unknown):v is Row=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,keys:readonly string[]):boolean=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
/** The independently trusted issuer must establish that this exact attempt is
 * permanently fenced across recovery/restore AND no effects occurred, from an
 * independent non-rollback journal. Signing absence of a local receipt is NOT
 * valid evidence. No implementation here can mint that attestation. */
export function finalityMessage(c:FinalityClaim):Uint8Array {
 const a=c.attempt,x=a.input;
 if(!exact(c,['ledgerId','evidenceId','attempt','captureBindingDigest','configRevision','sessionId','issuedAtMs','expiresAtMs'])||!exact(a,['input','recipientScope','authorityEpoch','recoveryEpoch'])||!exact(x,['ownerScope','kind','id','operation','key','digest','expectedRevision'])||!validDigest(c.captureBindingDigest)||!opaque(c.ledgerId)||!opaque(c.evidenceId)||!opaque(c.sessionId)||!opaque(x.ownerScope)||!opaque(a.recipientScope)||!opaque(x.key)||!integer(a.authorityEpoch)||!integer(a.recoveryEpoch)||!integer(c.configRevision)||!integer(c.issuedAtMs,0)||!integer(c.expiresAtMs)||c.expiresAtMs<=c.issuedAtMs||c.expiresAtMs-c.issuedAtMs>60000||typeof x.digest!=='string'||!/^[a-f0-9]{64}$/.test(x.digest)||(x.kind!=='task'&&x.kind!=='goal'))throw Error('claim');
 if(x.id===null?(x.expectedRevision!==null||x.operation!==`POST:${x.kind}:collection`):(!opaque(x.id)||!integer(x.expectedRevision)||x.expectedRevision>=Number.MAX_SAFE_INTEGER||![`PATCH:${x.kind}:${x.id}`,`DELETE:${x.kind}:${x.id}`].includes(x.operation)))throw Error('operation');
 return new TextEncoder().encode(JSON.stringify(['pcc-independent-unused-fence-no-effect-v2',c.ledgerId,c.evidenceId,x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,c.configRevision,c.sessionId,c.captureBindingDigest,x.kind,x.id,x.operation,x.key,x.digest,x.expectedRevision,c.issuedAtMs,c.expiresAtMs]));
}
/** Factory for trusted core composition ONLY. The pinned ledger identity and
 * issuer verification key must come from independent current authority, never
 * request JSON or the same restored database. No default trust. */
export function createFinalityVerifier(ledgerId:string,issuerKey:CryptoKey){
 if(!opaque(ledgerId)||issuerKey.type!=='public'||issuerKey.algorithm.name!=='Ed25519'||!issuerKey.usages.includes('verify'))throw Error('issuer');
 return async function finalize(db:AdmissionDatabase,binding:CurrentBinding,claim:FinalityClaim,signature:Uint8Array,clock:()=>number):Promise<FinalityOutcome>{
  try{
   const b=structuredClone(binding),c=structuredClone(claim),sig=new Uint8Array(signature),a=c.attempt,x=a.input,p=b.principal,now=clock();
   const message=finalityMessage(c);
   if(sig.length!==64||c.ledgerId!==ledgerId||!integer(now,0)||!integer(b.requestNowMs,0)||b.requestNowMs>now||now<c.issuedAtMs||now>=c.expiresAtMs||p.kind!=='owner'||authorize(p,{kind:'owner'},{ownerId:x.ownerScope},now)!=='allow'||p.sessionId!==c.sessionId||b.recipientScope!==a.recipientScope||b.authorityEpoch!==a.authorityEpoch||b.recoveryEpoch!==a.recoveryEpoch||b.configRevision!==c.configRevision)return unresolved;
   if(!await crypto.subtle.verify('Ed25519',issuerKey,sig,message))return unresolved;
   const proof=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',message)),v=>v.toString(16).padStart(2,'0')).join('');
   const rows=await db.batch([db.prepare('SELECT session,authority FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1').bind(x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,c.configRevision)]);
   const result=rows[0];if(rows.length!==1||result?.success!==true||!Array.isArray(result.results)||result.results.length!==1||!record(result.results[0]))return unresolved;
   const r=result.results[0];if(typeof r.session!=='string'||typeof r.authority!=='string'||new TextEncoder().encode(r.session).length>4096||new TextEncoder().encode(r.authority).length>4096)return unresolved;
   const after=clock(),authority=JSON.parse(r.authority),session=JSON.parse(r.session),live=deriveOwnerPrincipal(session,authority,null,after);
   if(!integer(after,0)||after<now||after>=c.expiresAtMs||!live||!record(authority)||authority.authorityEpoch!==a.authorityEpoch||live.ownerId!==p.ownerId||live.sessionId!==p.sessionId||live.issuer!==p.issuer||live.subject!==p.subject||live.csrf!==p.csrf||live.expiresAtMs!==p.expiresAtMs)return unresolved;
   if(await captureBindingDigest(a,b,r.session)!==c.captureBindingDigest)return unresolved;
   const key=JSON.stringify([x.ownerScope,a.recipientScope,x.operation,x.key]);
   const fingerprint='receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND kind=? AND target_id IS ? AND operation=? AND idem_key=? AND digest=? AND expected_revision IS ? AND capture_binding_digest=? AND execution_used=0';
   const current=`EXISTS(SELECT 1 FROM tx_authority v WHERE v.owner=? AND v.recipient=? AND v.authority_epoch=? AND v.recovery_epoch=? AND v.config_revision=? AND v.session=? AND v.authority=? AND v.enabled=1 AND v.reconciled=1 AND ${dbNow}>=? AND ${dbNow}<?)`;
   const args:Value[]=[key,x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,x.kind,x.id,x.operation,x.key,x.digest,x.expectedRevision,c.captureBindingDigest,x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,c.configRevision,r.session,r.authority,after,Math.min(c.expiresAtMs,p.expiresAtMs),key];
   // Absence is only a contradiction check AFTER independently signed evidence.
   // Fence competes atomically with the execution_used=1 transition; no deletion
   // or expiry of open attempts. A recovered response requires exact tombstone.
   const guard=`${fingerprint} AND ${current} AND NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)`;
   const done=await db.batch([
    db.prepare(`UPDATE tx_attempt SET state='no_effect',finality_id=?,finality_digest=? WHERE ${guard} AND state='open' AND finality_id IS NULL AND finality_digest IS NULL AND ${noBlockingAttempts(true)}`).bind(c.evidenceId,proof,...args,x.ownerScope,key),
    db.prepare(`SELECT 1 AS terminal FROM tx_attempt WHERE ${guard} AND state='no_effect' AND finality_id=? AND finality_digest=? AND ${noBlockingAttempts()}`).bind(...args,c.evidenceId,proof,x.ownerScope)
   ]);
   const end=clock(),last=done[1];return done.length===2&&done[0]?.success===true&&last?.success===true&&Array.isArray(last.results)&&last.results.length===1&&record(last.results[0])&&last.results[0].terminal===1&&integer(end,0)&&end>=after&&end<Math.min(c.expiresAtMs,p.expiresAtMs)?terminal:unresolved;
  }catch{return unresolved;}
 };
}
