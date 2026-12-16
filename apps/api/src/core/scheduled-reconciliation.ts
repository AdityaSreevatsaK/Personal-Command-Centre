// Inactive read-only recovery. Never resolves a held/unknown attempt as no effect.
// Trusted independent recovery authority must attest exact historical capture
// and terminal witness and current target retention, including after restore.
import type {PreferencesDatabase} from './preferences-storage';
import type {Settlement} from '../jobs/dispatcher';
import type {SettlementQuotaProof} from '../jobs/scheduled-quota';
import {captureScheduledAttempt,bindScheduledSettlement,type CaptureInput,type ScheduledCapture,type ScheduledRefresh,type ScheduledSettlementEvidence} from './scheduled-attempt-contract';
import {scheduledAttemptShape,scheduledTerminalEvidence} from './scheduled-attempt-integrity';
type Witness=Readonly<{original:CaptureInput;capture:ScheduledCapture;settlement:Settlement;quotaProof:SettlementQuotaProof;refresh:ScheduledRefresh;validatedAtMs:number}>;
type CurrentProof=Readonly<{owner:string;recipient:string;sourceKey:string;ledgerKey:string;captureDigest:string;settlementDigest:string;originalRecoveryEpoch:number;authorityEpoch:number;recoveryEpoch:number;configRevision:number;restoreWitnessId:string;retentionProofId:string;deadlineMs:number}>;
export interface IndependentScheduledRecovery {
 // Must verify historical evidence, restore lineage, current authority and
 // exact target retention independently of the database being reconciled.
 verify(binding:Readonly<{owner:string;recipient:string;sourceKey:string;ledgerKey:string;captureDigest:string;settlementDigest:string;originalRecoveryEpoch:number}>,nowMs:number):Promise<CurrentProof|null>;
}
type Outcome=Readonly<{status:'unresolved'}>|Readonly<{status:'committed';receiptId:string;recordKey:string;epoch:number}>;
const unresolved=Object.freeze({status:'unresolved'} as const);
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const int=(x:unknown,min=0):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const exact=(x:unknown,k:string)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.split(' ').length&&k.split(' ').every(y=>Object.hasOwn(x,y));
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export async function reconcileScheduledReceipt(db:PreferencesDatabase,recovery:IndependentScheduledRecovery,witness:Witness,clock:()=>number=Date.now):Promise<Outcome>{
 try{
  const start=clock(),w=structuredClone(witness),h=w.capture;
  if(!int(start)||!int(w.validatedAtMs)||w.validatedAtMs>start||!exact(w,'original capture settlement quotaProof refresh validatedAtMs'))return unresolved;
  const captured=await captureScheduledAttempt(w.original,()=>h.claimAtMs);
  if(!captured||!same(captured,h))return unresolved;
  const bound=await bindScheduledSettlement(w.original,h,w.settlement,w.quotaProof,w.refresh,()=>w.validatedAtMs);
  if(!bound)return unresolved;
  const e:ScheduledSettlementEvidence=bound.evidence,term=bound.terminal;
  const binding={owner:h.owner,recipient:h.recipient,sourceKey:h.sourceKey,ledgerKey:h.ledgerKey,captureDigest:h.captureDigest,settlementDigest:e.proofDigest,originalRecoveryEpoch:h.recoveryEpoch};
  const raw=await recovery.verify(Object.freeze(binding),start),ready=clock();if(!raw||!int(ready)||ready<start)return unresolved;
  const p=structuredClone(raw);
  if(!exact(p,'owner recipient sourceKey ledgerKey captureDigest settlementDigest originalRecoveryEpoch authorityEpoch recoveryEpoch configRevision restoreWitnessId retentionProofId deadlineMs')||Object.entries(binding).some(([k,v])=>p[k as keyof CurrentProof]!==v)||!int(p.authorityEpoch,1)||p.authorityEpoch<h.authorityEpoch||!int(p.recoveryEpoch,1)||p.recoveryEpoch<h.recoveryEpoch||!int(p.configRevision,1)||!opaque(p.restoreWitnessId)||!opaque(p.retentionProofId)||!int(p.deadlineMs,1)||ready>=p.deadlineMs)return unresolved;
  const sql=`SELECT a.mutation_epoch,${dbNow} AS now_ms FROM tx_attempt t JOIN tx_authority a ON a.owner=t.owner AND a.recipient=t.recipient
   JOIN auth_owner_authority u ON u.owner=a.owner AND u.epoch=a.authority_epoch
   JOIN app_owner_scope s ON s.owner=a.owner AND s.authority_epoch=a.authority_epoch AND s.recipient=a.recipient
   JOIN tx_retention z ON z.source_key=? AND z.owner=t.owner AND z.recipient=t.recipient AND z.recovery_epoch=a.recovery_epoch
   JOIN pcc_automation_run h ON h.job_key=? AND h.occurrence_key=? AND h.owner=t.owner AND h.recipient=t.recipient
   WHERE t.receipt_key=? AND t.owner=? AND t.recipient=? AND t.operation='DISPATCH:reminder.in_app' AND t.state='committed' AND t.execution_used=1
   AND t.scheduled_capture=? AND t.scheduled_settlement=? AND t.digest=? AND t.capture_binding_digest=?
   AND COALESCE((${scheduledAttemptShape}),0)=1 AND (${scheduledTerminalEvidence})
   AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.mutation_epoch>=?
   AND a.enabled=1 AND a.reconciled=1 AND u.active=1 AND u.reconciled=1 AND s.recovery_epoch=a.recovery_epoch AND s.config_revision=a.config_revision AND s.enabled=1 AND s.reconciled=1 AND z.allowed=1
   AND h.receipt_id=? AND h.completed_ms=? AND h.safe_code='AVAILABLE' AND ${dbNow}>=? AND ${dbNow}<? LIMIT 2`;
  const args=[h.sourceKey,h.jobKey,h.occurrenceKey,h.ledgerKey,h.owner,h.recipient,JSON.stringify(h),JSON.stringify(e),h.commandDigest,h.captureDigest,p.authorityEpoch,p.recoveryEpoch,p.configRevision,term.epoch,h.receiptId,e.availableAtMs,ready,p.deadlineMs];
  const result=await db.batch([db.prepare(sql).bind(...args)]),end=clock(),r=result[0]?.results?.[0] as {mutation_epoch?:unknown;now_ms?:unknown}|undefined;
  if(result.length!==1||result[0]?.success!==true||result[0].results?.length!==1||!int(r?.mutation_epoch)||r.mutation_epoch<term.epoch||!int(r?.now_ms)||r.now_ms<ready||r.now_ms>=p.deadlineMs||!int(end)||end<ready||end<r.now_ms||end>=p.deadlineMs)return unresolved;
  return Object.freeze({status:'committed',receiptId:h.receiptId,recordKey:h.ledgerKey,epoch:term.epoch});
 }catch{return unresolved;}
}
