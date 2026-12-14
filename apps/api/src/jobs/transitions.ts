// Pure, inactive transition policy. All arguments are trusted server snapshots;
// persist only with atomic revision/fence/authority/epoch guards. No I/O here.
import { occurrenceKey, isUtcInstant, type OccurrenceIdentity, type DeliveryState, type DispatchEligibility, type JobResult } from '../../../../packages/shared-core/contracts';

export type Scope = Readonly<{ownerScope:string; recipientScope:string; sourceRevision:number; configRevision:number; authorityEpoch:number}>;
export type Guard = Scope & Readonly<{recordKey:string; expectedRevision:number; nowMs:number; enabled:boolean; reconciled:boolean}>;
export type Policy = Readonly<{maxAttempts:number; maxContinuations:number; leaseMs:number; maxBackoffMs:number}>;
type Lease = Readonly<{fence:number; untilMs:number}>;
type Base = Scope & Readonly<{recordKey:string; revision:number; scheduledForUtc:string; fence:number; lease:Lease|null; intent:boolean}>;
export type Notification = Base & Readonly<{identity:OccurrenceIdentity; state:DeliveryState; dispatch:Readonly<DispatchEligibility>; receiptId:string|null; readAt:string|null}>;
export type Job = Base & Readonly<{jobKey:string; logicalOccurrenceId:string; handlerVersion:string; state:'pending'|'claimed'|'completed'|'failed'|'uncertain'; attempt:number; continuations:number; eligible:boolean; safeCode:string|null; notBeforeUtc:string|null; cursor:string|null}>;
export type EffectEvidence = 'no_effect'|'committed'|'unknown';

function requireThat(ok:unknown, code:string): asserts ok {if(!ok)throw new Error(code)}
const integer=(n:unknown,min=0,max=Number.MAX_SAFE_INTEGER):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const jobName=(v:unknown):v is string=>typeof v==='string'&&v.length<=128&&/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*$/.test(v)&&! /[^a-z0-9_.-]/.test(v);
const version=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_.-]/.test(v);
const safeCode=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=64&&/^[A-Z]/.test(v)&&! /[^A-Z0-9_]/.test(v);
const instant=(v:unknown):number=>{requireThat(isUtcInstant(v),'INVALID_INSTANT');return Date.parse(v)};
const advance=(n:number):number=>{requireThat(integer(n,0,Number.MAX_SAFE_INTEGER-1),'COUNTER_EXHAUSTED');return n+1};
const scope=(v:Scope):void=>{requireThat(opaque(v.ownerScope)&&opaque(v.recipientScope)&&integer(v.sourceRevision,1)&&integer(v.configRevision,1)&&integer(v.authorityEpoch,1),'INVALID_SCOPE')};
const copyScope=(s:Scope):Scope=>({ownerScope:s.ownerScope,recipientScope:s.recipientScope,sourceRevision:s.sourceRevision,configRevision:s.configRevision,authorityEpoch:s.authorityEpoch});
const sameScope=(a:Scope,b:Scope)=>a.ownerScope===b.ownerScope&&a.recipientScope===b.recipientScope&&a.configRevision===b.configRevision&&a.authorityEpoch===b.authorityEpoch;
function validatePolicy(p:Policy){requireThat(integer(p.maxAttempts,1,100)&&integer(p.maxContinuations,0,1000)&&integer(p.leaseMs,1,86400000)&&integer(p.maxBackoffMs,1,604800000),'INVALID_POLICY')}
function baseGuard(r:Base,g:Guard,allowSourceChange=false){
  scope(r);scope(g);instant(r.scheduledForUtc);
  requireThat(integer(g.nowMs,0,8640000000000000)&&integer(r.revision,1)&&integer(r.fence)&&typeof r.intent==='boolean','INVALID_STATE');
  requireThat(g.recordKey===r.recordKey&&g.expectedRevision===r.revision&&sameScope(r,g)&&(allowSourceChange?g.sourceRevision>=r.sourceRevision:g.sourceRevision===r.sourceRevision),'STALE_CONTEXT');
  requireThat(g.enabled===true&&g.reconciled===true,'DISPATCH_BLOCKED');
  if(r.lease!==null)requireThat(integer(r.lease.fence,1)&&r.lease.fence===r.fence&&integer(r.lease.untilMs,1,8640000000000000),'INVALID_LEASE');
}
function active(r:Base,g:Guard,fence:number){baseGuard(r,g);requireThat(r.lease!==null&&integer(fence,1)&&r.fence===fence&&r.lease.untilMs>g.nowMs,'STALE_LEASE')}
function lease(r:Base,g:Guard,p:Policy):Lease{validatePolicy(p);const untilMs=g.nowMs+p.leaseMs;requireThat(integer(untilMs,1,8640000000000000),'INVALID_LEASE');return {fence:advance(r.fence),untilMs}}
function due(r:Base,g:Guard,notBeforeUtc:string|null){requireThat(instant(r.scheduledForUtc)<=g.nowMs&&(notBeforeUtc===null||instant(notBeforeUtc)<=g.nowMs),'NOT_DUE')}
function retryAt(at:unknown,g:Guard,p:Policy):string{validatePolicy(p);const ms=instant(at);requireThat(ms>g.nowMs&&ms-g.nowMs<=p.maxBackoffMs,'INVALID_BACKOFF');return at as string}
function notificationGuard(n:Notification){
  requireThat(n.recordKey===occurrenceKey(n.identity),'INVALID_RECORD_KEY');requireThat(n.identity.ownerScope===n.ownerScope&&n.identity.recipientScope===n.recipientScope,'INVALID_SCOPE');
  requireThat(['pending','claimed','accepted','delivered','failed','cancelled','uncertain'].includes(n.state)&&((n.state==='claimed')===(n.lease!==null))&&!(n.state==='pending'&&n.intent),'INVALID_STATE');
  requireThat(typeof n.dispatch.eligible==='boolean'&&integer(n.dispatch.maxAttempts,1,100)&&integer(n.dispatch.attempts,0,n.dispatch.maxAttempts)&&(n.state==='pending'||!n.dispatch.eligible)&&(n.state!=='claimed'||n.dispatch.attempts>0),'INVALID_STATE');
  // A receipt is incompatible with a fresh/reclaimable claim; never re-arm such a corrupt row.
  if(n.state==='pending'||n.state==='claimed')requireThat(n.receiptId===null,'INVALID_RECEIPT');
  requireThat(n.state!=='accepted'||n.identity.channel==='email','INVALID_STATE');
  if(n.state==='accepted'||n.state==='delivered')requireThat(opaque(n.receiptId),'INVALID_RECEIPT');
  if(n.readAt!==null)instant(n.readAt);
}
function nclose(n:Notification,state:DeliveryState,code:string,receiptId=n.receiptId):Notification{return {...n,revision:advance(n.revision),state,lease:null,dispatch:{...n.dispatch,eligible:false,safeCode:code,notBeforeUtc:null},receiptId}}
function npending(n:Notification,code:string,notBeforeUtc:string|null):Notification{return {...n,revision:advance(n.revision),state:'pending',lease:null,intent:false,dispatch:{...n.dispatch,eligible:true,safeCode:code,notBeforeUtc}}}

export function createNotification(identity:OccurrenceIdentity,scheduledForUtc:string,s:Scope,p:Policy):Notification{
  occurrenceKey(identity);scope(s);instant(scheduledForUtc);validatePolicy(p);requireThat(identity.ownerScope===s.ownerScope&&identity.recipientScope===s.recipientScope,'INVALID_SCOPE');
  return {...copyScope(s),identity:{...identity},recordKey:occurrenceKey(identity),scheduledForUtc,revision:1,fence:0,lease:null,intent:false,state:'pending',dispatch:{eligible:true,safeCode:null,notBeforeUtc:null,attempts:0,maxAttempts:p.maxAttempts},receiptId:null,readAt:null};
}
export function claimNotification(n:Notification,g:Guard,p:Policy):Notification{
  notificationGuard(n);baseGuard(n,g);validatePolicy(p);requireThat(n.state==='pending'&&n.dispatch.eligible&&!n.intent&&n.dispatch.maxAttempts===p.maxAttempts&&n.dispatch.attempts<p.maxAttempts,'NOT_CLAIMABLE');due(n,g,n.dispatch.notBeforeUtc);
  const l=lease(n,g,p);return {...n,revision:advance(n.revision),state:'claimed',fence:l.fence,lease:l,dispatch:{...n.dispatch,eligible:false,attempts:advance(n.dispatch.attempts)}};
}
// Persist intent BEFORE any non-idempotent external invocation. This is a state proposal, not permission to call a provider.
export function recordNotificationIntent(n:Notification,g:Guard,fence:number):Notification{
  notificationGuard(n);active(n,g,fence);requireThat(n.state==='claimed'&&n.identity.channel==='email'&&!n.intent,'INVALID_INTENT');return {...n,revision:advance(n.revision),intent:true};
}
export type NotificationOutcome = Readonly<{kind:'accepted';receiptId:string}|{kind:'delivered';receiptId:string}|{kind:'retryable';provenNoEffect:boolean;notBeforeUtc:string}|{kind:'blocked';provenNoEffect:boolean;safeCode:string}|{kind:'failed';provenNoEffect:boolean}|{kind:'uncertain'}>;
export function settleNotification(n:Notification,g:Guard,fence:number,p:Policy,outcome:NotificationOutcome):Notification{
  notificationGuard(n);active(n,g,fence);validatePolicy(p);requireThat(n.dispatch.maxAttempts===p.maxAttempts,'POLICY_CHANGED');
  switch(outcome.kind){
    case 'accepted':requireThat(n.identity.channel==='email'&&n.intent&&opaque(outcome.receiptId),'INVALID_RECEIPT');return nclose(n,'accepted','ACCEPTED',outcome.receiptId);
    case 'delivered':requireThat(n.identity.channel==='in_app'&&!n.intent&&opaque(outcome.receiptId),'INVALID_RECEIPT');return nclose(n,'delivered','AVAILABLE',outcome.receiptId);
    case 'uncertain':return nclose(n,'uncertain','OUTCOME_UNCERTAIN');
    case 'retryable':case 'failed':case 'blocked':{
      requireThat(typeof outcome.provenNoEffect==='boolean','INVALID_EVIDENCE');
      if(n.intent&&outcome.provenNoEffect!==true)return nclose(n,'uncertain','OUTCOME_UNCERTAIN');
      if(outcome.kind==='failed')return nclose(n,'failed','TERMINAL_FAILURE');
      if(n.dispatch.attempts>=p.maxAttempts)return nclose(n,'failed','ATTEMPTS_EXHAUSTED');
      if(outcome.kind==='blocked'){requireThat(safeCode(outcome.safeCode),'INVALID_CODE');const r=npending(n,outcome.safeCode,null);return {...r,dispatch:{...r.dispatch,eligible:false}}}
      return npending(n,'RETRY_WAIT',retryAt(outcome.notBeforeUtc,g,p));
    }
    default:throw new Error('INVALID_OUTCOME');
  }
}
export function recoverNotification(n:Notification,g:Guard,p:Policy):Notification{
  notificationGuard(n);baseGuard(n,g);validatePolicy(p);requireThat(n.state==='claimed'&&n.lease!==null&&n.lease.untilMs<=g.nowMs&&n.dispatch.maxAttempts===p.maxAttempts,'NOT_EXPIRED');
  if(n.intent)return nclose(n,'uncertain','OUTCOME_UNCERTAIN');
  return n.dispatch.attempts>=p.maxAttempts?nclose(n,'failed','ATTEMPTS_EXHAUSTED'):npending(n,'LEASE_EXPIRED',null);
}
// Ordinary edits never change identity or due. An intent-bearing claim cannot be recalled safely.
export function revalidateNotification(n:Notification,g:Guard,observedDueUtc:string|null,sourceEligible:boolean):Notification{
  notificationGuard(n);baseGuard(n,g,true);requireThat(typeof sourceEligible==='boolean','INVALID_ELIGIBILITY');
  // A cleared or absent source due is represented explicitly as null, only for an ineligible source.
  // Keep the stored immutable due; never substitute a new timestamp or bypass the guard.
  if(observedDueUtc===null)requireThat(!sourceEligible,'INVALID_ELIGIBILITY');else instant(observedDueUtc);
  if(n.state!=='pending'&&n.state!=='claimed')return n;
  const obsolete=!sourceEligible||observedDueUtc!==n.scheduledForUtc;
  if(!obsolete&&g.sourceRevision===n.sourceRevision)return n;
  if(n.intent)return nclose(n,'uncertain','OUTCOME_UNCERTAIN');
  if(obsolete)return nclose(n,'cancelled','SOURCE_OBSOLETE');
  if(n.state==='claimed'&&n.dispatch.attempts>=n.dispatch.maxAttempts)return nclose(n,'failed','ATTEMPTS_EXHAUSTED');
  return {...n,revision:advance(n.revision),sourceRevision:g.sourceRevision,state:'pending',lease:null,dispatch:{...n.dispatch,eligible:n.state==='claimed'?true:n.dispatch.eligible}};
}
// Caller must prove explicit authorisation and latest generation; persist both records atomically.
export function reissueNotification(n:Notification,g:Guard,p:Policy,newDueUtc:string,authorised:boolean,duplicateRiskAcknowledged:boolean):Readonly<{previous:Notification;next:Notification}>{
  notificationGuard(n);baseGuard(n,g,true);requireThat(authorised===true&&n.state!=='claimed','REISSUE_NOT_AUTHORISED');
  if(n.state==='accepted'||n.state==='delivered'||n.state==='uncertain')requireThat(duplicateRiskAcknowledged===true,'DUPLICATE_RISK');
  const next=createNotification({...n.identity,generation:advance(n.identity.generation)},newDueUtc,g,p);
  return {previous:n.state==='pending'?nclose(n,'cancelled','EXPLICIT_REISSUE'):n,next};
}

// The complete job key is a persistence identity, not a globally shared job name.
const jobRecordKey=(s:Scope,jobKey:string,logicalOccurrenceId:string)=>JSON.stringify([s.ownerScope,s.recipientScope,jobKey,logicalOccurrenceId]);
export function createJob(jobKey:string,logicalOccurrenceId:string,handlerVersion:string,scheduledForUtc:string,s:Scope):Job{
  scope(s);instant(scheduledForUtc);requireThat(jobName(jobKey)&&opaque(logicalOccurrenceId)&&version(handlerVersion),'INVALID_JOB');return {...copyScope(s),jobKey,logicalOccurrenceId,handlerVersion,recordKey:jobRecordKey(s,jobKey,logicalOccurrenceId),scheduledForUtc,revision:1,fence:0,lease:null,intent:false,state:'pending',attempt:1,continuations:0,eligible:true,safeCode:null,notBeforeUtc:null,cursor:null};
}
function jobGuard(j:Job,p:Policy){validatePolicy(p);requireThat(j.recordKey===jobRecordKey(j,j.jobKey,j.logicalOccurrenceId)&&jobName(j.jobKey)&&opaque(j.logicalOccurrenceId)&&version(j.handlerVersion)&&['pending','claimed','completed','failed','uncertain'].includes(j.state)&&((j.state==='claimed')===(j.lease!==null))&&integer(j.attempt,1,p.maxAttempts)&&integer(j.continuations,0,p.maxContinuations)&&typeof j.eligible==='boolean'&&(j.state==='pending'||!j.eligible)&&!(j.state==='pending'&&j.intent)&&(j.cursor===null||opaque(j.cursor)),'INVALID_JOB')}
export function claimJob(j:Job,g:Guard,p:Policy,handlerVersion:string):Job{
  jobGuard(j,p);baseGuard(j,g);requireThat(j.state==='pending'&&j.eligible&&!j.intent&&j.handlerVersion===handlerVersion,'NOT_CLAIMABLE');due(j,g,j.notBeforeUtc);const l=lease(j,g,p);return {...j,revision:advance(j.revision),state:'claimed',fence:l.fence,lease:l,eligible:false};
}
export function recordJobIntent(j:Job,g:Guard,p:Policy,fence:number):Job{jobGuard(j,p);active(j,g,fence);requireThat(!j.intent,'INVALID_INTENT');return {...j,revision:advance(j.revision),intent:true}}
function jclose(j:Job,state:Job['state'],code:string):Job{return {...j,revision:advance(j.revision),state,lease:null,eligible:false,safeCode:code,notBeforeUtc:null}}
function jpending(j:Job,code:string,notBeforeUtc:string|null):Job{return {...j,revision:advance(j.revision),state:'pending',lease:null,intent:false,eligible:true,safeCode:code,notBeforeUtc}}
function validateResult(r:JobResult){requireThat(r&&['completed','checkpointed','retryable','failed','blocked','uncertain'].includes(r.status)&&safeCode(r.safeCode)&&r.counters!==null&&typeof r.counters==='object'&&!Array.isArray(r.counters),'INVALID_RESULT');const entries=Object.entries(r.counters);requireThat(entries.length<=16&&entries.every(([k,v])=>opaque(k)&&integer(v,0,1000000)),'INVALID_COUNTERS');if(r.cursor!==undefined)requireThat(r.status==='checkpointed'&&opaque(r.cursor),'INVALID_CURSOR');if(r.notBeforeUtc!==undefined){requireThat(['checkpointed','retryable','blocked'].includes(r.status),'INVALID_BACKOFF');instant(r.notBeforeUtc)}}
export function settleJob(j:Job,g:Guard,p:Policy,fence:number,result:JobResult,evidence:EffectEvidence):Job{
  jobGuard(j,p);active(j,g,fence);validateResult(result);requireThat(['no_effect','committed','unknown'].includes(evidence),'INVALID_EVIDENCE');
  if(result.status==='uncertain'||(j.intent&&(evidence==='unknown'||(evidence==='committed'&&!['completed','checkpointed'].includes(result.status)))))return jclose(j,'uncertain','OUTCOME_UNCERTAIN');
  if(j.intent&&['completed','checkpointed'].includes(result.status))requireThat(evidence==='committed','EFFECT_UNVERIFIED');
  if(!j.intent)requireThat(evidence==='no_effect','INVALID_EVIDENCE');
  if(result.status==='completed'||result.status==='failed')return jclose(j,result.status,result.safeCode);
  if(result.status==='blocked'){const n=jpending(j,result.safeCode,result.notBeforeUtc===undefined?null:retryAt(result.notBeforeUtc,g,p));return {...n,eligible:false}}
  if(result.status==='retryable'){if(j.attempt>=p.maxAttempts)return jclose(j,'failed','ATTEMPTS_EXHAUSTED');return {...jpending(j,result.safeCode,retryAt(result.notBeforeUtc,g,p)),attempt:advance(j.attempt)}}
  requireThat(result.status==='checkpointed'&&result.cursor!==undefined,'INVALID_CHECKPOINT');
  if(j.continuations>=p.maxContinuations)return jclose(j,'failed','CONTINUATIONS_EXHAUSTED');
  return {...jpending(j,result.safeCode,result.notBeforeUtc===undefined?null:retryAt(result.notBeforeUtc,g,p)),cursor:result.cursor,continuations:advance(j.continuations)};
}
export function recoverJob(j:Job,g:Guard,p:Policy):Job{
  jobGuard(j,p);baseGuard(j,g);requireThat(j.state==='claimed'&&j.lease!==null&&j.lease.untilMs<=g.nowMs,'NOT_EXPIRED');
  if(j.intent)return jclose(j,'uncertain','OUTCOME_UNCERTAIN');
  return j.attempt>=p.maxAttempts?jclose(j,'failed','ATTEMPTS_EXHAUSTED'):{...jpending(j,'LEASE_EXPIRED',null),attempt:advance(j.attempt)};
}
