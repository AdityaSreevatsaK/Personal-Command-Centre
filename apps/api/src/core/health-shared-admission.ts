// Explicit shared health mutation boundary. No provider, default authority or production mount.
// The synthetic SQL scope mirror is not an independent policy/receipt witness.
// Every domain effect uses the existing owner-wide tx_attempt/receipt/event/outbox/epoch.
import type {ApplicationContext} from './application';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {readAdmission,type AdmissionDatabase} from './productivity-admission';
import {noBlockingAttempts,validDigest} from './productivity-attempt-integrity';
import {readAuthorityReceipt,type Row,type Value,type Statement} from './productivity-d1-batch';
import {deriveOwnerPrincipal} from '../security/session-guard';
import {createHealthPersistence,type HealthAdmission} from '../modules/health/storage';
import type {CapturedManualHealth,Grant,Receipt} from '../modules/health/service';
import {date,metric,opaque,type Metric} from '../modules/health/domain';

export type HealthAttempt=Readonly<{profileId:string;day:string;metric:Metric;expected:number|null;key:string;digest:string}>;
export type HealthProofQuery=Readonly<{phase:'reserve'|'execute'|'receipt';bindingKey:string;attempt:HealthAttempt;captureDigest:string|null}>;
export type HealthProof=Readonly<{bindingKey:string;policyId:string;observedAtMs:number;expiresAtMs:number}>;
export interface HealthProofPort {
 // Independent exact target/revision/consent/retention and original receipt witness.
 // Never implement this as an echo of the request or a read of the primary ledger.
 prove(binding:ApplicationContext,grant:Grant,query:HealthProofQuery,signal:AbortSignal):Promise<HealthProof|null>;
}
type Current=()=>Promise<ApplicationContext|null>;
export type ConfirmedHealthReceipt=Readonly<{receipt:Receipt;deadlineMs:number}>;
type Resolution=Readonly<{kind:'clear'|'unresolved'}>|Readonly<{kind:'committed';attempt:HealthAttempt;receipt:Receipt}>;
export type ConfirmedHealthResolution=Readonly<{resolution:Resolution;deadlineMs:number}>;
type Predicate=Readonly<{sql:string;args:readonly Value[]}>;
type Held=Readonly<{binding:ApplicationContext;grant:Grant;attempt:HealthAttempt;proof:HealthProof;authority:Row;deadline:number;sourceKey:string;targetId:string;receiptKey:string;epoch:number}>;
const OP='PUT:health:manual';
const nowSQL="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const int=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const obj=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,fields:readonly string[]):v is Record<string,unknown>=>obj(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
const validAttempt=(a:unknown):a is HealthAttempt=>exact(a,['profileId','day','metric','expected','key','digest'])&&opaque(a.profileId)&&date(a.day)&&metric(a.metric)&&opaque(a.key)&&validDigest(a.digest)&&(a.expected===null||(int(a.expected)&&a.expected<Number.MAX_SAFE_INTEGER));
const target=(a:HealthAttempt)=>JSON.stringify([a.profileId,a.day,a.metric]);
const source=(owner:string,a:HealthAttempt)=>JSON.stringify([owner,'health',a.profileId,a.day,a.metric]);
const receiptKey=(b:ApplicationContext,a:HealthAttempt)=>JSON.stringify([b.principal.ownerId,b.recipientScope,OP,a.key]);
const data=(a:HealthAttempt):Receipt=>Object.freeze({profileId:a.profileId,date:a.day,metric:a.metric,revision:(a.expected??0)+1});
const metadata=(a:HealthAttempt,revision:number)=>JSON.stringify({kind:'health',targetId:target(a),revision});
const payload=(key:string,a:HealthAttempt)=>JSON.stringify({recordKey:key,digest:a.digest,data:data(a)});
const identity=(b:ApplicationContext)=>JSON.stringify([b.principal,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
const pred=(sql:string,args:readonly Value[]=[]):Predicate=>({sql,args});
function all(...parts:Predicate[]):Predicate {
 // Balanced conjunctions preserve the D1 expression-depth correction.
 if(!parts.length)return pred('1');
 if(parts.length===1)return parts[0]!;
 const middle=Math.floor(parts.length/2),a=all(...parts.slice(0,middle)),b=all(...parts.slice(middle));
 return pred('('+a.sql+') AND ('+b.sql+')',[...a.args,...b.args]);
}
const bind=(db:AdmissionDatabase,p:Predicate)=>db.prepare(p.sql).bind(...p.args);
const stmt=(db:AdmissionDatabase,sql:string,args:readonly Value[]=[])=>bind(db,pred(sql,args));
async function one(db:AdmissionDatabase,sql:string,args:readonly Value[]):Promise<Record<string,unknown>|null>{
 const r=await db.batch([stmt(db,sql,args)]),x=r[0];return r.length===1&&x?.success===true&&Array.isArray(x.results)&&x.results.length===1&&obj(x.results[0])?x.results[0]:null;
}
async function changed(db:AdmissionDatabase,sql:string,args:readonly Value[]):Promise<boolean>{
 const r=await db.batch([stmt(db,sql,args)]);return r.length===1&&r[0]?.success===true&&r[0].meta?.changes===1;
}
const hash=async(x:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),v=>v.toString(16).padStart(2,'0')).join('');
export function healthProofKey(b:ApplicationContext,g:Grant,a:HealthAttempt,phase:HealthProofQuery['phase'],captureDigest:string|null):string{
 return JSON.stringify(['pcc-health-proof-v1',phase,b.principal.ownerId,b.recipientScope,b.principal.sessionId,b.principal.issuer,b.principal.subject,b.principal.expiresAtMs,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs,g.authorityVersion,g.expiresAtMs,g.today,a.profileId,a.day,a.metric,a.expected,a.key,a.digest,captureDigest]);
}
export const healthCaptureDigest=(bindingKey:string,proof:HealthProof)=>hash(JSON.stringify(['pcc-health-capture-v1',bindingKey,proof.policyId,proof.expiresAtMs]));
async function fresh(b:ApplicationContext,current:Current,clock:()=>number,signal:AbortSignal,deadline:number):Promise<boolean>{
 if(signal.aborted)return false;const c=await current(),now=clock();return !!c&&!signal.aborted&&int(now,0)&&now>=b.requestNowMs&&now<deadline&&identity(c)===identity(b)&&c.requestNowMs>=b.requestNowMs&&c.requestNowMs<=now;
}
function validGrant(b:ApplicationContext,g:Grant,a:HealthAttempt,now:number){
 return b.principal.kind==='owner'&&b.principal.revoked===false&&opaque(b.principal.ownerId)&&opaque(b.principal.sessionId)&&opaque(b.recipientScope)&&int(b.authorityEpoch)&&int(b.recoveryEpoch)&&int(b.configRevision)&&int(b.scopeExpiresAtMs)&&b.scopeExpiresAtMs<=b.principal.expiresAtMs&&int(b.requestNowMs,0)&&now>=b.requestNowMs&&now<b.scopeExpiresAtMs&&g.ownerId===b.principal.ownerId&&g.profileId===a.profileId&&g.sessionId===b.principal.sessionId&&int(g.authorityVersion)&&g.today===a.day&&g.readAllowed===true&&g.writeAllowed===true&&int(g.expiresAtMs)&&g.expiresAtMs<=b.scopeExpiresAtMs&&now<g.expiresAtMs;
}
async function acquire(db:AdmissionDatabase,b:ApplicationContext,g:Grant,a:HealthAttempt,phase:HealthProofQuery['phase'],captureDigest:string|null,port:HealthProofPort,current:Current,clock:()=>number,signal:AbortSignal,limit:number):Promise<Held|null>{
 const start=clock(),max=Math.min(b.scopeExpiresAtMs,g.expiresAtMs,limit);
 if(!validAttempt(a)||!int(start,0)||!validGrant(b,g,a,start)||start>=max||!await fresh(b,current,clock,signal,max))return null;
 const key=healthProofKey(b,g,a,phase,captureDigest),query=Object.freeze({phase,bindingKey:key,attempt:a,captureDigest});
 const before=clock(),raw=await port.prove(b,g,query,signal),after=clock();
 if(!exact(raw,['bindingKey','policyId','observedAtMs','expiresAtMs'])||raw.bindingKey!==key||!opaque(raw.policyId)||!int(raw.observedAtMs,0)||raw.observedAtMs<before||raw.observedAtMs>after||!int(raw.expiresAtMs)||raw.expiresAtMs>max||raw.expiresAtMs<=after)return null;
 const proof:HealthProof=Object.freeze({bindingKey:key,policyId:raw.policyId,observedAtMs:raw.observedAtMs,expiresAtMs:raw.expiresAtMs}),deadline=proof.expiresAtMs;
 const owner=b.principal.ownerId,rk=receiptKey(b,a),{authority}=await readAuthorityReceipt(db,owner,rk);
 if(!authority||authority.owner!==owner||authority.recipient!==b.recipientScope||authority.authority_epoch!==b.authorityEpoch||authority.recovery_epoch!==b.recoveryEpoch||authority.config_revision!==b.configRevision||authority.enabled!==1||authority.reconciled!==1||!int(authority.mutation_epoch,0)||authority.mutation_epoch>=Number.MAX_SAFE_INTEGER||typeof authority.session!=='string'||typeof authority.authority!=='string'||new TextEncoder().encode(authority.session).length>4096||new TextEncoder().encode(authority.authority).length>4096)return null;
 const session=JSON.parse(authority.session),authorityBytes=JSON.parse(authority.authority);
 if(!obj(authorityBytes)||authorityBytes.authorityEpoch!==b.authorityEpoch||!obj(session)||session.authorityEpoch!==b.authorityEpoch)return null;
 const live=deriveOwnerPrincipal(session,authorityBytes,null,clock()),p=b.principal;
 if(!live||live.ownerId!==p.ownerId||live.sessionId!==p.sessionId||live.issuer!==p.issuer||live.subject!==p.subject||live.csrf!==p.csrf||live.expiresAtMs!==p.expiresAtMs||!await fresh(b,current,clock,signal,deadline))return null;
 return Object.freeze({binding:b,grant:g,attempt:a,proof,authority,deadline,sourceKey:source(owner,a),targetId:target(a),receiptKey:rk,epoch:authority.mutation_epoch});
}
// Independent proof renewal narrows, never extends, the reserved deadline.
async function renew(h:Held,phase:'execute'|'receipt',digest:string,port:HealthProofPort,current:Current,clock:()=>number,signal:AbortSignal):Promise<Held|null>{
 const b=h.binding,g=h.grant,a=h.attempt;
 if(!await fresh(b,current,clock,signal,h.deadline))return null;
 const key=healthProofKey(b,g,a,phase,digest),query=Object.freeze({phase,bindingKey:key,attempt:a,captureDigest:digest});
 const start=clock(),raw=await port.prove(b,g,query,signal),end=clock();
 if(!exact(raw,['bindingKey','policyId','observedAtMs','expiresAtMs'])||raw.bindingKey!==key||raw.policyId!==h.proof.policyId||!int(raw.observedAtMs,0)||raw.observedAtMs<start||raw.observedAtMs>end||!int(raw.expiresAtMs)||raw.expiresAtMs<=end||signal.aborted)return null;
 const deadline=Math.min(h.deadline,raw.expiresAtMs);
 if(!await fresh(b,current,clock,signal,deadline))return null;
 return Object.freeze({...h,deadline,proof:Object.freeze({bindingKey:key,policyId:raw.policyId,observedAtMs:raw.observedAtMs,expiresAtMs:deadline})});
}
// Fixed, same-statement primary predicates. health_write_scope is a synthetic
// authority mirror; the separately supplied proof must remain independently valid.
function base(h:Held,epoch:number):Predicate{
 const b=h.binding,g=h.grant,a=h.attempt,owner=b.principal.ownerId;
 return all(canonicalProductivityGuard(b,h.deadline),
 pred('EXISTS(SELECT 1 FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND session IS ? AND authority IS ? AND mutation_epoch=? AND enabled=1 AND reconciled=1)',[owner,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,h.authority.session!,h.authority.authority!,epoch]),
 pred('EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1)',[h.sourceKey,owner,b.recipientScope,b.recoveryEpoch]),
 pred('EXISTS(SELECT 1 FROM health_write_scope WHERE owner_id=? AND recipient=? AND profile_id=? AND local_date=? AND metric=? AND profile_version=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND policy_id=? AND enabled=1 AND expires_at>=? AND '+nowSQL+'<expires_at)',[owner,b.recipientScope,a.profileId,a.day,a.metric,g.authorityVersion,b.authorityEpoch,b.recoveryEpoch,b.configRevision,h.proof.policyId,h.deadline]));
}
function sourceAt(h:Held,revision:number|null):Predicate{
 if(revision===null)return pred('NOT EXISTS(SELECT 1 FROM tx_source WHERE source_key=? OR (owner=? AND kind=\'health\' AND id=?))',[h.sourceKey,h.binding.principal.ownerId,h.targetId]);
 return pred('EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind=\'health\' AND id=? AND revision=? AND generation IS NULL AND payload=?)',[h.sourceKey,h.binding.principal.ownerId,h.targetId,revision,metadata(h.attempt,revision)]);
}
function receiptEvidence(h:Held):Predicate{
 const a=h.attempt,b=h.binding,rev=data(a).revision;
 return all(pred('EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=? AND owner=? AND recipient=? AND source_key=? AND digest=? AND payload=?)',[h.receiptKey,b.principal.ownerId,b.recipientScope,h.sourceKey,a.digest,payload(h.receiptKey,a)]),
 pred('EXISTS(SELECT 1 FROM health_receipt WHERE owner_id=? AND profile_id=? AND local_date=? AND metric=? AND request_key=? AND digest=? AND revision=?)',[b.principal.ownerId,a.profileId,a.day,a.metric,a.key,a.digest,rev]));
}
function attemptAt(h:Held,digest:string,originalEpoch:number,state:'open'|'committed',used:0|1):Predicate{
 const b=h.binding,a=h.attempt;
 return pred('EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND kind=\'health\' AND target_id=? AND operation=? AND idem_key=? AND digest=? AND expected_revision IS ? AND capture_binding_digest=? AND state=? AND execution_used=? AND finality_id IS NULL AND finality_digest IS NULL AND scheduled_capture IS NULL AND scheduled_settlement IS NULL)',[h.receiptKey,b.principal.ownerId,b.recipientScope,originalEpoch,b.recoveryEpoch,h.targetId,OP,a.key,a.digest,a.expected,digest,state,used]);
}
const noOthers=(h:Held)=>pred(noBlockingAttempts(true),[h.binding.principal.ownerId,h.receiptKey]);
function guard(db:AdmissionDatabase,id:3|4,p:Predicate):Statement{return stmt(db,'INSERT INTO tx_batch_guard(id,ok) VALUES('+id+',CASE WHEN ('+p.sql+') THEN 1 ELSE 0 END)',p.args);}
function observationAt(h:Held):Predicate{
 const a=h.attempt,keys=[h.binding.principal.ownerId,a.profileId,a.day,a.metric];
 return a.expected===null?pred('NOT EXISTS(SELECT 1 FROM health_observation WHERE owner_id=? AND profile_id=? AND local_date=? AND metric=?)',keys):pred('EXISTS(SELECT 1 FROM health_observation WHERE owner_id=? AND profile_id=? AND local_date=? AND metric=? AND revision=? AND source=\'manual\')',[...keys,a.expected]);
}
const noDomainReceipt=(h:Held)=>pred('NOT EXISTS(SELECT 1 FROM health_receipt WHERE owner_id=? AND profile_id=? AND local_date=? AND metric=? AND request_key=?)',[h.binding.principal.ownerId,h.attempt.profileId,h.attempt.day,h.attempt.metric,h.attempt.key]);

/** Exact positive receipt resolution. Missing, expired or contradictory evidence
 * leaves the owner-wide barrier held; never retries a command or infers no effect.
 * The current independent proof must identify the original capture and receipt. */
export async function resolveHealthReceipt(db:AdmissionDatabase,binding:ApplicationContext,grant:Grant,attempt:HealthAttempt,port:HealthProofPort,current:Current,clock:()=>number,signal:AbortSignal,limit=binding.scopeExpiresAtMs):Promise<ConfirmedHealthReceipt|null>{
 try{
 const b=structuredClone(binding),g=Object.freeze(structuredClone(grant)),a=Object.freeze(structuredClone(attempt)),deadline=Math.min(limit,b.scopeExpiresAtMs,g.expiresAtMs);
 if(!validAttempt(a)||!validGrant(b,g,a,clock())||!await fresh(b,current,clock,signal,deadline))return null;
 const rk=receiptKey(b,a),c=canonicalProductivityGuard(b,deadline);
 const row=await one(db,'SELECT authority_epoch,capture_binding_digest,state FROM tx_attempt WHERE receipt_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND authority_epoch<=? AND kind=\'health\' AND target_id=? AND operation=? AND idem_key=? AND digest=? AND expected_revision IS ? AND execution_used=1 AND state IN(\'open\',\'committed\') AND finality_id IS NULL AND finality_digest IS NULL AND scheduled_capture IS NULL AND scheduled_settlement IS NULL AND ('+c.sql+')',[rk,b.principal.ownerId,b.recipientScope,b.recoveryEpoch,b.authorityEpoch,target(a),OP,a.key,a.digest,a.expected,...c.args]);
 if(!row||!int(row.authority_epoch)||!validDigest(row.capture_binding_digest)||(row.state!=='open'&&row.state!=='committed'))return null;
 const initial=await acquire(db,b,g,a,'receipt',row.capture_binding_digest,port,current,clock,signal,deadline);if(!initial)return null;
 const h=await renew(initial,'receipt',row.capture_binding_digest,port,current,clock,signal);if(!h)return null;
 const currentSource=pred('EXISTS(SELECT 1 FROM tx_source s JOIN health_observation o ON o.owner_id=s.owner AND o.profile_id=? AND o.local_date=? AND o.metric=? AND o.revision=s.revision WHERE s.source_key=? AND s.owner=? AND s.kind=\'health\' AND s.id=? AND s.revision>=? AND s.generation IS NULL AND s.payload=json_object(\'kind\',\'health\',\'targetId\',s.id,\'revision\',s.revision) AND o.source=\'manual\')',[a.profileId,a.day,a.metric,h.sourceKey,b.principal.ownerId,h.targetId,data(a).revision]);
 const evidence=all(base(h,h.epoch),receiptEvidence(h),currentSource,noOthers(h));
 const original=row.authority_epoch,digest=row.capture_binding_digest;
 if(row.state==='open'){
 const hold=all(attemptAt(h,digest,original,'open',1),evidence);
 if(!await changed(db,'UPDATE tx_attempt SET state=\'committed\' WHERE receipt_key=? AND ('+hold.sql+')',[rk,...hold.args]))return null;
 }
 const final=all(base(h,h.epoch),attemptAt(h,digest,original,'committed',1),receiptEvidence(h),currentSource,pred(noBlockingAttempts(),[b.principal.ownerId]));
 const confirmed=await one(db,'SELECT 1 AS ok WHERE '+final.sql,final.args);
 if(confirmed?.ok!==1||!await fresh(b,current,clock,signal,h.deadline))return null;
 // A valid terminal CAS settles the attempt; later scope loss suppresses acknowledgement, not committed evidence.
 return Object.freeze({receipt:data(a),deadlineMs:h.deadline});
 }catch{return null;}
}

/** Bind the original captured planner once to the same ledger and real domain
 * storage batch. No alternative executor, raw measurement in shared metadata,
 * automatic retry, generic task/goal cast or caller-supplied SQL. */
export async function executeCapturedHealth(db:AdmissionDatabase,binding:ApplicationContext,capture:CapturedManualHealth,port:HealthProofPort,current:Current,clock:()=>number,signal:AbortSignal):Promise<ConfirmedHealthReceipt|null>{
 try{
 if(!Object.isFrozen(capture)||!Object.isFrozen(capture.input)||!Object.isFrozen(capture.input.grant)||typeof capture.plan!=='function')return null;
 const b=structuredClone(binding),i=capture.input,g=i.grant,a:HealthAttempt=Object.freeze({profileId:g.profileId,day:i.day,metric:i.metric,expected:i.expected,key:i.key,digest:i.digest});
 if(!validAttempt(a))return null;
 const reserved=await acquire(db,b,g,a,'reserve',null,port,current,clock,signal,b.scopeExpiresAtMs);if(!reserved)return null;
 let h:Held=reserved;
 const digest=await healthCaptureDigest(h.proof.bindingKey,h.proof),owner=b.principal.ownerId,rev=data(a).revision,epoch=h.epoch+1;
 const reserve=all(base(h,h.epoch),sourceAt(h,a.expected),observationAt(h),noDomainReceipt(h),pred(noBlockingAttempts(),[owner]),pred('NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)',[h.receiptKey]));
 if(!await changed(db,'INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state) SELECT ?,?,?,?,?,\'health\',?,?,?,?,?,?,\'open\' WHERE '+reserve.sql+' ON CONFLICT DO NOTHING',[h.receiptKey,owner,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,h.targetId,OP,a.key,a.digest,a.expected,digest,...reserve.args]))return null;
 if(!await fresh(b,current,clock,signal,h.deadline))return null;
 const build=(h:Held)=>{
 const open=attemptAt(h,digest,b.authorityEpoch,'open',0),used=attemptAt(h,digest,b.authorityEpoch,'open',1);
 const event=JSON.stringify({kind:'health',operation:'manual',revision:rev});
 const effects:Statement[]=[
 guard(db,3,all(open,noOthers(h))),
 stmt(db,'UPDATE tx_attempt SET execution_used=1 WHERE receipt_key=? AND execution_used=0 AND state=\'open\'',[h.receiptKey]),
 a.expected===null?stmt(db,'INSERT INTO tx_source(source_key,owner,kind,id,revision,generation,payload) VALUES(?,?,\'health\',?,?,NULL,?)',[h.sourceKey,owner,h.targetId,rev,metadata(a,rev)]):stmt(db,'UPDATE tx_source SET revision=?,payload=? WHERE source_key=? AND owner=? AND kind=\'health\' AND id=? AND revision=?',[rev,metadata(a,rev),h.sourceKey,owner,h.targetId,a.expected]),
 stmt(db,'INSERT INTO tx_receipt(record_key,owner,recipient,source_key,digest,payload) VALUES(?,?,?,?,?,?)',[h.receiptKey,owner,b.recipientScope,h.sourceKey,a.digest,payload(h.receiptKey,a)]),
 stmt(db,'INSERT INTO tx_event(owner,epoch,source_key,payload) VALUES(?,?,?,?)',[owner,epoch,h.sourceKey,event]),
 stmt(db,'INSERT INTO tx_outbox(owner,epoch,source_key) VALUES(?,?,?)',[owner,epoch,h.sourceKey]),
 stmt(db,'UPDATE tx_authority SET mutation_epoch=? WHERE owner=? AND mutation_epoch=?',[epoch,owner,h.epoch]),
 guard(db,4,used)
 ];
 const after=all(base(h,epoch),used,sourceAt(h,rev),receiptEvidence(h),pred('EXISTS(SELECT 1 FROM tx_event WHERE owner=? AND epoch=? AND source_key=? AND payload=?)',[owner,epoch,h.sourceKey,event]),pred('EXISTS(SELECT 1 FROM tx_outbox WHERE owner=? AND epoch=? AND source_key=?)',[owner,epoch,h.sourceKey]),noOthers(h));
 return Object.freeze({before:base(h,h.epoch),execute:all(open,sourceAt(h,a.expected),noOthers(h),pred('NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)',[h.receiptKey])),replay:pred('0'),after,effects:Object.freeze(effects)});
 };
 let spent=false,renewed=false;
 const admission:HealthAdmission={grant:async()=>null,prepare:async(candidate,mode,command)=>{
 if(spent||mode!=='write'||candidate!==g||command!==i)return null;spent=true;
 if(!await fresh(b,current,clock,signal,h.deadline))return null;
 return build(h);
 },refresh:async(candidate,command)=>{
 if(!spent||renewed||candidate!==g||command!==i)return null;renewed=true;
 const next=await renew(h,'execute',digest,port,current,clock,signal);if(!next)return null;
 h=next;return build(h);
 }};
 const result=await createHealthPersistence(db,admission).commit(i,capture.plan);
 if(!renewed||!result.ok||JSON.stringify(result.data)!==JSON.stringify(data(a))||!await fresh(b,current,clock,signal,h.deadline))return null;
 // Keep the open used=1 barrier until exact current receipt proof is confirmed.
 return await resolveHealthReceipt(db,b,g,a,port,current,clock,signal,h.deadline);
 }catch{return null;}
}

/** Trusted status only: scope and owner-wide barrier must both be current.
 * No client identity, no attempt discovery or no-effect assertion. */
export async function healthOwnerBarrier(db:AdmissionDatabase,b:ApplicationContext,current:Current,clock:()=>number,signal:AbortSignal,deadline=b.scopeExpiresAtMs):Promise<'clear'|'held'>{
 try{return await fresh(b,current,clock,signal,deadline)&&await readAdmission(db,b,clock,deadline,true)==='clear'&&await fresh(b,current,clock,signal,deadline)?'clear':'held';}catch{return 'held';}
}

/** Reload recovery only. A null client attempt never authorises arbitrary
 * discovery or clears a different domain's barrier. Only an exact retained
 * health receipt in this current profile can settle an already used attempt. */
export async function reconcileHealth(db:AdmissionDatabase,b:ApplicationContext,g:Grant,a:HealthAttempt|null,port:HealthProofPort,current:Current,clock:()=>number,signal:AbortSignal):Promise<ConfirmedHealthResolution>{
 const limit=Math.min(b.scopeExpiresAtMs,g.expiresAtMs);
 const unresolved:ConfirmedHealthResolution=Object.freeze({resolution:Object.freeze({kind:'unresolved'} as const),deadlineMs:limit});
 const clear=(deadlineMs:number):ConfirmedHealthResolution=>Object.freeze({resolution:Object.freeze({kind:'clear'} as const),deadlineMs});
 try{
 if(a!==null){
 const receipt=await resolveHealthReceipt(db,b,g,a,port,current,clock,signal,limit);
 return receipt?Object.freeze({resolution:Object.freeze({kind:'committed' as const,attempt:Object.freeze(structuredClone(a)),receipt:receipt.receipt}),deadlineMs:receipt.deadlineMs}):unresolved;
 }
 if(g.ownerId!==b.principal.ownerId||g.sessionId!==b.principal.sessionId||g.readAllowed!==true||g.writeAllowed!==true||!opaque(g.profileId)||!await fresh(b,current,clock,signal,limit))return unresolved;
 if(await healthOwnerBarrier(db,b,current,clock,signal,limit)==='clear')return clear(limit);
 const c=canonicalProductivityGuard(b,limit),row=await one(db,'SELECT target_id,expected_revision,idem_key,digest FROM tx_attempt WHERE owner=? AND recipient=? AND recovery_epoch=? AND authority_epoch<=? AND kind=\'health\' AND operation=? AND state=\'open\' AND execution_used=1 AND ('+c.sql+')',[b.principal.ownerId,b.recipientScope,b.recoveryEpoch,b.authorityEpoch,OP,...c.args]);
 if(!row||typeof row.target_id!=='string'||row.target_id.length>512)return unresolved;
 const t:unknown=JSON.parse(row.target_id);
 if(!Array.isArray(t)||t.length!==3||t[0]!==g.profileId||t[1]!==g.today||JSON.stringify(t)!==row.target_id)return unresolved;
 const pending={profileId:t[0],day:t[1],metric:t[2],expected:row.expected_revision,key:row.idem_key,digest:row.digest};
 if(!validAttempt(pending))return unresolved;
 const receipt=await resolveHealthReceipt(db,b,g,pending,port,current,clock,signal,limit);
 return receipt&&await healthOwnerBarrier(db,b,current,clock,signal,Math.min(limit,receipt.deadlineMs))==='clear'?clear(Math.min(limit,receipt.deadlineMs)):unresolved;
 }catch{return unresolved;}
}
