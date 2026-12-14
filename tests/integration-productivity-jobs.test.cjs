// Cross-module contract checks only. No storage, resolver, dispatcher or provider.
const test = require('node:test');
const assert = require('node:assert/strict');
const productivity = require('../.build/apps/api/src/modules/productivity/domain');
const jobs = require('../.build/apps/api/src/jobs/transitions');
const { occurrenceKey } = require('../.build/packages/shared-core/contracts');
const start = '2026-01-01T00:00:00.000Z';
const scheduled = '2026-01-02T00:00:00.000Z';
const policy = {maxAttempts: 3, maxContinuations: 2, leaseMs: 30000, maxBackoffMs: 60000};
const context = {ownerScope:'fixture-owner',recipientScope:'fixture-recipient',now:start};
const data = result => { assert.equal(result.ok,true); return result.data; };
function scope(revision) { return {ownerScope:context.ownerScope,recipientScope:context.recipientScope,sourceRevision:revision,configRevision:1,authorityEpoch:1}; }
function guard(row, revision, now=start, overrides={}) {
  return {...scope(revision),recordKey:row.recordKey,expectedRevision:row.revision,nowMs:Date.parse(now),enabled:true,reconciled:true,...overrides};
}
function fixture(kind) {
  const initial=data(productivity.create(context,'fixture-item',{kind,title:'Synthetic item',due:scheduled,priority:'normal',category:null})).item;
  const plan=data(productivity.mutate(context,initial,initial.revision,{op:'arm',confirmDuplicateRisk:false},null));
  assert.equal(plan.intent.sourceRevision,plan.item.revision);
  const row=jobs.createNotification(plan.intent.identity,plan.intent.scheduledForUtc,scope(plan.item.revision),policy);
  assert.equal(row.recordKey,occurrenceKey(plan.intent.identity));
  return {item:plan.item,row};
}
function edit(item,row,ctx,due,title='Updated synthetic item') {
  return data(productivity.mutate(ctx,item,item.revision,{op:'edit',title,due,priority:item.priority,category:item.category},row));
}
function checkEffect(plan,row,action) {
  assert.deepEqual(plan.effects,[{key:row.recordKey,action,expectedState:row.state,expectedSourceRevision:row.sourceRevision}]);
  assert.equal(plan.expectedRevision+1,plan.item.revision);
}

test('cross-module future same-due edit revalidates identity without dispatching early',()=>{
  for(const kind of ['task','goal']) {
    const {item,row}=fixture(kind);
    const plan=edit(item,row,context,scheduled);
    checkEffect(plan,row,'revalidate');
    // The domain's dispatch-time predicate is false before due; source eligibility is still true.
    assert.equal(productivity.eligible(context,item,row),false);
    const next=jobs.revalidateNotification(row,guard(row,plan.item.revision),plan.item.due,true);
    assert.equal(next.state,'pending'); assert.equal(next.sourceRevision,plan.item.revision);
    assert.equal(next.recordKey,row.recordKey); assert.equal(next.scheduledForUtc,row.scheduledForUtc);
    assert.equal(productivity.eligible({...context,now:scheduled},plan.item,next),true);
    assert.equal(productivity.eligible({...context,now:scheduled},plan.item,row),false);
  }
});

test('cross-module cleared due cancels actual pending and claimed in-app rows without replacement',()=>{
  for(const claimed of [false,true]) {
    const {item,row:pending}=fixture('task');
    const row=claimed?jobs.claimNotification(pending,guard(pending,item.revision,scheduled),policy):pending;
    const ctx={...context,now:claimed?scheduled:start};
    const plan=edit(item,row,ctx,null);
    checkEffect(plan,row,claimed?'invalidate_claim':'cancel_pending'); assert.equal(plan.intent,null);
    const next=jobs.revalidateNotification(row,guard(row,plan.item.revision,ctx.now),plan.item.due,false);
    assert.equal(next.state,'cancelled'); assert.equal(next.recordKey,row.recordKey);
    assert.equal(next.scheduledForUtc,scheduled); assert.equal(next.identity.generation,item.generation);
    assert.equal(productivity.eligible({...context,now:scheduled},plan.item,next),false);
    if(claimed) assert.throws(()=>jobs.settleNotification(next,guard(row,item.revision,scheduled),row.fence,policy,{kind:'delivered',receiptId:'fixture-receipt'}));
  }
});

test('cross-module explicit pending reissue closes old generation exactly once and matches planned intent',()=>{
  const {item,row}=fixture('goal');
  const plan=data(productivity.mutate(context,item,item.revision,{op:'arm',confirmDuplicateRisk:true},row));
  checkEffect(plan,row,'cancel_pending');
  // Reissue handles both rows. A future transaction must not also apply a duplicate cancel effect.
  const next=jobs.reissueNotification(row,guard(row,plan.item.revision),policy,plan.intent.scheduledForUtc,true,true);
  assert.equal(next.previous.state,'cancelled'); assert.equal(next.previous.revision,row.revision+1);
  assert.equal(next.previous.recordKey,row.recordKey); assert.equal(next.next.recordKey,occurrenceKey(plan.intent.identity));
  assert.equal(next.next.sourceRevision,plan.intent.sourceRevision);
  assert.equal(next.next.identity.generation,plan.item.generation);
  assert.equal(next.next.scheduledForUtc,plan.intent.scheduledForUtc);
});

test('cross-module claimed reissue conflicts and stale or unreconciled transition denies coupled proposal',()=>{
  const {item,row:pending}=fixture('goal');
  const row=jobs.claimNotification(pending,guard(pending,item.revision,scheduled),policy);
  const ctx={...context,now:scheduled};
  assert.deepEqual(productivity.mutate(ctx,item,item.revision,{op:'arm',confirmDuplicateRisk:true},row),{ok:false,code:'CONFLICT'});
  assert.throws(()=>jobs.reissueNotification(row,guard(row,item.revision+1,scheduled),policy,scheduled,true,true),/REISSUE_NOT_AUTHORISED/);
  const plan=edit(item,row,ctx,null); checkEffect(plan,row,'invalidate_claim');
  for(const overrides of [{reconciled:false},{authorityEpoch:2},{expectedRevision:row.revision-1},{recipientScope:'other-recipient'}]) {
    const before=JSON.stringify({item,row});
    assert.throws(()=>jobs.revalidateNotification(row,guard(row,plan.item.revision,scheduled,overrides),null,false));
    assert.equal(JSON.stringify({item,row}),before);
  }
  // Pure proposals and thrown guards do not prove a D1 transaction rolls back.
});
