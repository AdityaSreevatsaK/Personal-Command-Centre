const test=require('node:test'),a=require('node:assert/strict');
const {validateRecovery,MAX_RECOVERY_ROWS}=require('../.build/apps/api/src/security/recovery-reconciliation');
const {occurrenceKey}=require('../.build/packages/shared-core/contracts');
const copy=structuredClone,owner='fixture-owner',recipient='fixture-recipient',profile='fixture-profile',device='fixture-device';
const target={ownerScope:owner,domain:'productivity',type:'task',sourceId:'fixture-item'};
const cp={sequence:5,recoveryEpoch:3,mutationEpoch:17,authorityEpoch:7,manifestDigest:'a'.repeat(64)};
const cur={recoveryEpoch:3,mutationEpoch:20,authorityEpoch:8,ledgerRevision:12,ledgerDigest:'b'.repeat(64)};
const identities=epoch=>[{kind:'owner',id:owner,profileScope:null,epoch},{kind:'profile',id:profile,profileScope:profile,epoch},{kind:'device',id:device,profileScope:profile,epoch}];
const recipients=[{recipientScope:recipient,profileScope:profile}];
function occurrence(state='delivered',generation=0,change={}){
 const identity={...target,recipientScope:recipient,ruleId:'task.due',logicalOccurrenceId:'due',generation,channel:'in_app'};
 return {identity,recordKey:occurrenceKey(identity),scheduledForUtc:'2026-01-02T00:00:00.000Z',state,revision:2,sourceRevision:1,configRevision:1,authorityEpoch:7,fence:1,intent:false,receiptId:['delivered','accepted'].includes(state)?'fixture-receipt':null,readAt:null,...change};
}
const receipt={ownerScope:owner,recipientScope:recipient,operation:'POST:task:collection',key:'fixture-key',digest:'c'.repeat(64),target,revision:1};
function fixture(){
 const staged={ownerScope:owner,checkpoint:cp,identities:identities(7),recipients,targets:[{target,recipientScope:recipient}],history:[occurrence()],receipts:[receipt]};
 const witness={ownerScope:owner,checkpoint:cp,current:cur};
 const ledger={ownerScope:owner,checkpointSequence:cp.sequence,recoveryEpoch:cur.recoveryEpoch,mutationEpoch:cur.mutationEpoch,authorityEpoch:cur.authorityEpoch,revision:cur.ledgerRevision,digest:cur.ledgerDigest,activeIdentities:identities(8),revokedIdentities:[],recipients,purgedTargets:[],history:[occurrence()],receipts:[receipt]};
 return {staged:copy(staged),witness:copy(witness),ledger:copy(ledger)};
}
function run(f){const before=JSON.stringify(f),r=validateRecovery(f.staged,f.witness,f.ledger);a.equal(JSON.stringify(f),before);for(const k of ['promotionAllowed','dispatchAllowed','syncAllowed','oldAuthorityAllowed'])a.equal(r[k],false);return r;}
function blocked(f,code){const r=run(f);a.equal(r.status,'blocked');a.equal(r.code,code);a.equal('retained' in r,false);}
test('recovery validates exact witness and preserves newer independent history without enabling effects',()=>{
 const f=fixture();f.ledger.history.push(occurrence('pending',1));f.ledger.receipts.push({...copy(receipt),key:'later-key'});f.ledger.purgedTargets.push({...target,sourceId:'older-deleted'});f.ledger.revokedIdentities.push({kind:'device',id:'older-device'});
 const r=run(f);a.equal(r.status,'staging-validated');a.equal(r.requiresReenrolment,true);a.equal(r.ownerScope,owner);a.equal(r.checkpointManifestDigest,cp.manifestDigest);a.equal(r.ledgerDigest,cur.ledgerDigest);a.equal(r.currentAuthorityEpoch,8);a.equal(r.currentMutationEpoch,20);a.deepEqual(r.retained.history,f.ledger.history);a.deepEqual(r.retained.receipts,f.ledger.receipts);a.deepEqual(r.retained.purgedTargets,f.ledger.purgedTargets);a.deepEqual(r.retained.revokedIdentities,f.ledger.revokedIdentities);
 a.ok(Object.isFrozen(r.retained.history[0].identity));f.ledger.history[0].state='pending';a.equal(r.retained.history[0].state,'delivered');
});
test('recovery blocks absent independent evidence and checkpoint/epoch rollback',()=>{
 for(const part of ['witness','ledger']){const f=fixture();f[part]=null;blocked(f,'MISSING_INDEPENDENT_AUTHORITY');}
 for(const [field,value] of [['sequence',4],['recoveryEpoch',2],['mutationEpoch',16],['authorityEpoch',6],['manifestDigest','d'.repeat(64)]]){const f=fixture();f.staged.checkpoint[field]=value;blocked(f,'CHECKPOINT_MISMATCH');}
 for(const [field,value] of [['recoveryEpoch',4],['mutationEpoch',16],['authorityEpoch',6]]){const f=fixture();f.witness.current[field]=value;blocked(f,'CHECKPOINT_MISMATCH');}
});
test('recovery blocks stale or substituted independently bound ledger and foreign owner',()=>{
 for(const [field,value] of [['checkpointSequence',4],['recoveryEpoch',2],['mutationEpoch',19],['authorityEpoch',7],['revision',11],['digest','d'.repeat(64)]]){const f=fixture();f.ledger[field]=value;blocked(f,'LEDGER_MISMATCH');}
 for(const part of ['staged','ledger']){const f=fixture();f[part].ownerScope='foreign-owner';blocked(f,'SCOPE_MISMATCH');}
 const f=fixture();f.ledger.history[0].identity.ownerScope='foreign-owner';blocked(f,'SCOPE_MISMATCH');
});
test('recovery rejects revoked owner/device/profile and recipient rebinding',()=>{
 for(const [kind,id] of [['owner',owner],['device',device],['profile',profile]]){const f=fixture();f.ledger.activeIdentities=f.ledger.activeIdentities.filter(x=>x.kind!==kind);f.ledger.revokedIdentities.push({kind,id});blocked(f,'REVOKED_IDENTITY');}
 const f=fixture();f.ledger.recipients[0].profileScope=null;blocked(f,'REVOKED_IDENTITY');
 const g=fixture();g.ledger.revokedIdentities.push({kind:'device',id:device});blocked(g,'REVOKED_IDENTITY');
});
test('recovery blocks resurrected purged source across recipients but retains terminal evidence',()=>{
 const f=fixture();f.ledger.purgedTargets.push(copy(target));blocked(f,'PURGED_TARGET');
 f.staged.targets=[];const r=run(f);a.equal(r.status,'staging-validated');a.equal(r.retained.history[0].state,'delivered');a.deepEqual(r.retained.purgedTargets,[target]);a.deepEqual(r.retained.receipts,[receipt]);
 f.ledger.history.push(occurrence('pending',1));blocked(f,'PURGED_TARGET');
});
test('recovery blocks missing, conflicting, regressed or forged history and idempotency receipts',()=>{
 for(const change of [{scheduledForUtc:'2026-01-03T00:00:00.000Z'},{revision:1},{receiptId:'other-receipt'},{readAt:'2026-01-02T00:01:00.000Z'},{state:'pending',receiptId:null}]){const f=fixture();Object.assign(f.staged.history[0],change);blocked(f,'HISTORY_CONFLICT');}
 const f=fixture();f.ledger.history=[];blocked(f,'HISTORY_CONFLICT');
 const g=fixture();g.staged.receipts[0].digest='d'.repeat(64);blocked(g,'HISTORY_CONFLICT');
 const h=fixture();h.ledger.receipts=[];blocked(h,'HISTORY_CONFLICT');
 const j=fixture();j.staged.history[0].recordKey='forged-key';blocked(j,'INVALID_METADATA');
});
test('recovery holds uncertain, claimed and in-flight intent even when absent from backup',()=>{
 for(const r of [occurrence('uncertain',1),occurrence('claimed',1),occurrence('pending',1,{intent:true})]){const f=fixture();f.ledger.history.push(r);blocked(f,'UNRESOLVED_HISTORY');}
});
test('recovery retains accepted email intent and receipt without delivery or replay permission',()=>{
 const f=fixture();const n=occurrence('accepted',1,{intent:true});n.identity.channel='email';n.recordKey=occurrenceKey(n.identity);f.ledger.history.push(n);
 const r=run(f);a.equal(r.status,'staging-validated');a.deepEqual(r.retained.history[1],n);a.equal(r.retained.history[1].intent,true);a.equal(r.retained.history[1].state,'accepted');a.equal(r.retained.history[1].receiptId,'fixture-receipt');a.ok(Object.isFrozen(r.retained.history[1]));
 f.staged.history.push(copy(n));a.equal(run(f).status,'staging-validated');
 f.staged.history[1].receiptId='other-receipt';blocked(f,'HISTORY_CONFLICT');
});
test('recovery rejects malformed acceptance and still holds unresolved email intent',()=>{
 function email(state,change={}){const n=occurrence(state,1,{intent:true,...change});n.identity.channel='email';n.recordKey=occurrenceKey(n.identity);return n;}
 for(const n of [email('accepted',{intent:false}),email('accepted',{receiptId:null}),email('accepted',{receiptId:'invalid receipt'}),occurrence('accepted',1,{intent:true})]){const f=fixture();f.ledger.history.push(n);blocked(f,'INVALID_METADATA');}
 for(const state of ['pending','claimed','uncertain','failed','cancelled','delivered']){const f=fixture();f.ledger.history.push(email(state));blocked(f,'UNRESOLVED_HISTORY');}
 const f=fixture();f.ledger.history.push(email('accepted'));f.ledger.digest='d'.repeat(64);blocked(f,'LEDGER_MISMATCH');
});
test('recovery rejects lower active generation hidden by newer settled history',()=>{
 const f=fixture();f.ledger.history.push(occurrence('pending',1),occurrence('delivered',2));blocked(f,'HISTORY_CONFLICT');
});
test('recovery fails closed on malformed, duplicate, oversized and secret-bearing projections',()=>{
 const f=fixture();f.ledger.history.push(copy(f.ledger.history[0]));blocked(f,'INVALID_METADATA');
 const g=fixture();g.ledger.purgedTargets=Array.from({length:MAX_RECOVERY_ROWS+1},(_,i)=>({...target,sourceId:'id-'+i}));blocked(g,'INVALID_METADATA');
 const h=fixture();h.staged.identities[0].sessionToken='synthetic-forbidden';blocked(h,'INVALID_METADATA');
 const j=fixture();j.ledger.history[0].receiptId=null;blocked(j,'INVALID_METADATA');
 const k=fixture();k.ledger.history[0].scheduledForUtc='2026-02-31T00:00:00.000Z';blocked(k,'INVALID_METADATA');
});
test('recovery binds retained evidence to witness and rejects incomplete scope relationships',()=>{
 const f=fixture();f.staged.identities=f.staged.identities.filter(x=>x.kind!=='profile');blocked(f,'REVOKED_IDENTITY');
 const g=fixture();g.ledger.revokedIdentities.push({kind:'owner',id:'foreign-owner'});blocked(g,'SCOPE_MISMATCH');
});
