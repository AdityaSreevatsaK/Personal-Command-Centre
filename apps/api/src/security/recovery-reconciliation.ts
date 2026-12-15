import {isUtcInstant, occurrenceKey, type OccurrenceIdentity} from '../../../../packages/shared-core/contracts';

// Inactive synthetic metadata gate. Call only after independent authentication, manifest/ledger
// integrity, completeness and freshness verification. Never derive the witness from the backup.
// This does not read storage, verify signatures, decrypt, resolve tokens or authorise promotion.
type Row = Record<string, unknown>;
type Code = 'MISSING_INDEPENDENT_AUTHORITY'|'INVALID_METADATA'|'CHECKPOINT_MISMATCH'|'LEDGER_MISMATCH'|
  'SCOPE_MISMATCH'|'REVOKED_IDENTITY'|'PURGED_TARGET'|'HISTORY_CONFLICT'|'UNRESOLVED_HISTORY';
const held = Object.freeze({promotionAllowed:false,dispatchAllowed:false,syncAllowed:false,oldAuthorityAllowed:false} as const);
export const MAX_RECOVERY_ROWS = 1024; // Per list; oversize blocks, never truncate evidence.
class Reject extends Error {constructor(readonly code:Code){super(code);}}
function need(ok:unknown,code:Code='INVALID_METADATA'):asserts ok {if(!ok)throw new Reject(code);}
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&v.length===64&&!/[^a-f0-9]/.test(v);
const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
function row(v:unknown,keys:string[]):Row {
  need(v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null));
  const d=Object.getOwnPropertyDescriptors(v);need(Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&d[k]?.enumerable&&Object.hasOwn(d[k]!, 'value')));
  return v as Row;
}
function list(v:unknown):unknown[]{need(Array.isArray(v)&&v.length<=MAX_RECOVERY_ROWS);return v;}
function unique<T>(v:unknown,parse:(v:unknown)=>readonly [string,T]):Map<string,T>{
  const m=new Map<string,T>();for(const item of list(v)){const [k,r]=parse(item);need(!m.has(k));m.set(k,r);}return m;
}
const key=(...v:unknown[])=>JSON.stringify(v);
function canonical(v:unknown):string {
  if(v===null||typeof v!=='object')return JSON.stringify(v);
  const r=v as Row;return '{'+Object.keys(r).sort().map(k=>JSON.stringify(k)+':'+canonical(r[k])).join(',')+'}';
}
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
function checkpoint(v:unknown){const r=row(v,['sequence','recoveryEpoch','mutationEpoch','authorityEpoch','manifestDigest']);
  need(integer(r.sequence)&&integer(r.recoveryEpoch)&&integer(r.mutationEpoch,0)&&integer(r.authorityEpoch)&&digest(r.manifestDigest));return r;}
function target(v:unknown,owner:string):readonly [string,Row]{const r=row(v,['ownerScope','domain','type','sourceId']);
  need(r.ownerScope===owner,'SCOPE_MISMATCH');need(opaque(r.domain)&&opaque(r.type)&&opaque(r.sourceId));return [key(owner,r.domain,r.type,r.sourceId),r];}
function authorityId(v:unknown,owner:string,epoch:unknown):readonly [string,Row]{
  const r=row(v,['kind','id','profileScope','epoch']);need(opaque(r.id)&&r.epoch===epoch);
  need((r.kind==='owner'&&r.id===owner&&r.profileScope===null)||(r.kind==='profile'&&r.profileScope===r.id)||(r.kind==='device'&&opaque(r.profileScope)));
  return [key(r.kind,r.id),r];
}
function revokedId(v:unknown,owner:string):readonly [string,Row]{const r=row(v,['kind','id']);need(typeof r.kind==='string'&&['owner','profile','device'].includes(r.kind)&&opaque(r.id));need(r.kind!=='owner'||r.id===owner,'SCOPE_MISMATCH');return [key(r.kind,r.id),r];}
function history(v:unknown,owner:string,maxEpoch:number):readonly [string,Row]{
  const r=row(v,['identity','recordKey','scheduledForUtc','state','revision','sourceRevision','configRevision','authorityEpoch','fence','intent','receiptId','readAt']);
  const id=row(r.identity,['ownerScope','recipientScope','domain','type','sourceId','ruleId','logicalOccurrenceId','generation','channel']);
  need(id.ownerScope===owner,'SCOPE_MISMATCH');const k=occurrenceKey(id as unknown as OccurrenceIdentity);
  need(r.recordKey===k&&isUtcInstant(r.scheduledForUtc)&&integer(r.revision)&&integer(r.sourceRevision)&&integer(r.configRevision)&&integer(r.authorityEpoch)&&r.authorityEpoch<=maxEpoch&&integer(r.fence,0)&&typeof r.intent==='boolean');
  need(typeof r.state==='string'&&['pending','claimed','accepted','delivered','failed','cancelled','uncertain'].includes(r.state));
  need((r.receiptId===null||opaque(r.receiptId))&&(r.readAt===null||isUtcInstant(r.readAt)));
  need((r.state!=='pending'&&r.state!=='claimed')||r.receiptId===null);
  need((r.state!=='accepted'&&r.state!=='delivered')||opaque(r.receiptId));
  // Published email settlement retains durable intent alongside the accepted receipt.
  need(r.state!=='accepted'||(id.channel==='email'&&r.intent===true));
  return [k,r];
}
function receipt(v:unknown,owner:string):readonly [string,Row]{
  const r=row(v,['ownerScope','recipientScope','operation','key','digest','target','revision']);need(r.ownerScope===owner,'SCOPE_MISMATCH');
  need(opaque(r.recipientScope)&&opaque(r.key)&&digest(r.digest)&&integer(r.revision)&&typeof r.operation==='string'&&r.operation.length>=1&&r.operation.length<=256&&!/[^A-Za-z0-9_.:-]/.test(r.operation));target(r.target,owner);
  return [key(owner,r.recipientScope,r.operation,r.key),r];
}
function immutable<T>(v:T):T {if(v!==null&&typeof v==='object'){for(const x of Object.values(v))immutable(x);Object.freeze(v);}return v;}
type Evidence = Readonly<{purgedTargets:readonly Row[];revokedIdentities:readonly Row[];history:readonly Row[];receipts:readonly Row[]}>;
export type RecoveryDecision = Readonly<typeof held & ({status:'blocked';code:Code}|{status:'staging-validated';requiresReenrolment:true;ownerScope:string;checkpointManifestDigest:string;ledgerDigest:string;checkpointSequence:number;recoveryEpoch:number;currentAuthorityEpoch:number;currentMutationEpoch:number;ledgerRevision:number;retained:Evidence})>;

/** Witness and ledger must be independently obtained through trusted server custody, not client
 * claims. Ledger revision/digest and current epochs must be the latest trusted watermark. Digest
 * comparison here binds already verified projections, not bytes; completeness is an upstream gate.
 * Source IDs must be canonical owner-scoped IDs within domain/type, including any profile namespace.
 * Historical evidence may refer to purged/revoked scopes; it is internal, never a projection to users.
 * Exact matching is deliberately conservative: conflicting later evidence requires restaging, not
 * automatic repair. Even successful isolated validation never permits sending, sync or promotion.
 */
export function validateRecovery(staged:unknown,witness:unknown,ledger:unknown):RecoveryDecision {
  try{
    need(witness!=null&&ledger!=null,'MISSING_INDEPENDENT_AUTHORITY');
    const w=row(witness,['ownerScope','checkpoint','current']);need(opaque(w.ownerScope));const owner=w.ownerScope;
    const cp=checkpoint(w.checkpoint),cur=row(w.current,['recoveryEpoch','mutationEpoch','authorityEpoch','ledgerRevision','ledgerDigest']);
    need(integer(cur.recoveryEpoch)&&integer(cur.mutationEpoch,0)&&integer(cur.authorityEpoch)&&integer(cur.ledgerRevision)&&digest(cur.ledgerDigest));
    need(cur.recoveryEpoch===cp.recoveryEpoch&&cur.mutationEpoch>=(cp.mutationEpoch as number)&&cur.authorityEpoch>=(cp.authorityEpoch as number),'CHECKPOINT_MISMATCH');
    const s=row(staged,['ownerScope','checkpoint','identities','recipients','targets','history','receipts']);need(s.ownerScope===owner,'SCOPE_MISMATCH');need(equal(checkpoint(s.checkpoint),cp),'CHECKPOINT_MISMATCH');
    const l=row(ledger,['ownerScope','checkpointSequence','recoveryEpoch','mutationEpoch','authorityEpoch','revision','digest','activeIdentities','revokedIdentities','recipients','purgedTargets','history','receipts']);
    need(l.ownerScope===owner,'SCOPE_MISMATCH');need(l.checkpointSequence===cp.sequence&&l.recoveryEpoch===cur.recoveryEpoch&&l.mutationEpoch===cur.mutationEpoch&&l.authorityEpoch===cur.authorityEpoch&&l.revision===cur.ledgerRevision&&l.digest===cur.ledgerDigest,'LEDGER_MISMATCH');
    const active=unique(l.activeIdentities,v=>authorityId(v,owner,cur.authorityEpoch)),revoked=unique(l.revokedIdentities,v=>revokedId(v,owner));
    need(active.has(key('owner',owner))&&!revoked.has(key('owner',owner)),'REVOKED_IDENTITY');
    for(const [k,r] of active){need(!revoked.has(k),'REVOKED_IDENTITY');if(r.kind==='device')need(active.has(key('profile',r.profileScope)),'REVOKED_IDENTITY');}
    const recipients=unique(l.recipients,v=>{const r=row(v,['recipientScope','profileScope']);need(opaque(r.recipientScope));need(r.profileScope===null||(opaque(r.profileScope)&&active.has(key('profile',r.profileScope))),'REVOKED_IDENTITY');return [r.recipientScope,r];});
    const identities=unique(s.identities,v=>authorityId(v,owner,cp.authorityEpoch));need(identities.has(key('owner',owner)),'REVOKED_IDENTITY');
    for(const [k,r] of identities){const current=active.get(k);need(current&&!revoked.has(k)&&current.profileScope===r.profileScope,'REVOKED_IDENTITY');if(r.kind==='device')need(identities.has(key('profile',r.profileScope)),'REVOKED_IDENTITY');}
    const oldRecipients=unique(s.recipients,v=>{const r=row(v,['recipientScope','profileScope']);need(opaque(r.recipientScope));const current=recipients.get(r.recipientScope);need(current&&current.profileScope===r.profileScope&&(r.profileScope===null||identities.has(key('profile',r.profileScope))),'REVOKED_IDENTITY');return [r.recipientScope,r];});
    const purged=unique(l.purgedTargets,v=>target(v,owner));
    unique(s.targets,v=>{const r=row(v,['target','recipientScope']);const [k]=target(r.target,owner);need(opaque(r.recipientScope)&&oldRecipients.has(r.recipientScope),'REVOKED_IDENTITY');need(!purged.has(k),'PURGED_TARGET');return [key(k,r.recipientScope),r];});
    const latest=unique(l.history,v=>history(v,owner,cur.authorityEpoch as number)),old=unique(s.history,v=>history(v,owner,cp.authorityEpoch as number));
    for(const [k,r] of old){need(equal(r,latest.get(k)),'HISTORY_CONFLICT');}
    const maxGeneration=new Map<string,number>();
    const logical=(id:Row)=>key(id.ownerScope,id.recipientScope,id.domain,id.type,id.sourceId,id.ruleId,id.logicalOccurrenceId,id.channel);
    for(const r of latest.values()){const id=r.identity as Row,k=logical(id);maxGeneration.set(k,Math.max(maxGeneration.get(k)??-1,id.generation as number));}
    for(const r of latest.values()){
      const id=r.identity as Row;
      // Only independently retained accepted email with its receipt resolves this intent.
      // Never erase intent, claim delivery, or infer that another submission is safe.
      const resolvedAcceptance=r.state==='accepted'&&id.channel==='email'&&r.intent===true&&opaque(r.receiptId);
      need(r.state!=='uncertain'&&r.state!=='claimed'&&(r.intent===false||resolvedAcceptance),'UNRESOLVED_HISTORY');
      if(r.state==='pending'){need(id.generation===maxGeneration.get(logical(id)),'HISTORY_CONFLICT');need(!purged.has(key(owner,id.domain,id.type,id.sourceId)),'PURGED_TARGET');need(opaque(id.recipientScope)&&recipients.has(id.recipientScope),'REVOKED_IDENTITY');}
    }
    const receipts=unique(l.receipts,v=>receipt(v,owner)),oldReceipts=unique(s.receipts,v=>receipt(v,owner));
    for(const [k,r] of oldReceipts)need(equal(r,receipts.get(k)),'HISTORY_CONFLICT');
    // Copy only validated bounded metadata. Retain all independent history, including post-backup
    // accepted/cancelled/purge evidence; do not substitute restored receipts or activate old grants.
    const retained=immutable(JSON.parse(JSON.stringify({purgedTargets:[...purged.values()],revokedIdentities:[...revoked.values()],history:[...latest.values()],receipts:[...receipts.values()]})) as Evidence);
    return Object.freeze({...held,status:'staging-validated',requiresReenrolment:true,ownerScope:owner,checkpointManifestDigest:cp.manifestDigest as string,ledgerDigest:cur.ledgerDigest,checkpointSequence:cp.sequence as number,recoveryEpoch:cur.recoveryEpoch,currentAuthorityEpoch:cur.authorityEpoch,currentMutationEpoch:cur.mutationEpoch,ledgerRevision:cur.ledgerRevision,retained});
  }catch(e){return Object.freeze({...held,status:'blocked',code:e instanceof Reject?e.code:'INVALID_METADATA'});}
}
