// Inactive shared scheduler identity/receipt boundary. No DB or provider authority
// is inferred by this module. Only the future core admission port may use it.
import {SCAN_RESERVE,REMINDER_COST,REMINDER_JOB,REMINDER_VERSION,type Claim,type Work,type Settlement,type Quota,type Budget} from '../jobs/dispatcher';
import {claimJob,claimNotification,settleJob,settleNotification,type Guard,type Job,type Notification} from '../jobs/transitions';
import type {ScheduledGrant} from '../jobs/scheduled-storage';
import {settlementQuotaDeadline,type SettlementQuotaProof} from '../jobs/scheduled-quota';
import {isUtcInstant} from '../../../../packages/shared-core/contracts';
const op='DISPATCH:reminder.in_app' as const;
const encoder=new TextEncoder();
const int=(x:unknown,min=0):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const hex=(x:unknown):x is string=>typeof x==='string'&&x.length===64&&!/[^a-f0-9]/.test(x);
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,keys:string):boolean=>object(x)&&Object.keys(x).length===keys.split(' ').length&&keys.split(' ').every(k=>Object.hasOwn(x,k));
const requireThat=(v:unknown):void=>{if(!v)throw Error('invalid scheduled capture');};
function canonical(v:unknown,depth=0):string{
 if(depth>20)throw Error('depth');
 if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);
 if(typeof v==='number'&&Number.isSafeInteger(v)&&!Object.is(v,-0))return JSON.stringify(v);
 if(Array.isArray(v)){if(v.length>128||Object.keys(v).length!==v.length)throw Error('array');return '['+v.map(x=>canonical(x,depth+1)).join(',')+']';}
 if(!object(v)||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length>64)throw Error('object');
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k],depth+1)).join(',')+'}';
}
const bounded=(s:string,max:number)=>{requireThat(encoder.encode(s).length<=max);return s;};
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const scopeFields='ownerScope recipientScope sourceRevision configRevision authorityEpoch recordKey revision scheduledForUtc fence lease intent';
const jobFields=scopeFields+' jobKey logicalOccurrenceId handlerVersion state attempt continuations eligible safeCode notBeforeUtc cursor';
const notificationFields=scopeFields+' identity state dispatch receiptId readAt';
const safeCode=(x:unknown)=>x===null||(typeof x==='string'&&x.length>=1&&x.length<=64&&/^[A-Z]/.test(x)&&!/[^A-Z0-9_]/.test(x));
const optionalInstant=(x:unknown)=>x===null||isUtcInstant(x);
const budget=(b:Budget)=>exact(b,'queries reads writes calls')&&[b.queries,b.reads,b.writes,b.calls].every(x=>int(x));
const total={queries:SCAN_RESERVE.queries+REMINDER_COST.queries,reads:SCAN_RESERVE.reads+REMINDER_COST.reads,writes:SCAN_RESERVE.writes+REMINDER_COST.writes,calls:SCAN_RESERVE.calls+REMINDER_COST.calls};
const fits=(b:Budget)=>b.queries>=total.queries&&b.reads>=total.reads&&b.writes>=total.writes&&b.calls>=total.calls;
const quotaValid=(q:Quota,now:number)=>exact(q,'freeCapacityVerified observedAtMs validUntilMs remaining schedulerDailyRemaining')&&q.freeCapacityVerified===true&&int(q.observedAtMs)&&q.observedAtMs<=now&&int(q.validUntilMs,1)&&q.validUntilMs>now&&q.validUntilMs-q.observedAtMs<=900000&&budget(q.remaining)&&budget(q.schedulerDailyRemaining);
const grantValid=(g:ScheduledGrant,now:number)=>exact(g,'ownerScope recipientScope authorityEpoch recoveryEpoch configRevision expiresAtMs policyRevision quotaRevision proofId')&&opaque(g.ownerScope)&&opaque(g.recipientScope)&&opaque(g.proofId)&&[g.authorityEpoch,g.recoveryEpoch,g.configRevision,g.expiresAtMs,g.policyRevision,g.quotaRevision].every(x=>int(x,1))&&now<g.expiresAtMs;
const guard=(x:Job|Notification,nowMs:number):Guard=>({ownerScope:x.ownerScope,recipientScope:x.recipientScope,sourceRevision:x.sourceRevision,configRevision:x.configRevision,authorityEpoch:x.authorityEpoch,recordKey:x.recordKey,expectedRevision:x.revision,nowMs,enabled:true,reconciled:true});
function validateWork(w:Work,g:ScheduledGrant){
 const {job:j,notification:n,source:s,current:c,policy:p}=w,i=n.identity;
 requireThat(exact(w,'job notification source current deadlineUtc priority jobAvailable latestOccurrenceVerified nextEffect policy')&&exact(j,jobFields)&&exact(n,notificationFields)&&exact(i,'ownerScope recipientScope domain type sourceId ruleId logicalOccurrenceId generation channel')&&exact(n.dispatch,'eligible safeCode notBeforeUtc attempts maxAttempts')&&exact(s,'ownerScope recipientScope sourceId kind revision generation due eligible notificationKey')&&exact(c,'sourceRevision configRevision authorityEpoch recoveryEpoch ownerScope recipientScope recordKey runtimeDispatchAllowed reconciled retentionAllowed enabled authorityActive')&&exact(p,'maxAttempts maxContinuations leaseMs maxBackoffMs'));
 requireThat(opaque(s.sourceId)&&(s.kind==='task'||s.kind==='goal')&&int(s.revision,1)&&int(s.generation)&&opaque(j.logicalOccurrenceId)&&j.jobKey===REMINDER_JOB&&j.handlerVersion===REMINDER_VERSION&&j.recordKey===JSON.stringify([g.ownerScope,g.recipientScope,REMINDER_JOB,j.logicalOccurrenceId])&&n.recordKey===JSON.stringify([g.ownerScope,g.recipientScope,'productivity',s.kind,s.sourceId,s.kind+'.due','due',s.generation,'in_app'])&&s.notificationKey===n.recordKey);
 requireThat(i.domain==='productivity'&&i.type===s.kind&&i.sourceId===s.sourceId&&i.ruleId===s.kind+'.due'&&i.logicalOccurrenceId==='due'&&i.generation===s.generation&&i.channel==='in_app'&&[j,n,s,i,c].every(x=>x.ownerScope===g.ownerScope&&x.recipientScope===g.recipientScope));
 requireThat([j,n,c].every(x=>x.sourceRevision===s.revision&&x.configRevision===g.configRevision&&x.authorityEpoch===g.authorityEpoch)&&c.recoveryEpoch===g.recoveryEpoch&&c.recordKey===j.recordKey&&c.runtimeDispatchAllowed===true&&c.reconciled===true&&c.retentionAllowed===true&&c.enabled===true&&c.authorityActive===true);
 requireThat(isUtcInstant(s.due)&&j.scheduledForUtc===s.due&&n.scheduledForUtc===s.due&&isUtcInstant(w.deadlineUtc)&&Date.parse(w.deadlineUtc)>Date.parse(s.due)&&[0,1,2].includes(w.priority)&&s.eligible===true&&w.jobAvailable===true&&w.latestOccurrenceVerified===true&&w.nextEffect==='no_effect');
 requireThat([j,n].every(x=>int(x.revision,1)&&x.revision<Number.MAX_SAFE_INTEGER-1&&int(x.fence)&&x.fence<Number.MAX_SAFE_INTEGER&&x.intent===false)&&j.state==='pending'&&n.state==='pending'&&j.lease===null&&n.lease===null&&j.eligible===true&&n.dispatch.eligible===true&&n.receiptId===null&&n.readAt===null&&safeCode(j.safeCode)&&safeCode(n.dispatch.safeCode)&&optionalInstant(j.notBeforeUtc)&&optionalInstant(n.dispatch.notBeforeUtc)&&(j.cursor===null||opaque(j.cursor)));
 requireThat(int(p.maxAttempts,1)&&p.maxAttempts<=100&&int(p.maxContinuations)&&p.maxContinuations<=1000&&int(p.leaseMs,1)&&p.leaseMs<=86400000&&int(p.maxBackoffMs,1)&&p.maxBackoffMs<=604800000&&int(j.attempt,1)&&j.attempt<=p.maxAttempts&&int(j.continuations)&&j.continuations<=p.maxContinuations&&int(n.dispatch.attempts)&&n.dispatch.attempts<p.maxAttempts&&n.dispatch.maxAttempts===p.maxAttempts);
}
export type ScheduledCapture=Readonly<{
 operation:typeof op;owner:string;recipient:string;kind:'task'|'goal';targetId:string;sourceKey:string;sourceRevision:number;generation:number;jobKey:string;occurrenceKey:string;receiptId:string;ledgerKey:string;commandDigest:string;captureDigest:string;ticket:string;grantProofId:string;retentionProofId:string;retentionDeadlineMs:number;authorityEpoch:number;recoveryEpoch:number;configRevision:number;policyRevision:number;quotaRevision:number;mutationEpoch:number;claimAtMs:number;deadlineMs:number;jobRevision:number;jobFence:number;occurrenceRevision:number;occurrenceFence:number;claimedJobRevision:number;claimedJobFence:number;claimedOccurrenceRevision:number;claimedOccurrenceFence:number
}>;
export type CaptureInput=Readonly<{claim:Claim;grant:ScheduledGrant;quota:Quota;mutationEpoch:number;retentionProofId:string;retentionDeadlineMs:number}>;
/** Pure capture only; does not acknowledge a ticket, grant, retention or debit. */
export async function captureScheduledAttempt(raw:CaptureInput,clock:()=>number=Date.now):Promise<ScheduledCapture|null>{
 try{
  const input=structuredClone(raw),{claim,grant,quota,mutationEpoch,retentionProofId,retentionDeadlineMs}=input,now=clock(),w=claim.expected,j=w.job,n=w.notification,s=w.source;
  requireThat(exact(input,'claim grant quota mutationEpoch retentionProofId retentionDeadlineMs')&&exact(claim,'ticket expected selection job notification nowMs')&&int(now)&&int(claim.nowMs)&&claim.nowMs<=now&&opaque(claim.ticket)&&opaque(retentionProofId)&&int(retentionDeadlineMs,1)&&retentionDeadlineMs>now&&int(mutationEpoch)&&mutationEpoch<Number.MAX_SAFE_INTEGER&&grantValid(grant,now)&&quotaValid(quota,now)&&quota.observedAtMs<=claim.nowMs&&fits(quota.remaining)&&fits(quota.schedulerDailyRemaining));
  validateWork(w,grant);
  const z=claim.selection;
  requireThat(exact(z,'kind recordKey scheduledForUtc revision fence stamp handlerVersion attempt continuations unit reservation canCheckpoint')&&exact(z.stamp,'sourceRevision configRevision authorityEpoch recoveryEpoch')&&z.kind==='selected'&&z.recordKey===j.recordKey&&z.scheduledForUtc===j.scheduledForUtc&&z.revision===j.revision&&z.fence===j.fence&&z.handlerVersion===REMINDER_VERSION&&z.attempt===j.attempt&&z.continuations===j.continuations&&z.unit==='final'&&typeof z.canCheckpoint==='boolean'&&equal(z.reservation,total)&&equal(z.stamp,{sourceRevision:s.revision,configRevision:grant.configRevision,authorityEpoch:grant.authorityEpoch,recoveryEpoch:grant.recoveryEpoch}));
  requireThat(equal(claim.job,claimJob(j,guard(j,claim.nowMs),w.policy,REMINDER_VERSION))&&equal(claim.notification,claimNotification(n,guard(n,claim.nowMs),w.policy)));
  const deadlineMs=Math.min(grant.expiresAtMs,quota.validUntilMs,retentionDeadlineMs,Date.parse(w.deadlineUtc),claim.job.lease!.untilMs,claim.notification.lease!.untilMs);
  requireThat(now<deadlineMs);
  const sourceKey=JSON.stringify([grant.ownerScope,s.kind,s.sourceId]),jobKey=j.recordKey,occurrenceKey=n.recordKey;
  const receiptId=await sha(JSON.stringify(['pcc-reminder-availability-v1',jobKey,occurrenceKey]));
  const ledgerKey=bounded(JSON.stringify([grant.ownerScope,grant.recipientScope,op,receiptId]),1024);
  const commandDigest=await sha(JSON.stringify(['pcc-scheduled-command-v1',sourceKey,s.revision,s.generation,jobKey,occurrenceKey,j.revision,j.fence,n.revision,n.fence,REMINDER_JOB,REMINDER_VERSION]));
  const captureDigest=await sha(bounded(JSON.stringify(['pcc-scheduled-capture-v1',ledgerKey,commandDigest,bounded(canonical(claim),65536),bounded(canonical(grant),4096),bounded(canonical(quota),4096),claim.ticket,mutationEpoch,retentionProofId,retentionDeadlineMs]),81920));
  const end=clock();requireThat(int(end)&&end>=now&&end<deadlineMs);
  return Object.freeze({operation:op,owner:grant.ownerScope,recipient:grant.recipientScope,kind:s.kind,targetId:s.sourceId,sourceKey,sourceRevision:s.revision,generation:s.generation,jobKey,occurrenceKey,receiptId,ledgerKey,commandDigest,captureDigest,ticket:claim.ticket,grantProofId:grant.proofId,retentionProofId,retentionDeadlineMs,authorityEpoch:grant.authorityEpoch,recoveryEpoch:grant.recoveryEpoch,configRevision:grant.configRevision,policyRevision:grant.policyRevision,quotaRevision:grant.quotaRevision,mutationEpoch,claimAtMs:claim.nowMs,deadlineMs,jobRevision:j.revision,jobFence:j.fence,occurrenceRevision:n.revision,occurrenceFence:n.fence,claimedJobRevision:claim.job.revision,claimedJobFence:claim.job.fence,claimedOccurrenceRevision:claim.notification.revision,claimedOccurrenceFence:claim.notification.fence});
 }catch{return null;}
}
export type ScheduledTerminal=Readonly<{recordKey:string;digest:string;sourceKey:string;owner:string;recipient:string;epoch:number;receiptPayload:string;eventPayload:string;availableAtMs:number}>;
/** Computes exact terminal bytes from the original immutable capture input.
 * No permit, debit, independent proof verification or DB finality is conferred. */
export async function buildScheduledTerminal(original:CaptureInput,held:ScheduledCapture,settlement: Settlement,proof:SettlementQuotaProof,clock:()=>number=Date.now):Promise<ScheduledTerminal|null>{
 try{
  const now=clock(),o=structuredClone(original),p=structuredClone(settlement),q=structuredClone(proof),h=structuredClone(held);
  requireThat(int(now)&&int(p.nowMs)&&p.nowMs>=h.claimAtMs&&p.nowMs<=now&&now<h.deadlineMs&&hex(h.captureDigest)&&hex(h.commandDigest)&&exact(p,'ticket expected job notification receiptId nowMs result')&&p.ticket===h.ticket&&p.receiptId===h.receiptId&&p.result==='AVAILABLE');
  const derived=await captureScheduledAttempt(o,()=>h.claimAtMs);requireThat(derived!==null&&equal(derived,h));
  requireThat(equal(p.expected,{...o.claim.expected,job:o.claim.job,notification:o.claim.notification}));
  const w=p.expected;
  requireThat(equal(p.job,settleJob(w.job,guard(w.job,p.nowMs),w.policy,w.job.fence,{status:'completed',safeCode:'AVAILABLE',counters:{available:1}},'no_effect'))&&equal(p.notification,settleNotification(w.notification,guard(w.notification,p.nowMs),w.notification.fence,w.policy,{kind:'delivered',receiptId:h.receiptId})));
  requireThat(exact(q,'ticket grantProofId proofId policyRevision quotaRevision quota')&&quotaValid(q.quota,now));
  const expiry=settlementQuotaDeadline(o.quota,{ticket:h.ticket,grantProofId:h.grantProofId,policyRevision:h.policyRevision,quotaRevision:h.quotaRevision,claimAtMs:h.claimAtMs},q,now);
  requireThat(expiry!==null);
  const receiptPayload=bounded(JSON.stringify({recordKey:h.ledgerKey,digest:h.commandDigest,data:{jobKey:h.jobKey,occurrenceKey:h.occurrenceKey,receiptId:h.receiptId,jobRevision:p.job.revision,occurrenceRevision:p.notification.revision,availableAtMs:p.nowMs}}),4096);
  const eventPayload=bounded(JSON.stringify({kind:'reminder.available',recordKey:h.ledgerKey,receiptId:h.receiptId,jobKey:h.jobKey,occurrenceKey:h.occurrenceKey,jobRevision:p.job.revision,occurrenceRevision:p.notification.revision}),2048);
  const end=clock();requireThat(int(end)&&end>=now&&end<Math.min(h.deadlineMs,expiry??0));
  return Object.freeze({recordKey:h.ledgerKey,digest:h.commandDigest,sourceKey:h.sourceKey,owner:h.owner,recipient:h.recipient,epoch:h.mutationEpoch+1,receiptPayload,eventPayload,availableAtMs:p.nowMs});
 }catch{return null;}
}

export type ScheduledRefresh=Readonly<{grant:ScheduledGrant;retentionProofId:string;retentionDeadlineMs:number}>;
export type ScheduledSettlementEvidence=Readonly<{
 proofId:string;proofDigest:string;deadlineMs:number;availableAtMs:number;
 jobRevision:number;occurrenceRevision:number;epoch:number
}>;
/** Pure binding for the committed variant. A trusted independent verifier must
 * establish the original and refreshed proofs, and atomic storage must prove
 * the exact held attempt, deadlines, pair, receipt, event and epoch. */
export async function bindScheduledSettlement(
 original:CaptureInput,held:ScheduledCapture,settlement:Settlement,
 quotaProof:SettlementQuotaProof,refresh:ScheduledRefresh,clock:()=>number=Date.now
):Promise<Readonly<{terminal:ScheduledTerminal;evidence:ScheduledSettlementEvidence}>|null>{
 try{
  const start=clock(),o=structuredClone(original),h=structuredClone(held),p=structuredClone(settlement),q=structuredClone(quotaProof),f=structuredClone(refresh);
  requireThat(int(start)&&exact(f,'grant retentionProofId retentionDeadlineMs')&&grantValid(f.grant,start)&&opaque(f.retentionProofId)&&int(f.retentionDeadlineMs,1)&&start<f.retentionDeadlineMs);
  const g=f.grant;
  requireThat(g.ownerScope===h.owner&&g.recipientScope===h.recipient&&g.authorityEpoch===h.authorityEpoch&&g.recoveryEpoch===h.recoveryEpoch&&g.configRevision===h.configRevision&&g.policyRevision===h.policyRevision&&g.quotaRevision===h.quotaRevision);
  const terminal=await buildScheduledTerminal(o,h,p,q,clock);if(!terminal)return null;
  const quotaDeadline=settlementQuotaDeadline(o.quota,{ticket:h.ticket,grantProofId:h.grantProofId,policyRevision:h.policyRevision,quotaRevision:h.quotaRevision,claimAtMs:h.claimAtMs},q,start);
  if(quotaDeadline===null)return null;
  const deadlineMs=Math.min(h.deadlineMs,quotaDeadline,g.expiresAtMs,f.retentionDeadlineMs);
  requireThat(p.nowMs<deadlineMs&&start<deadlineMs);
  const proofDigest=await sha(bounded(JSON.stringify(['pcc-scheduled-settlement-v1',h.ledgerKey,h.commandDigest,h.captureDigest,bounded(canonical(q),4096),bounded(canonical(f),4096),terminal.receiptPayload,terminal.eventPayload,terminal.epoch,deadlineMs]),16384));
  const end=clock();requireThat(int(end)&&end>=start&&end<deadlineMs);
  const evidence=Object.freeze({proofId:q.proofId,proofDigest,deadlineMs,availableAtMs:p.nowMs,jobRevision:p.job.revision,occurrenceRevision:p.notification.revision,epoch:terminal.epoch});
  return Object.freeze({terminal,evidence});
 }catch{return null;}
}
