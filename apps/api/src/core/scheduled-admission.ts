// Inactive shared scheduler admission. Trusted server proof port only;
// no provider, route, production migration, cron, or inferred independent authority.
import type {PreferencesDatabase} from './preferences-storage';
import type {Predicate} from '../jobs/mutation-storage';
import type {ScheduledAdmission,ScheduledGrant,ScheduledPreparation,ScheduledFinishPreparation} from '../jobs/scheduled-storage';
import {SCAN_RESERVE,REMINDER_COST,type Budget,type Quota,type Claim,type Settlement} from '../jobs/dispatcher';
import type {Policy} from '../jobs/transitions';
import type {SettlementQuotaProof} from '../jobs/scheduled-quota';
import {captureScheduledAttempt,bindScheduledSettlement,type CaptureInput,type ScheduledCapture,type ScheduledRefresh} from './scheduled-attempt-contract';
import {noBlockingAttempts} from './productivity-attempt-integrity';
type V=string|number|null;
type TickProof=Readonly<{ticket:string;quota:Quota;grant:ScheduledGrant;policy:Policy}>;
type Retention=Readonly<{owner:string;recipient:string;sourceKey:string;recoveryEpoch:number;proofId:string;deadlineMs:number}>;
type Fresh=Readonly<{grant:ScheduledGrant;retention:Retention;quotaProof:SettlementQuotaProof}>;
export interface IndependentScheduledProofs {
 // Must independently establish the current authority, quota and unique ticket.
 // No default implementation. Persisted mirrors alone cannot mint these proofs.
 begin(nowMs:number):Promise<TickProof|null>;
 retain(source:Readonly<{owner:string;recipient:string;sourceKey:string;recoveryEpoch:number}>,nowMs:number):Promise<Retention|null>;
 refresh(held:ScheduledCapture,nowMs:number):Promise<Fresh|null>;
}
type Prepared=ScheduledPreparation & Readonly<{deadlineMs:number}>;
type PreparedFinish=ScheduledFinishPreparation & Readonly<{deadlineMs:number}>;
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const int=(x:unknown,min=0):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const exact=(x:unknown,k:string)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.split(' ').length&&k.split(' ').every(y=>Object.hasOwn(x,y));
const keys=['queries','reads','writes','calls'] as const;
const budget=(b:Budget)=>exact(b,'queries reads writes calls')&&keys.every(k=>int(b[k]));
const cost=(b:Budget,c:Budget):Budget=>({queries:b.queries-c.queries,reads:b.reads-c.reads,writes:b.writes-c.writes,calls:b.calls-c.calls});
const validQuota=(q:Quota,now:number)=>exact(q,'freeCapacityVerified observedAtMs validUntilMs remaining schedulerDailyRemaining')&&q.freeCapacityVerified===true&&int(q.observedAtMs)&&q.observedAtMs<=now&&int(q.validUntilMs,1)&&now<q.validUntilMs&&q.validUntilMs-q.observedAtMs<=900000&&budget(q.remaining)&&budget(q.schedulerDailyRemaining);
const validGrant=(g:ScheduledGrant,now:number)=>exact(g,'ownerScope recipientScope authorityEpoch recoveryEpoch configRevision expiresAtMs policyRevision quotaRevision proofId')&&opaque(g.ownerScope)&&opaque(g.recipientScope)&&opaque(g.proofId)&&[g.authorityEpoch,g.recoveryEpoch,g.configRevision,g.expiresAtMs,g.policyRevision,g.quotaRevision].every(x=>int(x,1))&&now<g.expiresAtMs;
const validPolicy=(p:Policy)=>exact(p,'maxAttempts maxContinuations leaseMs maxBackoffMs')&&int(p.maxAttempts,1)&&p.maxAttempts<=100&&int(p.maxContinuations)&&p.maxContinuations<=1000&&int(p.leaseMs,1)&&p.leaseMs<=86400000&&int(p.maxBackoffMs,1)&&p.maxBackoffMs<=604800000;
const sameGrant=(a:ScheduledGrant,b:ScheduledGrant)=>validGrant(b,0)&&a.ownerScope===b.ownerScope&&a.recipientScope===b.recipientScope&&a.authorityEpoch===b.authorityEpoch&&a.recoveryEpoch===b.recoveryEpoch&&a.configRevision===b.configRevision&&a.policyRevision===b.policyRevision&&a.quotaRevision===b.quotaRevision&&a.proofId===b.proofId&&a.expiresAtMs===b.expiresAtMs;
const scope=(g:ScheduledGrant)=>({owner:g.ownerScope,recipient:g.recipientScope,authorityEpoch:g.authorityEpoch,recoveryEpoch:g.recoveryEpoch,configRevision:g.configRevision,policyRevision:g.policyRevision,quotaRevision:g.quotaRevision,proofId:g.proofId});
const retention=(r:Retention,s:Pick<Retention,'owner'|'recipient'|'sourceKey'|'recoveryEpoch'>,now:number)=>exact(r,'owner recipient sourceKey recoveryEpoch proofId deadlineMs')&&r.owner===s.owner&&r.recipient===s.recipient&&r.sourceKey===s.sourceKey&&r.recoveryEpoch===s.recoveryEpoch&&opaque(r.proofId)&&int(r.deadlineMs,1)&&now<r.deadlineMs;
const bind=(db:PreferencesDatabase,sql:string,args:readonly V[]=[])=>db.prepare(sql).bind(...args);
const predicate=(sql:string,args:readonly V[]=[]):Predicate=>({sql,args});
const all=(...p:Predicate[]):Predicate=>predicate(p.map(x=>'('+x.sql+')').join(' AND '),p.flatMap(x=>x.args));
const marker=(n:1|3|4)=>predicate('EXISTS(SELECT 1 FROM tx_batch_guard WHERE id=? AND ok=1)',[n]);
const assertion=(db:PreferencesDatabase,n:1|2|3|4,p:Predicate)=>bind(db,'INSERT INTO tx_batch_guard(id,ok) VALUES('+n+',CASE WHEN '+p.sql+' THEN 1 ELSE 0 END)',p.args);
const authority=(g:ScheduledGrant,now:number,deadline:number,epoch:number|null)=>predicate(
 'EXISTS(SELECT 1 FROM tx_authority a JOIN auth_owner_authority h ON h.owner=a.owner AND h.epoch=a.authority_epoch JOIN app_owner_scope s ON s.owner=a.owner AND s.authority_epoch=a.authority_epoch WHERE a.owner=? AND a.recipient=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.enabled=1 AND a.reconciled=1 AND h.active=1 AND h.reconciled=1 AND s.recipient=a.recipient AND s.recovery_epoch=a.recovery_epoch AND s.config_revision=a.config_revision AND s.enabled=1 AND s.reconciled=1'+(epoch===null?'':' AND a.mutation_epoch=?')+') AND '+dbNow+'>=? AND '+dbNow+'<?',
 [g.ownerScope,g.recipientScope,g.authorityEpoch,g.recoveryEpoch,g.configRevision,...(epoch===null?[]:[epoch]),now,deadline]);
const retained=(h:ScheduledCapture)=>predicate('EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1)',[h.sourceKey,h.owner,h.recipient,h.recoveryEpoch]);
const clear=(owner:string,key?:string)=>predicate(noBlockingAttempts(key!==undefined),key===undefined?[owner]:[owner,key]);
const qcols=['remaining_queries','remaining_reads','remaining_writes','remaining_calls','daily_queries','daily_reads','daily_writes','daily_calls'] as const;
const qvalues=(q:Quota,spent:Budget)=>[...keys.map(k=>cost(q.remaining,spent)[k]),...keys.map(k=>cost(q.schedulerDailyRemaining,spent)[k])];
const zero:Budget={queries:0,reads:0,writes:0,calls:0};
const total:Budget={queries:SCAN_RESERVE.queries+REMINDER_COST.queries,reads:SCAN_RESERVE.reads+REMINDER_COST.reads,writes:SCAN_RESERVE.writes+REMINDER_COST.writes,calls:SCAN_RESERVE.calls+REMINDER_COST.calls};
const fits=(q:Quota,b:Budget)=>qvalues(q,b).every(x=>int(x));
// One bound JSON parameter per quota predicate keeps the composed adapter
// within the parameter limit. All identifiers are fixed, values are data.
function quotaExact(t:TickProof,spent:Budget):Predicate{
 const g=t.grant,q=t.quota,values=qvalues(q,spent);
 return predicate('EXISTS(SELECT 1 FROM pcc_scheduler_quota q CROSS JOIN (SELECT json(?) AS b) v WHERE q.owner=json_extract(v.b,\'$.owner\') AND q.recipient=json_extract(v.b,\'$.recipient\') AND q.policy_revision=json_extract(v.b,\'$.policyRevision\') AND q.quota_revision=json_extract(v.b,\'$.quotaRevision\') AND q.observed_ms=json_extract(v.b,\'$.observed\') AND q.expires_ms=json_extract(v.b,\'$.expires\') AND '+qcols.map((c,i)=>'q.'+c+"=json_extract(v.b,'$.values["+i+"]')").join(' AND ')+')',[JSON.stringify({...scope(g),observed:q.observedAtMs,expires:q.validUntilMs,values})]);
}
function debit(db:PreferencesDatabase,t:TickProof,b:Budget){
 const g=t.grant;return bind(db,'UPDATE pcc_scheduler_quota SET '+qcols.map(c=>c+'='+c+'-?').join(',')+' WHERE owner=? AND recipient=? AND policy_revision=? AND quota_revision=?',[...keys.map(k=>b[k]),...keys.map(k=>b[k]),g.ownerScope,g.recipientScope,g.policyRevision,g.quotaRevision]);
}
const ticketDeadline=(t:TickProof)=>Math.min(t.grant.expiresAtMs,t.quota.validUntilMs);
function ticketExact(t:TickProof,state:'scanned'|'held'|'settled',h?:ScheduledCapture):Predicate{
 const g=t.grant;
 return predicate('EXISTS(SELECT 1 FROM pcc_scheduler_tick z CROSS JOIN (SELECT json(?) AS b) v WHERE z.ticket=json_extract(v.b,\'$.ticket\') AND z.owner=json_extract(v.b,\'$.owner\') AND z.recipient=json_extract(v.b,\'$.recipient\') AND z.authority_epoch=json_extract(v.b,\'$.authorityEpoch\') AND z.recovery_epoch=json_extract(v.b,\'$.recoveryEpoch\') AND z.config_revision=json_extract(v.b,\'$.configRevision\') AND z.policy_revision=json_extract(v.b,\'$.policyRevision\') AND z.quota_revision=json_extract(v.b,\'$.quotaRevision\') AND z.proof_id=json_extract(v.b,\'$.proofId\') AND z.expires_ms=json_extract(v.b,\'$.expires\') AND z.state=json_extract(v.b,\'$.state\') AND z.scan_queries=4 AND z.scan_reads=30 AND z.scan_writes=6 AND z.scan_calls=0 AND z.job_key IS json_extract(v.b,\'$.job\') AND z.occurrence_key IS json_extract(v.b,\'$.occurrence\'))',[JSON.stringify({...scope(g),ticket:t.ticket,expires:ticketDeadline(t),state,job:h?.jobKey??null,occurrence:h?.occurrenceKey??null})]);
}
function attemptExact(h:ScheduledCapture,state:'open'|'committed',settlement:string|null):Predicate{
 return predicate('EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=? AND owner=? AND recipient=? AND operation=? AND execution_used=1 AND state=? AND scheduled_capture=? AND scheduled_settlement IS ? AND digest=? AND capture_binding_digest=? AND finality_id IS NULL AND finality_digest IS NULL)',[h.ledgerKey,h.owner,h.recipient,h.operation,state,JSON.stringify(h),settlement,h.commandDigest,h.captureDigest]);
}
function pair(h:ScheduledCapture,finished:boolean):Predicate{
 return predicate("EXISTS(SELECT 1 FROM pcc_automation_job j JOIN tx_occurrence n ON n.record_key=j.occurrence_key JOIN (SELECT json(?) AS b) v WHERE j.record_key=json_extract(v.b,'$.job') AND n.record_key=json_extract(v.b,'$.occurrence') AND j.source_key=json_extract(v.b,'$.source') AND n.source_key=j.source_key AND j.owner=json_extract(v.b,'$.owner') AND n.owner=j.owner AND j.recipient=json_extract(v.b,'$.recipient') AND n.recipient=j.recipient AND j.revision=json_extract(v.b,'$.jr') AND n.revision=json_extract(v.b,'$.nr') AND j.fence=json_extract(v.b,'$.jf') AND json_extract(n.payload,'$.fence')=json_extract(v.b,'$.nf') AND j.state=json_extract(v.b,'$.js') AND n.state=json_extract(v.b,'$.ns') AND n.generation=json_extract(v.b,'$.generation') AND json_extract(n.payload,'$.receiptId') IS json_extract(v.b,'$.receipt'))",[JSON.stringify({job:h.jobKey,occurrence:h.occurrenceKey,source:h.sourceKey,owner:h.owner,recipient:h.recipient,jr:h.claimedJobRevision+(finished?1:0),nr:h.claimedOccurrenceRevision+(finished?1:0),jf:h.claimedJobFence,nf:h.claimedOccurrenceFence,js:finished?'completed':'claimed',ns:finished?'delivered':'claimed',generation:h.generation,receipt:finished?h.receiptId:null})]);
}
const absent=(h:ScheduledCapture)=>predicate('NOT EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=?) AND NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)',[h.ledgerKey,h.ledgerKey]);
/** Single use. No public entrypoint or default proofs; no automatic retry.
 * All returned statements belong in the adapter's single guarded atomic batch. */
export function createScheduledAdmission(db:PreferencesDatabase,proofs:IndependentScheduledProofs,clock:()=>number=Date.now):ScheduledAdmission{
 let started=false,claimed=false,finished=false;
 let tick:TickProof|null=null,held:{input:CaptureInput;capture:ScheduledCapture}|null=null;
 return Object.freeze({
 async beginTick(now:number,limit:30,reserve:Budget){
  try{
   if(started||limit!==30||!budget(reserve)||!keys.every(k=>reserve[k]===SCAN_RESERVE[k])||!int(now))return null;started=true;
   const raw=await proofs.begin(now),ready=clock();if(!raw||!int(ready)||ready<now)return null;
   const t=structuredClone(raw),g=t.grant;
   if(!exact(t,'ticket quota grant policy')||!opaque(t.ticket)||!validGrant(g,ready)||!validQuota(t.quota,ready)||t.quota.observedAtMs>now||!validPolicy(t.policy)||!fits(t.quota,total))return null;
   const expiry=ticketDeadline(t),gate=authority(g,ready,expiry,null);
   const before=all(gate,clear(g.ownerScope),quotaExact(t,zero),predicate('NOT EXISTS(SELECT 1 FROM pcc_scheduler_tick WHERE ticket=?)',[t.ticket]),predicate('NOT EXISTS(SELECT 1 FROM tx_batch_guard WHERE id IN(1,2,3,4))'));
   const after=all(gate,clear(g.ownerScope),quotaExact(t,SCAN_RESERVE),ticketExact(t,'scanned'),marker(1));
   const statements=[assertion(db,1,before),debit(db,t,SCAN_RESERVE),bind(db,"INSERT INTO pcc_scheduler_tick(ticket,owner,recipient,authority_epoch,recovery_epoch,config_revision,policy_revision,quota_revision,proof_id,expires_ms,state,scan_queries,scan_reads,scan_writes,scan_calls,job_key,occurrence_key) VALUES(?,?,?,?,?,?,?,?,?,?,'scanned',4,30,6,0,NULL,NULL)",[t.ticket,g.ownerScope,g.recipientScope,g.authorityEpoch,g.recoveryEpoch,g.configRevision,g.policyRevision,g.quotaRevision,g.proofId,expiry]),assertion(db,2,after),bind(db,'DELETE FROM tx_batch_guard WHERE id IN(1,2)')];
   const result=await db.batch(statements),end=clock();if(result.length!==statements.length||!result.every(x=>x.success===true)||!int(end)||end<ready||end>=expiry)return null;
   tick=t;return structuredClone(t);
  }catch{return null;}
 },
 async prepareClaim(proposal:Readonly<Claim>,grant:ScheduledGrant):Promise<Prepared|null>{
  try{
   if(!tick||claimed||proposal.ticket!==tick.ticket)return null;claimed=true;
   const t=tick,g=t.grant,p=structuredClone(proposal),now=clock();
   if(!int(now)||!sameGrant(g,grant)||!validGrant(g,now)||!validQuota(t.quota,now)||!keys.every(k=>p.selection.reservation[k]===total[k])||!validPolicy(p.expected.policy)||!(['maxAttempts','maxContinuations','leaseMs','maxBackoffMs'] as const).every(k=>p.expected.policy[k]===t.policy[k]))return null;
   const s=p.expected.source,source={owner:g.ownerScope,recipient:g.recipientScope,sourceKey:JSON.stringify([g.ownerScope,s.kind,s.sourceId]),recoveryEpoch:g.recoveryEpoch};
   const rawProof=await proofs.retain(Object.freeze({...source}),now),ready=clock();if(!rawProof||!int(ready)||ready<now)return null;
   const proof=structuredClone(rawProof);if(!retention(proof,source,ready))return null;
   const rs=await db.batch([bind(db,'SELECT mutation_epoch FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1',[g.ownerScope,g.recipientScope,g.authorityEpoch,g.recoveryEpoch,g.configRevision])]);
   const row=rs[0]?.results?.[0] as {mutation_epoch?:unknown}|undefined;
   if(rs.length!==1||rs[0]?.success!==true||rs[0].results?.length!==1||!int(row?.mutation_epoch))return null;
   const input:CaptureInput={claim:p,grant:g,quota:t.quota,mutationEpoch:row.mutation_epoch,retentionProofId:proof.proofId,retentionDeadlineMs:proof.deadlineMs};
   const h=await captureScheduledAttempt(input,clock),end=clock();if(!h||!int(end)||end<ready||end>=h.deadlineMs)return null;
   const gate=all(authority(g,end,h.deadlineMs,h.mutationEpoch),retained(h)),before=all(gate,clear(h.owner),absent(h),ticketExact(t,'scanned'),quotaExact(t,SCAN_RESERVE));
   const after=all(gate,clear(h.owner,h.ledgerKey),attemptExact(h,'open',null),ticketExact(t,'held',h),quotaExact(t,total),pair(h,false),predicate('NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)',[h.ledgerKey]));
   const beforePair=[assertion(db,3,all(marker(1),before)),debit(db,t,REMINDER_COST),bind(db,"UPDATE pcc_scheduler_tick SET state='held',job_key=?,occurrence_key=? WHERE ticket=? AND state='scanned'",[h.jobKey,h.occurrenceKey,t.ticket]),bind(db,"INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,capture_binding_digest,expected_revision,execution_used,state,scheduled_capture) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,'open',?)",[h.ledgerKey,h.owner,h.recipient,h.authorityEpoch,h.recoveryEpoch,h.kind,h.targetId,h.operation,h.receiptId,h.commandDigest,h.captureDigest,h.sourceRevision,JSON.stringify(h)])];
   const afterPair=[assertion(db,4,all(marker(1),marker(3),after))];
   held={input,capture:h};return {before,beforePair,afterPair,after,deadlineMs:h.deadlineMs};
  }catch{return null;}
 },
 async prepareFinish(proposal:Readonly<Settlement>,grant:ScheduledGrant):Promise<PreparedFinish|null>{
  try{
   if(!tick||!held||finished||proposal.ticket!==tick.ticket)return null;finished=true;
   const t=tick,{input,capture:h}=held,g=t.grant,p=structuredClone(proposal),now=clock();
   if(!int(now)||!sameGrant(g,grant)||now>=h.deadlineMs)return null;
   const raw=await proofs.refresh(h,now),ready=clock();if(!raw||!int(ready)||ready<now)return null;
   const f=structuredClone(raw);if(!exact(f,'grant retention quotaProof')||!retention(f.retention,h,ready))return null;
   const refresh:ScheduledRefresh={grant:f.grant,retentionProofId:f.retention.proofId,retentionDeadlineMs:f.retention.deadlineMs};
   const b=await bindScheduledSettlement(input,h,p,f.quotaProof,refresh,clock),end=clock();if(!b||!int(end)||end<ready||end>=b.evidence.deadlineMs)return null;
   const {terminal,evidence}=b,bytes=JSON.stringify(evidence),deadline=evidence.deadlineMs;
   const oldGate=all(authority(g,end,deadline,h.mutationEpoch),retained(h));
   const newGate=all(authority(g,end,deadline,terminal.epoch),retained(h));
   const before=all(oldGate,clear(h.owner,h.ledgerKey),attemptExact(h,'open',null),ticketExact(t,'held',h),quotaExact(t,total),pair(h,false),predicate('NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?) AND NOT EXISTS(SELECT 1 FROM tx_event WHERE owner=? AND epoch=?) AND NOT EXISTS(SELECT 1 FROM tx_outbox WHERE owner=? AND epoch=?)',[h.ledgerKey,h.owner,terminal.epoch,h.owner,terminal.epoch]));
   const effects=predicate("EXISTS(SELECT 1 FROM tx_receipt r JOIN tx_event e ON e.owner=r.owner AND e.source_key=r.source_key JOIN tx_outbox o ON o.owner=e.owner AND o.epoch=e.epoch AND o.source_key=e.source_key JOIN (SELECT json(?) AS b) v WHERE r.record_key=json_extract(v.b,'$.recordKey') AND r.owner=json_extract(v.b,'$.owner') AND r.recipient=json_extract(v.b,'$.recipient') AND r.source_key=json_extract(v.b,'$.sourceKey') AND r.digest=json_extract(v.b,'$.digest') AND r.payload=json_extract(v.b,'$.receiptPayload') AND e.epoch=json_extract(v.b,'$.epoch') AND e.payload=json_extract(v.b,'$.eventPayload'))",[JSON.stringify(terminal)]);
   const after=all(newGate,clear(h.owner,h.ledgerKey),attemptExact(h,'committed',bytes),ticketExact(t,'settled',h),quotaExact(t,total),pair(h,true),effects);
   const beforePair=[assertion(db,3,all(marker(1),before))];
   const afterPair=[bind(db,'INSERT INTO tx_receipt(record_key,owner,recipient,source_key,digest,payload) VALUES(?,?,?,?,?,?)',[h.ledgerKey,h.owner,h.recipient,h.sourceKey,h.commandDigest,terminal.receiptPayload]),bind(db,'UPDATE tx_authority SET mutation_epoch=? WHERE owner=? AND recipient=? AND mutation_epoch=?',[terminal.epoch,h.owner,h.recipient,h.mutationEpoch]),bind(db,'INSERT INTO tx_event(owner,epoch,source_key,payload) VALUES(?,?,?,?)',[h.owner,terminal.epoch,h.sourceKey,terminal.eventPayload]),bind(db,'INSERT INTO tx_outbox(owner,epoch,source_key) VALUES(?,?,?)',[h.owner,terminal.epoch,h.sourceKey]),bind(db,"UPDATE tx_attempt SET state='committed',scheduled_settlement=? WHERE receipt_key=? AND state='open' AND scheduled_capture=?",[bytes,h.ledgerKey,JSON.stringify(h)]),bind(db,"UPDATE pcc_scheduler_tick SET state='settled' WHERE ticket=? AND state='held'",[t.ticket]),assertion(db,4,all(marker(1),marker(3),after))];
   return {before,beforePair,afterPair,after,quotaProof:f.quotaProof,deadlineMs:deadline};
  }catch{return null;}
 }
 });
}
