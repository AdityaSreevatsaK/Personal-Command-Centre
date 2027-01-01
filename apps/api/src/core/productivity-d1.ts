// Inactive D1 adapter. No route, verifier, scheduler or production schema is registered here.
import {occurrenceKey,type ErrorCode} from '../../../../packages/shared-core/contracts';
import type {Item,Result} from '../modules/productivity/domain';
import type {Receipt} from '../modules/productivity/handler';
import type {Notification,Policy} from '../jobs/transitions';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {decodeProductivityMutation,type DecodedMutation} from './productivity-command';
import type {PrivateRecordBox} from './private-records';
import {attemptMark,isSealed,MAX_STORED_BYTES,openTask,sealTask,storedBytes} from './task-content';
import {prepareProductivityCommit,type RequestBinding,type Snapshot,type WriteProposal} from './productivity-transaction';
import {commitAdmitted,readTarget,rowsRead,type Row,type Rows,type Scope,type TargetRows,type Write} from './productivity-d1-batch';
import {captureAndAdmit,confirmCommitted,resolveAdmission,type AdmissionDatabase,type AdmissionMode,type CanonicalAuthority} from './productivity-admission';
const fail=(code:ErrorCode):Readonly<{ok:false;code:ErrorCode}>=>({ok:false,code});
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const requireThat=(ok:unknown)=>{if(!ok)throw Error('guard');};
function text(v:unknown):string{if(typeof v!=='string')throw Error('text');return v;}
function integer(v:unknown,min:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min)throw Error('integer');return v;}
const keyFor=(owner:string,kind:Item['kind'],id:string)=>JSON.stringify([owner,kind,id]);
async function sourceFrom(row:Row|null,scope:Scope,kind:Item['kind'],id:string,box:PrivateRecordBox|null):Promise<Item|null> {
 if(row===null)return null;const p=await openTask(JSON.parse(text(row.payload)),box) as Item;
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
// An authoriser may return what it read in its own guarded batch, so it is not read twice.
// It only allows an early refusal: the reservation and the commit check everything again.
// `condition` must also hold when the attempt is reserved.
// `turnedAway` runs only when the reservation is known to have changed nothing.
// `box` opens a sealed item, and `sealing` says that this save must store its text sealed.
type CapturedGrant=Readonly<{id:string;deadlineMs:number;authority?:CanonicalAuthority;target?:TargetRows;box?:PrivateRecordBox|null;sealing?:boolean;condition?:Readonly<{sql:string;args:readonly (string|number)[]}>;turnedAway?:()=>Promise<void>}>;
type AuthorizeCaptured=(input:DecodedMutation['input'])=>Promise<CapturedGrant|null>;
// The receipt, and the item exactly as the confirmed commit stored it.
type Saved=Readonly<{ok:true;data:Receipt;item:Item}>|Readonly<{ok:false;code:ErrorCode}>;
// Existing direct synthetic acceptance entry; actual canonical route uses the
// captured-command entry below, never an independently supplied decoded plan.
export async function executeD1Productivity(db:AdmissionDatabase,binding:RequestBinding,request:Request,allocatedId:string,clock:()=>number,policy:Policy,deadlineMs?:number,requireCanonical:AdmissionMode=false):Promise<Result<Receipt>> {
 const saved=await execute(db,binding,request,allocatedId,clock,policy,deadlineMs,requireCanonical);return saved.ok?{ok:true,data:saved.data}:saved;
}
export function executeCapturedD1Productivity(db:AdmissionDatabase,binding:RequestBinding,request:Request,clock:()=>number,policy:Policy,scopeDeadlineMs:number,authorize:AuthorizeCaptured,allowArm=true):Promise<Saved> {
 return execute(db,binding,request,null,clock,policy,scopeDeadlineMs,'canonical-only',authorize,allowArm);
}
async function execute(db:AdmissionDatabase,binding:RequestBinding,request:Request,allocatedId:string|null,clock:()=>number,policy:Policy,deadlineMs?:number,requireCanonical:AdmissionMode=false,authorize?:AuthorizeCaptured,allowArm=true):Promise<Saved> {
 try{
  const bound=structuredClone(binding),settings=structuredClone(policy);let deadline=deadlineMs??bound.principal.expiresAtMs;
  const start=clock();if(!Number.isSafeInteger(deadline)||deadline>bound.principal.expiresAtMs||!Number.isSafeInteger(start)||start>=deadline)return fail('UNAVAILABLE');
  // The trusted decoder is the only source of the immutable original identity.
  // An independent issuer sees the minimal fingerprint, never request payload,
  // planner or credentials, and allocates before the existing durable admission.
  let decoded=await decodeProductivityMutation(bound,request);if(!decoded.ok||!allowArm&&decoded.data.arm!==null)return fail('UNAVAILABLE');
  // In the explicitly proposed ordinary-only mount, reject invalid creates
  // before allocating retention and reject semantic/stale updates before
  // reservation. The normal post-reservation planner/CAS still rechecks.
  if(!allowArm&&decoded.data.input.id===null&&!decoded.data.plan(null,null,'preview').ok)return fail('UNAVAILABLE');
  let grant:CapturedGrant|null=null;
  if(authorize){
   if(requireCanonical!=='canonical-only'||request.signal.aborted||clock()>=deadline)return fail('UNAVAILABLE');
   const g=await authorize(decoded.data.input);
   if(!g||!opaque(g.id)||(decoded.data.input.id!==null&&g.id!==decoded.data.input.id)||!Number.isSafeInteger(g.deadlineMs)||g.deadlineMs>deadline||request.signal.aborted||clock()>=g.deadlineMs)return fail('UNAVAILABLE');
   deadline=g.deadlineMs;allocatedId=g.id;grant=g;
  }
  const box=grant?.box??null,sealing=grant?.sealing===true;
  const i=decoded.data.input,target=i.id??allocatedId;if(!opaque(target))return fail('UNAVAILABLE');
  const base:Scope={owner:i.ownerScope,recipient:bound.recipientScope,receiptKey:JSON.stringify([i.ownerScope,bound.recipientScope,i.operation,i.key]),sourceKey:keyFor(i.ownerScope,i.kind,target),recoveryEpoch:bound.recoveryEpoch};
  if(sealing){
   if(!box||decoded.data.arm!==null)return fail('UNAVAILABLE');
   decoded={ok:true,data:Object.freeze({...decoded.data,input:Object.freeze({...i,digest:await attemptMark(box,base.receiptKey)})})};
  }
  // What the save stores. A sealed item stays sealed, even if the switch has been removed.
  const stored=async(item:Item,old:Row|null)=>box&&(sealing||old!==null&&isSealed(JSON.parse(text(old.payload))))?sealTask(item,box):JSON.stringify(item);
  if(!allowArm){
   const rows=grant?.target??await readTarget(db,base),source=await sourceFrom(rows.source,base,i.kind,target,box);
   // The ordinary-only mode never adopts prior scheduler generations.
   if((source!==null&&source.generation!==null)||rows.latest!==null||rows.active!==null)return fail('UNAVAILABLE');
   const planned=decoded.data.plan(source,null,target);if(!planned.ok)return fail('UNAVAILABLE');
   // Turned away here: once reserved, an item too large to store would block every later save.
   if(storedBytes(await stored(planned.data.item,rows.source))>MAX_STORED_BYTES){await grant?.turnedAway?.();return fail('UNAVAILABLE');}
  }
  // Only this invocation can supply its own frozen decoded command; the same
  // planner is admitted and executed without reparsing the original body.
  // The rows are read in the reservation's own transaction, after it: from there on it keeps
  // every other planner write out until it settles.
  const command=decoded,reads=rowsRead(db,base),admission=await captureAndAdmit(db,bound,request,async()=>command,clock,deadline,requireCanonical,grant?.authority,reads.statements,grant?.condition);
  if(!admission.ok){if(admission.alongside)await grant?.turnedAway?.();return fail('UNAVAILABLE');}
  if(!admission.alongside)return fail('UNAVAILABLE');
  const {input,arm,plan}=admission.decoded,receiptKey=admission.receiptKey;
  const scope:Scope={...base,receiptKey,...(requireCanonical?{canonical:canonicalProductivityGuard(bound,deadline,admission.canonicalIssuedAtMs)}:{})};
  const {authority,receipt:prior,...targetRows}=reads.decode(admission.alongside);
  // Replays are handled only by the separate read-only reconciliation boundary.
  // After admission, every non-confirmed outcome stays unresolved, even a planner denial.
  if(authority===null||prior!==null)return fail('UNAVAILABLE');
  const recoveryEpoch=integer(authority.recovery_epoch,1);if(recoveryEpoch!==bound.recoveryEpoch)return fail('UNAVAILABLE');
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
  if(!await commitAdmitted(db,scope,rows,toWrite(proposal,scope,await stored(proposal.source,rows.source)),now,Math.min(expires,deadline),due,admission))return fail('UNAVAILABLE');
  if(clock()>=deadline)return fail('UNAVAILABLE');
  const resolved=await (canonical?confirmCommitted(db,bound,admission,proposal.receipt.data,clock,deadline):resolveAdmission(db,bound,receiptKey,clock,deadline,requireCanonical));
  if(clock()>=deadline||resolved.status!=='committed'||resolved.receipt.id!==proposal.receipt.data.id||resolved.receipt.kind!==proposal.receipt.data.kind||resolved.receipt.revision!==proposal.receipt.data.revision)return fail('UNAVAILABLE');
  return {ok:true,data:resolved.receipt,item:proposal.source};
 }catch{return fail('UNAVAILABLE');}
}
