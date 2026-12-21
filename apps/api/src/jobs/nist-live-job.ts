// Source-specific live job composition. No route, scheduler, issuer or credentials.
// The sole scheduler invokes this with an independently reserved NIST job.
// No retry of an ambiguous claim, retained command, execution or readback.
import type {ApplicationContext} from '../core/application';
import type {AdmissionDatabase} from '../core/productivity-admission';
import {canonicalIssuedAt,canonicalProductivityGuard} from '../core/productivity-canonical-guard';
import {noBlockingAttempts} from '../core/productivity-attempt-integrity';
import {createIntelligenceV2SharedPort,type RefreshJob,type RefreshCommand,type RefreshReceipt,type IntelligenceV2ProofPort} from '../core/intelligence-v2-shared-admission';
import {prepareHeldReviewedNistRefresh,nistReviewBinding,nistReviewCurrentSQL,type NistReviewIdentity} from './briefing-v2-review-binding';
import type {RefreshInput} from './briefing-v2-effects';
import {createV2PrimaryPort,type V2PrimaryDatabase} from '../modules/intelligence/v2-primary-read';
import {V2_PRIMARY_SELECT} from '../modules/intelligence/v2-primary-query';
import type {RequestBinding} from '../modules/intelligence/persistent-read';
import {createPublicV2ReadStore,type PublicV2Port} from '../modules/intelligence/upstream/v2-projection';
import type {SourcePolicy} from '../modules/intelligence/upstream/public-feeds';

export type HeldNistPlan=Readonly<{
 ticket:string;key:string;job:RefreshJob;review:NistReviewIdentity;captureJson:string;policy:SourcePolicy;
 input:Omit<RefreshInput,'source'|'policyRevision'|'policyValidUntil'|'observedAt'|'row'>;
}>;
export interface NistCommandCustody extends IntelligenceV2ProofPort {
 // Independently retained, single-use acquisition reservation. Null includes
 // unknown ACK, prior reservation or retained command: never re-fetch.
 claim(binding:RequestBinding,issuedAtMs:number,jobId:string,signal:AbortSignal):Promise<HeldNistPlan|null>;
 // Reread original held plan and current rights, scope, fence, policy, inventory
 // and retention independently; no primary-row self-grant.
 readHeld(binding:RequestBinding,issuedAtMs:number,ticket:string,signal:AbortSignal):Promise<HeldNistPlan|null>;
 // Durable atomic transition of the same reservation to exact original command.
 // No duplicate allocation, overwrite, reconstructed original or replay.
 retainOriginal(binding:RequestBinding,issuedAtMs:number,ticket:string,command:RefreshCommand,signal:AbortSignal):Promise<boolean>;
 readOriginal(binding:RequestBinding,issuedAtMs:number,ticket:string,signal:AbortSignal):Promise<RefreshCommand|null>;
 readAuthority:PublicV2Port['readAuthority'];
}
type Options=Readonly<{db:AdmissionDatabase&V2PrimaryDatabase;verified:ApplicationContext;current:()=>Promise<ApplicationContext|null>;custody:NistCommandCustody;jobId:string;clock:()=>number;signal:AbortSignal;fetcher:typeof fetch}>;
export type NistJobOutcome=Readonly<{status:'verified';receipt:RefreshReceipt}>|Readonly<{status:'unresolved'}>;
const unavailable=Object.freeze({status:'unresolved' as const});
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const binding=(c:ApplicationContext):RequestBinding=>{if(c.principal.revoked!==false)throw Error('UNAVAILABLE');return {principal:{kind:c.principal.kind,ownerId:c.principal.ownerId,sessionId:c.principal.sessionId,issuer:c.principal.issuer,subject:c.principal.subject,expiresAtMs:c.principal.expiresAtMs,revoked:false},recipientScope:c.recipientScope,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,scopeExpiresAtMs:c.scopeExpiresAtMs,requestNowMs:c.requestNowMs};};
const identity=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
const firstParty=(raw:string)=>{try{const u=new URL(raw);return u.protocol==='https:'&&u.hostname==='www.nist.gov'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&u.href===raw&&/^\/news-events\/news\/\d{4}\/(?:0[1-9]|1[0-2])\/[a-z0-9][a-z0-9-]{0,179}$/.test(u.pathname);}catch{return false;}};
export async function runHeldNistJob(options:Options):Promise<NistJobOutcome>{
 try{
  const {db,custody,current,jobId,clock,signal,fetcher}=options,b=structuredClone(options.verified),scope=binding(b);
  let deadline=Math.min(b.scopeExpiresAtMs,b.principal.expiresAtMs),last=b.requestNowMs;
  const now=()=>{const n=clock();if(signal.aborted||!Number.isSafeInteger(n)||n<last||n>=deadline)throw Error('UNAVAILABLE');last=n;return n;};
  const fresh=async()=>{now();const c=await current(),n=now();if(!c||identity(c)!==identity(b)||c.requestNowMs<b.requestNowMs||c.requestNowMs>n)throw Error('UNAVAILABLE');return c;};
  if(!opaque(jobId)||b.principal.kind!=='owner'||b.principal.revoked!==false)return unavailable;
  await fresh();const issued=await canonicalIssuedAt(db,b,deadline,now);if(issued===null)return unavailable;await fresh();
  const raw=await custody.claim(structuredClone(scope),issued,jobId,signal);await fresh();
  if(!raw)return unavailable;
  const p=structuredClone(raw),j=p.job,x=p.input;
  if(!opaque(p.ticket)||!opaque(p.key)||j.id!==jobId||p.policy.source!=='nist-it'||p.policy.allowFetch!==true||p.policy.revision!==j.policyRevision||x.ownerScope!==scope.principal.ownerId||x.recipientScope!==scope.recipientScope||x.authorityEpoch!==scope.authorityEpoch||x.recoveryEpoch!==scope.recoveryEpoch||x.configRevision!==scope.configRevision||j.leaseUntilMs!==x.leaseUntilMs||j.deadlineMs<x.deadlineMs||!Number.isSafeInteger(j.dueMs)||j.dueMs<0||j.dueMs>now())return unavailable;
  deadline=Math.min(deadline,j.deadlineMs,j.leaseUntilMs,x.deadlineMs,x.authorityExpiresAtMs,p.review.expiresAtMs,Date.parse(p.policy.validUntil));
  if(!Number.isSafeInteger(deadline))return unavailable;now();
  const s={owner:x.ownerScope,recipient:x.recipientScope,jobId:j.id,jobRevision:j.revision,fence:j.fence,authorityEpoch:x.authorityEpoch,recoveryEpoch:x.recoveryEpoch,configRevision:x.configRevision,policyRevision:j.policyRevision};
  const reviewMirror=nistReviewBinding(s,p.review,now()),jobKey=JSON.stringify([s.owner,s.recipient,'briefing.v2',j.id]),sourceKey=JSON.stringify([s.owner,'intelligence-v2','inventory']);
  const jobPayload=JSON.stringify({kind:'intelligence-v2',jobId:j.id,source:'nist-it',revision:j.revision,fence:j.fence,state:'claimed'});
  const planBytes=JSON.stringify(p);
  const primaryCurrent=async()=>{
   await fresh();const g=canonicalProductivityGuard(b,deadline,issued);
   const sql="SELECT 1 AS ok WHERE "+g.sql+" AND "+nistReviewCurrentSQL+" AND EXISTS(SELECT 1 FROM pcc_automation_job WHERE record_key=? AND source_key=? AND occurrence_key IS NULL AND owner=? AND recipient=? AND revision=? AND state='claimed' AND fence=? AND lease_until_ms=? AND due_ms=? AND deadline_ms=? AND policy_revision=? AND payload=?) AND EXISTS(SELECT 1 FROM tx_authority WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND session IS NULL AND authority IS NULL AND mutation_epoch=? AND enabled=1 AND reconciled=1) AND EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1) AND EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind='intelligence-v2' AND id='inventory' AND revision=? AND generation IS NULL AND payload=?) AND "+noBlockingAttempts();
   const args=[...g.args,jobKey,reviewMirror,jobKey,sourceKey,s.owner,s.recipient,j.revision,j.fence,j.leaseUntilMs,j.dueMs,j.deadlineMs,j.policyRevision,jobPayload,s.owner,s.recipient,s.authorityEpoch,s.recoveryEpoch,s.configRevision,x.mutationEpoch,sourceKey,s.owner,s.recipient,s.recoveryEpoch,sourceKey,s.owner,x.stateRevision,JSON.stringify({kind:'intelligence-v2',targetId:'inventory',revision:x.stateRevision}),s.owner];
   const rows=await db.batch([db.prepare(sql).bind(...args)]);await fresh();
   const r=rows[0];return rows.length===1&&r?.success===true&&Array.isArray(r.results)&&r.results.length===1&&JSON.stringify(r.results[0])==='{"ok":1}';
  };
  const readCurrent=async()=>{
   await fresh();const held=await custody.readHeld(structuredClone(scope),issued,p.ticket,signal);await fresh();
   if(!held||JSON.stringify(held)!==planBytes||!await primaryCurrent())return null;
   return {binding:reviewMirror,captureJson:p.captureJson};
  };
  const candidate=await prepareHeldReviewedNistRefresh(s,p.review,p.captureJson,p.policy,x.expectedPriorDigest,deadline,j.leaseUntilMs,readCurrent,now,signal,fetcher,firstParty);
  if(!candidate)return unavailable;await fresh();
  const command:RefreshCommand={key:p.key,job:j,input:{...x,source:'nist-it',policyRevision:p.policy.revision,policyValidUntil:p.policy.validUntil,observedAt:candidate.observedAt,row:{key:'nist-it',digest:candidate.candidateDigest,snapshotJson:candidate.snapshotJson}},candidate,review:p.review};
  // Independently validate and retain the actual acquired original command
  // before any primary execution. Ambiguous retention is never replayed.
  const commandBytes=JSON.stringify(command);
  if(!await primaryCurrent()||await custody.retainOriginal(structuredClone(scope),issued,p.ticket,structuredClone(command),signal)!==true)return unavailable;
  await fresh();const retained=await custody.readOriginal(structuredClone(scope),issued,p.ticket,signal);await fresh();
  if(!retained||JSON.stringify(retained)!==commandBytes||!await primaryCurrent())return unavailable;
  const receipt=await createIntelligenceV2SharedPort(db,b,custody,current,now,signal,'canonical-only').execute(retained);
  if(!receipt||receipt.source!=='nist-it'||receipt.digest!==candidate.candidateDigest||receipt.revision!==x.stateRevision+1||receipt.sourceRevision!==p.policy.revision||receipt.jobKey!==jobKey||receipt.jobRevision!==j.revision+1||receipt.fence!==j.fence||receipt.epoch!==x.mutationEpoch+1)return unavailable;
  const readScope=binding(await fresh());
  const store=createPublicV2ReadStore(createV2PrimaryPort(db,V2_PRIMARY_SELECT,custody.readAuthority.bind(custody),now),readScope,signal,now);
  const verified=await store.readVerified(s.owner);
  if(!verified||verified.admission.stateRevision!==receipt.revision||!verified.admission.news.some(n=>n.source==='nist-it'&&n.acquisition==='feed'&&n.digest===receipt.digest&&n.policy.revision===receipt.sourceRevision)||!await store.recheckCurrent())return unavailable;
  const projectedAt=now();await fresh();if(!store.validAt(now(),projectedAt))return unavailable;
  return {status:'verified',receipt};
 }catch{return unavailable;}
}
