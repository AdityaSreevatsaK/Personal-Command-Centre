import {prepareBriefingV2Effects,type RefreshInput,type RefreshEffects} from './briefing-v2-effects';
import type {V2Admission} from '../modules/intelligence/upstream/v2-projection';
import type {SourcePolicy} from '../modules/intelligence/upstream/public-feeds';
// This is an internal settlement proposal, NOT independent authority or a receipt.
// Core must supply the previously verified admission and S03-checked refresh,
// bind transitionDigest to its held execution, and independently reconcile the
// admitted postimage only after exact terminal evidence. Never publish it as proof.
export type RefreshTransition=Readonly<{effects:RefreshEffects;before:V2Admission;proposed:V2Admission;transitionDigest:string}>;
const enc=new TextEncoder();
const day=(n:number)=>new Date(n+330*60000).toISOString().slice(0,10);
const exact=(x:unknown,keys:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hex=(x:unknown)=>typeof x==='string'&&x.length===64&&/^[a-f0-9]{64}$/.test(x);
const positive=(x:number)=>Number.isSafeInteger(x)&&x>0;
const instant=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const civil=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&instant(x+'T00:00:00.000Z');
const source=(x:unknown)=>x==='pib'||x==='un-geneva'||x==='arxiv-ai'||x==='arxiv-se'||x==='nist-it';
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
function policy(p:SourcePolicy,now:number):SourcePolicy|null{
 if(!exact(p,['source','revision','validUntil','display','store','firstPartyMetadataOnly','allowFetch','allowAI'])||!source(p.source)||!positive(p.revision)||!instant(p.validUntil)||Date.parse(p.validUntil)<=now||p.display!==true||p.store!==true||p.firstPartyMetadataOnly!==true||typeof p.allowFetch!=='boolean'||p.allowAI!==false)return null;
 return {source:p.source,revision:p.revision,validUntil:p.validUntil,display:true,store:true,firstPartyMetadataOnly:true,allowFetch:p.allowFetch,allowAI:false};
}
export async function prepareBriefingV2Transition(input:RefreshInput,independent:V2Admission,currentPolicy:SourcePolicy,clock:()=>number):Promise<RefreshTransition|null>{try{
 const x=structuredClone(input),a=structuredClone(independent),now=clock(),today=day(now),p=policy(structuredClone(currentPolicy),now);
 if(!Number.isSafeInteger(now)||now<0||!p||!p.allowFetch||p.source!==x.source||p.revision!==x.policyRevision||p.validUntil!==x.policyValidUntil||!exact(a,['ownerScope','recipientScope','authorityEpoch','recoveryEpoch','configRevision','purgeEpoch','stateRevision','authorityExpiresAtMs','retainFromLocalDate','purgedThroughLocalDate','reconciled','revoked','runFailed','news','calendar'])||a.ownerScope!==x.ownerScope||a.recipientScope!==x.recipientScope||a.authorityEpoch!==x.authorityEpoch||a.recoveryEpoch!==x.recoveryEpoch||a.configRevision!==x.configRevision||a.purgeEpoch!==x.purgeEpoch||a.stateRevision!==x.stateRevision||a.authorityExpiresAtMs!==x.authorityExpiresAtMs||a.reconciled!==true||a.revoked!==false||typeof a.runFailed!=='boolean'||!civil(a.retainFromLocalDate)||a.retainFromLocalDate>today||!(a.purgedThroughLocalDate===null||civil(a.purgedThroughLocalDate))||!Array.isArray(a.news)||a.news.length>4||!Array.isArray(x.inventory))return null;
 const retained=(v:unknown)=>instant(v)&&Date.parse(v)<=now&&day(Date.parse(v))>=a.retainFromLocalDate&&(a.purgedThroughLocalDate===null||day(Date.parse(v))>a.purgedThroughLocalDate);
 const news:V2Admission['news'][number][]=[];let deadline=Math.min(x.deadlineMs,a.authorityExpiresAtMs,Date.parse(p.validUntil));
 for(const n of a.news){const q=policy(n.policy,now),row=x.inventory.find(r=>r.key===n.source);if(!exact(n,['source','digest','policy','acquisition'])||!q||q.source!==n.source||!hex(n.digest)||(n.acquisition!=='feed'&&n.acquisition!=='recorded_public')||news.some(z=>z.source===n.source)||!row||row.digest!==n.digest||row.sourceRevision!==q.revision)return null;const raw=JSON.parse(row.snapshotJson);if(!retained(raw.observedAt)||JSON.stringify(policy(raw.policy,now))!==JSON.stringify(q))return null;news.push({source:n.source,digest:n.digest,policy:q,acquisition:n.acquisition});deadline=Math.min(deadline,Date.parse(q.validUntil));}
 let calendar:V2Admission['calendar']=null;
 if(a.calendar!==null){const c=a.calendar,r=x.inventory.find(z=>z.key==='calendar');if(!exact(c,['digest','revision','validUntil','display','store'])||!hex(c.digest)||!positive(c.revision)||!instant(c.validUntil)||Date.parse(c.validUntil)<=now||c.display!==true||c.store!==true||!r||r.digest!==c.digest||r.sourceRevision!==c.revision||!retained(JSON.parse(r.snapshotJson).observedAt))return null;calendar={digest:c.digest,revision:c.revision,validUntil:c.validUntil,display:true,store:true};deadline=Math.min(deadline,Date.parse(c.validUntil));}
 if(x.inventory.length!==news.length+(calendar?1:0)||!retained(x.observedAt))return null;
 const old=news.find(n=>n.source===x.source);if(!old&&news.length>=4)return null;if((old?.digest??null)!==x.expectedPriorDigest||old&&(p.revision<old.policy.revision||p.revision===old.policy.revision&&JSON.stringify(p)!==JSON.stringify(old.policy)))return null;
 const fresh=JSON.parse(x.row.snapshotJson);if(JSON.stringify(policy(fresh.policy,now))!==JSON.stringify(p)||fresh.observedAt!==x.observedAt)return null;
 const before:V2Admission={ownerScope:a.ownerScope,recipientScope:a.recipientScope,authorityEpoch:a.authorityEpoch,recoveryEpoch:a.recoveryEpoch,configRevision:a.configRevision,purgeEpoch:a.purgeEpoch,stateRevision:a.stateRevision,authorityExpiresAtMs:a.authorityExpiresAtMs,retainFromLocalDate:a.retainFromLocalDate,purgedThroughLocalDate:a.purgedThroughLocalDate,reconciled:true,revoked:false,runFailed:a.runFailed,news:news.sort((l,r)=>l.source.localeCompare(r.source)),calendar};
 const effects=await prepareBriefingV2Effects({...x,deadlineMs:deadline},clock);if(!effects)return null;
 const next:V2Admission['news'][number]={source:p.source,digest:x.row.digest,policy:p,acquisition:'feed'};
 const proposed:V2Admission={...before,stateRevision:effects.stateRevision,news:[...before.news.filter(n=>n.source!==p.source),next].sort((l,r)=>l.source.localeCompare(r.source))};
 // Preserve runFailed: a single-source success cannot certify a whole refresh run.
 const transitionDigest=await sha(JSON.stringify(['pcc-v2-admission-transition-v1',effects.bindingDigest,before,proposed]));
 const end=clock();if(!Number.isSafeInteger(end)||end<now||end>=effects.deadlineMs||day(end)!==today)return null;
 return {effects,before,proposed,transitionDigest};
 }catch{return null;}}
