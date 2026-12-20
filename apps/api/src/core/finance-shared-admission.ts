// Actual finance variant adapter for the shared owner-wide attempt/receipt ledger.
// Synthetic protected mount only until independent policy/key/retention and field protection are approved.
import type {ApplicationContext} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {noBlockingAttempts,validDigest} from './productivity-attempt-integrity';
import {deriveOwnerPrincipal} from '../security/session-guard';
import {createBoundFinanceStorage,type SharedAdmission,type Fingerprint} from '../modules/finance/storage';
import {canonicalCommand,digest,type Command} from '../modules/finance/durable';
import {bindingIdentity,hashText,opaque,sameReceipt,validBinding,validReceipt,type Binding,type CommandRef,type IndependentFinanceAuthority,type Predicate,type Receipt,type Target,type SqlValue} from '../modules/finance/authority';
import type {FinanceHttpOperations} from '../modules/finance/http';

type ExecuteTarget=Extract<Target,{kind:'execute'}>;
type Original=Readonly<{ref:CommandRef;receipt:Receipt;captureDigest:string;authorityEpoch:number}>;
type Evidence=Original&Readonly<{state:'open'|'committed';operation:Command['action']['kind']}>;
export type FinanceProofQuery=Readonly<{phase:'scope'|'source'|'plan'|'reserve'|'execute'|'rollback'|'receipt';bindingKey:string;target:Target|null;action:Command['action']['kind']|null;original:Original|null;captureDigest:string|null}>;
export type FinanceSharedProof=Readonly<{queryKey:string;policyId:string;observedAtMs:number;expiresAtMs:number}>;
export interface FinanceSharedProofPort {
 // Independent witness of current step-up/field policy, retention, exact source and intended effects.
 // For rollback prove the original IMPORT command and exact affected IDs are retained, unchanged and unlinked.
 // For receipt prove the original capture and terminal evidence; no echo or primary SQL-only witness.
 prove(binding:ApplicationContext,query:FinanceProofQuery,signal:AbortSignal):Promise<FinanceSharedProof|null>;
}
const OP='POST:finance:commands',KIND='finance',ID='ledger';
const int=(x:unknown,min=0):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,k:readonly string[]):x is Record<string,unknown>=>obj(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const pred=(sql:string,args:readonly SqlValue[]=[]):Predicate=>({sql,args});
function all(...parts:Predicate[]):Predicate{if(parts.length===0)return pred('1');if(parts.length===1)return parts[0]!;const n=Math.floor(parts.length/2),l=all(...parts.slice(0,n)),r=all(...parts.slice(n));return pred('('+l.sql+') AND ('+r.sql+')',[...l.args,...r.args]);}
const fail=(code='UNAVAILABLE')=>({ok:false as const,code});
const ok=<T>(data:T)=>({ok:true as const,data});
const identity=(b:ApplicationContext)=>JSON.stringify([b.principal,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
export const financeBinding=(c:ApplicationContext):Binding=>({owner:c.principal.ownerId,recipient:c.recipientScope,session:c.principal.sessionId,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,requestNowMs:c.requestNowMs,sessionExpiresAtMs:c.principal.expiresAtMs,scopeExpiresAtMs:c.scopeExpiresAtMs});
export const financeProofKey=(b:ApplicationContext)=>JSON.stringify(['pcc-finance-proof-v1',b.principal.ownerId,b.recipientScope,b.principal.sessionId,b.principal.issuer,b.principal.subject,b.principal.expiresAtMs,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
const metadata=(revision:number)=>JSON.stringify({kind:KIND,targetId:ID,revision});
const event=(operation:Command['action']['kind'],revision:number)=>JSON.stringify({kind:KIND,operation,revision});
const EVENT_ACTIONS=['add','edit','settle','remove','import','rollback-import'] as const;
const receiptPayload=(key:string,ref:CommandRef,receipt:Receipt)=>JSON.stringify({recordKey:key,digest:ref.digest,data:receipt});
const validRef=(r:CommandRef)=>opaque(r.key)&&validDigest(r.digest)&&int(r.expected)&&r.expected<Number.MAX_SAFE_INTEGER;
const sameRef=(a:CommandRef,b:CommandRef)=>a.key===b.key&&a.digest===b.digest&&a.expected===b.expected;

/** One verified request binding. No second admission store, no generic task/goal casts,
 * no caller-controlled predicates. Domain storage owns the finance snapshot CAS and
 * the same atomic batch; this adapter supplies shared metadata/receipt/event/epoch effects. */
export function createFinanceSharedPort(db:AdmissionDatabase,verified:ApplicationContext,proofPort:FinanceSharedProofPort,current:()=>Promise<ApplicationContext|null>,clock:()=>number,signal:AbortSignal):FinanceHttpOperations {
 const ctx=Object.freeze(structuredClone(verified)),b=Object.freeze(financeBinding(ctx));
 if(!validBinding(b)||ctx.principal.kind!=='owner'||ctx.principal.revoked!==false)throw Error('FORBIDDEN');
 const sourceKey=JSON.stringify([b.owner,KIND,ID]),rk=(key:string)=>JSON.stringify([b.owner,b.recipient,OP,key]);
 let deadline=b.scopeExpiresAtMs,last=b.requestNowMs,policy:string|null=null;
 let active:{command:Command;ref:CommandRef;target:ExecuteTarget|null;original:Original|null;spent:boolean}|null=null;
 let confirmed:Evidence|null=null,started=false;
 function now(){const n=clock();if(signal.aborted||!int(n)||n<last||n>=deadline)throw Error('UNAVAILABLE');last=n;return n;}
 function binding(x:Binding){if(!validBinding(x)||bindingIdentity(x)!==bindingIdentity(b))throw Error('FORBIDDEN');now();}
 async function fresh(){now();const c=await current();const n=now();if(!c||identity(c)!==identity(ctx)||c.requestNowMs<ctx.requestNowMs||c.requestNowMs>n)throw Error('UNAVAILABLE');}
 const stmt=(sql:string,args:readonly SqlValue[]=[])=>{if(args.length>100||new TextEncoder().encode(sql).length>100000)throw Error('UNAVAILABLE');return db.prepare(sql).bind(...args);};
 async function one(sql:string,args:readonly SqlValue[]=[]){const r=await db.batch([stmt(sql,args)]);now();const x=r[0];if(r.length!==1||x?.success!==true||!Array.isArray(x.results)||x.results.length!==1||!obj(x.results[0]))throw Error('UNAVAILABLE');return x.results[0];}
 async function changed(sql:string,args:readonly SqlValue[]){const r=await db.batch([stmt(sql,args)]);now();return r.length===1&&r[0]?.success===true&&r[0].meta?.changes===1;}
 async function checked(p:Predicate){const r=await one('SELECT 1 AS ok WHERE '+p.sql,p.args);if(r.ok!==1)throw Error('UNAVAILABLE');}
 async function approve(phase:FinanceProofQuery['phase'],target:Target|null,action:FinanceProofQuery['action']=active?.command.action.kind??null,original:Original|null=active?.original??null,captureDigest:string|null=null){
  await fresh();const q:FinanceProofQuery=Object.freeze({phase,bindingKey:financeProofKey(ctx),target:target?structuredClone(target):null,action,original:original?structuredClone(original):null,captureDigest});const queryKey=JSON.stringify(q),start=now(),raw=await proofPort.prove(ctx,q,signal),end=now();
  if(!exact(raw,['queryKey','policyId','observedAtMs','expiresAtMs'])||raw.queryKey!==queryKey||!opaque(raw.policyId)||!int(raw.observedAtMs)||raw.observedAtMs<start||raw.observedAtMs>end||!int(raw.expiresAtMs,1)||raw.expiresAtMs<=end||raw.expiresAtMs>b.scopeExpiresAtMs||(policy!==null&&raw.policyId!==policy))throw Error('UNAVAILABLE');
  policy=raw.policyId;deadline=Math.min(deadline,raw.expiresAtMs);await fresh();return {queryKey,policyId:policy,observedAtMs:raw.observedAtMs,expiresAtMs:deadline};
 }
 async function mirror(){const r=await one('SELECT session,authority,mutation_epoch FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1',[b.owner,b.recipient,b.authorityEpoch,b.recoveryEpoch,b.configRevision]);
  if(typeof r.session!=='string'||typeof r.authority!=='string'||new TextEncoder().encode(r.session).length>4096||new TextEncoder().encode(r.authority).length>4096||!int(r.mutation_epoch)||r.mutation_epoch>=Number.MAX_SAFE_INTEGER)throw Error('UNAVAILABLE');
  const s=JSON.parse(r.session),a=JSON.parse(r.authority),p=ctx.principal,live=deriveOwnerPrincipal(s,a,null,now());
  if(!live||!obj(a)||a.authorityEpoch!==b.authorityEpoch||live.ownerId!==p.ownerId||live.sessionId!==p.sessionId||live.issuer!==p.issuer||live.subject!==p.subject||live.csrf!==p.csrf||live.expiresAtMs!==p.expiresAtMs)throw Error('UNAVAILABLE');
  return {session:r.session,authority:r.authority,epoch:r.mutation_epoch};
 }
 type Mirror=Awaited<ReturnType<typeof mirror>>;
 const retention=pred('EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1)',[sourceKey,b.owner,b.recipient,b.recoveryEpoch]);
 const base=(m:Mirror,epoch=m.epoch)=>all(canonicalProductivityGuard(ctx,deadline),pred('EXISTS(SELECT 1 FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND session IS ? AND authority IS ? AND mutation_epoch=? AND enabled=1 AND reconciled=1)',[b.owner,b.recipient,b.authorityEpoch,b.recoveryEpoch,b.configRevision,m.session,m.authority,epoch]),retention);
 const sourceAt=(rev:number)=>rev===0?pred("NOT EXISTS(SELECT 1 FROM tx_source WHERE source_key=? OR (owner=? AND kind='finance' AND id='ledger'))",[sourceKey,b.owner]):pred("EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind='finance' AND id='ledger' AND revision=? AND generation IS NULL AND payload=?)",[sourceKey,b.owner,rev,metadata(rev)]);
 const currentSource=(revision:number)=>pred("EXISTS(SELECT 1 FROM tx_source s JOIN finance_source f ON f.owner=s.owner AND f.revision=s.revision WHERE s.source_key=? AND s.owner=? AND s.kind='finance' AND s.id='ledger' AND s.revision>=? AND s.generation IS NULL AND s.payload=json_object('kind','finance','targetId','ledger','revision',s.revision))",[sourceKey,b.owner,revision]);
 const noOthers=(key:string)=>pred(noBlockingAttempts(true),[b.owner,rk(key)]);
 const clear=()=>pred(noBlockingAttempts(),[b.owner]);
 const noReceipt=(key:string)=>pred('NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)',[rk(key)]);
 const attemptAt=(r:CommandRef,capture:string,epoch:number,state:'open'|'committed',used:0|1)=>pred("EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND kind='finance' AND target_id='ledger' AND operation='POST:finance:commands' AND idem_key=? AND digest=? AND expected_revision=? AND capture_binding_digest=? AND state=? AND execution_used=? AND finality_id IS NULL AND finality_digest IS NULL AND scheduled_capture IS NULL AND scheduled_settlement IS NULL)",[rk(r.key),b.owner,b.recipient,epoch,b.recoveryEpoch,r.key,r.digest,r.expected,capture,state,used]);
 const exactReceipt=(r:CommandRef,receipt:Receipt)=>pred('EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=? AND owner=? AND recipient=? AND source_key=? AND digest=? AND payload=?)',[rk(r.key),b.owner,b.recipient,sourceKey,r.digest,receiptPayload(rk(r.key),r,receipt)]);
 // Enforce one canonical event across all permitted actions at this revision, not
 // merely one joined pair. A second event without its outbox must still block.
 const eventAt=(operation:Command['action']['kind'],revision:number,epoch?:number)=>pred(
  '(SELECT count(*)=1 AND count(o.epoch)=1 AND count(CASE WHEN e.payload=?'+(epoch===undefined?'':' AND e.epoch=?')+' THEN 1 END)=1 FROM tx_event e LEFT JOIN tx_outbox o ON o.owner=e.owner AND o.epoch=e.epoch AND o.source_key=e.source_key WHERE e.owner=? AND e.source_key=? AND e.payload IN (SELECT value FROM json_each(?)))',
  [event(operation,revision),...(epoch===undefined?[]:[epoch]),b.owner,sourceKey,JSON.stringify(EVENT_ACTIONS.map(x=>event(x,revision)))]);
 // Current finance scheduler has no typed per-record links; conservatively deny rollback
 // if ANY occurrence references the ledger. S01/S08 must extend this guard before enabling other link types.
 const noLinks=pred('NOT EXISTS(SELECT 1 FROM tx_occurrence WHERE source_key=?)',[sourceKey]);
 const originalAt=(o:Original)=>all(attemptAt(o.ref,o.captureDigest,o.authorityEpoch,'committed',1),exactReceipt(o.ref,o.receipt),eventAt('import',o.receipt.revision),noLinks);
 async function retained(key:string,expected:number,operation:Command['action']['kind'],digestValue?:string):Promise<Evidence>{
  const row=await one("SELECT t.authority_epoch,t.capture_binding_digest,t.state,t.digest,r.payload FROM tx_attempt t JOIN tx_receipt r ON r.record_key=t.receipt_key AND r.owner=t.owner AND r.recipient=t.recipient AND r.digest=t.digest WHERE t.receipt_key=? AND t.owner=? AND t.recipient=? AND t.recovery_epoch=? AND t.authority_epoch<=? AND t.kind='finance' AND t.target_id='ledger' AND t.operation='POST:finance:commands' AND t.idem_key=? AND t.expected_revision=? AND t.execution_used=1 AND t.state IN('open','committed') AND t.finality_id IS NULL AND t.finality_digest IS NULL AND t.scheduled_capture IS NULL AND t.scheduled_settlement IS NULL AND r.source_key=?",[rk(key),b.owner,b.recipient,b.recoveryEpoch,b.authorityEpoch,key,expected,sourceKey]);
  if(!int(row.authority_epoch,1)||!validDigest(row.capture_binding_digest)||(row.state!=='open'&&row.state!=='committed')||!validDigest(row.digest)||(digestValue!==undefined&&row.digest!==digestValue)||typeof row.payload!=='string'||new TextEncoder().encode(row.payload).length>4096)throw Error('UNAVAILABLE');
  const ref={key,digest:row.digest,expected},p:unknown=JSON.parse(row.payload);if(!exact(p,['recordKey','digest','data'])||p.recordKey!==rk(key)||p.digest!==ref.digest||!validReceipt(p.data)||p.data.revision!==expected+1||row.payload!==receiptPayload(rk(key),ref,p.data))throw Error('UNAVAILABLE');
  return {ref,receipt:p.data,captureDigest:row.capture_binding_digest,authorityEpoch:row.authority_epoch,state:row.state,operation};
 }
 const receiptTarget=(e:Evidence):Target=>({kind:'terminal',command:e.ref,receipt:e.receipt});
 async function reconcile(f:Fingerprint<Binding>):Promise<Receipt|null>{try{
  binding(f.binding);if(!active||!sameRef(active.ref,f))return null;const action=active.command.action;if(action.kind==='rollback-import'&&!active.original){const o=await retained(action.importKey,action.importRevision-1,'import');if(o.state!=='committed')return null;await checked(all(attemptAt(o.ref,o.captureDigest,o.authorityEpoch,'committed',1),exactReceipt(o.ref,o.receipt),eventAt('import',o.receipt.revision)));active.original={ref:o.ref,receipt:o.receipt,captureDigest:o.captureDigest,authorityEpoch:o.authorityEpoch};}const e=await retained(f.key,f.expected,action.kind,f.digest);const t=receiptTarget(e);
  // Both independent terminal approvals must succeed while the owner-wide attempt is still held.
  await approve('receipt',t,e.operation,active.original,e.captureDigest);
  await approve('receipt',t,e.operation,active.original,e.captureDigest);const m=await mirror();await fresh();
  const evidence=all(base(m),attemptAt(e.ref,e.captureDigest,e.authorityEpoch,e.state,1),exactReceipt(e.ref,e.receipt),eventAt(e.operation,e.receipt.revision),currentSource(e.receipt.revision),noOthers(e.ref.key));
  if(e.state==='open'){if(!await changed("UPDATE tx_attempt SET state='committed' WHERE receipt_key=? AND ("+evidence.sql+')',[rk(e.ref.key),...evidence.args]))return null;}
  else await checked(evidence);
  // After the guarded terminal CAS, only verify the committed state/current binding.
  // Later acknowledgement loss cannot undo an already independently approved terminal receipt.
  const m2=await mirror();await checked(all(base(m2),attemptAt(e.ref,e.captureDigest,e.authorityEpoch,'committed',1),exactReceipt(e.ref,e.receipt),eventAt(e.operation,e.receipt.revision),currentSource(e.receipt.revision),clear()));await fresh();confirmed={...e,state:'committed'};return {revision:e.receipt.revision,affected:[...e.receipt.affected]};
 }catch{return null;}}
 const authority:IndependentFinanceAuthority={async prove(input,target){try{
  binding(input);let before:Predicate,after:Predicate,proof:Awaited<ReturnType<typeof approve>>;
  if(target.kind==='execute'){
   if(!active||active.target||!sameRef(active.ref,target.command)||target.source.revision!==active.ref.expected||target.next.revision!==active.ref.expected+1||!validDigest(target.source.digest)||!validDigest(target.next.digest)||!validReceipt(target.receipt)||(active.command.action.kind==='rollback-import'?!active.original||!target.rollback||target.rollback.importKey!==active.original.ref.key||!sameReceipt(target.rollback.receipt,active.original.receipt):target.rollback!==null))return null;
   proof=await approve('plan',target);active.target=structuredClone(target);before=sourceAt(target.source.revision);after=sourceAt(target.next.revision);
  }else if(target.kind==='terminal'){
   const e=confirmed;if(!e||!sameRef(e.ref,target.command)||!sameReceipt(e.receipt,target.receipt))return null;proof=await approve('receipt',target,e.operation,active?.original??null,e.captureDigest);const m=await mirror();before=after=all(base(m),attemptAt(e.ref,e.captureDigest,e.authorityEpoch,'committed',1),exactReceipt(e.ref,e.receipt),eventAt(e.operation,e.receipt.revision),currentSource(e.receipt.revision),clear());
  }else{proof=await approve(target.kind,target);const m=await mirror();before=after=target.kind==='source'?all(base(m),sourceAt(target.source.revision)):base(m);}
  await fresh();return {binding:b,target:structuredClone(target),observedAtMs:proof.observedAtMs,expiresAtMs:deadline,before,after};
 }catch{return null;}}};
 const admission:SharedAdmission<Binding>={
  async read(input){try{binding(input);const m=await mirror();await fresh();return base(m);}catch{return null;}},
  async rollbackProof(input,importKey,importRevision){try{binding(input);if(!active||active.command.action.kind!=='rollback-import'||active.command.action.importKey!==importKey||active.command.action.importRevision!==importRevision||active.original)return null;const e=await retained(importKey,importRevision-1,'import');if(e.state!=='committed')return null;const original:Original={ref:e.ref,receipt:e.receipt,captureDigest:e.captureDigest,authorityEpoch:e.authorityEpoch};await approve('rollback',null,'rollback-import',original,e.captureDigest);await checked(originalAt(original));await fresh();active.original=structuredClone(original);return {receipt:original.receipt,before:originalAt(original),after:originalAt(original)};}catch{return null;}},
  async execution(f,r){try{
   binding(f.binding);if(!active||!active.target||active.spent||!sameRef(active.ref,f)||!sameReceipt(active.target.receipt,r))return null;active.spent=true;const t=active.target;
   const reserved=await approve('reserve',t),m=await mirror(),capture=await hashText(JSON.stringify(['pcc-finance-capture-v1',reserved.queryKey,reserved.policyId,reserved.expiresAtMs]));await fresh();
   const reserve=all(base(m),sourceAt(f.expected),pred('EXISTS(SELECT 1 FROM finance_source WHERE owner=? AND revision=?)',[b.owner,f.expected]),clear(),noReceipt(f.key),...(active.original?[originalAt(active.original)]:[]));
   if(!await changed("INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state) SELECT ?,?,?,?,?,'finance','ledger','POST:finance:commands',?,?,?,?,'open' WHERE "+reserve.sql+' ON CONFLICT DO NOTHING',[rk(f.key),b.owner,b.recipient,b.authorityEpoch,b.recoveryEpoch,f.key,f.digest,f.expected,capture,...reserve.args]))return null;
   await approve('execute',t,active.command.action.kind,active.original,capture);await fresh();const epoch=m.epoch+1,open=attemptAt(f,capture,b.authorityEpoch,'open',0),used=attemptAt(f,capture,b.authorityEpoch,'open',1),payload=receiptPayload(rk(f.key),f,r),ep=event(active.command.action.kind,r.revision);
   const guard=(id:3|4,p:Predicate)=>stmt('INSERT INTO tx_batch_guard(id,ok) VALUES('+id+',CASE WHEN ('+p.sql+') THEN 1 ELSE 0 END)',p.args);
   const effects=[guard(3,all(open,noOthers(f.key))),stmt("UPDATE tx_attempt SET execution_used=1 WHERE receipt_key=? AND state='open' AND execution_used=0",[rk(f.key)]),f.expected===0?stmt("INSERT INTO tx_source(source_key,owner,kind,id,revision,generation,payload) VALUES(?,?,'finance','ledger',?,NULL,?)",[sourceKey,b.owner,r.revision,metadata(r.revision)]):stmt("UPDATE tx_source SET revision=?,payload=? WHERE source_key=? AND owner=? AND kind='finance' AND id='ledger' AND revision=?",[r.revision,metadata(r.revision),sourceKey,b.owner,f.expected]),stmt('INSERT INTO tx_receipt(record_key,owner,recipient,source_key,digest,payload) VALUES(?,?,?,?,?,?)',[rk(f.key),b.owner,b.recipient,sourceKey,f.digest,payload]),stmt('INSERT INTO tx_event(owner,epoch,source_key,payload) VALUES(?,?,?,?)',[b.owner,epoch,sourceKey,ep]),stmt('INSERT INTO tx_outbox(owner,epoch,source_key) VALUES(?,?,?)',[b.owner,epoch,sourceKey]),stmt('UPDATE tx_authority SET mutation_epoch=? WHERE owner=? AND mutation_epoch=?',[epoch,b.owner,m.epoch]),guard(4,used)];
   return {before:base(m),execute:all(open,sourceAt(f.expected),noOthers(f.key),noReceipt(f.key)),effects,after:all(base(m,epoch),used,sourceAt(r.revision),exactReceipt(f,r),eventAt(active.command.action.kind,r.revision,epoch),noOthers(f.key))};
  }catch{return null;}},reconcile
 };
 const store=createBoundFinanceStorage(db,admission,authority,signal,clock);
 async function begin(input:Binding,key:string,raw:Command){binding(input);if(started||!opaque(key))throw Error('UNAVAILABLE');started=true;const command=canonicalCommand(structuredClone(raw)),ref={key,digest:await digest(command),expected:command.expected};if(!validRef(ref))throw Error('INVALID_INPUT');await fresh();active={command,ref,target:null,original:null,spent:false};return command;}
 const operations:FinanceHttpOperations={
  acknowledgementCurrent(){try{now();return policy!==null;}catch{return false;}},
  read:input=>store.read(input),reviewNormalized:(input,entries)=>store.reviewNormalized(input,entries),
  async status(input){try{binding(input);await approve('scope',{kind:'scope'});const m=await mirror();await checked(all(base(m),clear()));await fresh();return 'clear';}catch{return 'blocked';}},
  async submit(input,key,raw){try{const command=await begin(input,key,raw);return await store.execute(input,key,command);}catch{return fail();}},
  async reconcile(input,key,raw){try{const command=await begin(input,key,raw);return await store.reconcile(input,key,command);}catch{return fail();}}
 };return Object.freeze(operations);
}
