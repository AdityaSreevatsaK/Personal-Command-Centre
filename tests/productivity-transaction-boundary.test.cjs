// New pure integration boundary tests. No database, runtime, network or provider.
const test=require('node:test'),a=require('node:assert/strict');
const {prepareProductivityCommit}=require('../.build/apps/api/src/core/productivity-transaction');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {create,mutate}=require('../.build/apps/api/src/modules/productivity/domain');
const jobs=require('../.build/apps/api/src/jobs/transitions');
const {occurrenceKey}=require('../.build/packages/shared-core/contracts');
const now=Date.parse('2026-01-01T00:00:00.000Z'),due='2026-01-02T00:00:00.000Z';
const owner='fixture-owner',recipient='fixture-recipient',id='fixture-item';
const authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true};
const session={...authority,sessionId:'fixture-session',csrf:'synthetic-csrf-012345678901234567890',issuedAtMs:now-1000,expiresAtMs:now+3600000,revoked:false};
const principal=deriveOwnerPrincipal(session,authority,null,now);a.ok(principal);
const binding={principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now};
const ctx={ownerScope:owner,recipientScope:recipient,now:new Date(now).toISOString()};
const policy={maxAttempts:3,maxContinuations:2,leaseMs:30000,maxBackoffMs:60000};
const body={kind:'task',title:'Synthetic item',due,priority:'normal',category:null};
const createInput={ownerScope:owner,kind:'task',id:null,operation:'POST:task:collection',key:'fixture-create',digest:'a'.repeat(64),expectedRevision:null};
const snap=(extra={})=>({session,authority,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,mutationEpoch:11,enabled:true,reconciled:true,retentionAllowed:true,source:null,occurrence:null,receipt:null,allocatedId:id,...extra});
const createPlan=(s,n,allocated)=>create(ctx,allocated,body);
const data=r=>{a.equal(r.ok,true,JSON.stringify(r));return r.data;};
const write=r=>{const d=data(r);a.equal(d.kind,'write');return d;};
const run=(snapshot,input,planner,arm=null,b=binding,t=now)=>prepareProductivityCommit(b,snapshot,input,t,policy,planner,arm);
const editInput=(revision,extra={})=>({ownerScope:owner,kind:'task',id,operation:`PATCH:task:${id}`,key:'fixture-edit',digest:'b'.repeat(64),expectedRevision:revision,...extra});
const command=(input,c)=> (s,n)=>mutate(ctx,s,input.expectedRevision,c,n);
const evidence=(input,confirmed=false)=>({ownerScope:owner,recipientScope:recipient,sessionId:session.sessionId,operation:input.operation,key:input.key,digest:input.digest,expectedRevision:input.expectedRevision,confirmDuplicateRisk:confirmed});
const scope=revision=>({ownerScope:owner,recipientScope:recipient,sourceRevision:revision,configRevision:2,authorityEpoch:7});
const guard=(n,revision,t=now)=>({...scope(revision),recordKey:n.recordKey,expectedRevision:n.revision,nowMs:t,enabled:true,reconciled:true});
function armed(){const item=data(create(ctx,id,body)).item;const x=editInput(1);const w=write(run(snap({source:item}),x,command(x,{op:'arm',confirmDuplicateRisk:false}),evidence(x)));return {item:w.source,row:w.notifications[0]};}

test('transaction proposal binds source, receipt absence, authority and one epoch advance',()=>{
  const s=snap(),before=JSON.stringify(s);const w=write(run(s,createInput,createPlan));
  a.equal(w.source.id,id);a.equal(w.source.revision,1);a.equal(w.expected.source,null);a.equal(w.expected.sourceKey,JSON.stringify([owner,'task',id]));
  a.equal(w.expected.receiptKey,JSON.stringify([owner,recipient,createInput.operation,createInput.key]));a.equal(w.expected.receiptAbsent,true);
  a.equal(w.expected.authorityEpoch,7);a.equal(w.expected.recoveryEpoch,3);a.equal(w.expected.configRevision,2);a.equal(w.expected.mutationEpoch,11);a.equal(w.mutationEpoch,12);
  a.deepEqual(w.receipt.data,{id,kind:'task',revision:1});a.equal(w.event.sourceRevision,1);a.deepEqual(w.notifications,[]);a.equal(JSON.stringify(s),before);
  a.equal('csrf' in w.expected,false);a.equal('subject' in w.expected,false);
});
test('matching receipt precedes stale source CAS; digest and receipt scope conflicts fail closed',()=>{
  const {item,row}=armed(),input=editInput(1),receipt={recordKey:JSON.stringify([owner,recipient,input.operation,input.key]),digest:input.digest,data:{id,kind:'task',revision:2}};
  const untouched=()=>{a.fail('planner invoked during replay or rejection');};const s=snap({source:item,occurrence:row,receipt});
  a.deepEqual(data(run(s,input,untouched)),{kind:'replay',receipt:receipt.data});
  a.deepEqual(run(s,{...input,digest:'c'.repeat(64)},untouched),{ok:false,code:'CONFLICT'});
  a.deepEqual(run({...s,receipt:{...receipt,recordKey:'foreign'}},input,untouched),{ok:false,code:'UNAVAILABLE'});
  a.deepEqual(run({...s,receipt:null},input,untouched),{ok:false,code:'PRECONDITION_FAILED'});
});
test('current verified session, recipient, recovery and retention precede even a valid replay',()=>{
  const w=write(run(snap(),createInput,createPlan));const s=snap({receipt:w.receipt});const untouched=()=>a.fail('planner invoked');
  for(const [change,code] of [[{session:{...session,revoked:true}},'UNAUTHENTICATED'],[{session:{...session,sessionId:'other-session'}},'UNAUTHENTICATED'],[{authority:{...authority,active:false}},'UNAUTHENTICATED'],[{recipientScope:'other-recipient'},'FORBIDDEN'],[{authorityEpoch:8},'FORBIDDEN'],[{recoveryEpoch:4},'UNAVAILABLE'],[{configRevision:3},'UNAVAILABLE'],[{reconciled:false},'UNAVAILABLE'],[{retentionAllowed:false},'UNAVAILABLE'],[{enabled:false},'UNAVAILABLE']]){
    a.deepEqual(run({...s,...change},createInput,untouched),{ok:false,code});
  }
  a.deepEqual(run(s,createInput,untouched,null,binding,session.expiresAtMs),{ok:false,code:'UNAUTHENTICATED'});
});
test('new arm requires independently bound command evidence, not intent alone',()=>{
  const item=data(create(ctx,id,body)).item,x=editInput(1),s=snap({source:item}),plan=command(x,{op:'arm',confirmDuplicateRisk:false});
  a.deepEqual(run(s,x,plan),{ok:false,code:'FORBIDDEN'});
  for(const change of [{digest:'f'.repeat(64)},{sessionId:'foreign'},{recipientScope:'foreign'},{key:'different'},{expectedRevision:2}])a.deepEqual(run(s,x,plan,{...evidence(x),...change}),{ok:false,code:'FORBIDDEN'});
  const w=write(run(s,x,plan,evidence(x)));a.equal(w.notifications.length,1);a.equal(w.notifications[0].identity.generation,0);
  a.equal(w.expected.occurrence,null);a.equal(w.expected.newOccurrenceKeyAbsent,w.notifications[0].recordKey);
});
test('reissue proposal guards exact old row/fence and creates one new key; no duplicate cancellation',()=>{
  const {item,row}=armed(),x=editInput(item.revision),s=snap({source:item,occurrence:row});const plan=command(x,{op:'arm',confirmDuplicateRisk:true});
  a.deepEqual(run(s,x,plan,evidence(x,false)),{ok:false,code:'FORBIDDEN'});
  const w=write(run(s,x,plan,evidence(x,true)));a.equal(w.notifications.length,2);
  a.equal(w.expected.occurrence.recordKey,row.recordKey);a.equal(w.expected.occurrence.fence,row.fence);a.equal(w.expected.occurrence.revision,row.revision);a.equal(w.expected.occurrence.scheduledForUtc,row.scheduledForUtc);
  a.equal(w.notifications[0].state,'cancelled');a.equal(w.notifications[0].revision,row.revision+1);a.equal(w.notifications[1].identity.generation,1);
  a.equal(w.expected.newOccurrenceKeyAbsent,occurrenceKey(w.notifications[1].identity));a.equal(w.mutationEpoch,s.mutationEpoch+1);
  a.equal(row.state,'pending');
});
test('scope and row guard failures, missing effects, no-op, and claimed reissue emit no write proposal',()=>{
  const {item,row}=armed(),x=editInput(item.revision),s=snap({source:item,occurrence:row}),edit=command(x,{op:'edit',title:'Changed item',due:null,priority:item.priority,category:item.category});
  const w=write(run(s,x,edit));a.equal(w.notifications[0].state,'cancelled');a.equal(w.source.due,null);a.equal(w.expected.newOccurrenceKeyAbsent,null);
  a.deepEqual(run({...s,occurrence:{...row,authorityEpoch:6}},x,edit),{ok:false,code:'UNAVAILABLE'});
  a.deepEqual(run({...s,occurrence:{...row,recordKey:'wrong'}},x,edit),{ok:false,code:'UNAVAILABLE'});
  for(const bad of [{...row,dispatch:{...row.dispatch,attempts:101}},{...row,unexpected:'unexpected'},{...row,intent:true}])a.deepEqual(run({...s,occurrence:bad},x,edit),{ok:false,code:'UNAVAILABLE'});
  a.deepEqual(run(s,x,(a,b,c)=>{const r=edit(a,b,c);return {ok:true,data:{...r.data,effects:[]}}}),{ok:false,code:'UNAVAILABLE'});
  a.deepEqual(run(s,x,command(x,{op:'edit',title:item.title,due:item.due,priority:item.priority,category:item.category})),{ok:false,code:'CONFLICT'});
  const claimed=jobs.claimNotification(row,guard(row,item.revision,Date.parse(due)),policy);
  const later={...binding,requestNowMs:Date.parse(due),principal:{...principal,expiresAtMs:Date.parse(due)+1000}};
  const laterSession={...session,expiresAtMs:later.principal.expiresAtMs};const laterCtx={...ctx,now:due};
  const r=run({...s,session:laterSession,occurrence:claimed},x,(source,occ)=>mutate(laterCtx,source,x.expectedRevision,{op:'arm',confirmDuplicateRisk:true},occ),evidence(x,true),later,Date.parse(due));
  a.deepEqual(r,{ok:false,code:'CONFLICT'});
});

test('TX-RECEIPT holds contradictory in-app rows before planner, preserving stored evidence',()=>{
  const {item,row}=armed(),x=editInput(item.revision);
  const claimed=jobs.claimNotification(row,guard(row,item.revision,Date.parse(due)),policy);
  const accepted={...row,state:'accepted',dispatch:{...row.dispatch,eligible:false},receiptId:'prior-receipt'};
  for(const bad of [{...row,receiptId:'prior-receipt'},{...claimed,receiptId:'prior-receipt'},accepted]){
    const s=snap({source:item,occurrence:bad}),before=JSON.stringify(s);let called=0;
    a.deepEqual(run(s,x,()=>{called++;return command(x,{op:'complete'})(item,bad)}),{ok:false,code:'UNAVAILABLE'});
    a.equal(called,0);a.equal(JSON.stringify(s),before);
  }
});
test('TX-RECEIPT retains delivered history on ordinary edits without rearming',()=>{
  const {item,row}=armed(),x=editInput(item.revision);
  const claimed=jobs.claimNotification(row,guard(row,item.revision,Date.parse(due)),policy);
  const delivered=jobs.settleNotification(claimed,guard(claimed,item.revision,Date.parse(due)),claimed.fence,policy,{kind:'delivered',receiptId:'fixture-receipt'});
  const s=snap({source:item,occurrence:delivered}),before=JSON.stringify(s);
  const w=write(run(s,x,command(x,{op:'edit',title:'Changed item',due:null,priority:item.priority,category:item.category})));
  a.deepEqual(w.notifications,[]);a.equal(w.expected.occurrence.state,'delivered');a.equal(w.expected.newOccurrenceKeyAbsent,null);a.equal(JSON.stringify(s),before);
  a.equal(delivered.receiptId,'fixture-receipt');
});
test('TX-RECEIPT arm due elapsed after decoding returns unavailable without write',()=>{
  const shortDue=new Date(now+1).toISOString(),item=data(create(ctx,id,{...body,due:shortDue})).item;
  const x=editInput(item.revision),s=snap({source:item}),before=JSON.stringify(s);
  const plan=command(x,{op:'arm',confirmDuplicateRisk:false});
  a.equal(plan(item,null).ok,true);
  a.deepEqual(run(s,x,plan,evidence(x),binding,now+2),{ok:false,code:'UNAVAILABLE'});
  a.equal(JSON.stringify(s),before);
});
