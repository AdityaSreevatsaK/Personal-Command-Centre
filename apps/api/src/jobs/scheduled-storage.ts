// Inactive scheduled pair adapter. Trusted core owns durable tickets, quota,
// shared owner-wide attempt/permit/finality/epoch and independent authority.
import type {ExecutionStore,Scan,Claim,Claimed,Settlement,Work,Budget,Quota} from './dispatcher';
import type {Job,Notification,Policy} from './transitions';
import type {PreferencesDatabase} from '../core/preferences-storage';
import type {Predicate} from './mutation-storage';
import {settlementQuotaDeadline,type SettlementQuotaProof} from './scheduled-quota';
type Value=string|number|null;
type Statement=ReturnType<PreferencesDatabase['prepare']>;
export type ScheduledGrant=Readonly<{ownerScope:string;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;expiresAtMs:number;policyRevision:number;quotaRevision:number;proofId:string}>;
export type ScheduledPreparation=Readonly<{before:Predicate;beforePair:readonly Statement[];afterPair:readonly Statement[];after:Predicate;deadlineMs:number}>;
export type ScheduledFinishPreparation=ScheduledPreparation & Readonly<{quotaProof:SettlementQuotaProof}>;
export interface ScheduledAdmission {
 // Exact policy is attached to the independent grant by core; scan reserve is
 // already durably debited; quota is the pre-reservation snapshot.
 beginTick(nowMs:number,limit:30,reserve:Budget):Promise<null|{ticket:string;quota:Quota;grant:ScheduledGrant;policy:Policy}>;
 prepareClaim(proposal:Readonly<Claim>,grant:ScheduledGrant):Promise<ScheduledPreparation|null>;
 // Fresh independent proof must bind the same held ticket, original durable
 // debit, grant, revisions and one-use settlement; before/after predicates
 // must atomically enforce that exact proof, not mint a new debit.
 // Both phases require core marker 3 before the pair CAS and phase-specific
 // marker 4 after it, with the final assertion checking all three markers.
 prepareFinish(proposal:Readonly<Settlement>,grant:ScheduledGrant):Promise<ScheduledFinishPreparation|null>;
}
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const int=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const canonical=(v:unknown):string=>v!==null&&typeof v==='object'?(Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}'):JSON.stringify(v);
const equal=(a:unknown,b:unknown):boolean=>canonical(a)===canonical(b);
const reserve={queries:4,reads:30,writes:6,calls:0};const total={queries:10,reads:100,writes:20,calls:0};
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const budget=(b:Budget)=>object(b)&&['queries','reads','writes','calls'].every(k=>int((b as unknown as Record<string,unknown>)[k],0));
const policyValid=(p:Policy)=>object(p)&&int(p.maxAttempts)&&p.maxAttempts<=100&&int(p.maxContinuations,0)&&p.maxContinuations<=1000&&int(p.leaseMs)&&p.leaseMs<=86400000&&int(p.maxBackoffMs)&&p.maxBackoffMs<=604800000;
const validGrant=(g:ScheduledGrant,now:number)=>object(g)&&opaque(g.ownerScope)&&opaque(g.recipientScope)&&opaque(g.proofId)&&[g.authorityEpoch,g.recoveryEpoch,g.configRevision,g.policyRevision,g.quotaRevision,g.expiresAtMs].every(v=>int(v))&&int(now,0)&&now<g.expiresAtMs;
const fits=(b:Budget,need:Budget)=>b.queries>=need.queries&&b.reads>=need.reads&&b.writes>=need.writes&&b.calls>=need.calls;
const validQuota=(q:Quota,now:number)=>object(q)&&q.freeCapacityVerified===true&&int(q.observedAtMs,0)&&q.observedAtMs<=now&&int(q.validUntilMs)&&q.validUntilMs>now&&budget(q.remaining)&&budget(q.schedulerDailyRemaining);
const bind=(db:PreferencesDatabase,sql:string,args:readonly Value[]=[])=>db.prepare(sql).bind(...args);
const auth=`EXISTS(SELECT 1 FROM auth_owner_authority a JOIN app_owner_scope b ON b.owner=a.owner AND b.authority_epoch=a.epoch WHERE a.owner=? AND a.epoch=? AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND b.enabled=1 AND b.reconciled=1) AND ${dbNow}>=? AND ${dbNow}<?`;
const authArgs=(g:ScheduledGrant,now:number)=>[g.ownerScope,g.authorityEpoch,g.recipientScope,g.recoveryEpoch,g.configRevision,now,g.expiresAtMs];
// First select a bounded indexed set, then read exact associated rows. LEFT JOIN
// means corrupt/missing associations cannot quietly masquerade as an empty scan.
export const SCHEDULED_SCAN_SQL=`WITH authorised AS (SELECT 1 AS ok WHERE ${auth}), due AS (
 SELECT * FROM pcc_automation_job WHERE owner=? AND recipient=? AND state='pending' AND due_ms<=? ORDER BY due_ms,record_key LIMIT ?
) SELECT a.ok,j.record_key AS job_key,j.source_key,j.occurrence_key,j.owner,j.recipient,j.revision AS job_revision,j.state AS job_state,j.fence,j.lease_until_ms,j.due_ms,j.deadline_ms,j.policy_revision,
 CASE WHEN length(CAST(j.payload AS BLOB))<=16384 THEN j.payload END AS job_payload,
 s.owner AS source_owner,s.kind,s.id,s.revision AS source_revision,s.generation AS source_generation,CASE WHEN length(CAST(s.payload AS BLOB))<=65536 THEN s.payload END AS source_payload,
 n.owner AS occurrence_owner,n.recipient AS occurrence_recipient,n.source_key AS occurrence_source,n.generation,n.revision AS occurrence_revision,n.state AS occurrence_state,CASE WHEN length(CAST(n.payload AS BLOB))<=16384 THEN n.payload END AS occurrence_payload,
 EXISTS(SELECT 1 FROM tx_retention r WHERE r.source_key=j.source_key AND r.owner=j.owner AND r.recipient=j.recipient AND r.recovery_epoch=? AND r.allowed=1) AS retained,
 NOT EXISTS(SELECT 1 FROM tx_occurrence x WHERE x.source_key=j.source_key AND x.recipient=j.recipient AND x.generation>n.generation) AS latest,
 NOT EXISTS(SELECT 1 FROM pcc_automation_run h WHERE h.job_key=j.record_key OR h.occurrence_key=j.occurrence_key) AS unused
 FROM authorised a LEFT JOIN due j ON 1=1 LEFT JOIN tx_source s ON s.source_key=j.source_key LEFT JOIN tx_occurrence n ON n.record_key=j.occurrence_key ORDER BY j.due_ms,j.record_key`;
type Stored=Readonly<{work:Work;jobValues:Value[];occurrenceValues:Value[];sourceValues:Value[];due:number;deadline:number}>;
const stamp=(j:Job,g:ScheduledGrant)=>({sourceRevision:j.sourceRevision,configRevision:j.configRevision,authorityEpoch:j.authorityEpoch,recoveryEpoch:g.recoveryEpoch});
function decode(raw:unknown,g:ScheduledGrant,policy:Policy,now:number):Stored|null{
 if(!object(raw)||raw.ok!==1||typeof raw.job_key!=='string'||typeof raw.occurrence_key!=='string'||typeof raw.source_key!=='string'||raw.owner!==g.ownerScope||raw.recipient!==g.recipientScope||raw.source_owner!==g.ownerScope||raw.occurrence_owner!==g.ownerScope||raw.occurrence_recipient!==g.recipientScope||raw.occurrence_source!==raw.source_key||raw.job_state!=='pending'||raw.occurrence_state!=='pending'||raw.lease_until_ms!==null||raw.policy_revision!==g.policyRevision||raw.retained!==1||raw.latest!==1||raw.unused!==1||!int(raw.job_revision)||!int(raw.occurrence_revision)||!int(raw.source_revision)||!int(raw.generation,0)||raw.source_generation!==raw.generation||!int(raw.fence,0)||!int(raw.due_ms,0)||raw.due_ms>now||!int(raw.deadline_ms)||raw.deadline_ms<=raw.due_ms||typeof raw.job_payload!=='string'||typeof raw.occurrence_payload!=='string'||typeof raw.source_payload!=='string'||!opaque(raw.id)||(raw.kind!=='task'&&raw.kind!=='goal'))return null;
 const j=JSON.parse(raw.job_payload) as Job,n=JSON.parse(raw.occurrence_payload) as Notification,s=JSON.parse(raw.source_payload),i=n.identity;
 if(!object(j)||!object(n)||!object(s)||!object(i)||!object(n.dispatch)||j.recordKey!==raw.job_key||j.jobKey!=='reminder.in_app'||j.handlerVersion!=='1'||!opaque(j.logicalOccurrenceId)||j.recordKey!==JSON.stringify([g.ownerScope,g.recipientScope,j.jobKey,j.logicalOccurrenceId])||j.ownerScope!==g.ownerScope||j.recipientScope!==g.recipientScope||j.state!=='pending'||j.revision!==raw.job_revision||j.fence!==raw.fence||j.lease!==null||j.intent!==false||j.eligible!==true||!int(j.attempt)||j.attempt>policy.maxAttempts||!int(j.continuations,0)||j.continuations>policy.maxContinuations||!int(n.fence,0)||n.lease!==null||n.intent!==false||n.receiptId!==null||n.readAt!==null||n.state!=='pending'||n.revision!==raw.occurrence_revision||n.dispatch.eligible!==true||!int(n.dispatch.attempts,0)||n.dispatch.attempts>=policy.maxAttempts||n.dispatch.maxAttempts!==policy.maxAttempts||n.recordKey!==raw.occurrence_key||n.ownerScope!==g.ownerScope||n.recipientScope!==g.recipientScope||i.ownerScope!==g.ownerScope||i.recipientScope!==g.recipientScope||i.domain!=='productivity'||i.type!==raw.kind||i.sourceId!==raw.id||i.ruleId!==raw.kind+'.due'||i.logicalOccurrenceId!=='due'||i.channel!=='in_app'||i.generation!==raw.generation||n.recordKey!==JSON.stringify([i.ownerScope,i.recipientScope,i.domain,i.type,i.sourceId,i.ruleId,i.logicalOccurrenceId,i.generation,i.channel])||raw.source_key!==JSON.stringify([g.ownerScope,raw.kind,raw.id])||s.ownerScope!==g.ownerScope||s.kind!==raw.kind||s.id!==raw.id||s.revision!==raw.source_revision||s.generation!==raw.generation||s.deleted!==false||s.status!=='open'||!instant(s.due)||s.due!==n.scheduledForUtc||s.due!==j.scheduledForUtc||Date.parse(s.due)!==raw.due_ms||j.sourceRevision!==raw.source_revision||n.sourceRevision!==raw.source_revision||j.configRevision!==g.configRevision||n.configRevision!==g.configRevision||j.authorityEpoch!==g.authorityEpoch||n.authorityEpoch!==g.authorityEpoch||!['low','normal','high'].includes(s.priority as string)||(j.notBeforeUtc!==null&&!instant(j.notBeforeUtc))||(n.dispatch.notBeforeUtc!==null&&!instant(n.dispatch.notBeforeUtc)))return null;
 const current={...stamp(j,g),ownerScope:g.ownerScope,recipientScope:g.recipientScope,recordKey:j.recordKey,runtimeDispatchAllowed:true,reconciled:true,retentionAllowed:true,enabled:true,authorityActive:true};
 const work:Work={job:j,notification:n,source:{ownerScope:g.ownerScope,recipientScope:g.recipientScope,sourceId:raw.id,kind:raw.kind,revision:raw.source_revision,generation:raw.generation,due:s.due,eligible:true,notificationKey:n.recordKey},current,deadlineUtc:new Date(raw.deadline_ms).toISOString(),priority:s.priority==='high'?2:s.priority==='normal'?1:0,jobAvailable:true,latestOccurrenceVerified:true,nextEffect:'no_effect',policy};
 return {work,jobValues:[raw.job_key,raw.source_key,raw.occurrence_key,g.ownerScope,g.recipientScope,raw.job_revision,'pending',raw.fence,null,raw.due_ms,raw.deadline_ms,g.policyRevision,raw.job_payload],occurrenceValues:[raw.occurrence_key,raw.source_key,g.ownerScope,g.recipientScope,raw.generation,raw.occurrence_revision,'pending',raw.occurrence_payload],sourceValues:[raw.source_key,g.ownerScope,raw.kind,raw.id,raw.source_revision,raw.generation,raw.source_payload],due:raw.due_ms,deadline:raw.deadline_ms};
}
const jobExact='EXISTS(SELECT 1 FROM pcc_automation_job WHERE record_key=? AND source_key=? AND occurrence_key=? AND owner=? AND recipient=? AND revision=? AND state=? AND fence=? AND lease_until_ms IS ? AND due_ms=? AND deadline_ms=? AND policy_revision=? AND payload=?)';
const occurrenceExact='EXISTS(SELECT 1 FROM tx_occurrence WHERE record_key=? AND source_key=? AND owner=? AND recipient=? AND generation=? AND revision=? AND state=? AND payload=?)';
const sourceExact='EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind=? AND id=? AND revision=? AND generation=? AND payload=?)';
const retained='EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1)';
const latest='NOT EXISTS(SELECT 1 FROM tx_occurrence WHERE source_key=? AND recipient=? AND generation>?)';
const historyAbsent='NOT EXISTS(SELECT 1 FROM pcc_automation_run WHERE job_key=? OR occurrence_key=?)';
function rowValues(s:Stored,j:Job,n:Notification):Stored{
 const jp=JSON.stringify(j),np=JSON.stringify(n);if(new TextEncoder().encode(jp).length>16384||new TextEncoder().encode(np).length>16384)throw Error('size');
 const a=[...s.jobValues],b=[...s.occurrenceValues];a[5]=j.revision;a[6]=j.state;a[7]=j.fence;a[8]=j.lease?.untilMs??null;a[12]=jp;b[5]=n.revision;b[6]=n.state;b[7]=np;return {...s,work:{...s.work,job:j,notification:n},jobValues:a,occurrenceValues:b};
}
function gate(g:ScheduledGrant,s:Stored,now:number,expires:number):Predicate{
 return {sql:`${auth} AND ${dbNow}<? AND ${dbNow}>=? AND ${sourceExact} AND ${retained} AND ${latest}`,args:[...authArgs(g,now),expires,s.due,...s.sourceValues,s.jobValues[1]!,g.ownerScope,g.recipientScope,g.recoveryEpoch,s.jobValues[1]!,g.recipientScope,s.occurrenceValues[4]!]};
}
function claimImage(w:Work,now:number,j:Job,n:Notification){
 const x=w.job,y=w.notification,p=w.policy,until=now+p.leaseMs;
 if(!int(until)||![x.revision,x.fence,y.revision,y.fence].every(v=>int(v,0)&&v<Number.MAX_SAFE_INTEGER)||now<Date.parse(x.scheduledForUtc)||(x.notBeforeUtc!==null&&now<Date.parse(x.notBeforeUtc))||(y.dispatch.notBeforeUtc!==null&&now<Date.parse(y.dispatch.notBeforeUtc)))return false;
 return equal(j,{...x,revision:x.revision+1,state:'claimed',fence:x.fence+1,lease:{fence:x.fence+1,untilMs:until},eligible:false})&&equal(n,{...y,revision:y.revision+1,state:'claimed',fence:y.fence+1,lease:{fence:y.fence+1,untilMs:until},dispatch:{...y.dispatch,eligible:false,attempts:y.dispatch.attempts+1}});
}
function finishImage(w:Work,j:Job,n:Notification,receiptId:string){
 const x=w.job,y=w.notification;if(x.revision>=Number.MAX_SAFE_INTEGER||y.revision>=Number.MAX_SAFE_INTEGER)return false;
 return equal(j,{...x,revision:x.revision+1,state:'completed',lease:null,eligible:false,safeCode:'AVAILABLE',notBeforeUtc:null})&&equal(n,{...y,revision:y.revision+1,state:'delivered',lease:null,dispatch:{...y.dispatch,eligible:false,safeCode:'AVAILABLE',notBeforeUtc:null},receiptId});
}
// One invocation only. Local phase is not durable authority; any ambiguity
// prevents another attempt, and core retains the durable held ticket/attempt.
export function createScheduledPairStorage(db:PreferencesDatabase,admission:ScheduledAdmission,clock:()=>number=Date.now):ExecutionStore{
 let begun=false,claimTried=false,finishTried=false;
 let tick:{ticket:string;quota:Quota;grant:ScheduledGrant;rows:Stored[];scanAt:number}|null=null;
 let held:{row:Stored;receiptId:string;claimAt:number;deadlineMs:number}|null=null;
 async function commit(old:Stored,next:Stored,g:ScheduledGrant,now:number,expires:number,p:ScheduledPreparation,receiptId:string|null){
  const c=gate(g,old,now,expires),jobId=old.jobValues[0]!,occId=old.jobValues[2]!;
  const before=`NOT EXISTS(SELECT 1 FROM tx_batch_guard WHERE id IN(1,2,3,4)) AND ${c.sql} AND ${jobExact} AND ${occurrenceExact} AND ${historyAbsent} AND (${p.before.sql})`;
  const history=[jobId,occId,g.ownerScope,g.recipientScope,receiptId,now,'AVAILABLE'];
  const last=receiptId===null?historyAbsent:'EXISTS(SELECT 1 FROM pcc_automation_run WHERE job_key=? AND occurrence_key=? AND owner=? AND recipient=? AND receipt_id=? AND completed_ms=? AND safe_code=?)';
  const marks='(SELECT count(*) FROM tx_batch_guard WHERE id IN(1,3,4) AND ok=1)=3';
  const after=`${c.sql} AND ${jobExact} AND ${occurrenceExact} AND ${last} AND ${marks} AND (${p.after.sql})`;
  const stmts=[bind(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(1,CASE WHEN ${before} THEN 1 ELSE 0 END)`,[...c.args,...old.jobValues,...old.occurrenceValues,jobId,occId,...p.before.args]),...p.beforePair,
   bind(db,'UPDATE pcc_automation_job SET revision=?,state=?,fence=?,lease_until_ms=?,payload=? WHERE record_key=? AND revision=? AND payload=?',[next.jobValues[5]!,next.jobValues[6]!,next.jobValues[7]!,next.jobValues[8]!,next.jobValues[12]!,jobId,old.jobValues[5]!,old.jobValues[12]!]),
   bind(db,'UPDATE tx_occurrence SET revision=?,state=?,payload=? WHERE record_key=? AND revision=? AND payload=?',[next.occurrenceValues[5]!,next.occurrenceValues[6]!,next.occurrenceValues[7]!,occId,old.occurrenceValues[5]!,old.occurrenceValues[7]!]),
   ...(receiptId===null?[]:[bind(db,'INSERT INTO pcc_automation_run(job_key,occurrence_key,owner,recipient,receipt_id,completed_ms,safe_code) VALUES(?,?,?,?,?,?,?)',history)]),...p.afterPair,
   bind(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(2,CASE WHEN ${after} THEN 1 ELSE 0 END)`,[...c.args,...next.jobValues,...next.occurrenceValues,...(receiptId===null?[jobId,occId]:history),...p.after.args]),bind(db,'DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)')];
  const result=await db.batch(stmts);return result.length===stmts.length&&result.every(x=>x.success===true);
 }
 return Object.freeze({
  async beginTick(now:number,limit:30,requested:Budget):Promise<Scan|null>{try{
   if(begun||limit!==30||!equal(requested,reserve)||!int(now,0))return null;begun=true;
   const raw=await admission.beginTick(now,limit,requested),end=clock();if(!raw||!opaque(raw.ticket)||!validGrant(raw.grant,end)||!validQuota(raw.quota,end)||!policyValid(raw.policy)||end<now)return null;
   const {ticket,quota,grant,policy}=structuredClone(raw);
   const q=await db.batch([bind(db,SCHEDULED_SCAN_SQL,[...authArgs(grant,end),grant.ownerScope,grant.recipientScope,now,limit,grant.recoveryEpoch])]),after=clock();
   if(q.length!==1||q[0]?.success!==true||!Array.isArray(q[0].results)||q[0].results.length<1||q[0].results.length>30||after<end||!validGrant(grant,after)||!validQuota(quota,after))return null;
   const rows:Stored[]=[];for(const row of q[0].results){if(object(row)&&row.ok===1&&row.job_key===null&&q[0].results.length===1)break;const decoded=decode(row,grant,policy,now);if(!decoded)return null;rows.push(decoded);}
   tick={ticket,quota,grant,rows,scanAt:now};return {ticket,quota:structuredClone(quota),rows:rows.map(r=>structuredClone(r.work))};
  }catch{return null;}},
  async claim(input:Claim):Promise<Claimed|null>{try{
   if(!tick||claimTried||input.ticket!==tick.ticket)return null;claimTried=true;const p=structuredClone(input),{grant,quota}=tick,now=clock(),s=tick.rows.find(r=>r.work.job.recordKey===p.expected.job.recordKey);
   if(!s||!int(p.nowMs,0)||now<p.nowMs||!validGrant(grant,now)||!validQuota(quota,now)||!fits(quota.remaining,total)||!fits(quota.schedulerDailyRemaining,total)||p.nowMs<tick.scanAt||now>=s.deadline||!equal(p.expected,s.work)||!equal(p.selection.reservation,total)||p.selection.recordKey!==s.work.job.recordKey||p.selection.revision!==s.work.job.revision||p.selection.fence!==s.work.job.fence||!equal(p.selection.stamp,stamp(s.work.job,grant))||p.selection.handlerVersion!==s.work.job.handlerVersion||p.selection.attempt!==s.work.job.attempt||p.selection.continuations!==s.work.job.continuations||p.selection.scheduledForUtc!==s.work.job.scheduledForUtc||p.selection.unit!=='final'||!claimImage(s.work,p.nowMs,p.job,p.notification))return null;
   const next=rowValues(s,p.job,p.notification),receiptId=await hash(JSON.stringify(['pcc-reminder-availability-v1',p.job.recordKey,p.notification.recordKey]));
   const prepared=await admission.prepareClaim(structuredClone(p),structuredClone(grant)),ready=clock();
   if(!prepared||!int(ready,0)||ready<now||!int(prepared.deadlineMs)||prepared.deadlineMs<=ready)return null;
   const expiry=Math.min(grant.expiresAtMs,quota.validUntilMs,s.deadline,p.job.lease!.untilMs,p.notification.lease!.untilMs,prepared.deadlineMs);
   if(ready>=expiry||!await commit(s,next,grant,p.nowMs,expiry,prepared,null))return null;
   const end=clock();if(!int(end,0)||end<ready||end>=expiry)return null;held={row:next,receiptId,claimAt:p.nowMs,deadlineMs:expiry};return {work:structuredClone(next.work),receiptId};
  }catch{return null;}},
  async finish(input:Settlement):Promise<boolean>{try{
   if(!tick||!held||finishTried||input.ticket!==tick.ticket)return false;finishTried=true;const p=structuredClone(input),{grant,quota}=tick,s=held.row,now=clock();
   if(!int(p.nowMs,0)||now<p.nowMs||p.nowMs<held.claimAt||!validGrant(grant,now)||!validQuota(quota,now)||p.result!=='AVAILABLE'||p.receiptId!==held.receiptId||!equal(p.expected,s.work)||!s.work.job.lease||!s.work.notification.lease||!finishImage(s.work,p.job,p.notification,p.receiptId))return false;
   const originalExpiry=Math.min(grant.expiresAtMs,quota.validUntilMs,s.deadline,s.work.job.lease.untilMs,s.work.notification.lease.untilMs,held.deadlineMs);if(now>=originalExpiry)return false;
   const next=rowValues(s,p.job,p.notification),prepared=await admission.prepareFinish(structuredClone(p),structuredClone(grant)),ready=clock();
   if(!prepared||!int(ready,0)||ready<now||ready>=originalExpiry||!int(prepared.deadlineMs)||prepared.deadlineMs<=ready)return false;
   const proofDeadline=settlementQuotaDeadline(quota,{ticket:p.ticket,grantProofId:grant.proofId,policyRevision:grant.policyRevision,quotaRevision:grant.quotaRevision,claimAtMs:held.claimAt},prepared.quotaProof,ready);
   if(proofDeadline===null)return false;
   const expiry=Math.min(originalExpiry,proofDeadline,prepared.deadlineMs);
   if(!await commit(s,next,grant,p.nowMs,expiry,prepared,p.receiptId))return false;
   const end=clock();return int(end,0)&&end>=ready&&end<expiry;
  }catch{return false;}}
 });
}
