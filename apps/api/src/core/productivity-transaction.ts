// Inactive, pure transaction proposal boundary. Only a trusted server resolver/decoder may
// supply these snapshots and explicit command evidence. Never use a request DTO as authority.
// A returned write set is NOT a committed transaction: the durable port must recheck every
// expected predicate and persist all effects atomically, or persist none. No route or I/O here.
import {isUtcInstant, occurrenceKey, type ErrorCode} from '../../../../packages/shared-core/contracts';
import {authorize, type Principal} from '../auth/context';
import {deriveOwnerPrincipal} from '../security/session-guard';
import {createNotification, reissueNotification, revalidateNotification, type Guard, type Notification, type Policy} from '../jobs/transitions';
import {validRepeat, type Item, type Occurrence, type Plan, type Result} from '../modules/productivity/domain';
import type {CommitInput, Receipt} from '../modules/productivity/handler';

type Owner = Extract<Principal,{kind:'owner'}>;
export type RequestBinding = Readonly<{
  principal:Owner; recipientScope:string; authorityEpoch:number; recoveryEpoch:number;
  configRevision:number; requestNowMs:number;
}>;
export type StoredReceipt = Readonly<{recordKey:string;digest:string;data:Receipt}>;
export type Snapshot = Readonly<{
  session:unknown; authority:unknown; recipientScope:string; authorityEpoch:number;
  recoveryEpoch:number; configRevision:number; mutationEpoch:number; enabled:boolean;
  reconciled:boolean; retentionAllowed:boolean; source:Item|null; occurrence:Notification|null;
  receipt:StoredReceipt|null; allocatedId:string;
}>;
// Must be independently bound by the trusted request decoder to the authenticated arm command,
// including its canonical digest. A planner intent alone must never mint this evidence.
export type ArmEvidence = Readonly<{
  ownerScope:string;recipientScope:string;sessionId:string;operation:string;key:string;
  digest:string;expectedRevision:number;confirmDuplicateRisk:boolean;
}>;
type RowExpectation = Readonly<{
  recordKey:string; scheduledForUtc:string; revision:number; fence:number; state:Notification['state'];
  sourceRevision:number; configRevision:number; authorityEpoch:number;
  lease:Notification['lease']; intent:boolean;
}>;
export type WriteProposal = Readonly<{
  kind:'write'; expected:Readonly<{
    ownerScope:string;recipientScope:string;sessionId:string;sessionExpiresAtMs:number;
    authorityEpoch:number;recoveryEpoch:number;configRevision:number;mutationEpoch:number;
    enabled:true;reconciled:true;retentionAllowed:true;
    sourceKey:string; source:Readonly<{id:string;kind:Item['kind'];revision:number;generation:number|null}>|null;
    occurrence:RowExpectation|null; receiptKey:string;receiptAbsent:true;
    newOccurrenceKeyAbsent:string|null;
  }>;
  source:Item; notifications:readonly Notification[]; event:Plan['event'];
  receipt:StoredReceipt; mutationEpoch:number;
}>;
export type CommitProposal = Readonly<{kind:'replay';receipt:Receipt}>|WriteProposal;
const fail=(code:ErrorCode):Result<never>=>({ok:false,code});
const ok=<T>(data:T):Result<T>=>({ok:true,data});
const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const digestOk=(v:unknown):v is string=>typeof v==='string'&&v.length===64&&!/[^0-9a-f]/.test(v);
const boundedText=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max&&v.trim().length>0&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v);
const exact=(v:object,fields:readonly string[])=>Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
function validItem(r:Item):boolean {
  const {repeat:_repeat,...row}=r;
  return validRepeat(r)&&exact(row,['ownerScope','id','kind','title','due','priority','category','status','deleted','revision','createdAt','updatedAt','generation','milestones'])
    &&opaque(r.ownerScope)&&opaque(r.id)&&['task','goal'].includes(r.kind)&&boundedText(r.title,200)
    &&(r.due===null||isUtcInstant(r.due))&&['low','normal','high'].includes(r.priority)
    &&(r.category===null||boundedText(r.category,64))&&['open','complete'].includes(r.status)
    &&typeof r.deleted==='boolean'&&integer(r.revision)&&isUtcInstant(r.createdAt)&&isUtcInstant(r.updatedAt)&&r.createdAt<=r.updatedAt
    &&(r.generation===null||integer(r.generation,0))&&Array.isArray(r.milestones)&&r.milestones.length<=50
    &&(r.kind==='goal'||r.milestones.length===0)&&r.milestones.every(m=>exact(m,['id','title','done'])&&opaque(m.id)&&boundedText(m.title,200)&&typeof m.done==='boolean')
    &&new Set(r.milestones.map(m=>m.id)).size===r.milestones.length;
}
function identityFor(item:Item,recipientScope:string,generation:number){
  return {ownerScope:item.ownerScope,recipientScope,domain:'productivity',type:item.kind,sourceId:item.id,
    ruleId:item.kind==='task'?'task.due':'goal.due',logicalOccurrenceId:'due',generation,channel:'in_app' as const};
}
function validOccurrence(r:Notification,item:Item,recipientScope:string):boolean {
  return exact(r,['ownerScope','recipientScope','sourceRevision','configRevision','authorityEpoch','recordKey','revision','scheduledForUtc','fence','lease','intent','identity','state','dispatch','receiptId','readAt'])
    &&exact(r.identity,['ownerScope','recipientScope','domain','type','sourceId','ruleId','logicalOccurrenceId','generation','channel'])
    &&item.generation!==null&&r.recordKey===occurrenceKey(r.identity)&&r.recordKey===occurrenceKey(identityFor(item,recipientScope,item.generation))
    &&r.ownerScope===item.ownerScope&&r.recipientScope===recipientScope&&integer(r.revision)&&integer(r.fence,0)
    &&integer(r.sourceRevision)&&r.sourceRevision<=item.revision&&integer(r.configRevision)&&integer(r.authorityEpoch)
    &&isUtcInstant(r.scheduledForUtc)&&['pending','claimed','delivered','failed','cancelled','uncertain'].includes(r.state)
    &&r.intent===false&&((r.state==='claimed')===(r.lease!==null))
    &&(r.lease===null||(exact(r.lease,['fence','untilMs'])&&integer(r.lease.fence)&&r.lease.fence===r.fence&&integer(r.lease.untilMs)))
    &&exact(r.dispatch,['eligible','safeCode','notBeforeUtc','attempts','maxAttempts'])&&typeof r.dispatch.eligible==='boolean'
    &&integer(r.dispatch.maxAttempts)&&r.dispatch.maxAttempts<=100&&integer(r.dispatch.attempts,0)&&r.dispatch.attempts<=r.dispatch.maxAttempts
    &&(r.state==='pending'||!r.dispatch.eligible)&&(r.state!=='claimed'||r.dispatch.attempts>0)
    &&(r.dispatch.safeCode===null||(typeof r.dispatch.safeCode==='string'&&r.dispatch.safeCode.length<=64&&/^[A-Z]/.test(r.dispatch.safeCode)&&!/[^A-Z0-9_]/.test(r.dispatch.safeCode)))
    &&(r.dispatch.notBeforeUtc===null||isUtcInstant(r.dispatch.notBeforeUtc))&&(r.receiptId===null||opaque(r.receiptId))
    // In-app records cannot carry provider acceptance; a claim cannot carry a prior receipt.
    &&((r.state!=='pending'&&r.state!=='claimed')||r.receiptId===null)
    &&(r.state!=='delivered'||opaque(r.receiptId))&&(r.readAt===null||isUtcInstant(r.readAt));
}
function rowExpected(n:Notification):RowExpectation {return {recordKey:n.recordKey,scheduledForUtc:n.scheduledForUtc,revision:n.revision,fence:n.fence,state:n.state,sourceRevision:n.sourceRevision,configRevision:n.configRevision,authorityEpoch:n.authorityEpoch,lease:n.lease===null?null:{...n.lease},intent:n.intent};}
function receiptKey(input:CommitInput,recipientScope:string){return JSON.stringify([input.ownerScope,recipientScope,input.operation,input.key]);}
function receiptValid(r:StoredReceipt,input:CommitInput,key:string){return r.recordKey===key&&digestOk(r.digest)&&exact(r.data,['id','kind','revision'])&&opaque(r.data.id)&&r.data.kind===input.kind&&(input.id===null||r.data.id===input.id)&&integer(r.data.revision);}
function validInput(x:CommitInput){
  if(!opaque(x.ownerScope)||!['task','goal'].includes(x.kind)||!opaque(x.key)||!digestOk(x.digest))return false;
  if(x.id===null)return x.expectedRevision===null&&x.operation===`POST:${x.kind}:collection`;
  return opaque(x.id)&&[ `PATCH:${x.kind}:${x.id}`, `DELETE:${x.kind}:${x.id}` ].includes(x.operation)
    &&(x.expectedRevision===null||integer(x.expectedRevision));
}
function armMatches(e:ArmEvidence|null,b:RequestBinding,x:CommitInput,source:Item){
  return e!==null&&e.ownerScope===x.ownerScope&&e.recipientScope===b.recipientScope&&e.sessionId===b.principal.sessionId
    &&e.operation===x.operation&&e.key===x.key&&e.digest===x.digest&&e.expectedRevision===source.revision
    &&typeof e.confirmDuplicateRisk==='boolean'&&(source.generation===null||e.confirmDuplicateRisk);
}

/** Evaluate a trusted, single-operation snapshot after a fresh session/authority read.
 * The future durable port must bind lookup keys (including receipt absence and latest occurrence),
 * current authority/retention/config/recovery, expiry, source/row/fence and epoch in the same
 * atomic write; no external effect is permitted here. A zero-row CAS is not rollback proof.
 */
export function prepareProductivityCommit(binding:RequestBinding,snapshot:Snapshot,input:CommitInput,nowMs:number,policy:Policy,
  plan:(source:Item|null,occurrence:Occurrence|null,allocatedId:string)=>Result<Plan>,arm:ArmEvidence|null=null):Result<CommitProposal>{
  try {
    if(!validInput(input))return fail('INVALID_INPUT');
    const p=binding.principal;
    if(!integer(nowMs,0)||!integer(binding.requestNowMs,0)||binding.requestNowMs>nowMs||!opaque(binding.recipientScope)
      ||!integer(binding.authorityEpoch)||!integer(binding.recoveryEpoch)||!integer(binding.configRevision))return fail('UNAVAILABLE');
    const auth=authorize(p,{kind:'owner'},{ownerId:input.ownerScope},nowMs);if(auth!=='allow')return fail(auth);
    const current=deriveOwnerPrincipal(snapshot.session,snapshot.authority,null,nowMs);
    if(!current||current.ownerId!==p.ownerId||current.sessionId!==p.sessionId||current.issuer!==p.issuer||current.subject!==p.subject
      ||current.csrf!==p.csrf||current.expiresAtMs!==p.expiresAtMs)return fail('UNAUTHENTICATED');
    const authority=snapshot.authority as {authorityEpoch:unknown};
    if(snapshot.recipientScope!==binding.recipientScope||snapshot.authorityEpoch!==binding.authorityEpoch||authority.authorityEpoch!==binding.authorityEpoch)return fail('FORBIDDEN');
    if(snapshot.recoveryEpoch!==binding.recoveryEpoch||snapshot.configRevision!==binding.configRevision||snapshot.enabled!==true
      ||snapshot.reconciled!==true||snapshot.retentionAllowed!==true||!integer(snapshot.mutationEpoch,0))return fail('UNAVAILABLE');
    // Matching idempotency replay precedes the stale source CAS, but never the authority or purge gates.
    const rk=receiptKey(input,binding.recipientScope);
    if(snapshot.receipt!==null){if(!receiptValid(snapshot.receipt,input,rk))return fail('UNAVAILABLE');
      return snapshot.receipt.digest===input.digest?ok({kind:'replay',receipt:{...snapshot.receipt.data}}):fail('CONFLICT');}
    if(snapshot.mutationEpoch===Number.MAX_SAFE_INTEGER)return fail('UNAVAILABLE');
    const source=snapshot.source,n=snapshot.occurrence;
    const id=input.id??snapshot.allocatedId;if(!opaque(id))return fail('UNAVAILABLE');
    if(input.id!==null){if(!source||source.id!==id||source.ownerScope!==input.ownerScope||source.kind!==input.kind)return fail('NOT_FOUND');
      if(!validItem(source))return fail('UNAVAILABLE');if(input.expectedRevision===null)return fail('PRECONDITION_REQUIRED');
      if(input.expectedRevision!==source.revision)return fail('PRECONDITION_FAILED');if(source.revision===Number.MAX_SAFE_INTEGER)return fail('UNAVAILABLE');
      if(source.generation===null?n!==null:n===null||!validOccurrence(n,source,binding.recipientScope))return fail('UNAVAILABLE');
    }else if(source!==null||n!==null)return fail('CONFLICT');
    // Clone the bounded decoded inputs: a proposal must not mutate the snapshot it will CAS.
    const planned=plan(source===null?null:structuredClone(source),n===null?null:{identity:{...n.identity},scheduledForUtc:n.scheduledForUtc,sourceRevision:n.sourceRevision,state:n.state},id);
    if(!planned.ok)return planned;
    const v=planned.data,item=v.item,requestAt=new Date(binding.requestNowMs).toISOString();
    if(!validItem(item)||item.ownerScope!==input.ownerScope||item.id!==id||item.kind!==input.kind||item.revision!==(source===null?1:source.revision+1)
      ||v.expectedRevision!==input.expectedRevision||item.updatedAt!==requestAt||item.createdAt!==(source===null?requestAt:source.createdAt)
      ||v.event.sourceId!==id||v.event.sourceRevision!==item.revision||v.event.occurredAtUtc!==requestAt||v.event.safeLabel!=='Productivity item updated'
      ||!(source===null?v.event.type==='create':input.operation.startsWith('DELETE:')?v.event.type==='delete':['edit','complete','reopen','delete','restore','milestone','milestone-remove','arm'].includes(v.event.type)))return fail('UNAVAILABLE');
    const isArm=v.intent!==null;
    if(isArm!== (v.event.type==='arm')||(!isArm&&item.generation!==(source?.generation??null)))return fail('UNAVAILABLE');
    const active=n!==null&&(n.state==='pending'||n.state==='claimed');
    const sourceEligible=n!==null&&!isArm&&!item.deleted&&item.status==='open'&&item.due===n.scheduledForUtc;
    const action=active?(sourceEligible?'revalidate':n.state==='pending'?'cancel_pending':'invalidate_claim'):null;
    if(v.effects.length!==(action===null?0:1))return fail('UNAVAILABLE');
    if(action!==null){const e=v.effects[0];if(!n||!e||e.key!==n.recordKey||e.action!==action||e.expectedState!==n.state||e.expectedSourceRevision!==n.sourceRevision)return fail('UNAVAILABLE');}
    const scope={ownerScope:input.ownerScope,recipientScope:binding.recipientScope,sourceRevision:item.revision,configRevision:binding.configRevision,authorityEpoch:binding.authorityEpoch};
    const guard=(row:Notification):Guard=>({...scope,recordKey:row.recordKey,expectedRevision:row.revision,nowMs,enabled:true,reconciled:true});
    const notifications:Notification[]=[];let newKey:string|null=null;
    if(isArm){
      const intent=v.intent!;
      if(source===null||!armMatches(arm,binding,input,source))return fail('FORBIDDEN');
      if(n?.state==='claimed')return fail('CONFLICT');
      const generation=source.generation===null?0:source.generation+1;
      // A due that elapsed since decoding is held without a write or automatic retry.
      if(!integer(generation,0)||item.generation!==generation||item.deleted||item.status!=='open'||item.due===null||Date.parse(item.due)<nowMs
        ||intent.safeTitle!=='A scheduled item needs attention'||intent.sourceRevision!==item.revision||intent.scheduledForUtc!==item.due
        ||occurrenceKey(intent.identity)!==occurrenceKey(identityFor(item,binding.recipientScope,generation)))return fail('UNAVAILABLE');
      if(n){const next=reissueNotification(n,guard(n),policy,intent.scheduledForUtc,true,arm!.confirmDuplicateRisk);
        if(next.previous!==n)notifications.push(next.previous);notifications.push(next.next);newKey=next.next.recordKey;
      }else{const next=createNotification(intent.identity,intent.scheduledForUtc,scope,policy);notifications.push(next);newKey=next.recordKey;}
      if(newKey!==occurrenceKey(intent.identity))return fail('UNAVAILABLE');
    }else if(action!==null&&n){notifications.push(revalidateNotification(n,guard(n),item.due,sourceEligible));}
    const receipt:StoredReceipt={recordKey:rk,digest:input.digest,data:{id:item.id,kind:item.kind,revision:item.revision}};
    return ok({kind:'write',expected:{ownerScope:input.ownerScope,recipientScope:binding.recipientScope,sessionId:p.sessionId,sessionExpiresAtMs:p.expiresAtMs,
      authorityEpoch:binding.authorityEpoch,recoveryEpoch:binding.recoveryEpoch,configRevision:binding.configRevision,mutationEpoch:snapshot.mutationEpoch,
      enabled:true,reconciled:true,retentionAllowed:true,sourceKey:JSON.stringify([input.ownerScope,input.kind,id]),source:source===null?null:{id:source.id,kind:source.kind,revision:source.revision,generation:source.generation},
      occurrence:n===null?null:rowExpected(n),receiptKey:rk,receiptAbsent:true,newOccurrenceKeyAbsent:newKey},source:structuredClone(item),
      notifications:structuredClone(notifications),event:{...v.event},receipt,mutationEpoch:snapshot.mutationEpoch+1});
  }catch{return fail('UNAVAILABLE');}
}
