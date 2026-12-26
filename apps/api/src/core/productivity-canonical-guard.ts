// Canonical same-statement session and scope check for the explicit synthetic write mount.
// Legacy mirror is test-only; no new production credential storage or authority.
import {earliestDbTime} from './clock-tolerance';
import type {CurrentBinding,ReadDatabase} from './productivity-reconciliation';
type Value=string|number|null;
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
export function canonicalProductivityGuard(b:CurrentBinding,deadline:number,issuedAt?:number):Readonly<{sql:string;args:Value[]}>{
 const p=b.principal;
 if(p.kind!=='owner'||p.revoked!==false||!Number.isSafeInteger(deadline)||deadline<=b.requestNowMs||deadline>p.expiresAtMs)throw Error('canonical deadline');
 if(issuedAt!==undefined&&(!Number.isSafeInteger(issuedAt)||issuedAt<0||issuedAt>b.requestNowMs))throw Error('canonical issued time');
 return {sql:`EXISTS(SELECT 1 FROM auth_session h JOIN auth_owner_authority a ON a.owner=h.owner AND a.issuer=h.issuer AND a.subject=h.subject AND a.epoch=h.epoch JOIN app_owner_scope s ON s.owner=h.owner AND s.authority_epoch=h.epoch WHERE h.owner=? AND h.session_id=? AND h.issuer=? AND h.subject=? AND h.epoch=? AND h.expires_at=? AND h.revoked=0 AND h.issued_at<=${dbNow}${issuedAt===undefined?'':' AND h.issued_at=?'} AND a.active=1 AND a.reconciled=1 AND s.recipient=? AND s.recovery_epoch=? AND s.config_revision=? AND s.enabled=1 AND s.reconciled=1 AND ${dbNow}>=? AND ${dbNow}<?)`,args:[p.ownerId,p.sessionId,p.issuer,p.subject,b.authorityEpoch,p.expiresAtMs,...(issuedAt===undefined?[]:[issuedAt]),b.recipientScope,b.recoveryEpoch,b.configRevision,earliestDbTime(b.requestNowMs),deadline]};
}

// One statement, so a caller can read it inside its own batch.
export function issuedAtRead(b:CurrentBinding,deadline:number):Readonly<{sql:string;args:Value[]}>{
 const g=canonicalProductivityGuard(b,deadline);return {sql:'SELECT issued_at FROM auth_session WHERE owner=? AND session_id=? AND '+g.sql,args:[b.principal.ownerId,b.principal.sessionId,...g.args]};
}
export function issuedAtFrom(r:Readonly<{success:boolean;results?:unknown[]}>|undefined,b:CurrentBinding):number|null{
 const issued=(r?.results?.[0] as {issued_at?:unknown}|undefined)?.issued_at;
 return r?.success===true&&r.results?.length===1&&typeof issued==='number'&&Number.isSafeInteger(issued)&&issued>=0&&issued<=b.requestNowMs?issued:null;
}
// Select only non-secret issuance metadata under the canonical session and scope guard.
export async function canonicalIssuedAt(db:ReadDatabase,b:CurrentBinding,deadline:number,clock:()=>number):Promise<number|null>{
 try{const start=clock(),q=issuedAtRead(b,deadline);if(!Number.isSafeInteger(start)||start<b.requestNowMs||start>=deadline)return null;
 const r=await db.batch([db.prepare(q.sql).bind(...q.args)]),after=clock(),issued=issuedAtFrom(r[0],b);
 return r.length===1&&issued!==null&&Number.isSafeInteger(after)&&after>=start&&after<deadline?issued:null;
 }catch{return null;}
}
