// Independent refreshed quota evidence for the same durable held settlement.
// No new reservation, debit or durable-debit expiry exemption is inferred.
export type QuotaBudget = Readonly<{queries:number;reads:number;writes:number;calls:number}>;
export type QuotaSnapshot = Readonly<{freeCapacityVerified:boolean;observedAtMs:number;validUntilMs:number;remaining:QuotaBudget;schedulerDailyRemaining:QuotaBudget}>;
export type SettlementQuotaProof = Readonly<{ticket:string;grantProofId:string;proofId:string;policyRevision:number;quotaRevision:number;quota:QuotaSnapshot}>;
export type SettlementQuotaBinding = Readonly<{ticket:string;grantProofId:string;policyRevision:number;quotaRevision:number;claimAtMs:number}>;
const int=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const budget=(x:unknown):x is QuotaBudget=>x!==null&&typeof x==='object'&&['queries','reads','writes','calls'].every(k=>int((x as Record<string,unknown>)[k],0));
function valid(q:QuotaSnapshot,now:number):boolean {
 return q!==null&&typeof q==='object'&&q.freeCapacityVerified===true&&int(q.observedAtMs,0)&&q.observedAtMs<=now&&int(q.validUntilMs)&&q.validUntilMs>now&&q.validUntilMs-q.observedAtMs<=900000&&budget(q.remaining)&&budget(q.schedulerDailyRemaining);
}
/** Returns a deadline only for the original still-current reservation and a
 * fresh independent observation bound to that exact held ticket and revisions.
 * Core must atomically bind this proof and debit in before/after predicates. */
export function settlementQuotaDeadline(original:QuotaSnapshot,binding:SettlementQuotaBinding,proof:SettlementQuotaProof|null|undefined,now:number):number|null {
 if(!int(now,0)||!int(binding.claimAtMs,0)||binding.claimAtMs>now||!opaque(binding.ticket)||!opaque(binding.grantProofId)||!int(binding.policyRevision)||!int(binding.quotaRevision)||!valid(original,now)||original.observedAtMs>binding.claimAtMs||!proof||typeof proof!=='object'||proof.ticket!==binding.ticket||proof.grantProofId!==binding.grantProofId||!opaque(proof.proofId)||proof.policyRevision!==binding.policyRevision||proof.quotaRevision!==binding.quotaRevision||!valid(proof.quota,now)||proof.quota.observedAtMs<binding.claimAtMs)return null;
 // The remaining capacity can be zero after the existing debit; do not demand
 // a second reservation or assume that a new quota revision can replace it.
 return Math.min(original.validUntilMs,proof.quota.validUntilMs);
}
