const test=require('node:test'),a=require('node:assert/strict'),{createHash}=require('node:crypto');
const {captureScheduledAttempt,buildScheduledTerminal,bindScheduledSettlement}=require('../.build/apps/api/src/core/scheduled-attempt-contract');
const {createJob,createNotification,claimJob,claimNotification,settleJob,settleNotification}=require('../.build/apps/api/src/jobs/transitions');
const now=1800000000000,clock=()=>now;
const hash=s=>createHash('sha256').update(s).digest('hex');
function fixture(){
 const scope={ownerScope:'owner',recipientScope:'recipient',sourceRevision:2,configRevision:3,authorityEpoch:4},due=new Date(now-1000).toISOString(),policy={maxAttempts:3,maxContinuations:0,leaseMs:60000,maxBackoffMs:60000};
 const identity={ownerScope:'owner',recipientScope:'recipient',domain:'productivity',type:'task',sourceId:'task1',ruleId:'task.due',logicalOccurrenceId:'due',generation:5,channel:'in_app'};
 const job=createJob('reminder.in_app','job1','1',due,scope),notification=createNotification(identity,due,scope,policy);
 const guard=(x,t)=>({...scope,recordKey:x.recordKey,expectedRevision:x.revision,nowMs:t,enabled:true,reconciled:true});
 const work={job,notification,source:{ownerScope:'owner',recipientScope:'recipient',sourceId:'task1',kind:'task',revision:2,generation:5,due,eligible:true,notificationKey:notification.recordKey},current:{...scope,recoveryEpoch:6,recordKey:job.recordKey,runtimeDispatchAllowed:true,reconciled:true,retentionAllowed:true,enabled:true,authorityActive:true},deadlineUtc:new Date(now+60000).toISOString(),priority:1,jobAvailable:true,latestOccurrenceVerified:true,nextEffect:'no_effect',policy};
 const selection={kind:'selected',recordKey:job.recordKey,scheduledForUtc:due,revision:1,fence:0,stamp:{sourceRevision:2,configRevision:3,authorityEpoch:4,recoveryEpoch:6},handlerVersion:'1',attempt:1,continuations:0,unit:'final',reservation:{queries:10,reads:100,writes:20,calls:0},canCheckpoint:false};
 const claim={ticket:'ticket',expected:work,selection,job:claimJob(job,guard(job,now),policy,'1'),notification:claimNotification(notification,guard(notification,now),policy),nowMs:now};
 const grant={ownerScope:'owner',recipientScope:'recipient',authorityEpoch:4,recoveryEpoch:6,configRevision:3,expiresAtMs:now+60000,policyRevision:7,quotaRevision:8,proofId:'grant'};
 const quota={freeCapacityVerified:true,observedAtMs:now-1000,validUntilMs:now+60000,remaining:{queries:10,reads:100,writes:20,calls:0},schedulerDailyRemaining:{queries:10,reads:100,writes:20,calls:0}};
 const input={claim,grant,quota,mutationEpoch:9,retentionProofId:'retention',retentionDeadlineMs:now+60000};
 const settle=h=>({ticket:'ticket',expected:{...work,job:claim.job,notification:claim.notification},job:settleJob(claim.job,guard(claim.job,now+1),policy,claim.job.fence,{status:'completed',safeCode:'AVAILABLE',counters:{available:1}},'no_effect'),notification:settleNotification(claim.notification,guard(claim.notification,now+1),claim.notification.fence,policy,{kind:'delivered',receiptId:h.receiptId}),receiptId:h.receiptId,nowMs:now+1,result:'AVAILABLE'});
 const proof={ticket:'ticket',grantProofId:'grant',proofId:'fresh',policyRevision:7,quotaRevision:8,quota:{...quota,observedAtMs:now,remaining:{queries:0,reads:0,writes:0,calls:0},schedulerDailyRemaining:{queries:0,reads:0,writes:0,calls:0}}};
 return {input,settle,proof};
}
test('canonical deterministic identities, held binding and exact terminal bytes',async()=>{
 const {input,settle,proof}=fixture(),h=await captureScheduledAttempt(input,clock);a.ok(h);
 a.equal(h.receiptId,hash(JSON.stringify(['pcc-reminder-availability-v1',h.jobKey,h.occurrenceKey])));
 a.equal(h.ledgerKey,JSON.stringify(['owner','recipient','DISPATCH:reminder.in_app',h.receiptId]));
 a.equal(h.commandDigest,hash(JSON.stringify(['pcc-scheduled-command-v1',h.sourceKey,2,5,h.jobKey,h.occurrenceKey,1,0,1,0,'reminder.in_app','1'])));
 a.equal(h.claimedJobFence,1);a.equal(h.claimedOccurrenceRevision,2);
 a.deepEqual(await captureScheduledAttempt(input,clock),h);
 const t=await buildScheduledTerminal(input,h,settle(h),proof,()=>now+1);a.ok(t);a.equal(t.epoch,10);
 a.deepEqual(JSON.parse(t.receiptPayload),{recordKey:h.ledgerKey,digest:h.commandDigest,data:{jobKey:h.jobKey,occurrenceKey:h.occurrenceKey,receiptId:h.receiptId,jobRevision:3,occurrenceRevision:3,availableAtMs:now+1}});
 a.equal(JSON.parse(t.eventPayload).kind,'reminder.available');
});
test('reject each malformed variant, scope, generation, fence and selection mismatch',async()=>{
 const changes=[x=>x.claim.expected.job.recordKey+=' ',x=>x.claim.expected.notification.identity.generation++,x=>x.claim.expected.source.generation++,x=>x.claim.expected.current.recoveryEpoch++,x=>x.grant.recipientScope='foreign',x=>x.claim.job.fence++,x=>x.claim.selection.reservation.calls=1,x=>x.claim.selection.stamp.configRevision++,x=>x.claim.expected.job.extra='unexpected',x=>x.claim.expected.notification.dispatch.extra=true,x=>x.retentionProofId='bad!',x=>x.mutationEpoch=Number.MAX_SAFE_INTEGER];
 for(const change of changes){const {input}=fixture();change(input);a.equal(await captureScheduledAttempt(input,clock),null);}
});
test('deny insufficient quota independently in every nonzero dimension and malformed calls',async()=>{
 for(const bucket of ['remaining','schedulerDailyRemaining'])for(const dimension of ['queries','reads','writes','calls']){
  const {input}=fixture();input.quota[bucket][dimension]--;a.equal(await captureScheduledAttempt(input,clock),null,bucket+dimension);
 }
});
test('capture deadline and backward clock deny; digest binds ticket, grant, quota and epoch',async()=>{
 const {input}=fixture(),h=await captureScheduledAttempt(input,clock);a.ok(h);
 for(const change of [x=>x.claim.ticket='other',x=>x.grant.proofId='other',x=>x.quota.remaining.queries++,x=>x.mutationEpoch++,x=>x.retentionProofId='other']){
  const x=structuredClone(input);change(x);const v=await captureScheduledAttempt(x,clock);a.ok(v);a.equal(v.ledgerKey,h.ledgerKey);a.notEqual(v.captureDigest,h.captureDigest);
 }
 a.equal(await captureScheduledAttempt(input,()=>now+60000),null);
 let n=0;a.equal(await captureScheduledAttempt(input,()=>n++?now-1:now),null);
});
test('terminal rejects altered capture, held rows, wrong quota proof and deadline',async()=>{
 const {input,settle,proof}=fixture(),h=await captureScheduledAttempt(input,clock);a.ok(h);
 for(const change of [x=>x.ticket='wrong',x=>x.expected.job.fence++,x=>x.notification.receiptId='wrong',x=>x.job.revision++,x=>x.nowMs=now+60000]){
  const p=structuredClone(settle(h));change(p);a.equal(await buildScheduledTerminal(input,h,p,proof,()=>now+1),null);
 }
 a.equal(await buildScheduledTerminal(input,{...h,captureDigest:'a'.repeat(64)},settle(h),proof,()=>now+1),null);
 for(const change of [x=>x.ticket='wrong',x=>x.grantProofId='wrong',x=>x.quotaRevision++,x=>x.quota.validUntilMs=now]){
  const q=structuredClone(proof);change(q);a.equal(await buildScheduledTerminal(input,h,settle(h),q,()=>now+1),null);
 }
 a.equal(await buildScheduledTerminal(input,h,settle(h),proof,()=>now+60000),null);
});

test('settlement binds refreshed grant and retention, canonical evidence and minimum deadline',async()=>{
 const {input,settle,proof}=fixture(),h=await captureScheduledAttempt(input,clock);a.ok(h);
 const refresh={grant:{...input.grant,proofId:'fresh-grant',expiresAtMs:now+5000},retentionProofId:'fresh-retention',retentionDeadlineMs:now+1000};
 const p=settle(h),f=()=>now+1;
 const bound=await bindScheduledSettlement(input,h,p,proof,refresh,f);a.ok(bound);
 a.equal(bound.evidence.deadlineMs,now+1000);a.equal(bound.evidence.proofId,proof.proofId);
 a.equal(bound.evidence.epoch,10);a.equal(bound.evidence.jobRevision,3);a.equal(bound.evidence.occurrenceRevision,3);
 a.match(bound.evidence.proofDigest,/^[a-f0-9]{64}$/);
 a.deepEqual(await bindScheduledSettlement(input,h,p,proof,refresh,f),bound);
 const changed=await bindScheduledSettlement(input,h,p,proof,{...refresh,retentionProofId:'other'},f);
 a.ok(changed);a.notEqual(changed.evidence.proofDigest,bound.evidence.proofDigest);
 for(const mutate of [x=>x.grant.ownerScope='foreign',x=>x.grant.recipientScope='foreign',x=>x.grant.authorityEpoch++,x=>x.grant.recoveryEpoch++,x=>x.grant.configRevision++,x=>x.grant.policyRevision++,x=>x.grant.quotaRevision++,x=>x.retentionProofId='bad!',x=>x.retentionDeadlineMs=now+1,x=>x.grant.expiresAtMs=now+1,x=>x.extra=true]){
  const candidate=structuredClone(refresh);mutate(candidate);
  a.equal(await bindScheduledSettlement(input,h,p,proof,candidate,f),null);
 }
 a.equal(await bindScheduledSettlement(input,h,p,proof,refresh,()=>now+1000),null);
 let calls=0;
 a.equal(await bindScheduledSettlement(input,h,p,proof,refresh,()=>++calls===4?now+1000:now+1),null);
});
