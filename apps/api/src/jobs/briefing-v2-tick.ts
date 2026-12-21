import type {ApplicationContext} from '../core/application';
import type {AdmissionDatabase} from '../core/productivity-admission';
import {canonicalProductivityGuard} from '../core/productivity-canonical-guard';
import {noBlockingAttempts} from '../core/productivity-attempt-integrity';
import type {V2PrimaryDatabase} from '../modules/intelligence/v2-primary-read';
import type {RequestBinding} from '../modules/intelligence/persistent-read';
import {nistReviewBinding,validNistReview} from './briefing-v2-review-binding';
import type {Budget,Quota} from './dispatcher';
import {runHeldNistJob,type HeldNistPlan,type NistCommandCustody,type NistJobOutcome} from './nist-live-job';

export type ScheduledNistReservation=Readonly<{plan:HeldNistPlan;expiresAtMs:number;quota:Quota;reserved:Budget}>;
export interface ScheduledNistCustody extends Omit<NistCommandCustody,'claim'> {
 // One independent durable claim AND debit for the whole acquisition/receipt
 // lifecycle. Choose due work, preserve the exact plan, never perform the GET.
 claimScheduled(binding:RequestBinding,issuedAtMs:number,jobId:string,signal:AbortSignal):Promise<ScheduledNistReservation|null>;
 // Verify original debit, rights and reservation through terminal readback;
 // no new debit, expiry extension or primary-derived independent proof.
 reservationCurrent(binding:RequestBinding,issuedAtMs:number,reservation:ScheduledNistReservation,signal:AbortSignal):Promise<boolean>;
}
export type ScheduledNistOptions=Readonly<{
 db:AdmissionDatabase&V2PrimaryDatabase;verified:ApplicationContext;current:()=>Promise<ApplicationContext|null>;
 custody:ScheduledNistCustody;jobId:string;clock:()=>number;signal:AbortSignal;fetcher:typeof fetch;
}>;
const unavailable=Object.freeze({status:'unresolved' as const});
const int=(v:unknown,min=0):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const dims=['queries','reads','writes','calls'] as const;
const budget=(v:Budget)=>!!v&&dims.every(k=>int(v[k]));
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const identity=(b:ApplicationContext)=>JSON.stringify([b.principal,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
function valid(r:ScheduledNistReservation,b:ApplicationContext,jobId:string,n:number):boolean{
 const p=r?.plan,j=p?.job,x=p?.input,q=r?.quota,c=r?.reserved;
 return !!p&&!!j&&!!x&&!!q&&!!c&&opaque(p.ticket)&&opaque(p.key)&&j.id===jobId&&opaque(j.id)&&int(j.revision,1)&&j.revision<Number.MAX_SAFE_INTEGER&&int(j.fence,1)&&int(j.policyRevision,1)&&int(j.dueMs)&&j.dueMs<=n&&int(j.leaseUntilMs,1)&&n<j.leaseUntilMs&&int(j.deadlineMs,1)&&j.leaseUntilMs<=j.deadlineMs&&p.policy.source==='nist-it'&&p.policy.allowFetch===true&&p.policy.revision===j.policyRevision&&validNistReview(p.review,n)&&x.ownerScope===b.principal.ownerId&&x.recipientScope===b.recipientScope&&x.authorityEpoch===b.authorityEpoch&&x.recoveryEpoch===b.recoveryEpoch&&x.configRevision===b.configRevision&&x.leaseUntilMs===j.leaseUntilMs&&int(x.deadlineMs,1)&&x.deadlineMs<=j.deadlineMs&&int(x.stateRevision,1)&&x.stateRevision<Number.MAX_SAFE_INTEGER&&int(x.mutationEpoch)&&x.mutationEpoch<Number.MAX_SAFE_INTEGER&&int(r.expiresAtMs,1)&&n<r.expiresAtMs&&r.expiresAtMs<=b.scopeExpiresAtMs&&q.freeCapacityVerified===true&&int(q.observedAtMs)&&q.observedAtMs<=n&&int(q.validUntilMs,1)&&n<q.validUntilMs&&q.validUntilMs-q.observedAtMs<=900000&&budget(q.remaining)&&budget(q.schedulerDailyRemaining)&&budget(c)&&c.calls===1&&c.queries>0&&c.reads>0&&c.writes>0&&dims.every(k=>c[k]<=q.remaining[k]&&c[k]<=q.schedulerDailyRemaining[k]);
}
/** Actual one-unit scheduled source runner. The host supplies the due job ID
 * from the independent scheduler. No new route, Cron principal or authority.
 * A positive CAS is an ephemeral execution permit; a durable intent alone is
 * never permission to acquire again. Ambiguity requires original-key recovery. */
export async function dispatchScheduledNistTick(o:ScheduledNistOptions):Promise<NistJobOutcome>{
 const controller=new AbortController(),cancel=()=>controller.abort();
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const b=structuredClone(o.verified),id=identity(b),owner=b.principal.ownerId,recipient=b.recipientScope,start=o.clock();
  if(!int(start)||!opaque(o.jobId)||!opaque(owner)||!opaque(recipient)||b.principal.kind!=='owner'||b.principal.revoked!==false)return unavailable;
  if(o.signal.aborted)return unavailable;o.signal.addEventListener('abort',cancel,{once:true});
  let deadline=Math.min(b.scopeExpiresAtMs,b.principal.expiresAtMs),last=start;
  let saved:ScheduledNistReservation|null=null,scope:RequestBinding|null=null,issued:number|null=null,claimed=false,permitted=false,spent=false;
  const now=()=>{const n=o.clock();if(controller.signal.aborted||!int(n)||n<last||n>=deadline)throw Error('unavailable');last=n;return n;};
  const fresh=async()=>{now();const c=await o.current(),n=now();if(!c||identity(c)!==id||c.requestNowMs<b.requestNowMs||c.requestNowMs>n)throw Error('scope');return c;};
  const arm=()=>{if(timer!==undefined)clearTimeout(timer);timer=setTimeout(cancel,Math.min(2147483647,deadline-now()));};
  arm();
  const currentReservation=async()=>{await fresh();if(!saved||!scope||issued===null||await o.custody.reservationCurrent(structuredClone(scope),issued,structuredClone(saved),controller.signal)!==true)return false;await fresh();return true;};
  const custody:NistCommandCustody={
   async claim(s,i,jobId){
    if(claimed||jobId!==o.jobId)return null;claimed=true;await fresh();
    const raw=await o.custody.claimScheduled(structuredClone(s),i,jobId,controller.signal);await fresh();
    if(!raw)return null;const r=structuredClone(raw);if(!valid(r,b,jobId,now()))return null;
    const p=r.plan,j=p.job,x=p.input;deadline=Math.min(deadline,r.expiresAtMs,r.quota.validUntilMs,j.deadlineMs,j.leaseUntilMs,x.deadlineMs,x.authorityExpiresAtMs,p.review.expiresAtMs,Date.parse(p.policy.validUntil));
    if(!int(deadline,1))return null;arm();
    saved=r;scope=structuredClone(s);issued=i;
    const jobKey=JSON.stringify([owner,recipient,'briefing.v2',j.id]),sourceKey=JSON.stringify([owner,'intelligence-v2','inventory']);
    const review=nistReviewBinding({owner,recipient,jobId:j.id,jobRevision:j.revision,fence:j.fence,authorityEpoch:b.authorityEpoch,recoveryEpoch:b.recoveryEpoch,configRevision:b.configRevision,policyRevision:j.policyRevision},p.review,now());
    const payload=JSON.stringify({kind:'intelligence-v2',jobId:j.id,source:'nist-it',revision:j.revision,fence:j.fence,state:'claimed'});
    const digest=await sha(JSON.stringify(['pcc-briefing-acquisition-ticket-v1',p.ticket]));
    if(!await currentReservation())return null;const g=canonicalProductivityGuard(b,deadline,i);
    const out=await o.db.batch([o.db.prepare(`UPDATE pcc_automation_job SET acquisition_ticket_digest=? WHERE record_key=? AND source_key=? AND occurrence_key IS NULL AND owner=? AND recipient=? AND revision=? AND fence=? AND state='claimed' AND due_ms=? AND lease_until_ms=? AND deadline_ms=? AND policy_revision=? AND payload=? AND review_binding IS ? AND acquisition_ticket_digest IS NULL AND ${dbNow}>=due_ms AND ${dbNow}<? AND ${g.sql} AND EXISTS(SELECT 1 FROM tx_authority a WHERE a.owner=? AND a.recipient=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.mutation_epoch=? AND a.session IS NULL AND a.authority IS NULL AND a.enabled=1 AND a.reconciled=1) AND EXISTS(SELECT 1 FROM tx_source s WHERE s.source_key=? AND s.owner=? AND s.kind='intelligence-v2' AND s.id='inventory' AND s.revision=? AND s.generation IS NULL AND s.payload=?) AND EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=? AND t.owner=? AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1) AND NOT EXISTS(SELECT 1 FROM pcc_automation_run WHERE job_key=?) AND ${noBlockingAttempts()}`).bind(digest,jobKey,sourceKey,owner,recipient,j.revision,j.fence,j.dueMs,j.leaseUntilMs,j.deadlineMs,j.policyRevision,payload,review,deadline,...g.args,owner,recipient,b.authorityEpoch,b.recoveryEpoch,b.configRevision,x.mutationEpoch,sourceKey,owner,x.stateRevision,JSON.stringify({kind:'intelligence-v2',targetId:'inventory',revision:x.stateRevision}),sourceKey,owner,recipient,b.recoveryEpoch,jobKey,owner)]);
    now();if(out.length!==1||out[0]?.success!==true||out[0]?.meta?.changes!==1||!await currentReservation())return null;
    permitted=true;return structuredClone(p);
   },
   async readHeld(s,i,t,signal){return permitted&&await currentReservation()?o.custody.readHeld(s,i,t,signal):null;},
   async retainOriginal(s,i,t,c,signal){return permitted&&await currentReservation()?o.custody.retainOriginal(s,i,t,c,signal):false;},
   async readOriginal(s,i,t,signal){return permitted&&await currentReservation()?o.custody.readOriginal(s,i,t,signal):null;},
   async prove(c,q,signal){return permitted&&await currentReservation()?o.custody.prove(c,q,signal):null;},
   async readAuthority(s,signal){return permitted&&await currentReservation()?o.custody.readAuthority(s,signal):null;}
  };
  // Exactly one transport call; S03's fixed URL/parser and current held capture
  // still control the request. No retry or follow-up acquisition on ambiguity.
  const fetcher:typeof fetch=async(input,init)=>{if(!permitted||spent||!await currentReservation()||spent)throw Error('unavailable');spent=true;return o.fetcher(input,init);};
  return await runHeldNistJob({db:o.db,verified:b,current:fresh,custody,jobId:o.jobId,clock:now,signal:controller.signal,fetcher});
 }catch{return unavailable;}finally{if(timer!==undefined)clearTimeout(timer);o.signal.removeEventListener('abort',cancel);controller.abort();}
}
