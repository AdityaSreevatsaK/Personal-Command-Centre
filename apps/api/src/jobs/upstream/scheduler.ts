/** Pure, uninvoked selection. Trusted bounded snapshots only; never grants a lease or executes work. */
export const TICK_MS = 900_000;
export const MAX_CANDIDATES = 30;
export type Budget = Readonly<{queries:number; reads:number; writes:number; calls:number}>;
export const TICK_LIMIT: Budget = Object.freeze({queries:10,reads:100,writes:20,calls:5});
export const DISPATCH_RESERVE: Budget = Object.freeze({queries:4,reads:30,writes:6,calls:0});
export const DAILY_LIMIT: Budget = Object.freeze({queries:960,reads:9600,writes:1920,calls:480});
export type Stamp = Readonly<{sourceRevision:number; configRevision:number; authorityEpoch:number; recoveryEpoch:number}>;
export type RecoveryView = Readonly<Stamp & {ownerScope:string; recipientScope:string; recordKey:string; runtimeDispatchAllowed:boolean; reconciled:boolean; retentionAllowed:boolean; enabled:boolean; authorityActive:boolean}>;
export type Candidate = Readonly<{
  ownerScope:string; recipientScope:string; jobKey:string; logicalOccurrenceId:string;
  recordKey:string; scheduledForUtc:string; revision:number; fence:number;
  stamp:Stamp; current:RecoveryView|null;
  state:'pending'|'claimed'|'completed'|'failed'|'uncertain';
  eligible:boolean; jobAvailable:boolean; latestOccurrenceVerified:boolean;
  // Proof applies to this next unit, not previous successfully committed checkpoints.
  nextEffect:'no_effect'|'committed'|'unknown'; intent:boolean;
  attempt:number; maxAttempts:number; continuations:number; maxContinuations:number;
  unit:'final'|'checkpoint'; handlerVersion:string; currentHandlerVersion:string;
  priority:0|1|2; notBeforeUtc:string|null; deadlineUtc:string;
  cost:Budget;
}>;
export type Quota = Readonly<{freeCapacityVerified:boolean; observedAtMs:number; validUntilMs:number;
  remaining:Budget; schedulerDailyRemaining:Budget}>;
export type Selection = Readonly<{kind:'blocked'; code:'INVALID_SNAPSHOT'|'QUOTA_UNKNOWN'|'QUOTA_EXHAUSTED'}>
  | Readonly<{kind:'idle'; code:'NO_ELIGIBLE_WORK'}>
  | Readonly<{kind:'selected'; recordKey:string; scheduledForUtc:string; revision:number; fence:number;
      stamp:Stamp; handlerVersion:string; attempt:number; continuations:number; unit:Candidate['unit'];
      reservation:Budget; canCheckpoint:boolean}>;
const dims = ['queries','reads','writes','calls'] as const;
const int=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const name=(v:unknown):v is string=>typeof v==='string'&&v.length<=128&&/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*$/.test(v)&&! /[^a-z0-9_.-]/.test(v);
const version=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_.-]/.test(v);
const time=(v:unknown):number|null=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v))return null;const n=Date.parse(v);return int(n,0,8640000000000000)&&new Date(n).toISOString()===v?n:null;};
const validBudget=(b:Budget|null|undefined):b is Budget=>!!b&&dims.every(k=>int(b[k]));
const fits=(a:Budget,b:Budget)=>dims.every(k=>a[k]<=b[k]);
const minBudget=(a:Budget,b:Budget):Budget=>({queries:Math.min(a.queries,b.queries),reads:Math.min(a.reads,b.reads),writes:Math.min(a.writes,b.writes),calls:Math.min(a.calls,b.calls)});
const add=(a:Budget,b:Budget):Budget=>({queries:a.queries+b.queries,reads:a.reads+b.reads,writes:a.writes+b.writes,calls:a.calls+b.calls});
const stampValid=(s:Stamp|null|undefined):s is Stamp=>!!s&&int(s.sourceRevision,1)&&int(s.configRevision,1)&&int(s.authorityEpoch,1)&&int(s.recoveryEpoch,1);
const sameStamp=(a:Stamp,b:Stamp)=>a.sourceRevision===b.sourceRevision&&a.configRevision===b.configRevision&&a.authorityEpoch===b.authorityEpoch&&a.recoveryEpoch===b.recoveryEpoch;
const copyStamp=(s:Stamp):Stamp=>({sourceRevision:s.sourceRevision,configRevision:s.configRevision,authorityEpoch:s.authorityEpoch,recoveryEpoch:s.recoveryEpoch});
export function scopedJobOccurrenceKey(c:Pick<Candidate,'ownerScope'|'recipientScope'|'jobKey'|'logicalOccurrenceId'>):string {
  if(!opaque(c.ownerScope)||!opaque(c.recipientScope)||!name(c.jobKey)||!opaque(c.logicalOccurrenceId))throw new RangeError('INVALID_IDENTITY');
  return JSON.stringify([c.ownerScope,c.recipientScope,c.jobKey,c.logicalOccurrenceId]);
}
const flags=(...values:unknown[])=>values.every(v=>typeof v==='boolean');
function validCandidate(c:Candidate):boolean {
  return !!c&&c.recordKey===scopedJobOccurrenceKey(c)&&time(c.scheduledForUtc)!==null&&time(c.deadlineUtc)!==null
    &&(c.notBeforeUtc===null||time(c.notBeforeUtc)!==null)&&int(c.revision,1)&&int(c.fence)&&stampValid(c.stamp)
    &&(c.current===null||(stampValid(c.current)&&opaque(c.current.ownerScope)&&opaque(c.current.recipientScope)&&typeof c.current.recordKey==='string'&&c.current.recordKey.length<=600&&flags(c.current.runtimeDispatchAllowed,c.current.reconciled,c.current.retentionAllowed,c.current.enabled,c.current.authorityActive)))
    &&['pending','claimed','completed','failed','uncertain'].includes(c.state)&&flags(c.eligible,c.jobAvailable,c.latestOccurrenceVerified,c.intent)
    &&['no_effect','committed','unknown'].includes(c.nextEffect)&&int(c.maxAttempts,1,100)&&int(c.attempt,1,c.maxAttempts)
    &&int(c.maxContinuations,0,1000)&&int(c.continuations,0,c.maxContinuations)&&['final','checkpoint'].includes(c.unit)
    &&version(c.handlerVersion)&&version(c.currentHandlerVersion)&&int(c.priority,0,2)&&validBudget(c.cost)
    &&fits(c.cost,{queries:6,reads:70,writes:14,calls:5});
}
/** A bounded priority credit (at most two ticks) cannot permanently beat older eligible work.
 * Input is a trusted bounded, complete-for-this-scan snapshot; caller must ensure scan fairness.
 * No automatic reclaim, catch-up materialisation, state transition or quota debit here.
 */
export function selectTick(nowMs:number, candidates:readonly Candidate[], quota:Quota|null):Selection {
  try {
    if(!int(nowMs,0,8640000000000000)||!Array.isArray(candidates)||candidates.length>MAX_CANDIDATES)return {kind:'blocked',code:'INVALID_SNAPSHOT'};
    if(!quota||quota.freeCapacityVerified!==true||!int(quota.observedAtMs)||!int(quota.validUntilMs)||quota.observedAtMs>nowMs
      ||quota.validUntilMs<=nowMs||quota.validUntilMs-quota.observedAtMs>TICK_MS||!validBudget(quota.remaining)||!validBudget(quota.schedulerDailyRemaining))return {kind:'blocked',code:'QUOTA_UNKNOWN'};
    const available=minBudget(minBudget(quota.remaining,quota.schedulerDailyRemaining),minBudget(TICK_LIMIT,DAILY_LIMIT));
    if(!fits(DISPATCH_RESERVE,available))return {kind:'blocked',code:'QUOTA_EXHAUSTED'};
    const seen=new Set<string>();let winner:Candidate|null=null;let winnerScore=0;let budgetExcluded=false;
    for(const c of candidates){
      if(!validCandidate(c)||seen.has(c.recordKey))return {kind:'blocked',code:'INVALID_SNAPSHOT'};
      seen.add(c.recordKey);
      const due=time(c.scheduledForUtc)!,deadline=time(c.deadlineUtc)!;
      if(deadline<due)return {kind:'blocked',code:'INVALID_SNAPSHOT'};
      if(c.state!=='pending'||c.eligible!==true||c.jobAvailable!==true||c.latestOccurrenceVerified!==true||c.intent!==false||c.nextEffect!=='no_effect'
        ||!c.current||c.current.runtimeDispatchAllowed!==true||c.current.reconciled!==true||c.current.retentionAllowed!==true||c.current.enabled!==true||c.current.authorityActive!==true
        ||c.current.ownerScope!==c.ownerScope||c.current.recipientScope!==c.recipientScope||c.current.recordKey!==c.recordKey
        ||!sameStamp(c.stamp,c.current)||c.revision===Number.MAX_SAFE_INTEGER||c.fence===Number.MAX_SAFE_INTEGER||c.handlerVersion!==c.currentHandlerVersion||due>nowMs||deadline<=nowMs
        ||(c.notBeforeUtc!==null&&time(c.notBeforeUtc)!>nowMs)||(c.unit==='checkpoint'&&c.continuations>=c.maxContinuations))continue;
      const reservation=add(DISPATCH_RESERVE,c.cost);
      if(!fits(reservation,available)){budgetExcluded=true;continue;}
      const score=due-c.priority*TICK_MS;
      if(winner===null||score<winnerScore||(score===winnerScore&&(due<time(winner.scheduledForUtc)!||(due===time(winner.scheduledForUtc)!&&c.recordKey<winner.recordKey)))){winner=c;winnerScore=score;}
    }
    if(!winner)return budgetExcluded?{kind:'blocked',code:'QUOTA_EXHAUSTED'}:{kind:'idle',code:'NO_ELIGIBLE_WORK'};
    return {kind:'selected',recordKey:winner.recordKey,scheduledForUtc:winner.scheduledForUtc,revision:winner.revision,fence:winner.fence,
      stamp:copyStamp(winner.stamp),handlerVersion:winner.handlerVersion,attempt:winner.attempt,continuations:winner.continuations,
      unit:winner.unit,reservation:add(DISPATCH_RESERVE,winner.cost),canCheckpoint:winner.continuations<winner.maxContinuations};
  } catch {return {kind:'blocked',code:'INVALID_SNAPSHOT'};}
}
