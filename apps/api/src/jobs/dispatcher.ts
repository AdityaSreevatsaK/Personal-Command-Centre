import {claimJob, claimNotification, settleJob, settleNotification, type Job, type Notification, type Policy, type Guard} from './transitions';
import {occurrenceKey} from '../../../../packages/shared-core/contracts';

// S01 pins the reviewed PCC-Automation scheduler implementation. No cross-repo runtime fetch.
export type Budget = Readonly<{queries:number;reads:number;writes:number;calls:number}>;
export type Stamp = Readonly<{sourceRevision:number;configRevision:number;authorityEpoch:number;recoveryEpoch:number}>;
export type Current = Stamp & Readonly<{ownerScope:string;recipientScope:string;recordKey:string;runtimeDispatchAllowed:boolean;reconciled:boolean;retentionAllowed:boolean;enabled:boolean;authorityActive:boolean}>;
export type Candidate = Readonly<{ownerScope:string;recipientScope:string;jobKey:string;logicalOccurrenceId:string;recordKey:string;scheduledForUtc:string;revision:number;fence:number;stamp:Stamp;current:Current|null;state:Job['state'];eligible:boolean;jobAvailable:boolean;latestOccurrenceVerified:boolean;nextEffect:'no_effect'|'committed'|'unknown';intent:boolean;attempt:number;maxAttempts:number;continuations:number;maxContinuations:number;unit:'final'|'checkpoint';handlerVersion:string;currentHandlerVersion:string;priority:0|1|2;notBeforeUtc:string|null;deadlineUtc:string;cost:Budget}>;
export type Quota = Readonly<{freeCapacityVerified:boolean;observedAtMs:number;validUntilMs:number;remaining:Budget;schedulerDailyRemaining:Budget}>;
export type Selection = Readonly<{kind:'blocked';code:'INVALID_SNAPSHOT'|'QUOTA_UNKNOWN'|'QUOTA_EXHAUSTED'}>|Readonly<{kind:'idle';code:'NO_ELIGIBLE_WORK'}>|Readonly<{kind:'selected';recordKey:string;scheduledForUtc:string;revision:number;fence:number;stamp:Stamp;handlerVersion:string;attempt:number;continuations:number;unit:Candidate['unit'];reservation:Budget;canCheckpoint:boolean}>;
export type Selector = (nowMs:number,candidates:readonly Candidate[],quota:Quota|null)=>Selection;
export const REMINDER_JOB='reminder.in_app';
export const REMINDER_VERSION='1';
// Scan reserve and handler cost are estimates, NOT measured D1/CPU allowance. Port denies unknown capacity.
export const SCAN_RESERVE:Budget=Object.freeze({queries:4,reads:30,writes:6,calls:0});
export const REMINDER_COST:Budget=Object.freeze({queries:6,reads:70,writes:14,calls:0});
export type SourceProof=Readonly<{ownerScope:string;recipientScope:string;sourceId:string;kind:'task'|'goal';revision:number;generation:number;due:string;eligible:boolean;notificationKey:string}>;
export type Work=Readonly<{job:Job;notification:Notification;source:SourceProof;current:Current;deadlineUtc:string;priority:0|1|2;jobAvailable:boolean;latestOccurrenceVerified:boolean;nextEffect:Candidate['nextEffect'];policy:Policy}>;
export type Scan=Readonly<{ticket:string;quota:Quota;rows:readonly Work[]}>;
export type Claim=Readonly<{ticket:string;expected:Work;selection:Extract<Selection,{kind:'selected'}>;job:Job;notification:Notification;nowMs:number}>;
export type Claimed=Readonly<{work:Work;receiptId:string}>;
export type Settlement=Readonly<{ticket:string;expected:Work;job:Job;notification:Notification;receiptId:string;nowMs:number;result:'AVAILABLE'}>;
export interface ExecutionStore {
  // Reserve bounded dispatcher cost before scanning, return pre-reservation quota snapshot for selector.
  // Ticket is unique/one-use; no scan when free headroom or independent authority is unknown.
  beginTick(nowMs:number,limit:30,reserve:Budget):Promise<Scan|null>;
  // Atomically consume scan ticket, reserve remaining handler budget and compare exact job, notification,
  // source + latest generation, current authority/config/recovery/retention/no-effect, due, deadline,
  // leases, scoped job exclusivity and quota against authoritative clock. Return persisted claimed rows.
  claim(proposal:Claim):Promise<Claimed|null>;
  // Atomically commit delivered availability receipt (unique scoped occurrence), final job and run history.
  // Recheck exact claimed rows/fences, current independent authority, source/latest generation, epoch,
  // deadline/lease expiry, receipt absence, reservation. Return true ONLY after durable commit.
  finish(proposal:Settlement):Promise<boolean>;
}
export type TickResult=Readonly<{status:'idle'|'blocked'|'completed'|'unavailable';code:string}>;
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&!/[^A-Za-z0-9_-]/.test(x);
const stamp=(w:Work):Stamp=>({sourceRevision:w.job.sourceRevision,configRevision:w.job.configRevision,authorityEpoch:w.job.authorityEpoch,recoveryEpoch:w.current.recoveryEpoch});
const same=(a:Stamp,b:Stamp)=>a.sourceRevision===b.sourceRevision&&a.configRevision===b.configRevision&&a.authorityEpoch===b.authorityEpoch&&a.recoveryEpoch===b.recoveryEpoch;
const guard=(x:Job|Notification,nowMs:number):Guard=>({ownerScope:x.ownerScope,recipientScope:x.recipientScope,sourceRevision:x.sourceRevision,configRevision:x.configRevision,authorityEpoch:x.authorityEpoch,recordKey:x.recordKey,expectedRevision:x.revision,nowMs,enabled:true,reconciled:true});
const canonical=(v:unknown):string=>v!==null&&typeof v==='object'?(Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}'):JSON.stringify(v);
function validate(w:Work):boolean {
 const {job:j,notification:n,source:s,current:c}=w,i=n.identity;
 return j.jobKey===REMINDER_JOB&&j.handlerVersion===REMINDER_VERSION&&j.recordKey===JSON.stringify([j.ownerScope,j.recipientScope,j.jobKey,j.logicalOccurrenceId])&&i.channel==='in_app'&&i.domain==='productivity'&&i.type===s.kind&&i.ruleId===s.kind+'.due'&&i.logicalOccurrenceId==='due'&&n.recordKey===occurrenceKey(i)&&s.notificationKey===n.recordKey&&s.sourceId===i.sourceId&&s.generation===i.generation&&s.due===n.scheduledForUtc&&j.scheduledForUtc===s.due&&s.eligible===true&&s.ownerScope===j.ownerScope&&s.recipientScope===j.recipientScope&&n.ownerScope===j.ownerScope&&n.recipientScope===j.recipientScope&&i.ownerScope===j.ownerScope&&i.recipientScope===j.recipientScope&&s.revision===j.sourceRevision&&n.sourceRevision===j.sourceRevision&&n.configRevision===j.configRevision&&n.authorityEpoch===j.authorityEpoch&&c.ownerScope===j.ownerScope&&c.recipientScope===j.recipientScope&&c.recordKey===j.recordKey&&same(stamp(w),c)&&Number.isSafeInteger(c.recoveryEpoch)&&c.recoveryEpoch>0&&c.runtimeDispatchAllowed===true&&c.reconciled===true&&c.retentionAllowed===true&&c.enabled===true&&c.authorityActive===true&&w.latestOccurrenceVerified===true&&w.jobAvailable===true&&w.nextEffect==='no_effect'&&j.intent===false&&n.intent===false&&n.receiptId===null&&n.readAt===null;
}
function candidate(w:Work):Candidate {
 const j=w.job,n=w.notification;
 return {ownerScope:j.ownerScope,recipientScope:j.recipientScope,jobKey:j.jobKey,logicalOccurrenceId:j.logicalOccurrenceId,recordKey:j.recordKey,scheduledForUtc:j.scheduledForUtc,revision:j.revision,fence:j.fence,stamp:stamp(w),current:w.current,state:j.state,eligible:j.eligible&&n.state==='pending'&&n.dispatch.eligible&&validate(w),jobAvailable:w.jobAvailable,latestOccurrenceVerified:w.latestOccurrenceVerified,nextEffect:w.nextEffect,intent:j.intent,attempt:j.attempt,maxAttempts:w.policy.maxAttempts,continuations:j.continuations,maxContinuations:w.policy.maxContinuations,unit:'final',handlerVersion:j.handlerVersion,currentHandlerVersion:REMINDER_VERSION,priority:w.priority,notBeforeUtc:[j.notBeforeUtc,n.dispatch.notBeforeUtc].filter((x):x is string=>x!==null).sort().at(-1)??null,deadlineUtc:w.deadlineUtc,cost:REMINDER_COST};
}
/** Execute at most one trusted in-app unit, no provider or automatic retry. A failed/ambiguous
 * persistence response is unavailable, never a new attempt. Durable recovery is separate. */
export async function dispatchReminderTick(store:ExecutionStore,select:Selector,clock:()=>number):Promise<TickResult>{
 try {
  const now=clock();if(!Number.isSafeInteger(now)||now<0)return {status:'blocked',code:'INVALID_CLOCK'};
  const raw=await store.beginTick(now,30,SCAN_RESERVE);if(!raw)return {status:'blocked',code:'CAPACITY_UNAVAILABLE'};
  const scan=structuredClone(raw);if(!opaque(scan.ticket)||!Array.isArray(scan.rows)||scan.rows.length>30)return {status:'blocked',code:'INVALID_SCAN'};
  const candidates=scan.rows.map(candidate),chosen=select(now,candidates,scan.quota);
  if(chosen.kind!=='selected')return {status:chosen.kind,code:chosen.code};
  const w=scan.rows.find(x=>x.job.recordKey===chosen.recordKey),p=candidates.find(x=>x.recordKey===chosen.recordKey);
  if(!w||!p||!p.eligible||!validate(w)||chosen.unit!=='final'||chosen.revision!==w.job.revision||chosen.fence!==w.job.fence||chosen.handlerVersion!==w.job.handlerVersion||chosen.scheduledForUtc!==w.job.scheduledForUtc||!same(chosen.stamp,stamp(w))||chosen.attempt!==w.job.attempt||chosen.continuations!==w.job.continuations||canonical(chosen.reservation)!==canonical({queries:10,reads:100,writes:20,calls:0}))return {status:'blocked',code:'INVALID_SELECTION'};
  const claimAt=clock();if(!Number.isSafeInteger(claimAt)||claimAt<now||claimAt>=Date.parse(w.deadlineUtc)||claimAt>=scan.quota.validUntilMs)return {status:'blocked',code:'SCAN_EXPIRED'};
  const job=claimJob(w.job,guard(w.job,claimAt),w.policy,REMINDER_VERSION),notification=claimNotification(w.notification,guard(w.notification,claimAt),w.policy);
  const claimed=await store.claim({ticket:scan.ticket,expected:w,selection:chosen,job,notification,nowMs:claimAt});
  if(!claimed)return {status:'unavailable',code:'CLAIM_UNCONFIRMED'};
  const live=structuredClone(claimed.work),receiptId=claimed.receiptId;
  if(!opaque(receiptId)||canonical(live)!==canonical({...w,job,notification}))return {status:'unavailable',code:'CLAIM_UNCONFIRMED'};
  const finishAt=clock();if(!Number.isSafeInteger(finishAt)||finishAt<claimAt||finishAt>=Date.parse(live.deadlineUtc))return {status:'unavailable',code:'CLAIM_HELD'};
  const available=settleNotification(live.notification,guard(live.notification,finishAt),live.notification.fence,live.policy,{kind:'delivered',receiptId});
  // no_effect refers to external submission: the in-app availability write is in the SAME transaction as job finality.
  const complete=settleJob(live.job,guard(live.job,finishAt),live.policy,live.job.fence,{status:'completed',safeCode:'AVAILABLE',counters:{available:1}},'no_effect');
  if(!await store.finish({ticket:scan.ticket,expected:live,job:complete,notification:available,receiptId,nowMs:finishAt,result:'AVAILABLE'}))return {status:'unavailable',code:'SETTLEMENT_UNCONFIRMED'};
  return {status:'completed',code:'AVAILABLE'};
 } catch {return {status:'unavailable',code:'EXECUTION_UNCONFIRMED'};}
}
