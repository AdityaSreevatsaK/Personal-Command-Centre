// Inactive synthetic durable attempt admission. Only verified server bindings and
// the real request decoder may enter this boundary. No route, provider, or migration.
import {earliestDbTime} from './clock-tolerance';
import {authorize} from '../auth/context';
import {canonicalProductivityGuard,issuedAtFrom,issuedAtRead} from './productivity-canonical-guard';
import {deriveOwnerPrincipal} from '../security/session-guard';
import {reconcileProductivityReceipt,type CapturedAttempt,type CurrentBinding,type ReadDatabase,type Reconciliation} from './productivity-reconciliation';
import {captureBindingDigest,captureCanonicalBindingDigest,noBlockingAttempts,validDigest} from './productivity-attempt-integrity';
type Value=string|number|null;
type Input=CapturedAttempt['input'];
type Row=Record<string,unknown>;
interface Statement {bind(...values:Value[]):Statement}
export interface AdmissionDatabase extends ReadDatabase {
 prepare(sql:string):Statement;
 batch(statements:Statement[]):Promise<readonly {success:boolean;results?:unknown[];meta?:{changes?:number}}[]>;
}
type Decoder<T extends {input:Input}>=(binding:CurrentBinding,request:Request)=>Promise<{ok:true;data:T}|{ok:false;code:string}>;
export type AdmissionMode=boolean|'canonical-only';
export type Admission<T>={ok:true;decoded:T;attempt:CapturedAttempt;receiptKey:string;captureBindingDigest:string;canonicalIssuedAtMs?:number;alongside?:Results}|{ok:false;alongside?:Results};
// In-process proof of a positively acknowledged reservation. An open row or a
// reconstructed object is never an execution capability. This is not persisted,
// transferable, or recoverable; losing the response leaves the durable barrier.
const permits=new WeakMap<object,readonly Value[]>();
export function takeExecutionPermit(permit:object,authority:Readonly<Record<string,unknown>>):boolean{
 const guard=permits.get(permit);permits.delete(permit);
 return !!guard&&authority.owner===guard[0]&&authority.recipient===guard[1]&&authority.authority_epoch===guard[2]&&authority.recovery_epoch===guard[3]&&authority.config_revision===guard[4]&&authority.session===guard[5]&&authority.authority===guard[6]&&authority.enabled===1&&authority.reconciled===1;
}
const blocked=Object.freeze({ok:false} as const);
const unknown=Object.freeze({status:'unresolved'} as const);
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const record=(v:unknown):v is Row=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const keyFor=(a:CapturedAttempt)=>JSON.stringify([a.input.ownerScope,a.recipientScope,a.input.operation,a.input.key]);
function validInput(x:Input):boolean {
 if(!opaque(x.ownerScope)||!opaque(x.key)||typeof x.digest!=='string'||!/^[a-f0-9]{64}$/.test(x.digest)||(x.kind!=='task'&&x.kind!=='goal'))return false;
 return x.id===null?x.expectedRevision===null&&x.operation===`POST:${x.kind}:collection`:
 opaque(x.id)&&integer(x.expectedRevision)&&x.expectedRevision<Number.MAX_SAFE_INTEGER&&[ `PATCH:${x.kind}:${x.id}`,`DELETE:${x.kind}:${x.id}` ].includes(x.operation);
}
async function one(db:AdmissionDatabase,sql:string,args:Value[]):Promise<Row|null>{
 const results=await db.batch([db.prepare(sql).bind(...args)]),r=results[0];
 if(results.length!==1||r?.success!==true||!Array.isArray(r.results)||r.results.length!==1||!record(r.results[0]))return null;
 return r.results[0];
}
async function changed(db:AdmissionDatabase,sql:string,args:Value[]):Promise<boolean>{
 const results=await db.batch([db.prepare(sql).bind(...args)]),r=results[0];
 return results.length===1&&r?.success===true&&r.meta?.changes===1;
}
type Results=Awaited<ReturnType<AdmissionDatabase['batch']>>;
const ownerRow='SELECT session,authority FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1';
const ownerArgs=(b:CurrentBinding):Value[]=>[b.principal.ownerId,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision];
function validBinding(b:CurrentBinding,now:number,deadline:number):boolean{
 const p=b.principal;
 return integer(deadline)&&deadline<=p.expiresAtMs&&now<deadline&&integer(now,0)&&integer(b.requestNowMs,0)&&b.requestNowMs<=now&&p.kind==='owner'&&opaque(p.ownerId)&&opaque(b.recipientScope)&&integer(b.authorityEpoch)&&integer(b.recoveryEpoch)&&integer(b.configRevision)&&authorize(p,{kind:'owner'},{ownerId:p.ownerId},now)==='allow';
}
/** What canonical-only admission reads about the current authority, for a caller to put
 * in its own batch: both rows then come from one snapshot. The accepted values only fill
 * the guard of a later statement, which checks all of them again in SQL. */
export type CanonicalAuthority=readonly Value[];
export function canonicalAuthorityRead(db:AdmissionDatabase,b:CurrentBinding,clock:()=>number,deadline:number):Readonly<{statements:readonly [Statement,Statement];accept:(results:Results)=>CanonicalAuthority|null}>|null{
 const now=clock();if(!validBinding(b,now,deadline))return null;
 const issuedAt=issuedAtRead(b,deadline);
 return {statements:[db.prepare(ownerRow).bind(...ownerArgs(b)),db.prepare(issuedAt.sql).bind(...issuedAt.args)],accept(results){
  const [owner,session]=results,row=owner?.results?.[0],issued=issuedAtFrom(session,b),after=clock();
  if(results.length!==2||owner?.success!==true||owner.results?.length!==1||!record(row)||row.session!==null||row.authority!==null||issued===null||!integer(after,0)||after<now||after>=deadline)return null;
  return Object.freeze([...ownerArgs(b),null,null,after,deadline,issued]);
 }};
}
// Resolve current persisted authority first, then require the exact session and
// authority bytes and epochs again in each atomic SQL decision. Mutation epoch
// intentionally not part of admission; the actual mutation transaction owns CAS.
async function authority(db:AdmissionDatabase,b:CurrentBinding,clock:()=>number,deadlineMs?:number,mode:AdmissionMode=false):Promise<CanonicalAuthority|null>{
 const p=b.principal,now=clock(),deadline=deadlineMs??p.expiresAtMs;
 if(mode==='canonical-only'){const read=canonicalAuthorityRead(db,b,clock,deadline);return read&&read.accept(await db.batch([...read.statements]));}
 if(!validBinding(b,now,deadline))return null;
 const r=await one(db,ownerRow,ownerArgs(b));
 if(!r||typeof r.session!=='string'||typeof r.authority!=='string'||new TextEncoder().encode(r.session).length>4096||new TextEncoder().encode(r.authority).length>4096)return null;
 const after=clock(),a=JSON.parse(r.authority),s=JSON.parse(r.session);if(!integer(after,0)||after<now||after>=deadline||!record(a)||a.authorityEpoch!==b.authorityEpoch)return null;
 const live=deriveOwnerPrincipal(s,a,null,after);
 if(!live||live.ownerId!==p.ownerId||live.sessionId!==p.sessionId||live.issuer!==p.issuer||live.subject!==p.subject||live.csrf!==p.csrf||live.expiresAtMs!==p.expiresAtMs)return null;
 return [p.ownerId,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,r.session,r.authority,after,deadline];
}
const current=`EXISTS(SELECT 1 FROM tx_authority a WHERE a.owner=? AND a.recipient=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.session IS ? AND a.authority IS ? AND a.enabled=1 AND a.reconciled=1 AND ${dbNow}>=? AND ${dbNow}<?)`;
function withCanonical(b:CurrentBinding,guard:CanonicalAuthority,required:AdmissionMode){
 if(!required)return {sql:current,args:[...guard.slice(0,7),earliestDbTime(Number(guard[7])),guard[8]!]};
 const live=canonicalProductivityGuard(b,Number(guard[8]),required==='canonical-only'?Number(guard[9]):undefined);return {sql:current+' AND '+live.sql,args:[...guard.slice(0,7),earliestDbTime(Number(guard[7])),guard[8]!,...live.args]};
}
/** Decode the actual request exactly once with the trusted decoder. Reserve the
 * immutable decoded fingerprint before any execution. Caller must pass the same
 * decoded planner (not reparse or accept another command) to the future guarded
 * executor, exactly once. No admission on lost/ambiguous reserve response.
 * `alongside` are reads for the same transaction, after the insert. Their results are
 * returned only with an acknowledged answer: a reservation or, on a failure, an insert
 * that changed nothing. A failure without them may have reserved the attempt.
 * `condition` must also hold in the insert, where no other save can come in between. */
export async function captureAndAdmit<T extends {input:Input}>(db:AdmissionDatabase,binding:CurrentBinding,request:Request,decode:Decoder<T>,clock:()=>number,deadlineMs?:number,requireCanonical:AdmissionMode=false,known?:CanonicalAuthority,alongside:readonly Statement[]=[],condition?:Readonly<{sql:string;args:readonly Value[]}>):Promise<Admission<T>>{
 try{
  const b=structuredClone(binding),r=await decode(b,request);if(!r.ok)return blocked;
  // Real decoder freezes its input and closure. Copy only the minimal fingerprint;
  // no raw command, title, request body, session token or CSRF is stored in ledger.
  const x=r.data.input;if(!Object.isFrozen(r.data)||!Object.isFrozen(x)||!validInput(x)||x.ownerScope!==b.principal.ownerId)return blocked;
  const input=Object.freeze({ownerScope:x.ownerScope,kind:x.kind,id:x.id,operation:x.operation,key:x.key,digest:x.digest,expectedRevision:x.expectedRevision});
  const a=Object.freeze({input,recipientScope:b.recipientScope,authorityEpoch:b.authorityEpoch,recoveryEpoch:b.recoveryEpoch}),key=keyFor(a);
  // A caller that already read it in this invocation passes it on. The insert below repeats every check in SQL.
  const guard=known&&requireCanonical==='canonical-only'&&known[8]===deadlineMs?known:await authority(db,b,clock,deadlineMs,requireCanonical);if(!guard)return blocked;
  if(requireCanonical!=='canonical-only'&&typeof guard[5]!=='string')return blocked;
  const captureDigest=requireCanonical==='canonical-only'?await captureCanonicalBindingDigest(a,b,Number(guard[9])):await captureBindingDigest(a,b,String(guard[5])),live=withCanonical(b,guard,requireCanonical);
  // A change must still find the item at the version it names: once reserved, a stale one could
  // never commit and would block every later save. Grouped to keep the expression shallow.
  const unchanged:Readonly<{sql:string;args:Value[]}>=x.id===null?{sql:'',args:[]}:{sql:' AND EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND revision=?)',args:[JSON.stringify([x.ownerScope,x.kind,x.id]),x.ownerScope,x.expectedRevision]};
  const [inserted,...read]=await db.batch([db.prepare(`INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state)
 SELECT ?,?,?,?,?,?,?,?,?,?,?,?,'open' WHERE ${live.sql} AND ${noBlockingAttempts()} AND (NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)${unchanged.sql}${condition?` AND ${condition.sql}`:''}) ON CONFLICT DO NOTHING`)
 .bind(key,x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,x.kind,x.id,x.operation,x.key,x.digest,x.expectedRevision,captureDigest,...live.args,x.ownerScope,key,...unchanged.args,...condition?.args??[]),...alongside]);
  if(inserted?.success===true&&inserted.meta?.changes===0&&alongside.length&&read.length===alongside.length)return Object.freeze({ok:false as const,alongside:read});
  if(inserted?.success!==true||inserted.meta?.changes!==1||read.length!==alongside.length)return blocked;
  const after=clock();if(!integer(after,0)||after<Number(guard[7])||after>=Number(guard[8]))return blocked;
  const admitted=Object.freeze({ok:true as const,decoded:r.data,attempt:a,receiptKey:key,captureBindingDigest:captureDigest,...(requireCanonical==='canonical-only'?{canonicalIssuedAtMs:Number(guard[9])}:{}),...(alongside.length?{alongside:read}:{})});
  permits.set(admitted,Object.freeze([...guard]));return admitted;
 }catch{return blocked;}
}
/** Advisory read for trusted UI composition. Not an execution permit: every
 * mutation still needs atomic admission. Any open owner attempt blocks even if
 * the current recipient/recovery scope is different. No metadata is disclosed. */
export async function readAdmission(db:AdmissionDatabase,binding:CurrentBinding,clock:()=>number,deadlineMs?:number,requireCanonical:AdmissionMode=false):Promise<'clear'|'blocked'>{
 try{const b=structuredClone(binding),guard=await authority(db,b,clock,deadlineMs,requireCanonical);if(!guard)return 'blocked';
 const live=withCanonical(b,guard,requireCanonical);
 const r=await one(db,`SELECT 1 AS clear WHERE ${live.sql} AND ${noBlockingAttempts()}`,[...live.args,b.principal.ownerId]);
 const after=clock();return r?.clear===1&&integer(after,0)&&after>=Number(guard[7])&&after<Number(guard[8])?'clear':'blocked';}catch{return 'blocked';}
}
/** The current canonical-only session, authority and time, as one condition for a caller's
 * own statement. The D1 clock is bounded by the verified request time. */
export function canonicalLive(b:CurrentBinding,deadline:number):Readonly<{sql:string;args:Value[]}>{
 const live=canonicalProductivityGuard(b,deadline);
 return {sql:`${current} AND ${live.sql}`,args:[...ownerArgs(b),null,null,earliestDbTime(b.requestNowMs),deadline,...live.args]};
}
/** For a read-only caller's own transaction: whether the owner's next save can go ahead. An
 * open attempt which that save settles by itself does not count against it, and what it stored
 * is in the rows or it is not. `open` says that there is one. Never an execution permit; write
 * admission is unchanged. */
export function canonicalAdmissionRead(b:CurrentBinding,deadline:number):Readonly<{sql:string;args:Value[]}>{
 const live=canonicalLive(b,deadline);
 return {sql:`SELECT 1 AS clear,EXISTS(SELECT 1 FROM tx_attempt WHERE owner=? AND state='open') AS open WHERE ${live.sql} AND ${noBlockingAttempts(false,true)}`,args:[b.principal.ownerId,...live.args,b.principal.ownerId]};
}
function fromRow(r:Row):CapturedAttempt|null{
 const x={ownerScope:r.owner,kind:r.kind,id:r.target_id,operation:r.operation,key:r.idem_key,digest:r.digest,expectedRevision:r.expected_revision} as Input;
 if(!validInput(x)||!opaque(r.recipient)||!integer(r.authority_epoch)||!integer(r.recovery_epoch)||r.execution_used!==1||!validDigest(r.capture_binding_digest)||r.finality_id!==null||r.finality_digest!==null||!['open','committed'].includes(String(r.state)))return null;
 const a={input:x,recipientScope:r.recipient,authorityEpoch:r.authority_epoch,recoveryEpoch:r.recovery_epoch};return r.receipt_key===keyFor(a)?a:null;
}
// The exact attempt, its execution, and the receipt the transaction writer emits, byte
// for byte, with current authority and retention. Noncanonical stored bytes keep
// admission blocked; they are not a no-effect proof.
type SavedReceipt=Readonly<{id:string;kind:'task'|'goal';revision:number}>;
function receiptPredicate(a:CapturedAttempt,d:SavedReceipt,captureDigest:string,live:Readonly<{sql:string;args:Value[]}>):Readonly<{sql:string;args:Value[]}>{
 const x=a.input,receiptKey=keyFor(a),target=JSON.stringify([x.ownerScope,x.kind,d.id]),payload=JSON.stringify({recordKey:receiptKey,digest:x.digest,data:{id:d.id,kind:d.kind,revision:d.revision}});
 return {sql:`receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND kind=? AND target_id IS ? AND operation=? AND idem_key=? AND digest=? AND expected_revision IS ? AND capture_binding_digest=? AND state IN('open','committed') AND execution_used=1 AND finality_id IS NULL AND finality_digest IS NULL AND ${live.sql}
 AND EXISTS(SELECT 1 FROM tx_receipt r JOIN tx_retention t ON t.source_key=r.source_key AND t.owner=r.owner AND t.recipient=r.recipient WHERE r.record_key=? AND r.owner=? AND r.recipient=? AND r.source_key=? AND r.digest=? AND r.payload=? AND t.recovery_epoch=? AND t.allowed=1)`,
 args:[receiptKey,x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,x.kind,x.id,x.operation,x.key,x.digest,x.expectedRevision,captureDigest,...live.args,receiptKey,x.ownerScope,a.recipientScope,target,x.digest,payload,a.recoveryEpoch]};
}
// The owner's next save may have marked it first (productivity-settlement.ts), and may be open by now.
// The receipt still proves this save, so marking it again changes nothing and is confirmed.
const markCommitted=(db:AdmissionDatabase,predicate:string,args:Value[],owner:string,receiptKey:string)=>changed(db,`UPDATE tx_attempt SET state='committed' WHERE ${predicate} AND (state='committed' OR ${noBlockingAttempts(true)})`,[...args,owner,receiptKey]);
/** Finalises an attempt whose commit this same invocation has just had acknowledged.
 * It knows the attempt and the receipt it wrote, so nothing is read first: one guarded
 * statement requires that exact attempt, its execution, those receipt bytes, and
 * the current session, authority, scope, retention and time. Any mismatch or a lost
 * reply leaves the attempt open for resolveAdmission, which reads before it decides. */
export async function confirmCommitted(db:AdmissionDatabase,binding:CurrentBinding,admitted:Extract<Admission<unknown>,{ok:true}>,receipt:SavedReceipt,clock:()=>number,deadline:number):Promise<Reconciliation>{
 try{
  const b=structuredClone(binding),{attempt:a,receiptKey,captureBindingDigest,canonicalIssuedAtMs:issued}=admitted,x=a.input,now=clock();
  if(!validBinding(b,now,deadline)||issued===undefined||!validInput(x)||x.ownerScope!==b.principal.ownerId||receiptKey!==keyFor(a)||!validDigest(captureBindingDigest)
    ||!opaque(receipt.id)||receipt.kind!==x.kind||x.id!==null&&receipt.id!==x.id||receipt.revision!==(x.expectedRevision??0)+1)return unknown;
  const live=withCanonical(b,[...ownerArgs(b),null,null,now,deadline,issued],'canonical-only'),{sql,args}=receiptPredicate(a,receipt,captureBindingDigest,live);
  if(!await markCommitted(db,sql,args,x.ownerScope,receiptKey))return unknown;
  const after=clock();return integer(after,0)&&after>=now&&after<deadline?Object.freeze({status:'committed',receipt:Object.freeze({id:receipt.id,kind:receipt.kind,revision:receipt.revision})}):unknown;
 }catch{return unknown;}
}
/** Core-only: match exact persisted attempt; a missing receipt never clears
 * it. The resolver's read is not sufficient on its own: atomically recheck the
 * receipt bytes/target retention, exact open fingerprint and current authority
 * when transitioning to committed. A committed row supports read-only reconciliation after response loss,
 * whatever the owner's other attempts are: its receipt proves this save, and nothing is written.
 * Admission of writes is unchanged. Terminal no-effect is a separate signed-proof boundary. */
export async function resolveAdmission(db:AdmissionDatabase,binding:CurrentBinding,receiptKey:string,clock:()=>number,deadlineMs?:number,requireCanonical:AdmissionMode=false,expected?:Readonly<{targetId:string;revision:number;digest:string}>):Promise<Reconciliation>{
 try{
  const b=structuredClone(binding),proof=expected===undefined?undefined:structuredClone(expected);if(typeof receiptKey!=='string'||receiptKey.length>1024)return unknown;
  if(proof&&(requireCanonical!=='canonical-only'||!opaque(proof.targetId)||!integer(proof.revision)||!validDigest(proof.digest)))return unknown;
  const guard=await authority(db,b,clock,deadlineMs,requireCanonical);if(!guard)return unknown;
  const live=withCanonical(b,guard,requireCanonical);
  const r=await one(db,`SELECT * FROM tx_attempt WHERE receipt_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND state IN('open','committed') AND execution_used=1 AND ${live.sql}`,[receiptKey,b.principal.ownerId,b.recipientScope,b.recoveryEpoch,...live.args]);
  if(!r)return unknown;const a=fromRow(r);if(!a||proof&&a.input.digest!==proof.digest)return unknown;
  const outcome=await reconcileProductivityReceipt(db,b,a,clock,requireCanonical==='canonical-only'?{deadline:Number(guard[8]),issuedAtMs:Number(guard[9])}:undefined);if(outcome.status!=='committed'||proof&&(outcome.receipt.id!==proof.targetId||outcome.receipt.revision!==proof.revision))return unknown;
  const fresh=await authority(db,b,clock,deadlineMs,requireCanonical);if(!fresh||(requireCanonical==='canonical-only'&&fresh[9]!==guard[9]))return unknown;
  const finalLive=withCanonical(b,fresh,requireCanonical);
  const {sql:predicate,args}=receiptPredicate(a,outcome.receipt,String(r.capture_binding_digest),finalLive),x=a.input;
  const resolved=r.state==='open'?await markCommitted(db,predicate,args,x.ownerScope,receiptKey):
    (await one(db,`SELECT 1 AS committed FROM tx_attempt WHERE ${predicate}`,args))?.committed===1;
  if(!resolved)return unknown;const after=clock();return integer(after,0)&&after>=Number(fresh[7])&&after<Number(fresh[8])?outcome:unknown;
 }catch{return unknown;}
}
