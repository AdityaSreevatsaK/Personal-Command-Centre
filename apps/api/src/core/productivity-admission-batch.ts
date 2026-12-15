// Inactive one-use guard: add these statements to the SAME atomic mutation batch.
// The durable open attempt survives rollback/unknown response. Never execute a
// second command using an old admission or treat a missing receipt as no effect.
import {takeExecutionPermit} from './productivity-admission';
import {noBlockingAttempts,validDigest} from './productivity-attempt-integrity';
import type {CapturedAttempt} from './productivity-reconciliation';
import type {Database,Scope,Rows,Write,Value,Statement} from './productivity-d1-batch';
export type ExecutionAdmission=Readonly<{attempt:CapturedAttempt;receiptKey:string;captureBindingDigest:string}>;
const columns="receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND kind=? AND target_id IS ? AND operation=? AND idem_key=? AND digest=? AND expected_revision IS ? AND capture_binding_digest=? AND state='open' AND finality_id IS NULL AND finality_digest IS NULL";
function prepare(db:Database,sql:string,args:Value[]=[]):Statement{return db.prepare(sql).bind(...args);}
export function admissionStatements(db:Database,s:Scope,r:Rows,w:Write,a:ExecutionAdmission):Readonly<{before:readonly Statement[];after:readonly Statement[]}>{
 if(!takeExecutionPermit(a,r.authority))throw Error('unacknowledged or spent execution permit');
 const {input:x,recipientScope,authorityEpoch,recoveryEpoch}=a.attempt;
 const key=JSON.stringify([x.ownerScope,recipientScope,x.operation,x.key]);
 if(!validDigest(a.captureBindingDigest)||a.receiptKey!==key||key!==s.receiptKey||x.ownerScope!==s.owner||recipientScope!==s.recipient||authorityEpoch!==r.authority.authority_epoch||recoveryEpoch!==s.recoveryEpoch||w.receipt.digest!==x.digest||w.receipt.record_key!==key||w.source.kind!==x.kind||typeof w.source.id!=='string'||s.sourceKey!==JSON.stringify([x.ownerScope,x.kind,w.source.id])||
  (x.id===null?(x.expectedRevision!==null||x.operation!==`POST:${x.kind}:collection`||r.source!==null||w.source.revision!==1):(!Number.isSafeInteger(x.expectedRevision)||x.expectedRevision===null||x.expectedRevision<1||x.expectedRevision>=Number.MAX_SAFE_INTEGER||x.id!==w.source.id||![`PATCH:${x.kind}:${x.id}`,`DELETE:${x.kind}:${x.id}`].includes(x.operation)||r.source?.revision!==x.expectedRevision||w.source.revision!==x.expectedRevision+1)))throw Error('attempt mismatch');
 const args:Value[]=[key,x.ownerScope,recipientScope,authorityEpoch,recoveryEpoch,x.kind,x.id,x.operation,x.key,x.digest,x.expectedRevision,a.captureBindingDigest];
 // Separate assertions keep each statement below the D1 parameter limit; a
 // zero-row UPDATE is not a transaction failure without the CHECK postguard.
 const check=(id:number,used:number)=>prepare(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(${id},CASE WHEN EXISTS(SELECT 1 FROM tx_attempt WHERE ${columns} AND execution_used=?) AND ${noBlockingAttempts(true)} THEN 1 ELSE 0 END)`,[...args,used,x.ownerScope,key]);
 return Object.freeze({before:[check(3,0),prepare(db,`UPDATE tx_attempt SET execution_used=1 WHERE ${columns} AND execution_used=0`,args)],after:[check(4,1)]});
}
