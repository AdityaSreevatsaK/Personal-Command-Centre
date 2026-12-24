// Inactive synthetic durable attempt admission. Only verified server bindings and
// the real request decoder may enter this boundary. No route, provider, or migration.
import {earliestDbTime} from './clock-tolerance';
import {authorize} from '../auth/context';
import {canonicalProductivityGuard,canonicalIssuedAt} from './productivity-canonical-guard';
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
export type Admission<T>={ok:true;decoded:T;attempt:CapturedAttempt;receiptKey:string;captureBindingDigest:string;canonicalIssuedAtMs?:number}|{ok:false};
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
// Resolve current persisted authority first, then require the exact session and
// authority bytes and epochs again in each atomic SQL decision. Mutation epoch
// intentionally not part of admission; the actual mutation transaction owns CAS.
async function authority(db:AdmissionDatabase,b:CurrentBinding,clock:()=>number,deadlineMs?:number,mode:AdmissionMode=false):Promise<Value[]|null>{
 const p=b.principal,now=clock(),deadline=deadlineMs??p.expiresAtMs;
 if(!integer(deadline)||deadline>p.expiresAtMs||now>=deadline)return null;
 if(!integer(now,0)||!integer(b.requestNowMs,0)||b.requestNowMs>now||p.kind!=='owner'||!opaque(p.ownerId)||!opaque(b.recipientScope)||!integer(b.authorityEpoch)||!integer(b.recoveryEpoch)||!integer(b.configRevision)||authorize(p,{kind:'owner'},{ownerId:p.ownerId},now)!=='allow')return null;
 const r=await one(db,'SELECT session,authority FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1',[p.ownerId,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision]);
 if(mode==='canonical-only'){
  if(!r||r.session!==null||r.authority!==null)return null;
  const issued=await canonicalIssuedAt(db,b,deadline,clock),after=clock();
  if(issued===null||!integer(after,0)||after<now||after>=deadline)return null;
  return [p.ownerId,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,null,null,after,deadline,issued];
 }
 if(!r||typeof r.session!=='string'||typeof r.authority!=='string'||new TextEncoder().encode(r.session).length>4096||new TextEncoder().encode(r.authority).length>4096)return null;
 const after=clock(),a=JSON.parse(r.authority),s=JSON.parse(r.session);if(!integer(after,0)||after<now||after>=deadline||!record(a)||a.authorityEpoch!==b.authorityEpoch)return null;
 const live=deriveOwnerPrincipal(s,a,null,after);
 if(!live||live.ownerId!==p.ownerId||live.sessionId!==p.sessionId||live.issuer!==p.issuer||live.subject!==p.subject||live.csrf!==p.csrf||live.expiresAtMs!==p.expiresAtMs)return null;
 return [p.ownerId,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,r.session,r.authority,after,deadline];
}
const current=`EXISTS(SELECT 1 FROM tx_authority a WHERE a.owner=? AND a.recipient=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.session IS ? AND a.authority IS ? AND a.enabled=1 AND a.reconciled=1 AND ${dbNow}>=? AND ${dbNow}<?)`;
function withCanonical(b:CurrentBinding,guard:Value[],required:AdmissionMode){
 if(!required)return {sql:current,args:[...guard.slice(0,7),earliestDbTime(Number(guard[7])),guard[8]!]};
 const live=canonicalProductivityGuard(b,Number(guard[8]),required==='canonical-only'?Number(guard[9]):undefined);return {sql:current+' AND '+live.sql,args:[...guard.slice(0,7),earliestDbTime(Number(guard[7])),guard[8]!,...live.args]};
}
/** Decode the actual request exactly once with the trusted decoder. Reserve the
 * immutable decoded fingerprint before any execution. An edit of a revision that
 * is no longer current is refused here, before it can leave an open attempt.
 * Caller must pass the same decoded planner (not reparse or accept another
 * command) to the future guarded executor, exactly once. No admission on lost/ambiguous reserve response. */
export async function captureAndAdmit<T extends {input:Input}>(db:AdmissionDatabase,binding:CurrentBinding,request:Request,decode:Decoder<T>,clock:()=>number,deadlineMs?:number,requireCanonical:AdmissionMode=false):Promise<Admission<T>>{
 try{
  const b=structuredClone(binding),r=await decode(b,request);if(!r.ok)return blocked;
  // Real decoder freezes its input and closure. Copy only the minimal fingerprint;
  // no raw command, title, request body, session token or CSRF is stored in ledger.
  const x=r.data.input;if(!Object.isFrozen(r.data)||!Object.isFrozen(x)||!validInput(x)||x.ownerScope!==b.principal.ownerId)return blocked;
  const input=Object.freeze({ownerScope:x.ownerScope,kind:x.kind,id:x.id,operation:x.operation,key:x.key,digest:x.digest,expectedRevision:x.expectedRevision});
  const a=Object.freeze({input,recipientScope:b.recipientScope,authorityEpoch:b.authorityEpoch,recoveryEpoch:b.recoveryEpoch}),key=keyFor(a);
  const guard=await authority(db,b,clock,deadlineMs,requireCanonical);if(!guard)return blocked;
  if(requireCanonical!=='canonical-only'&&typeof guard[5]!=='string')return blocked;
  const captureDigest=requireCanonical==='canonical-only'?await captureCanonicalBindingDigest(a,b,Number(guard[9])):await captureBindingDigest(a,b,String(guard[5])),live=withCanonical(b,guard,requireCanonical);
  const edited=x.id===null?{sql:'',args:[]}:{sql:' AND EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind=? AND id=? AND revision=?)',args:[JSON.stringify([x.ownerScope,x.kind,x.id]),x.ownerScope,x.kind,x.id,x.expectedRevision]};
  const inserted=await changed(db,`INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state)
 SELECT ?,?,?,?,?,?,?,?,?,?,?,?,'open' WHERE ${live.sql} AND ${noBlockingAttempts()} AND NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)${edited.sql} ON CONFLICT DO NOTHING`,
 [key,x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,x.kind,x.id,x.operation,x.key,x.digest,x.expectedRevision,captureDigest,...live.args,x.ownerScope,key,...edited.args]);
  if(!inserted)return blocked;
  const after=clock();if(!integer(after,0)||after<Number(guard[7])||after>=Number(guard[8]))return blocked;
  const admitted=Object.freeze({ok:true as const,decoded:r.data,attempt:a,receiptKey:key,captureBindingDigest:captureDigest,...(requireCanonical==='canonical-only'?{canonicalIssuedAtMs:Number(guard[9])}:{})});
  permits.set(admitted,Object.freeze([...guard]));return admitted;
 }catch{return blocked;}
}
/** Whether this exact edit can never be saved because its item has moved on. True only
 * when nothing was recorded for its key: a revision never goes back, so a late copy of
 * the same request is refused at admission too. An attempt on record stays unresolved. */
export async function supersededEdit(db:AdmissionDatabase,x:Input,recipientScope:string):Promise<boolean>{
 if(x.id===null||x.expectedRevision===null)return false;
 const key=JSON.stringify([x.ownerScope,recipientScope,x.operation,x.key]);
 return (await one(db,'SELECT 1 AS superseded FROM tx_source WHERE source_key=? AND owner=? AND kind=? AND id=? AND revision>? AND NOT EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=?) AND NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)',[JSON.stringify([x.ownerScope,x.kind,x.id]),x.ownerScope,x.kind,x.id,x.expectedRevision,key,key]))?.superseded===1;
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
/** The same canonical-only decision as readAdmission, as one statement for a
 * read-only caller's own transaction. The D1 clock is bounded by the verified
 * request time. Never an execution permit; write admission is unchanged. */
export function canonicalAdmissionRead(b:CurrentBinding,deadline:number):Readonly<{sql:string;args:Value[]}>{
 const owner=b.principal.ownerId,live=canonicalProductivityGuard(b,deadline);
 return {sql:`SELECT 1 AS clear WHERE ${current} AND ${live.sql} AND ${noBlockingAttempts()}`,args:[owner,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,null,null,earliestDbTime(b.requestNowMs),deadline,...live.args,owner]};
}
function fromRow(r:Row,used:0|1=1):CapturedAttempt|null{
 const x={ownerScope:r.owner,kind:r.kind,id:r.target_id,operation:r.operation,key:r.idem_key,digest:r.digest,expectedRevision:r.expected_revision} as Input;
 if(!validInput(x)||!opaque(r.recipient)||!integer(r.authority_epoch)||!integer(r.recovery_epoch)||r.execution_used!==used||!validDigest(r.capture_binding_digest)||r.finality_id!==null||r.finality_digest!==null||!['open','committed'].includes(String(r.state)))return null;
 const a={input:x,recipientScope:r.recipient,authorityEpoch:r.authority_epoch,recoveryEpoch:r.recovery_epoch};return r.receipt_key===keyFor(a)?a:null;
}
/** Core-only: match exact persisted attempt; a missing receipt never clears
 * it. The resolver's read is not sufficient on its own: atomically recheck the
 * receipt bytes/target retention, exact open fingerprint and current authority
 * when transitioning to committed. A committed row supports read-only reconciliation after response loss, only with no blocking owner attempt. Terminal no-effect is a separate signed-proof boundary. */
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
  const x=a.input,d=outcome.receipt,target=JSON.stringify([x.ownerScope,x.kind,d.id]);
  // Transaction writer emits this exact canonical receipt object. Noncanonical
  // stored bytes conservatively keep admission blocked, not a no-effect proof.
  const payload=JSON.stringify({recordKey:receiptKey,digest:x.digest,data:{id:d.id,kind:d.kind,revision:d.revision}});
  const predicate=`receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND kind=? AND target_id IS ? AND operation=? AND idem_key=? AND digest=? AND expected_revision IS ? AND capture_binding_digest=? AND state=? AND execution_used=1 AND finality_id IS NULL AND finality_digest IS NULL AND ${finalLive.sql}
 AND EXISTS(SELECT 1 FROM tx_receipt r JOIN tx_retention t ON t.source_key=r.source_key AND t.owner=r.owner AND t.recipient=r.recipient WHERE r.record_key=? AND r.owner=? AND r.recipient=? AND r.source_key=? AND r.digest=? AND r.payload=? AND t.recovery_epoch=? AND t.allowed=1)`;
  const args:Value[]=[receiptKey,x.ownerScope,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,x.kind,x.id,x.operation,x.key,x.digest,x.expectedRevision,String(r.capture_binding_digest),String(r.state),...finalLive.args,receiptKey,x.ownerScope,a.recipientScope,target,x.digest,payload,a.recoveryEpoch];
  const resolved=r.state==='open'?await changed(db,`UPDATE tx_attempt SET state='committed' WHERE ${predicate} AND ${noBlockingAttempts(true)}`,[...args,x.ownerScope,receiptKey]):
    (await one(db,`SELECT 1 AS committed FROM tx_attempt WHERE ${predicate} AND ${noBlockingAttempts()}`,[...args,x.ownerScope]))?.committed===1;
  if(!resolved)return unknown;const after=clock();return integer(after,0)&&after>=Number(fresh[7])&&after<Number(fresh[8])?outcome:unknown;
 }catch{return unknown;}
}
// Each one costs a digest on every read while a save is open. At most 45 sessions are live at
// once (the owner's 5, and 8 on each of 5 computers), so this covers them all when a raised
// epoch ends them together, and leaves room for a few that were cancelled or signed out.
const ENDED_SESSIONS=50;
/** Closes the one save left open when its own session ended before it finished: revoked,
 * expired, or of an authority epoch that has since been raised. Nothing else could, and it
 * would hold back every later write. The capture digest proves which session made the save,
 * and an ended session never becomes live again. The execution batch requires the save's own
 * epoch to be the current one, so a save of an earlier epoch can no longer be written.
 * Never executed: marked as without effect. The execution batch sets execution_used and writes
 * all its effects in one transaction, and only for an open, unused attempt, so exactly one of
 * the two can happen, and a late batch then writes nothing. Its key stays spent.
 * Executed: the ordinary receipt check, unchanged, records the result that already exists.
 * This is not the signed evidence of productivity-finality and says nothing about a restored
 * database. A save of a live session, or of one that cannot be identified, is left alone. */
export async function settleEndedAttempt(db:AdmissionDatabase,binding:CurrentBinding,clock:()=>number,deadlineMs:number):Promise<boolean>{
 try{
  const b=structuredClone(binding),guard=await authority(db,b,clock,deadlineMs,'canonical-only');if(!guard)return false;
  const live=withCanonical(b,guard,'canonical-only'),owner=b.principal.ownerId;
  const r=await one(db,`SELECT * FROM tx_attempt WHERE owner=? AND recipient=? AND recovery_epoch=? AND state='open' AND kind IN('task','goal') AND ${live.sql}`,[owner,b.recipientScope,b.recoveryEpoch,...live.args]);
  const used=r?.execution_used===1?1:0,a=r&&fromRow(r,used);if(!r||!a)return false;
  const ended=`owner=? AND epoch=? AND (revoked=1 OR expires_at<=${dbNow} OR epoch<?)`,endedArgs=[owner,a.authorityEpoch,b.authorityEpoch];
  const [found]=await db.batch([db.prepare(`SELECT session_id,issuer,subject,issued_at,expires_at FROM auth_session WHERE ${ended} ORDER BY expires_at DESC LIMIT ${ENDED_SESSIONS}`).bind(...endedArgs)]);
  if(found?.success!==true||!Array.isArray(found.results))return false;
  let sessionId:string|null=null;
  for(const s of found.results){
   if(!record(s)||!opaque(s.session_id)||typeof s.issuer!=='string'||typeof s.subject!=='string'||!integer(s.issued_at,0)||!integer(s.expires_at)||s.issued_at>=s.expires_at)continue;
   const maker:CurrentBinding={...b,authorityEpoch:a.authorityEpoch,principal:{...b.principal,sessionId:s.session_id,issuer:s.issuer,subject:s.subject,expiresAtMs:s.expires_at}};
   if(await captureCanonicalBindingDigest(a,maker,s.issued_at)===r.capture_binding_digest){sessionId=s.session_id;break;}
  }
  if(sessionId===null)return false;
  const key=keyFor(a),x=a.input;
  if(used===1)return (await resolveAdmission(db,b,key,clock,deadlineMs,'canonical-only')).status==='committed';
  const bytes=new TextEncoder().encode(JSON.stringify(['pcc-ended-session-no-effect-v1',key,x.digest,r.capture_binding_digest,sessionId]));
  const proof=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  return await changed(db,`UPDATE tx_attempt SET state='no_effect',finality_id=?,finality_digest=? WHERE receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND digest=? AND capture_binding_digest=? AND state='open' AND execution_used=0 AND finality_id IS NULL AND finality_digest IS NULL
 AND NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?) AND EXISTS(SELECT 1 FROM auth_session WHERE session_id=? AND ${ended}) AND ${live.sql}`,
   ['ended-session-'+proof,proof,key,owner,a.recipientScope,a.authorityEpoch,a.recoveryEpoch,x.digest,String(r.capture_binding_digest),key,sessionId,...endedArgs,...live.args]);
 }catch{return false;}
}
