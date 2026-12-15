// Executable synthetic SQLite integration only. Do NOT use BEGIN/COMMIT on D1 or mount this
// fixture in the Worker. A trusted test resolver supplies binding and target-specific retention.
const {prepareProductivityCommit}=require('../../.build/apps/api/src/core/productivity-transaction');
const {decodeProductivityMutation}=require('../../.build/apps/api/src/core/productivity-command');
const {occurrenceKey}=require('../../.build/packages/shared-core/contracts');
const fail=code=>({ok:false,code});
const json=JSON.stringify, parse=JSON.parse;
const opaque=v=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const sourceKey=(owner,kind,id)=>json([owner,kind,id]);
function one(db,sql,...args){const r=db.prepare(sql).run(...args);if(r.changes!==1)throw Error('CAS');}
function requireThat(ok){if(!ok)throw Error('guard');}
function sourceRow(row,key,owner,kind,id){
 if(!row)return null;const p=parse(row.payload);
 requireThat(row.source_key===key&&row.owner===owner&&row.kind===kind&&row.id===id&&p.ownerScope===owner&&p.kind===kind&&p.id===id&&p.revision===row.revision&&p.generation===row.generation);return p;
}
function occurrenceRow(row,key,owner,recipient,generation){
 if(!row)return null;const p=parse(row.payload);
 requireThat(row.source_key===key&&row.owner===owner&&row.recipient===recipient&&row.generation===generation&&p.ownerScope===owner&&p.recipientScope===recipient&&p.identity.generation===generation&&p.recordKey===row.record_key&&p.recordKey===occurrenceKey(p.identity)&&p.revision===row.revision&&p.state===row.state);return p;
}
// Read, plan and persist synchronously while holding SQLite's reserved writer lock. No awaits
// inside the transaction. The fresh clock is supplied by the trusted fixture, never HTTP input.
async function executeMutation(db,binding,request,allocatedId,clock,policy){
 // Freeze a snapshot of trusted server binding before the async decoder; no plan callback accepted
 // from callers. The raw command is parsed once, and the proof and planner share it.
 const bound=structuredClone(binding);const d=await decodeProductivityMutation(bound,request);if(!d.ok)return d;
 const {input,arm,plan}=d.data;const owner=input.ownerScope,recipient=bound.recipientScope;
 const rk=json([owner,recipient,input.operation,input.key]);let begun=false;
 try{
  db.exec('BEGIN IMMEDIATE');begun=true;
  const auth=db.prepare('SELECT * FROM tx_authority WHERE owner=?').get(owner);
  if(!auth){db.exec('ROLLBACK');begun=false;return fail('UNAUTHENTICATED');}
  // Scope and current authority checked again in prepareProductivityCommit before any replay.
  const prior=db.prepare('SELECT * FROM tx_receipt WHERE record_key=? AND owner=? AND recipient=?').get(rk,owner,recipient);
  const receipt=prior?parse(prior.payload):null;
  if(prior)requireThat(prior.digest===receipt.digest&&receipt.recordKey===rk&&opaque(receipt.data.id)&&prior.source_key===sourceKey(owner,input.kind,receipt.data.id));
  const target=input.id??receipt?.data.id??allocatedId;requireThat(opaque(target));const sk=sourceKey(owner,input.kind,target);
  const retention=db.prepare('SELECT allowed FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=?').get(sk,owner,recipient,auth.recovery_epoch);
  // A valid replay never needs the current source/occurrence CAS, but must use the exact returned target's retention.
  let source=null,occurrence=null,oldSource=null,oldOccurrence=null;
  if(!prior){
   oldSource=db.prepare('SELECT * FROM tx_source WHERE source_key=?').get(sk);source=sourceRow(oldSource,sk,owner,input.kind,target);
   // The unique (source_key,recipient,generation) index supports this bounded all-state lookup.
   // Do not filter owner: an inconsistent latest row must fail closed, not disappear.
   oldOccurrence=db.prepare('SELECT * FROM tx_occurrence WHERE source_key=? AND recipient=? ORDER BY generation DESC LIMIT 1').get(sk,recipient);
   const generation=source?.generation??null;
   requireThat(generation===null?!oldOccurrence:!!oldOccurrence&&oldOccurrence.generation===generation);
   if(oldOccurrence)occurrence=occurrenceRow(oldOccurrence,sk,owner,recipient,generation);
   // A corrupted orphan/obsolete active row cannot be ignored. At most one active row is indexed.
   const active=db.prepare("SELECT record_key FROM tx_occurrence WHERE source_key=? AND recipient=? AND state IN('pending','claimed')").get(sk,recipient);
   requireThat(!active||active.record_key===occurrence?.recordKey);
  }
  const snapshot={session:parse(auth.session),authority:parse(auth.authority),recipientScope:auth.recipient,authorityEpoch:auth.authority_epoch,recoveryEpoch:auth.recovery_epoch,configRevision:auth.config_revision,mutationEpoch:auth.mutation_epoch,enabled:auth.enabled===1,reconciled:auth.reconciled===1,retentionAllowed:retention?.allowed===1,source,occurrence,receipt,allocatedId:target};
  const checkedNow=clock();
  const result=prepareProductivityCommit(bound,snapshot,input,checkedNow,policy,plan,arm);
  if(!result.ok){db.exec('ROLLBACK');begun=false;return result;}
  const w=result.data;
  if(w.kind==='replay'){const replayNow=clock();requireThat(Number.isSafeInteger(replayNow)&&replayNow>=checkedNow&&replayNow<bound.principal.expiresAtMs);db.exec('COMMIT');begun=false;return {ok:true,data:w.receipt};}
  requireThat(w.expected.sourceKey===sk&&w.expected.receiptKey===rk&&w.expected.mutationEpoch===auth.mutation_epoch&&w.mutationEpoch===auth.mutation_epoch+1);
  if(oldSource){one(db,'UPDATE tx_source SET revision=?,generation=?,payload=? WHERE source_key=? AND owner=? AND revision=? AND generation IS ? AND payload=?',w.source.revision,w.source.generation,json(w.source),sk,owner,oldSource.revision,oldSource.generation,oldSource.payload);}
  else one(db,'INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)',sk,owner,input.kind,target,w.source.revision,w.source.generation,json(w.source));
  for(const n of w.notifications){
   requireThat(n.ownerScope===owner&&n.recipientScope===recipient&&n.identity.sourceId===target&&n.recordKey===occurrenceKey(n.identity));
   if(oldOccurrence&&n.recordKey===oldOccurrence.record_key)one(db,'UPDATE tx_occurrence SET revision=?,state=?,payload=? WHERE record_key=? AND owner=? AND recipient=? AND revision=? AND payload=?',n.revision,n.state,json(n),n.recordKey,owner,recipient,oldOccurrence.revision,oldOccurrence.payload);
   else {requireThat(n.recordKey===w.expected.newOccurrenceKeyAbsent);one(db,'INSERT INTO tx_occurrence VALUES(?,?,?,?,?,?,?,?)',n.recordKey,sk,owner,recipient,n.identity.generation,n.revision,n.state,json(n));}
  }
  one(db,'INSERT INTO tx_receipt VALUES(?,?,?,?,?,?)',rk,owner,recipient,sk,w.receipt.digest,json(w.receipt));
  one(db,'INSERT INTO tx_event VALUES(?,?,?,?)',owner,w.mutationEpoch,sk,json(w.event));
  one(db,'INSERT INTO tx_outbox VALUES(?,?,?)',owner,w.mutationEpoch,sk);
  // Recheck full trusted authority snapshot and exact target retention at final guarded write;
  // expiry/due checked against trusted fresh clock again, and no externally supplied effects.
  const finalNow=clock();requireThat(Number.isSafeInteger(finalNow)&&finalNow>=checkedNow&&finalNow<bound.principal.expiresAtMs);
  if(w.expected.newOccurrenceKeyAbsent!==null)requireThat(Date.parse(w.source.due)>=finalNow);
  one(db,'UPDATE tx_authority SET mutation_epoch=? WHERE owner=? AND recipient=? AND session=? AND authority=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND mutation_epoch=? AND enabled=1 AND reconciled=1 AND EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1)',w.mutationEpoch,owner,recipient,auth.session,auth.authority,auth.authority_epoch,auth.recovery_epoch,auth.config_revision,auth.mutation_epoch,sk,owner,recipient,auth.recovery_epoch);
  db.exec('COMMIT');begun=false;return {ok:true,data:w.receipt.data};
 }catch{if(begun){try{db.exec('ROLLBACK')}catch{/* never claim success after a rollback error */}}return fail('UNAVAILABLE');}
}
module.exports={executeMutation,sourceKey};
