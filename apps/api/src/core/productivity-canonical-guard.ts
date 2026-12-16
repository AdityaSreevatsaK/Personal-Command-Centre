// Canonical same-statement session and scope check for the explicit synthetic write mount.
// Legacy mirror is test-only; no new production credential storage or authority.
import type {CurrentBinding} from './productivity-reconciliation';
type Value=string|number|null;
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
export function canonicalProductivityGuard(b:CurrentBinding,deadline:number):Readonly<{sql:string;args:Value[]}>{
 const p=b.principal;
 if(p.kind!=='owner'||p.revoked!==false||!Number.isSafeInteger(deadline)||deadline<=b.requestNowMs||deadline>p.expiresAtMs)throw Error('canonical deadline');
 return {sql:`EXISTS(SELECT 1 FROM auth_session h JOIN auth_owner_authority a ON a.owner=h.owner AND a.issuer=h.issuer AND a.subject=h.subject AND a.epoch=h.epoch JOIN app_owner_scope s ON s.owner=h.owner AND s.authority_epoch=h.epoch WHERE h.owner=? AND h.session_id=? AND h.issuer=? AND h.subject=? AND h.epoch=? AND h.expires_at=? AND h.revoked=0 AND h.issued_at<=${dbNow} AND a.active=1 AND a.reconciled=1 AND s.recipient=? AND s.recovery_epoch=? AND s.config_revision=? AND s.enabled=1 AND s.reconciled=1 AND ${dbNow}>=? AND ${dbNow}<?)`,args:[p.ownerId,p.sessionId,p.issuer,p.subject,b.authorityEpoch,p.expiresAtMs,b.recipientScope,b.recoveryEpoch,b.configRevision,b.requestNowMs,deadline]};
}
