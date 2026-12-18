import {checkReviewedNistV2Refresh} from '../modules/intelligence/upstream/v2-projection';
import type {SourcePolicy} from '../modules/intelligence/upstream/public-feeds';
// Independent review mirror comparison only; never issue or renew authority here.
export type NistReviewIdentity=Readonly<{id:string;captureDigest:string;expiresAtMs:number;rights:true}>;
type Scope=Readonly<{owner:string;recipient:string;jobId:string;jobRevision:number;fence:number;authorityEpoch:number;recoveryEpoch:number;configRevision:number;policyRevision:number}>;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const hex=(v:unknown):v is string=>typeof v==='string'&&v.length===64&&!/[^a-f0-9]/.test(v);
export function validNistReview(x:unknown,now:number):x is NistReviewIdentity{
 if(!x||typeof x!=='object'||Array.isArray(x))return false;
 const r=x as Record<string,unknown>;
 return Object.keys(r).length===4&&['id','captureDigest','expiresAtMs','rights'].every(k=>Object.hasOwn(r,k))&&opaque(r.id)&&hex(r.captureDigest)&&positive(r.expiresAtMs)&&Number.isSafeInteger(now)&&now>=0&&r.expiresAtMs>now&&r.rights===true;
}
export function nistReviewBinding(s:Scope,r:NistReviewIdentity,now:number):string{
 if(!validNistReview(r,now)||![s.owner,s.recipient,s.jobId].every(opaque)||![s.jobRevision,s.fence,s.authorityEpoch,s.recoveryEpoch,s.configRevision,s.policyRevision].every(positive)||s.jobRevision>=Number.MAX_SAFE_INTEGER)throw Error('UNAVAILABLE');
 return JSON.stringify(['pcc-nist-review-v1',s.owner,s.recipient,s.jobId,s.jobRevision,s.fence,s.authorityEpoch,s.recoveryEpoch,s.configRevision,s.policyRevision,r.id,r.captureDigest,r.expiresAtMs,1]);
}
// Exact primary job mirror, read inside the same batch as reserve/effect/terminal.
// Null is revocation. Only the independent issuer may write this column.
// Two binds, fixed SQL, no caller-provided identifiers. DB clock closes the await gap.
export const nistReviewCurrentSQL="EXISTS(SELECT 1 FROM pcc_automation_job j WHERE j.record_key=? AND j.review_binding IS ? AND CASE WHEN json_valid(j.review_binding) THEN json_extract(j.review_binding,'$[12]')>(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER)) ELSE 0 END)";

// Check the exact capture bytes from the independent proof, never a capture built
// from the candidate. The issuer hashes UTF-8 JSON.stringify(capture) once; the
// same bytes and digest must be bound at acquisition and every admission phase.
// This verifies content only, not issuance or transactional rights invalidation.
export async function checkNistReviewCandidate(candidate:unknown,policy:SourcePolicy,prior:string|null,identity:unknown,captureJson:unknown,clock:()=>number):ReturnType<typeof checkReviewedNistV2Refresh>{try{
 const review=structuredClone(identity),c=structuredClone(candidate),p=structuredClone(policy),start=clock();
 if(!validNistReview(review,start)||typeof captureJson!=='string'||captureJson.length>8192||/[\p{Cs}]/u.test(captureJson))return null;
 const bytes=new TextEncoder().encode(captureJson);if(bytes.length>8192)return null;
 const capture=JSON.parse(captureJson);if(!capture||typeof capture!=='object'||Array.isArray(capture)||JSON.stringify(capture)!==captureJson||typeof capture.validUntil!=='string'||!Number.isFinite(Date.parse(capture.validUntil))||review.expiresAtMs>Date.parse(capture.validUntil))return null;
 let last=start;const current=()=>{const n=clock();if(n<last||!validNistReview(review,n))throw Error('UNAVAILABLE');last=n;return n;};
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');current();if(digest!==review.captureDigest)return null;
 const checked=await checkReviewedNistV2Refresh(c,p,prior,capture,current);current();return checked;
 }catch{return null;}}
