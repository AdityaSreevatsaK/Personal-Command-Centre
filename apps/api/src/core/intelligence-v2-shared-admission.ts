import {checkNistReviewCandidate,validNistReview,nistReviewBinding,nistReviewCurrentSQL,type NistReviewIdentity} from '../jobs/briefing-v2-review-binding';
import {intelligenceV2CurrentEventEvidence,intelligenceV2NextEventAbsent} from '../jobs/briefing-v2-event-integrity';
// S08 allocated actual shared variant. No route, production grant or independent
// authority issuer. S01 owns common schema and job/run discriminant migration.
import type {ApplicationContext} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import {canonicalProductivityGuard,canonicalIssuedAt} from './productivity-canonical-guard';
import {noBlockingAttempts,validDigest} from './productivity-attempt-integrity';
import {deriveOwnerPrincipal} from '../security/session-guard';
import {prepareBriefingV2Transition,type RefreshTransition} from '../jobs/briefing-v2-transition';
import type {RefreshInput} from '../jobs/briefing-v2-effects';
import {checkPublicV2Refresh,type V2Admission} from '../modules/intelligence/upstream/v2-projection';
import type {SourcePolicy} from '../modules/intelligence/upstream/public-feeds';
const OP='REFRESH:intelligence:v2', KIND='intelligence-v2', ID='inventory';
type Value=string|number|null;
type Predicate=Readonly<{sql:string;args:readonly Value[]}>;
type Source=RefreshInput['source'];
export type RefreshJob=Readonly<{id:string;revision:number;fence:number;dueMs:number;leaseUntilMs:number;deadlineMs:number;policyRevision:number}>;
export type RefreshCommand=Readonly<{key:string;job:RefreshJob;input:RefreshInput;candidate:unknown;review:NistReviewIdentity|null}>;
export type RefreshReceipt=Readonly<{revision:number;source:Source;sourceRevision:number;digest:string;transitionDigest:string;jobKey:string;jobRevision:number;fence:number;epoch:number;completedMs:number;captureDigest:string;runFailed:boolean}>;
export type RefreshProofQuery=Readonly<{phase:'plan'|'reserve'|'execute'|'receipt';bindingKey:string;commandDigest:string;key:string;job:RefreshJob;review:NistReviewIdentity|null;effectDigest:string|null;transitionDigest:string|null;captureDigest:string|null;receipt:RefreshReceipt|null}>;
export type RefreshProof=Readonly<{queryKey:string;policyId:string;observedAtMs:number;expiresAtMs:number;before:V2Admission;next:V2Admission;policy:SourcePolicy;review:NistReviewIdentity|null;reviewCaptureJson:string|null;nextRecognised:boolean}>;
export interface IntelligenceV2ProofPort{
 // A trusted independent policy/fence/retention and full inventory authority.
 // For receipt, independently verify the exact durable original capture, run and
 // receipt and recognise independently approved next admission. Never echo query
 // or derive authority from the primary snapshot. No default implementation.
 prove(binding:ApplicationContext,query:RefreshProofQuery,signal:AbortSignal):Promise<RefreshProof|null>;
}
export interface IntelligenceV2SharedPort {
 execute(command:RefreshCommand):Promise<RefreshReceipt|null>;
 reconcile(command:RefreshCommand):Promise<RefreshReceipt|null>;
}
const int=(x:unknown,min=0):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,k:readonly string[])=>obj(x)&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const enc=new TextEncoder(),sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
function canonical(x:unknown,depth=0):string{
 if(depth>20)throw Error('depth');
 if(x===null||typeof x==='boolean'||typeof x==='string')return JSON.stringify(x);
 if(typeof x==='number'&&Number.isSafeInteger(x)&&!Object.is(x,-0))return JSON.stringify(x);
 if(Array.isArray(x)){if(x.length>128||Object.keys(x).length!==x.length)throw Error('array');return '['+x.map(v=>canonical(v,depth+1)).join(',')+']';}
 if(!obj(x)||Object.getPrototypeOf(x)!==Object.prototype||Object.keys(x).length>64)throw Error('object');
 return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k],depth+1)).join(',')+'}';
}
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
export const refreshProofQueryKey=(q:RefreshProofQuery):string=>canonical(q);
const pred=(sql:string,args:readonly Value[]=[]):Predicate=>({sql,args});
function all(...p:Predicate[]):Predicate{if(!p.length)return pred('1');if(p.length===1)return p[0]!;const n=Math.floor(p.length/2),l=all(...p.slice(0,n)),r=all(...p.slice(n));return pred('('+l.sql+') AND ('+r.sql+')',[...l.args,...r.args]);}
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const identity=(b:ApplicationContext)=>JSON.stringify([b.principal,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
const meta=(revision:number)=>JSON.stringify({kind:KIND,targetId:ID,revision});
const event=(revision:number)=>JSON.stringify({kind:KIND,operation:OP,revision});
const validJob=(j:RefreshJob)=>exact(j,['id','revision','fence','dueMs','leaseUntilMs','deadlineMs','policyRevision'])&&opaque(j.id)&&int(j.revision,1)&&j.revision<Number.MAX_SAFE_INTEGER&&int(j.fence,1)&&int(j.dueMs)&&int(j.leaseUntilMs,1)&&int(j.deadlineMs,1)&&j.dueMs<j.deadlineMs&&j.leaseUntilMs<=j.deadlineMs&&int(j.policyRevision,1);
const jobPayload=(j:RefreshJob,s:Source,state:'claimed'|'completed')=>JSON.stringify({kind:KIND,jobId:j.id,source:s,revision:j.revision+(state==='completed'?1:0),fence:j.fence,state});
type Mirror=Readonly<{session:string|null;authority:string|null;epoch:number;issuedAtMs?:number}>;
type Active=Readonly<{command:RefreshCommand;commandDigest:string;jobKey:string;recordKey:string;transition:RefreshTransition;proof:RefreshProof;reviewBinding:string|null}>;
export function createIntelligenceV2SharedPort(db:AdmissionDatabase,verified:ApplicationContext,proofPort:IntelligenceV2ProofPort,current:()=>Promise<ApplicationContext|null>,clock:()=>number,signal:AbortSignal,mode:'legacy-mirror'|'canonical-only'='legacy-mirror'):IntelligenceV2SharedPort {
 if(mode!=='legacy-mirror'&&mode!=='canonical-only')throw Error('UNAVAILABLE');
 const canonicalOnly=mode==='canonical-only';
 const b=structuredClone(verified),owner=b.principal.ownerId,recipient=b.recipientScope,sourceKey=JSON.stringify([owner,KIND,ID]);
 let deadline=Math.min(b.scopeExpiresAtMs,b.principal.expiresAtMs),last=b.requestNowMs,policyId:string|null=null,spent=false,canonicalIssuedAtMs:number|null=null;
 const now=()=>{const n=clock();if(signal.aborted||!int(n)||n<last||n>=deadline)throw Error('UNAVAILABLE');last=n;return n;};
 const narrow=(n:number)=>{if(!int(n,1))throw Error('UNAVAILABLE');deadline=Math.min(deadline,n);now();};
 async function fresh(){now();const c=await current(),n=now();if(!c||identity(c)!==identity(b)||c.requestNowMs<b.requestNowMs||c.requestNowMs>n)throw Error('UNAVAILABLE');}
 const stmt=(sql:string,args:readonly Value[]=[])=>{if(args.length>100||enc.encode(sql).length>100000)throw Error('D1_BOUND');return db.prepare(sql).bind(...args);};
 async function one(sql:string,args:readonly Value[]=[]){const r=await db.batch([stmt(sql,args)]);now();const x=r[0];if(r.length!==1||x?.success!==true||!Array.isArray(x.results)||x.results.length!==1||!obj(x.results[0]))throw Error('UNAVAILABLE');return x.results[0];}
 async function checked(p:Predicate){if((await one('SELECT 1 AS ok WHERE '+p.sql,p.args)).ok!==1)throw Error('UNAVAILABLE');}
 async function mirror():Promise<Mirror>{
  // Explicit hosted mode: never select a raw session/authority mirror. Pin
  // canonical non-secret session issuance and retain the same independent
  // proof, retention, receipt and mutation-epoch predicates.
  if(canonicalOnly){
   const r=await one('SELECT mutation_epoch FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND session IS NULL AND authority IS NULL AND enabled=1 AND reconciled=1',[owner,recipient,b.authorityEpoch,b.recoveryEpoch,b.configRevision]);
   if(!int(r.mutation_epoch)||r.mutation_epoch>=Number.MAX_SAFE_INTEGER)throw Error('UNAVAILABLE');
   const issued=await canonicalIssuedAt(db,b,deadline,now);now();
   if(issued===null||(canonicalIssuedAtMs!==null&&issued!==canonicalIssuedAtMs))throw Error('UNAVAILABLE');
   if(canonicalIssuedAtMs===null){
    canonicalIssuedAtMs=issued;
    bindingKey=JSON.stringify(['pcc-v2-core-proof-canonical-v1',owner,recipient,b.principal.sessionId,b.principal.issuer,b.principal.subject,b.principal.expiresAtMs,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs,issued]);
   }
   return {session:null,authority:null,epoch:r.mutation_epoch,issuedAtMs:issued};
  }
  const r=await one('SELECT session,authority,mutation_epoch FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1',[owner,recipient,b.authorityEpoch,b.recoveryEpoch,b.configRevision]);
  if(typeof r.session!=='string'||typeof r.authority!=='string'||enc.encode(r.session).length>4096||enc.encode(r.authority).length>4096||!int(r.mutation_epoch)||r.mutation_epoch>=Number.MAX_SAFE_INTEGER)throw Error('UNAVAILABLE');
  const a=JSON.parse(r.authority),p=b.principal,live=deriveOwnerPrincipal(JSON.parse(r.session),a,null,now());
  if(!live||a.authorityEpoch!==b.authorityEpoch||live.ownerId!==p.ownerId||live.sessionId!==p.sessionId||live.issuer!==p.issuer||live.subject!==p.subject||live.csrf!==p.csrf||live.expiresAtMs!==p.expiresAtMs)throw Error('UNAVAILABLE');
  return {session:r.session,authority:r.authority,epoch:r.mutation_epoch};
 }
 const reviewAt=(a:Active)=>a.reviewBinding===null?pred('1'):pred(nistReviewCurrentSQL,[a.jobKey,a.reviewBinding]);
 const base=(m:Mirror,a:Active,epoch=m.epoch)=>all(reviewAt(a),canonicalProductivityGuard(b,deadline,m.issuedAtMs),pred('EXISTS(SELECT 1 FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND session IS ? AND authority IS ? AND mutation_epoch=? AND enabled=1 AND reconciled=1)',[owner,recipient,b.authorityEpoch,b.recoveryEpoch,b.configRevision,m.session,m.authority,epoch]),pred('EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1)',[sourceKey,owner,recipient,b.recoveryEpoch]));
 const sourceAt=(revision:number)=>pred("EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind='intelligence-v2' AND id='inventory' AND revision=? AND generation IS NULL AND payload=?)",[sourceKey,owner,revision,meta(revision)]);
 const clear=()=>pred(noBlockingAttempts(),[owner]);
 const noOthers=(a:Active)=>pred(noBlockingAttempts(true),[owner,a.recordKey]);
 const absent=(a:Active)=>pred('NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?) AND NOT EXISTS(SELECT 1 FROM pcc_automation_run WHERE job_key=?)',[a.recordKey,a.jobKey]);
 let bindingKey=JSON.stringify(['pcc-v2-core-proof-v1',owner,recipient,b.principal.sessionId,b.principal.issuer,b.principal.subject,b.principal.expiresAtMs,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
 const attemptAt=(a:Active,capture:string,state:'open'|'committed',used:0|1)=>pred("EXISTS(SELECT 1 FROM tx_attempt WHERE receipt_key=? AND owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND kind='intelligence-v2' AND target_id='inventory' AND operation='REFRESH:intelligence:v2' AND idem_key=? AND digest=? AND expected_revision=? AND capture_binding_digest=? AND state=? AND execution_used=? AND finality_id IS NULL AND finality_digest IS NULL AND scheduled_capture IS NULL AND scheduled_settlement IS NULL)",[a.recordKey,owner,recipient,b.authorityEpoch,b.recoveryEpoch,a.command.key,a.commandDigest,a.command.input.stateRevision,capture,state,used]);
 const jobAt=(a:Active,state:'claimed'|'completed')=>{const j=a.command.job;return pred('EXISTS(SELECT 1 FROM pcc_automation_job WHERE record_key=? AND source_key=? AND occurrence_key IS NULL AND owner=? AND recipient=? AND revision=? AND state=? AND fence=? AND lease_until_ms IS ? AND due_ms=? AND deadline_ms=? AND policy_revision=? AND payload=?)',[a.jobKey,sourceKey,owner,recipient,j.revision+(state==='completed'?1:0),state,j.fence,state==='completed'?null:j.leaseUntilMs,j.dueMs,j.deadlineMs,j.policyRevision,jobPayload(j,a.command.input.source,state)]);};
 const receiptPayload=(a:Active,r:RefreshReceipt)=>JSON.stringify({recordKey:a.recordKey,digest:a.commandDigest,data:r});
 const receiptAt=(a:Active,r:RefreshReceipt)=>pred('EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=? AND owner=? AND recipient=? AND source_key=? AND digest=? AND payload=?)',[a.recordKey,owner,recipient,sourceKey,a.commandDigest,receiptPayload(a,r)]);
 const runAt=(a:Active,r:RefreshReceipt)=>pred("EXISTS(SELECT 1 FROM pcc_automation_run WHERE job_key=? AND occurrence_key IS NULL AND owner=? AND recipient=? AND receipt_id=? AND completed_ms=? AND safe_code='SOURCE_REFRESHED')",[a.jobKey,owner,recipient,a.command.key,r.completedMs]);
 const eventAt=(r:RefreshReceipt)=>pred(intelligenceV2CurrentEventEvidence,[r.epoch,event(r.revision),owner,sourceKey,r.revision]);
 const nextEventAbsent=(a:Active)=>{const x=a.command.input;return pred(intelligenceV2NextEventAbsent,[owner,sourceKey,a.transition.effects.stateRevision,owner,x.mutationEpoch+1,owner,x.mutationEpoch+1]);};
 const receiptData=(a:Active,captureDigest:string,completedMs:number):RefreshReceipt=>{const x=a.command.input;return {revision:a.transition.effects.stateRevision,source:x.source,sourceRevision:x.policyRevision,digest:x.row.digest,transitionDigest:a.transition.transitionDigest,jobKey:a.jobKey,jobRevision:a.command.job.revision+1,fence:a.command.job.fence,epoch:x.mutationEpoch+1,completedMs,captureDigest,runFailed:a.transition.proposed.runFailed};};
 function matchesCandidate(checked:Awaited<ReturnType<typeof checkPublicV2Refresh>>,x:RefreshInput):boolean{return !!checked&&checked.row.key===x.source&&checked.row.digest===x.row.digest&&checked.row.snapshotJson===x.row.snapshotJson&&checked.policyRevision===x.policyRevision&&checked.observedAt===x.observedAt&&checked.expectedPriorDigest===x.expectedPriorDigest;}
 async function approve(phase:RefreshProofQuery['phase'],c:RefreshCommand,digest:string,t:RefreshTransition|null,capture:string|null,r:RefreshReceipt|null):Promise<RefreshProof>{
  await fresh();const q:RefreshProofQuery={phase,bindingKey,commandDigest:digest,key:c.key,job:structuredClone(c.job),review:structuredClone(c.review),effectDigest:t?.effects.bindingDigest??null,transitionDigest:t?.transitionDigest??null,captureDigest:capture,receipt:r?structuredClone(r):null};
  const queryKey=refreshProofQueryKey(q),start=now(),raw=structuredClone(await proofPort.prove(structuredClone(b),structuredClone(q),signal)),end=now();
  if(!raw||!exact(raw,['queryKey','policyId','observedAtMs','expiresAtMs','before','next','policy','review','reviewCaptureJson','nextRecognised'])||raw.queryKey!==queryKey||!equal(raw.review,c.review)||!opaque(raw.policyId)||!int(raw.observedAtMs)||raw.observedAtMs<start||raw.observedAtMs>end||!int(raw.expiresAtMs,1)||raw.expiresAtMs<=end||raw.expiresAtMs>b.scopeExpiresAtMs||(policyId!==null&&raw.policyId!==policyId)||typeof raw.nextRecognised!=='boolean'||(phase!=='plan'&&raw.nextRecognised!==(phase==='receipt')))throw Error('UNAVAILABLE');
  policyId=raw.policyId;narrow(raw.expiresAtMs);const p=raw;
  // The independent proof must carry the original capture bytes, not merely an
  // echoed review identity. Recheck at plan/reserve/execute/both receipt phases.
  if(c.input.source==='nist-it'){
   const checked=await checkNistReviewCandidate(c.candidate,p.policy,c.input.expectedPriorDigest,p.review,p.reviewCaptureJson,now);
   if(!matchesCandidate(checked,c.input))throw Error('UNAVAILABLE');
  }else if(p.reviewCaptureJson!==null)throw Error('UNAVAILABLE');
  if(t&&(!equal(t.before,p.before)||!equal(t.proposed,p.next)||!equal(t.proposed.news.find(n=>n.source===c.input.source)?.policy??null,p.policy)))throw Error('UNAVAILABLE');await fresh();return p;
 }
 async function plan(raw:RefreshCommand):Promise<Active>{
  if(spent)throw Error('UNAVAILABLE');spent=true;const c=structuredClone(raw),x=c.input,j=c.job,n=now();
  if(!exact(c,['key','job','input','candidate','review'])||!opaque(c.key)||!validJob(j)||j.dueMs>n||j.policyRevision!==x.policyRevision||j.leaseUntilMs!==x.leaseUntilMs||j.deadlineMs<x.deadlineMs||x.ownerScope!==owner||x.recipientScope!==recipient||x.authorityEpoch!==b.authorityEpoch||x.recoveryEpoch!==b.recoveryEpoch||x.configRevision!==b.configRevision||!int(x.stateRevision,1)||!int(x.mutationEpoch)||x.mutationEpoch>=Number.MAX_SAFE_INTEGER)throw Error('UNAVAILABLE');
  narrow(Math.min(j.leaseUntilMs,j.deadlineMs,x.deadlineMs,x.authorityExpiresAtMs));
  let reviewBinding:string|null=null;
  if(x.source==='nist-it'){
   if(!validNistReview(c.review,now()))throw Error('UNAVAILABLE');
   narrow(c.review.expiresAtMs);
   reviewBinding=nistReviewBinding({owner,recipient,jobId:j.id,jobRevision:j.revision,fence:j.fence,authorityEpoch:b.authorityEpoch,recoveryEpoch:b.recoveryEpoch,configRevision:b.configRevision,policyRevision:j.policyRevision},c.review,now());
  }else if(c.review!==null)throw Error('UNAVAILABLE');
  const bytes=canonical(['pcc-v2-refresh-command-v1',c]);if(enc.encode(bytes).length>131072)throw Error('UNAVAILABLE');const digest=await sha(bytes);
  // Bind issuance before the independent issuer sees the first proof query.
  if(canonicalOnly){await fresh();await mirror();}
  const proof=await approve('plan',c,digest,null,null,null);
  // The real S03 candidate checker, not just the structural cache effect validator.
  // NIST has already passed the reviewed-content check inside approve('plan').
  if(x.source!=='nist-it'&&!matchesCandidate(await checkPublicV2Refresh(c.candidate,proof.policy,x.expectedPriorDigest,new Date(now()).toISOString()),x))throw Error('UNAVAILABLE');
  const t=await prepareBriefingV2Transition(x,proof.before,proof.policy,now);
  if(!t||!equal(t.before,proof.before)||!equal(t.proposed,proof.next))throw Error('UNAVAILABLE');
  narrow(t.effects.deadlineMs);
  return {command:c,commandDigest:digest,jobKey:JSON.stringify([owner,recipient,'briefing.v2',j.id]),recordKey:JSON.stringify([owner,recipient,OP,c.key]),transition:t,proof,reviewBinding};
 }
 const guard=(id:1|2|3|4,p:Predicate)=>stmt('INSERT INTO tx_batch_guard(id,ok) VALUES('+id+',CASE WHEN ('+p.sql+') THEN 1 ELSE 0 END)',p.args);
 async function terminal(a:Active,capture:string,r:RefreshReceipt,state:'open'|'committed'):Promise<RefreshReceipt|null>{
  // Verify actual durable primary bytes BEFORE asking the independent authority
  // to recognise the next inventory. This primary check is not the proof itself.
  const initial=await mirror();if(initial.epoch!==r.epoch)return null;
  const p2=all(attemptAt(a,capture,state,1),receiptAt(a,r),runAt(a,r),jobAt(a,'completed'),eventAt(r),noOthers(a));
  await checked(all(base(initial,a),a.transition.effects.after,sourceAt(r.revision)));await checked(p2);
  const proof=await approve('receipt',a.command,a.commandDigest,a.transition,capture,r);
  if(!equal(proof.policy,a.proof.policy))return null;
  // Both independent receipt approvals are required before releasing an open
  // attempt. A denial, expiry or changed policy at the final proof leaves it held.
  const finalProof=await approve('receipt',a.command,a.commandDigest,a.transition,capture,r);
  if(!equal(finalProof.policy,a.proof.policy))return null;
  const m=await mirror();if(m.epoch!==r.epoch)return null;await fresh();
  const p1=all(base(m,a),a.transition.effects.after,sourceAt(r.revision));
  // Split the two fixed predicates into guarded statements to stay within D1 bind cap.
  // CAS itself rechecks both via independently verified read and same-statement
  // canonical/epoch/receipt/job/run predicates; full domain exactness is checked in CAS.
  if(state==='open'){
   const batch=[guard(1,all(pred('NOT EXISTS(SELECT 1 FROM tx_batch_guard WHERE id IN(1,2,3,4))'),p1)),guard(3,p2),
    stmt("UPDATE tx_attempt SET state='committed' WHERE receipt_key=? AND state='open' AND execution_used=1",[a.recordKey]),
    guard(4,all(attemptAt(a,capture,'committed',1),receiptAt(a,r),runAt(a,r),jobAt(a,'completed'),eventAt(r),clear())),
    guard(2,p1),stmt('DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)')];
   const out=await db.batch(batch);now();if(out.length!==batch.length||!out.every(x=>x.success===true)||out[2]?.meta?.changes!==1)return null;
  }else{await checked(p1);await checked(p2);}
  // Post-CAS checks acknowledge durable finality only; no required independent
  // proof is deferred until after barrier release. A late/unknown ACK is withheld.
  const finalMirror=await mirror();if(finalMirror.epoch!==r.epoch)return null;
  const finalPredicates=[all(base(finalMirror,a),a.transition.effects.after,sourceAt(r.revision)),all(attemptAt(a,capture,'committed',1),receiptAt(a,r),runAt(a,r),jobAt(a,'completed'),eventAt(r),clear())];
  const finalRows=await db.batch(finalPredicates.map(p=>stmt('SELECT 1 AS ok WHERE '+p.sql,p.args)));now();if(finalRows.length!==2||!finalRows.every(x=>x.success===true&&Array.isArray(x.results)&&x.results.length===1&&obj(x.results[0])&&x.results[0].ok===1))return null;
  await fresh();return structuredClone(r);
 }
 async function execute(raw:RefreshCommand):Promise<RefreshReceipt|null>{try{
  const a=await plan(raw),x=a.command.input,j=a.command.job,m=await mirror();if(m.epoch!==x.mutationEpoch||a.proof.nextRecognised)return null;
  const reserved=await approve('reserve',a.command,a.commandDigest,a.transition,null,null);if(!equal(reserved.policy,a.proof.policy))return null;
  const capture=await sha(JSON.stringify(['pcc-v2-held-capture-v1',bindingKey,a.recordKey,a.commandDigest,a.jobKey,j.fence,j.revision,a.transition.effects.bindingDigest,a.transition.transitionDigest,reserved.policyId,deadline]));await fresh();
  // All original reservation predicates remain within one atomic D1 batch.
  // Isolate the expensive owner-wide history check from the inventory predicates.
  const reserve=all(base(m,a),sourceAt(x.stateRevision),jobAt(a,'claimed'),absent(a),nextEventAbsent(a),a.transition.effects.before);
  const reservation=[guard(1,pred('NOT EXISTS(SELECT 1 FROM tx_batch_guard WHERE id IN(1,2,3,4))')),guard(3,clear()),guard(2,reserve),
   stmt("INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,expected_revision,capture_binding_digest,state) SELECT ?,?,?,?,?,'intelligence-v2','inventory','REFRESH:intelligence:v2',?,?,?,?,'open' WHERE (SELECT count(*) FROM tx_batch_guard WHERE id IN(1,2,3) AND ok=1)=3 ON CONFLICT DO NOTHING",[a.recordKey,owner,recipient,b.authorityEpoch,b.recoveryEpoch,a.command.key,a.commandDigest,x.stateRevision,capture]),
   guard(4,attemptAt(a,capture,'open',0)),stmt('DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)')];
  const reservationOut=await db.batch(reservation);now();if(reservationOut.length!==reservation.length||!reservationOut.every(v=>v.success===true)||reservationOut[3]?.meta?.changes!==1)return null;
  const completedMs=now(),r=receiptData(a,capture,completedMs),p=await approve('execute',a.command,a.commandDigest,a.transition,capture,r);if(!equal(p.policy,a.proof.policy))return null;await fresh();
  const before=all(base(m,a),sourceAt(x.stateRevision),jobAt(a,'claimed'),a.transition.effects.before,pred('NOT EXISTS(SELECT 1 FROM tx_batch_guard WHERE id IN(1,2,3,4))'));
  const held=all(attemptAt(a,capture,'open',0),noOthers(a),absent(a),nextEventAbsent(a));
  const after=all(base(m,a,r.epoch),sourceAt(r.revision),a.transition.effects.after);
  const effects=[
   guard(1,before),guard(3,held),
   ...a.transition.effects.effects.map(e=>stmt(e.sql,e.args)),
   stmt("UPDATE tx_attempt SET execution_used=1 WHERE receipt_key=? AND state='open' AND execution_used=0",[a.recordKey]),
   stmt("UPDATE tx_source SET revision=?,payload=? WHERE source_key=? AND owner=? AND kind='intelligence-v2' AND id='inventory' AND revision=?",[r.revision,meta(r.revision),sourceKey,owner,x.stateRevision]),
   stmt("UPDATE pcc_automation_job SET revision=?,state='completed',lease_until_ms=NULL,payload=? WHERE record_key=? AND state='claimed' AND revision=? AND fence=?",[j.revision+1,jobPayload(j,x.source,'completed'),a.jobKey,j.revision,j.fence]),
   stmt("INSERT INTO pcc_automation_run(job_key,occurrence_key,owner,recipient,receipt_id,completed_ms,safe_code) VALUES(?,NULL,?,?,?,?,'SOURCE_REFRESHED')",[a.jobKey,owner,recipient,a.command.key,r.completedMs]),
   stmt('INSERT INTO tx_receipt(record_key,owner,recipient,source_key,digest,payload) VALUES(?,?,?,?,?,?)',[a.recordKey,owner,recipient,sourceKey,a.commandDigest,receiptPayload(a,r)]),
   stmt('INSERT INTO tx_event(owner,epoch,source_key,payload) VALUES(?,?,?,?)',[owner,r.epoch,sourceKey,event(r.revision)]),
   stmt('INSERT INTO tx_outbox(owner,epoch,source_key) VALUES(?,?,?)',[owner,r.epoch,sourceKey]),
   stmt('UPDATE tx_authority SET mutation_epoch=? WHERE owner=? AND mutation_epoch=?',[r.epoch,owner,m.epoch]),
   guard(4,all(attemptAt(a,capture,'open',1),receiptAt(a,r),runAt(a,r),jobAt(a,'completed'),eventAt(r),noOthers(a))),guard(2,after),stmt('DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)')];
  const out=await db.batch(effects);now();if(out.length!==effects.length||!out.every(v=>v.success===true))return null;
  return await terminal(a,capture,r,'open');
 }catch{return null;}}
 async function reconcile(raw:RefreshCommand):Promise<RefreshReceipt|null>{try{
  // Exact original command from trusted retained job. No resend, reserve or domain
  // mutation. Expired/rotated capture or a subsequent inventory/epoch change
  // needs independently authorised historical recovery; never infer old finality.
  const a=await plan(raw),row=await one("SELECT t.capture_binding_digest,t.state,r.payload FROM tx_attempt t JOIN tx_receipt r ON r.record_key=t.receipt_key AND r.owner=t.owner AND r.recipient=t.recipient AND r.digest=t.digest WHERE t.receipt_key=? AND t.owner=? AND t.recipient=? AND t.authority_epoch=? AND t.recovery_epoch=? AND t.kind='intelligence-v2' AND t.operation='REFRESH:intelligence:v2' AND t.target_id='inventory' AND t.idem_key=? AND t.expected_revision=? AND t.digest=? AND t.execution_used=1 AND t.state IN('open','committed') AND r.source_key=?",[a.recordKey,owner,recipient,b.authorityEpoch,b.recoveryEpoch,a.command.key,a.command.input.stateRevision,a.commandDigest,sourceKey]);
  if(!validDigest(row.capture_binding_digest)||(row.state!=='open'&&row.state!=='committed')||typeof row.payload!=='string'||enc.encode(row.payload).length>4096)return null;
  const p=JSON.parse(row.payload);if(!exact(p,['recordKey','digest','data'])||!obj(p.data)||!int(p.data.completedMs)||p.data.completedMs<a.command.job.dueMs||p.data.completedMs>=deadline)return null;
  const r=receiptData(a,row.capture_binding_digest,p.data.completedMs);if(row.payload!==receiptPayload(a,r))return null;
  return await terminal(a,row.capture_binding_digest,r,row.state);
 }catch{return null;}}
 return Object.freeze({execute,reconcile});
}
