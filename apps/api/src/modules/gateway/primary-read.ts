// Primary SQL gate for a trusted, request-scoped gateway binding. No credentials.
export type GatewayPrimaryBinding=Readonly<{principal:Readonly<{kind:'owner';ownerId:string;sessionId:string;issuer:string;subject:string;expiresAtMs:number;revoked:boolean}>;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;scopeExpiresAtMs:number;viewKey:string}>;
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const identity=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(x);
const integer=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
// A denied row remains a sentinel, never an omitted row from a complete directory.
// Retention uses a distinct canonical tuple; S01 must ratify and maintain it atomically.
export const PRIMARY_GATEWAY_ROWS=`WITH eligible AS (
 SELECT g.*, CASE WHEN g.id IS NULL THEN 0 WHEN g.visibility='approved' AND g.kind IN ('category','link') AND EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=json_array(h.owner,'gateway-'||g.kind,g.id) AND t.owner=h.owner AND t.recipient=b.recipient AND t.recovery_epoch=b.recovery_epoch AND t.allowed=1) THEN 1 ELSE -1 END AS approved
 FROM auth_session h JOIN auth_owner_authority a ON a.owner=h.owner AND a.issuer=h.issuer AND a.subject=h.subject AND a.epoch=h.epoch
 JOIN app_owner_scope b ON b.owner=h.owner AND b.authority_epoch=h.epoch
 LEFT JOIN gateway_directory_rows g ON g.owner_id=h.owner
 WHERE h.owner=? AND h.session_id=? AND h.issuer=? AND h.subject=? AND h.epoch=? AND h.expires_at=? AND h.revoked=0 AND h.issued_at>=0 AND h.issued_at<=${dbNow}
 AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND b.enabled=1 AND b.reconciled=1
 AND ${dbNow}>=? AND ${dbNow}<h.expires_at AND ${dbNow}<? ORDER BY g.id COLLATE BINARY LIMIT 331
 ) SELECT approved,CASE WHEN approved=1 THEN owner_id END AS ownerId,
 CASE WHEN approved=1 AND typeof(id)='text' AND length(CAST(id AS BLOB))<=128 THEN id END AS id,
 CASE WHEN approved=1 THEN kind END AS kind,CASE WHEN approved=1 THEN visibility END AS visibility,
 CASE WHEN approved=1 AND typeof(label)='text' AND length(CAST(label AS BLOB))<=480 THEN label END AS label,
 CASE WHEN approved=1 AND typeof(sort_order)='integer' AND sort_order BETWEEN 0 AND 9999 THEN sort_order END AS "order",
 CASE WHEN approved=1 AND typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991 THEN revision END AS revision,
 CASE WHEN approved=1 THEN CASE WHEN category_id IS NULL THEN NULL WHEN typeof(category_id)='text' AND length(CAST(category_id AS BLOB))<=128 THEN category_id ELSE '' END END AS categoryId,
 CASE WHEN approved=1 THEN CASE WHEN destination IS NULL THEN NULL WHEN typeof(destination)='text' AND length(CAST(destination AS BLOB))<=8192 THEN destination ELSE '' END END AS destination FROM eligible`;
export function primaryArguments(b:GatewayPrimaryBinding,now:number):readonly (string|number)[]|null{
 const p=b?.principal;
 if(!p||p.kind!=='owner'||p.revoked!==false||!opaque(p.ownerId)||!opaque(p.sessionId)||!identity(p.issuer)||!identity(p.subject)||!opaque(b.viewKey)||!opaque(b.recipientScope)||!integer(b.authorityEpoch)||!integer(b.recoveryEpoch)||!integer(b.configRevision)||!integer(now,0)||!integer(b.requestNowMs,0)||b.requestNowMs>now||!integer(p.expiresAtMs)||!integer(b.scopeExpiresAtMs)||b.scopeExpiresAtMs>p.expiresAtMs||now>=b.scopeExpiresAtMs)return null;
 return [p.ownerId,p.sessionId,p.issuer,p.subject,b.authorityEpoch,p.expiresAtMs,b.recipientScope,b.recoveryEpoch,b.configRevision,now,b.scopeExpiresAtMs];
}
// Exact authority snapshot identity, never a browser claim or credential mirror.
export function bindingIdentity(b:GatewayPrimaryBinding){const p=b.principal;return JSON.stringify([p.ownerId,p.sessionId,p.issuer,p.subject,p.expiresAtMs,b.viewKey,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);}
export function approvedRows(value:unknown):unknown[]|null{
 if(!Array.isArray(value)||value.length<1||value.length>330)return null;
 if(value.length===1&&value[0]?.approved===0&&Object.keys(value[0]).length===10&&Object.entries(value[0]).every(([k,v])=>k==='approved'||v===null))return [];
 if(value.some(r=>!r||typeof r!=='object'||Object.keys(r).length!==10||r.approved!==1))return null;
 return value.map(({approved,...row})=>row);
}
