// Inactive synthetic ledger integrity. Shared fixed predicates for every admission,
// execution and terminal recovery decision; independent restore proof still required.
import type {CapturedAttempt,CurrentBinding} from './productivity-reconciliation';
import {scheduledAttemptShape,scheduledTerminalEvidence} from './scheduled-attempt-integrity';
export const validDigest=(v:unknown):v is string=>typeof v==='string'&&v.length===64&&!/[^a-f0-9]/.test(v);
const hex=(field:string)=>`(typeof(${field})='text' AND instr(${field},char(0))=0 AND length(CAST(${field} AS BLOB))=64 AND ${field} NOT GLOB '*[^a-f0-9]*')`;
const opaque=(field:string)=>`(typeof(${field})='text' AND instr(${field},char(0))=0 AND length(CAST(${field} AS BLOB)) BETWEEN 1 AND 128 AND ${field} NOT GLOB '*[^A-Za-z0-9_-]*')`;
// No dynamic SQL identifiers from callers. Missing/unknown state, malformed binding,
// contradictory terminal markers and even foreign-scope receipt collisions block.
// A missing committed receipt may be a legitimate purge, not proof of no effect.
const blocked=`t.state IS NULL OR t.state NOT IN('open','committed','no_effect')
 OR NOT ${hex('t.capture_binding_digest')}
 OR t.receipt_key IS NOT json_array(t.owner,t.recipient,t.operation,t.idem_key)
 OR (CASE WHEN t.operation='DISPATCH:reminder.in_app' THEN CASE WHEN COALESCE((${scheduledAttemptShape}),0)=1 THEN (t.state='committed' AND NOT (${scheduledTerminalEvidence})) ELSE 1 END ELSE (t.scheduled_capture IS NOT NULL OR t.scheduled_settlement IS NOT NULL) END)
 OR t.state='open'
 OR (t.state='committed' AND (t.execution_used IS NOT 1 OR t.finality_id IS NOT NULL OR t.finality_digest IS NOT NULL))
 OR (t.state='no_effect' AND (t.execution_used IS NOT 0 OR NOT ${opaque('t.finality_id')} OR NOT ${hex('t.finality_digest')}
 OR EXISTS(SELECT 1 FROM tx_receipt conflicting WHERE conflicting.record_key=t.receipt_key)))`;
export function noBlockingAttempts(excludeCurrent=false):string{
 return `NOT EXISTS(SELECT 1 FROM tx_attempt t WHERE t.owner=?${excludeCurrent?' AND t.receipt_key IS NOT ?':''} AND (${blocked}))`;
}
/** Only use the independently verified current binding and already validated
 * persisted session bytes. Non-secret instance metadata, never raw CSRF/token,
 * is bound to the exact command and scope. Session IDs must not be reused. */
export async function captureBindingDigest(a:CapturedAttempt,b:CurrentBinding,sessionBytes:string):Promise<string>{
 const p=b.principal,x=a.input,s=JSON.parse(sessionBytes);
 if(!s||typeof s!=='object'||!Number.isSafeInteger(s.issuedAtMs)||s.issuedAtMs<0||s.issuedAtMs>=p.expiresAtMs||s.sessionId!==p.sessionId||s.ownerId!==p.ownerId||s.issuer!==p.issuer||s.subject!==p.subject||s.expiresAtMs!==p.expiresAtMs||s.authorityEpoch!==a.authorityEpoch||x.ownerScope!==p.ownerId||a.recipientScope!==b.recipientScope||a.authorityEpoch!==b.authorityEpoch||a.recoveryEpoch!==b.recoveryEpoch||!Number.isSafeInteger(b.configRevision)||b.configRevision<1)throw Error('capture binding');
 const bytes=new TextEncoder().encode(JSON.stringify(['pcc-productivity-original-capture-v1',x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,b.configRevision,p.sessionId,p.issuer,p.subject,s.issuedAtMs,p.expiresAtMs,x.kind,x.id,x.operation,x.key,x.digest,x.expectedRevision]));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}
