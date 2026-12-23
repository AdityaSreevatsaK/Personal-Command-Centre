// Inactive D1 adapter. No route, verifier, scheduler or production schema is registered here.
import {occurrenceKey,type ErrorCode} from '../../../../packages/shared-core/contracts';
import type {Item,Result} from '../modules/productivity/domain';
import type {Receipt} from '../modules/productivity/handler';
import type {Notification,Policy} from '../jobs/transitions';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {decodeProductivityMutation,type DecodedMutation} from './productivity-command';
import type {PrivateRecordBox} from './private-records';
import {isSealedPayload,openTaskPayload,taskPayload,taskSealingRequired} from './task-content';
import {prepareProductivityCommit,type RequestBinding,type Snapshot,type WriteProposal} from './productivity-transaction';
import {commitAdmitted,readAuthorityReceipt,readTarget,type Row,type Rows,type Scope,type Write} from './productivity-d1-batch';
import {captureAndAdmit,resolveAdmission,type AdmissionDatabase,type AdmissionMode} from './productivity-admission';
const fail=(code:ErrorCode):Result<never>=>({ok:false,code});
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const requireThat=(ok:unknown)=>{if(!ok)throw Error('guard');};
function text(v:unknown):string{if(typeof v!=='string')throw Error('text');return v;}
function integer(v:unknown,min:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min)throw Error('integer');return v;}
const keyFor=(owner:string,kind:Item['kind'],id:string)=>JSON.stringify([owner,kind,id]);
async function sourceFrom(row:Row|null,scope:Scope,kind:Item['kind'],id:string,box:PrivateRecordBox|null):Promise<Item|null> {
 if(row===null)return null;const p=await openTaskPayload(JSON.parse(text(row.payload)),box) as Item;
 requireThat(row.source_key===scope.sourceKey&&row.owner===scope.owner&&row.kind===kind&&row.id===id&&p.ownerScope===scope.owner&&p.kind===kind&&p.id===id&&p.revision===row.revision&&p.generation===row.generation);return p;
}
function occurrenceFrom(row:Row|null,scope:Scope,source:Item|null):Notification|null {
 const generation=source?.generation??null;
 if(generation===null){requireThat(row===null);return null;}
 requireThat(row!==null);if(row===null)throw Error('latest');const p=JSON.parse(text(row.payload)) as Notification;
 requireThat(row.source_key===scope.sourceKey&&row.owner===scope.owner&&row.recipient===scope.recipient&&row.generation===generation&&p.ownerScope===scope.owner&&p.recipientScope===scope.recipient&&p.identity.generation===generation&&p.recordKey===row.record_key&&p.recordKey===occurrenceKey(p.identity)&&p.revision===row.revision&&p.state===row.state);return p;
}
function toWrite(w:WriteProposal,s:Scope,payload:string):Write {
 requireThat(w.expected.ownerScope===s.owner&&w.expected.recipientScope===s.recipient&&w.expected.recoveryEpoch===s.recoveryEpoch&&w.expected.sourceKey===s.sourceKey&&w.expected.receiptKey===s.receiptKey&&w.receipt.recordKey===s.receiptKey&&w.receipt.data.id===w.source.id&&w.receipt.data.kind===w.source.kind&&w.receipt.data.revision===w.source.revision);
 const source=w.source;
 requireThat(keyFor(s.owner,source.kind,source.id)===s.sourceKey&&source.ownerScope===s.owner);
 const notifications=w.notifications.map(n=>{
  requireThat(n.ownerScope===s.owner&&n.recipientScope===s.recipient&&n.identity.sourceId===source.id&&n.recordKey===occurrenceKey(n.identity)&&(n.recordKey===w.expected.occurrence?.recordKey||n.recordKey===w.expected.newOccurrenceKeyAbsent));
  return {record_key:n.recordKey,source_key:s.sourceKey,owner:s.owner,recipient:s.recipient,generation:n.identity.generation,revision:n.revision,state:n.state,payload:JSON.stringify(n)};
 });
 return {source:{source_key:s.sourceKey,owner:s.owner,kind:source.kind,id:source.id,revision:source.revision,generation:source.generation,payload},notifications,receipt:{record_key:s.receiptKey,owner:s.owner,recipient:s.recipient,source_key:s.sourceKey,digest:w.receipt.digest,payload:JSON.stringify(w.receipt)},event:{owner:s.owner,epoch:w.mutationEpoch,source_key:s.sourceKey,payload:JSON.stringify(w.event)},outbox:{owner:s.owner,epoch:w.mutationEpoch,source_key:s.sourceKey},epoch:w.mutationEpoch};
}
// Binding, allocated ID, clock and policy come from a trusted server resolver, not request JSON.
// A failed/ambiguous D1 response is unavailable; never blindly retry or assume no commit.
type CapturedGrant=Readonly<{id:string;deadlineMs:number}>;
type AuthorizeCaptured=(input:DecodedMutation['input'])=>Promise<CapturedGrant|null>;
// Existing direct synthetic acceptance entry; actual canonical route uses the
// captured-command entry below, never an independently supplied decoded plan.
export function executeD1Productivity(db:AdmissionDatabase,binding:RequestBinding,request:Request,allocatedId:string,clock:()=>number,policy:Policy,deadlineMs?:number,requireCanonical:AdmissionMode=false):Promise<Result<Receipt>> {
 return execute(db,binding,request,allocatedId,clock,policy,deadlineMs,requireCanonical);
}
export function executeCapturedD1Productivity(db:AdmissionDatabase,binding:RequestBinding,request:Request,clock:()=>number,policy:Policy,scopeDeadlineMs:number,authorize:AuthorizeCaptured,allowArm=true,box:PrivateRecordBox|null=null):Promise<Result<Receipt>> {
 return execute(db,binding,request,null,clock,policy,scopeDeadlineMs,'canonical-only',authorize,allowArm,box);
}
async function execute(db:AdmissionDatabase,binding:RequestBinding,request:Request,allocatedId:string|null,clock:()=>number,policy:Policy,deadlineMs?:number,requireCanonical:AdmissionMode=false,authorize?:AuthorizeCaptured,allowArm=true,box:PrivateRecordBox|null=null):Promise<Result<Receipt>> {
 try{
  const bound=structuredClone(binding),settings=structuredClone(policy);let deadline=deadlineMs??bound.principal.expiresAtMs;
  const start=clock();if(!Number.isSafeInteger(deadline)||deadline>bound.principal.expiresAtMs||!Number.isSafeInteger(start)||start>=deadline)return fail('UNAVAILABLE');
  // The trusted decoder is the only source of the immutable original identity.
  // An independent issuer sees the minimal fingerprint, never request payload,
  // planner or credentials, and allocates before the existing durable admission.
  const decoded=await decodeProductivityMutation(bound,request,box?crypto.randomUUID():undefined);if(!decoded.ok||!allowArm&&decoded.data.arm!==null)return fail('UNAVAILABLE');
  // In the explicitly proposed ordinary-only mount, reject invalid creates
  // before allocating retention and reject semantic/stale updates before
  // reservation. The normal post-reservation planner/CAS still rechecks.
  if(!allowArm&&decoded.data.input.id===null&&!decoded.data.plan(null,null,'preview').ok)return fail('UNAVAILABLE');
  // Both reasons to refuse are settled before anything is reserved: an admitted
  // write that then failed would stay open and hold back every later change.
  const sealing=await taskSealingRequired(db);
  if(sealing&&!box)return fail('UNAVAILABLE');
  if(authorize){
   if(requireCanonical!=='canonical-only'||request.signal.aborted||clock()>=deadline)return fail('UNAVAILABLE');
   const g=await authorize(decoded.data.input);
   if(!g||!opaque(g.id)||(decoded.data.input.id!==null&&g.id!==decoded.data.input.id)||!Number.isSafeInteger(g.deadlineMs)||g.deadlineMs>deadline||request.signal.aborted||clock()>=g.deadlineMs)return fail('UNAVAILABLE');
   deadline=g.deadlineMs;allocatedId=g.id;
  }
  if(!allowArm){
   const i=decoded.data.input,target=i.id??allocatedId;
   if(!opaque(target))return fail('UNAVAILABLE');
   const scope:Scope={owner:i.ownerScope,recipient:bound.recipientScope,receiptKey:JSON.stringify([i.ownerScope,bound.recipientScope,i.operation,i.key]),sourceKey:keyFor(i.ownerScope,i.kind,target),recoveryEpoch:bound.recoveryEpoch};
   const rows=await readTarget(db,scope),source=await sourceFrom(rows.source,scope,i.kind,target,box);
   // The ordinary-only mode never adopts prior scheduler generations.
   if((source!==null&&source.generation!==null)||rows.latest!==null||rows.active!==null||!decoded.data.plan(source,null,target).ok)return fail('UNAVAILABLE');
  }
  // Only this invocation can supply its own frozen decoded command; the same
  // planner is admitted and executed without reparsing the original body.
  const admission=await captureAndAdmit(db,bound,request,async()=>decoded,clock,deadline,requireCanonical);if(!admission.ok)return fail('UNAVAILABLE');
  const {input,arm,plan}=admission.decoded,owner=input.ownerScope,recipient=bound.recipientScope,receiptKey=admission.receiptKey;
  const {authority,receipt:prior}=await readAuthorityReceipt(db,owner,receiptKey);
  // Replays are handled only by the separate read-only reconciliation boundary.
  // After admission, every non-confirmed outcome stays unresolved, even a planner denial.
  if(authority===null||prior!==null)return fail('UNAVAILABLE');
  const recoveryEpoch=integer(authority.recovery_epoch,1);
  const target=input.id??allocatedId;if(!opaque(target))return fail('UNAVAILABLE');
  const scope:Scope={owner,recipient,receiptKey,sourceKey:keyFor(owner,input.kind,target),recoveryEpoch,...(requireCanonical?{canonical:canonicalProductivityGuard(bound,deadline,admission.canonicalIssuedAtMs)}:{})};
  const targetRows=await readTarget(db,scope);
  const rows:Rows={authority,receipt:prior,...targetRows};
  const source=await sourceFrom(rows.source,scope,input.kind,target,box),occurrence=occurrenceFrom(rows.latest,scope,source);
  requireThat(!rows.active||rows.active.record_key===occurrence?.recordKey);
  // Canonical-only mode projects the already verified principal and guarded issuance
  // into the existing pure planner in memory; credentials are never persisted here.
  const canonical=requireCanonical==='canonical-only';
  if(canonical&&(authority.session!==null||authority.authority!==null||admission.canonicalIssuedAtMs===undefined))return fail('UNAVAILABLE');
  const p=bound.principal;
  const snapshot:Snapshot={session:canonical?{ownerId:p.ownerId,sessionId:p.sessionId,issuer:p.issuer,subject:p.subject,authorityEpoch:bound.authorityEpoch,issuedAtMs:admission.canonicalIssuedAtMs,expiresAtMs:p.expiresAtMs,revoked:false,csrf:p.csrf}:JSON.parse(text(authority.session)),authority:canonical?{ownerId:p.ownerId,issuer:p.issuer,subject:p.subject,authorityEpoch:bound.authorityEpoch,active:true}:JSON.parse(text(authority.authority)),recipientScope:text(authority.recipient),authorityEpoch:integer(authority.authority_epoch,1),recoveryEpoch,configRevision:integer(authority.config_revision,1),mutationEpoch:integer(authority.mutation_epoch,0),enabled:authority.enabled===1,reconciled:authority.reconciled===1,retentionAllowed:rows.retention?.allowed===1,source,occurrence,receipt:null,allocatedId:target};
  const now=clock();if(!Number.isSafeInteger(now)||now<start||now>=deadline)return fail('UNAVAILABLE');const result=prepareProductivityCommit(bound,snapshot,input,now,settings,plan,arm);if(!result.ok)return fail('UNAVAILABLE');
  const proposal=result.data,expires=bound.principal.expiresAtMs;
  if(proposal.kind!=='write')return fail('UNAVAILABLE');
  requireThat(proposal.expected.mutationEpoch===snapshot.mutationEpoch&&proposal.expected.authorityEpoch===bound.authorityEpoch&&proposal.expected.configRevision===bound.configRevision&&proposal.expected.sessionId===bound.principal.sessionId&&proposal.expected.sessionExpiresAtMs===expires);
  const due=proposal.expected.newOccurrenceKeyAbsent===null?null:Date.parse(text(proposal.source.due));
  // A sealed row stays sealed even if the switch is later removed.
  const payload=await taskPayload(proposal.source,box,sealing||isSealedPayload(rows.source?.payload));
  if(!await commitAdmitted(db,scope,rows,toWrite(proposal,scope,payload),now,Math.min(expires,deadline),due,admission))return fail('UNAVAILABLE');
  if(clock()>=deadline)return fail('UNAVAILABLE');
  const resolved=await resolveAdmission(db,bound,receiptKey,clock,deadline,requireCanonical);
  if(clock()>=deadline||resolved.status!=='committed'||resolved.receipt.id!==proposal.receipt.data.id||resolved.receipt.kind!==proposal.receipt.data.kind||resolved.receipt.revision!==proposal.receipt.data.revision)return fail('UNAVAILABLE');
  return {ok:true,data:resolved.receipt};
 }catch{return fail('UNAVAILABLE');}
}
