// Inactive D1 adapter. No route, verifier, scheduler or production schema is registered here.
import {occurrenceKey,type ErrorCode} from '../../../../packages/shared-core/contracts';
import type {Item,Result} from '../modules/productivity/domain';
import type {Receipt} from '../modules/productivity/handler';
import type {Notification,Policy} from '../jobs/transitions';
import {decodeProductivityMutation} from './productivity-command';
import {prepareProductivityCommit,type RequestBinding,type Snapshot,type StoredReceipt,type WriteProposal} from './productivity-transaction';
import {commitGuarded,guardReplay,readAuthorityReceipt,readRetention,readTarget,type Database,type Row,type Rows,type Scope,type Write} from './productivity-d1-batch';
const fail=(code:ErrorCode):Result<never>=>({ok:false,code});
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const requireThat=(ok:unknown)=>{if(!ok)throw Error('guard');};
function text(v:unknown):string{if(typeof v!=='string')throw Error('text');return v;}
function integer(v:unknown,min:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min)throw Error('integer');return v;}
const keyFor=(owner:string,kind:Item['kind'],id:string)=>JSON.stringify([owner,kind,id]);
function sourceFrom(row:Row|null,scope:Scope,kind:Item['kind'],id:string):Item|null {
 if(row===null)return null;const p=JSON.parse(text(row.payload)) as Item;
 requireThat(row.source_key===scope.sourceKey&&row.owner===scope.owner&&row.kind===kind&&row.id===id&&p.ownerScope===scope.owner&&p.kind===kind&&p.id===id&&p.revision===row.revision&&p.generation===row.generation);return p;
}
function occurrenceFrom(row:Row|null,scope:Scope,source:Item|null):Notification|null {
 const generation=source?.generation??null;
 if(generation===null){requireThat(row===null);return null;}
 requireThat(row!==null);if(row===null)throw Error('latest');const p=JSON.parse(text(row.payload)) as Notification;
 requireThat(row.source_key===scope.sourceKey&&row.owner===scope.owner&&row.recipient===scope.recipient&&row.generation===generation&&p.ownerScope===scope.owner&&p.recipientScope===scope.recipient&&p.identity.generation===generation&&p.recordKey===row.record_key&&p.recordKey===occurrenceKey(p.identity)&&p.revision===row.revision&&p.state===row.state);return p;
}
function toWrite(w:WriteProposal,s:Scope):Write {
 requireThat(w.expected.ownerScope===s.owner&&w.expected.recipientScope===s.recipient&&w.expected.recoveryEpoch===s.recoveryEpoch&&w.expected.sourceKey===s.sourceKey&&w.expected.receiptKey===s.receiptKey&&w.receipt.recordKey===s.receiptKey&&w.receipt.data.id===w.source.id&&w.receipt.data.kind===w.source.kind&&w.receipt.data.revision===w.source.revision);
 const source=w.source;
 requireThat(keyFor(s.owner,source.kind,source.id)===s.sourceKey&&source.ownerScope===s.owner);
 const notifications=w.notifications.map(n=>{
  requireThat(n.ownerScope===s.owner&&n.recipientScope===s.recipient&&n.identity.sourceId===source.id&&n.recordKey===occurrenceKey(n.identity)&&(n.recordKey===w.expected.occurrence?.recordKey||n.recordKey===w.expected.newOccurrenceKeyAbsent));
  return {record_key:n.recordKey,source_key:s.sourceKey,owner:s.owner,recipient:s.recipient,generation:n.identity.generation,revision:n.revision,state:n.state,payload:JSON.stringify(n)};
 });
 return {source:{source_key:s.sourceKey,owner:s.owner,kind:source.kind,id:source.id,revision:source.revision,generation:source.generation,payload:JSON.stringify(source)},notifications,receipt:{record_key:s.receiptKey,owner:s.owner,recipient:s.recipient,source_key:s.sourceKey,digest:w.receipt.digest,payload:JSON.stringify(w.receipt)},event:{owner:s.owner,epoch:w.mutationEpoch,source_key:s.sourceKey,payload:JSON.stringify(w.event)},outbox:{owner:s.owner,epoch:w.mutationEpoch,source_key:s.sourceKey},epoch:w.mutationEpoch};
}
// Binding, allocated ID, clock and policy come from a trusted server resolver, not request JSON.
// A failed/ambiguous D1 response is unavailable; never blindly retry or assume no commit.
export async function executeD1Productivity(db:Database,binding:RequestBinding,request:Request,allocatedId:string,clock:()=>number,policy:Policy):Promise<Result<Receipt>> {
 try{
  const bound=structuredClone(binding),settings=structuredClone(policy);
  const decoded=await decodeProductivityMutation(bound,request);if(!decoded.ok)return decoded;
  const {input,arm,plan}=decoded.data,owner=input.ownerScope,recipient=bound.recipientScope;
  const receiptKey=JSON.stringify([owner,recipient,input.operation,input.key]);
  const {authority,receipt:prior}=await readAuthorityReceipt(db,owner,receiptKey);
  if(authority===null)return fail('UNAUTHENTICATED');
  const recoveryEpoch=integer(authority.recovery_epoch,1);
  let receipt:StoredReceipt|null=null;
  if(prior){receipt=JSON.parse(text(prior.payload)) as StoredReceipt;
   requireThat(prior.owner===owner&&prior.recipient===recipient&&prior.record_key===receiptKey&&prior.digest===receipt.digest&&receipt.recordKey===receiptKey&&opaque(receipt.data.id)&&prior.source_key===keyFor(owner,input.kind,receipt.data.id));
  }
  const target=input.id??receipt?.data.id??allocatedId;if(!opaque(target))return fail('UNAVAILABLE');
  const scope:Scope={owner,recipient,receiptKey,sourceKey:keyFor(owner,input.kind,target),recoveryEpoch};
  // Existing receipt replay never reads the source/history, even if its revision is now stale.
  const targetRows=prior?{retention:await readRetention(db,scope),source:null,latest:null,active:null}:await readTarget(db,scope);
  const rows:Rows={authority,receipt:prior,...targetRows};
  const source=sourceFrom(rows.source,scope,input.kind,target),occurrence=occurrenceFrom(rows.latest,scope,source);
  requireThat(!rows.active||rows.active.record_key===occurrence?.recordKey);
  const snapshot:Snapshot={session:JSON.parse(text(authority.session)),authority:JSON.parse(text(authority.authority)),recipientScope:text(authority.recipient),authorityEpoch:integer(authority.authority_epoch,1),recoveryEpoch,configRevision:integer(authority.config_revision,1),mutationEpoch:integer(authority.mutation_epoch,0),enabled:authority.enabled===1,reconciled:authority.reconciled===1,retentionAllowed:rows.retention?.allowed===1,source,occurrence,receipt,allocatedId:target};
  const now=clock(),result=prepareProductivityCommit(bound,snapshot,input,now,settings,plan,arm);if(!result.ok)return result;
  const proposal=result.data,expires=bound.principal.expiresAtMs;
  if(proposal.kind==='replay'){
   if(!await guardReplay(db,scope,rows,now,expires))return fail('UNAVAILABLE');
   const after=clock();if(!Number.isSafeInteger(after)||after<now||after>=expires)return fail('UNAVAILABLE');
   return {ok:true,data:proposal.receipt};
  }
  requireThat(proposal.expected.mutationEpoch===snapshot.mutationEpoch&&proposal.expected.authorityEpoch===bound.authorityEpoch&&proposal.expected.configRevision===bound.configRevision&&proposal.expected.sessionId===bound.principal.sessionId&&proposal.expected.sessionExpiresAtMs===expires);
  const due=proposal.expected.newOccurrenceKeyAbsent===null?null:Date.parse(text(proposal.source.due));
  if(!await commitGuarded(db,scope,rows,toWrite(proposal,scope),now,expires,due))return fail('UNAVAILABLE');
  return {ok:true,data:proposal.receipt.data};
 }catch{return fail('UNAVAILABLE');}
}
