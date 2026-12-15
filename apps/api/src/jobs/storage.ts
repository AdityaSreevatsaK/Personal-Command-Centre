// Inactive inbox read adapter. Reuse the canonical occurrence, real auth rows,
// and independent scope/retention evidence. No new mutation admission/executor.
import type {InboxBinding,InboxStore} from './inbox';
import type {Notification} from './transitions';
import type {PageQuery,PageTarget} from '../core/page-proof';
import type {PreferenceBinding,PreferencesDatabase} from '../core/preferences-storage';
type Value=string|number|null;
type Row=Record<string,unknown>;
type Target=Readonly<{sourceKey:string;recordKey:string;revision:number}>;
export interface InboxRetentionProof {
 // Independent current authority, not the restored D1 mirror. Exact ordered targets.
 allow(binding:PreferenceBinding,targets:readonly Target[],nowMs:number):Promise<Readonly<{expiresAtMs:number}>|null>;
}
const nowSQL="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const integer=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const object=(x:unknown):x is Row=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const gate=`SELECT 1 AS ok FROM auth_session s JOIN auth_owner_authority a ON a.owner=s.owner AND a.issuer=s.issuer AND a.subject=s.subject AND a.epoch=s.epoch JOIN app_owner_scope b ON b.owner=s.owner AND b.authority_epoch=s.epoch WHERE s.owner=? AND s.session_id=? AND s.issuer=? AND s.subject=? AND s.epoch=? AND s.expires_at=? AND s.revoked=0 AND s.issued_at<=${nowSQL} AND ${nowSQL}>=? AND s.expires_at>${nowSQL} AND ${nowSQL}<? AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND b.enabled=1 AND b.reconciled=1`;
// LIMIT applies before retention check. A denied/missing row invalidates the page,
// rather than skipping arbitrarily many denied rows or leaking their identifiers.
export const INBOX_READ_SQL=`WITH authorised AS (${gate}), page AS (
 SELECT n.record_key,n.source_key,n.owner,n.recipient,n.generation,n.revision,n.state,CASE WHEN length(CAST(n.payload AS BLOB))<=16384 THEN n.payload ELSE NULL END AS payload,json_extract(n.payload,'$.receiptId') AS receipt_id
 FROM tx_occurrence n WHERE n.owner=? AND n.recipient=? AND n.state='delivered' AND json_extract(n.payload,'$.identity.channel')='in_app' AND json_extract(n.payload,'$.receiptId')>? ORDER BY json_extract(n.payload,'$.receiptId') LIMIT ?
 ) SELECT a.ok,p.*, CASE WHEN p.record_key IS NULL THEN NULL ELSE EXISTS(SELECT 1 FROM tx_retention r WHERE r.source_key=p.source_key AND r.owner=p.owner AND r.recipient=p.recipient AND r.recovery_epoch=? AND r.allowed=1) END AS retained FROM authorised a LEFT JOIN page p ON 1=1 ORDER BY p.receipt_id`;
function args(ctx:PreferenceBinding,b:InboxBinding,now:number,cursor:string|null,limit:number):Value[]|null {
 const p=ctx.principal;
 if(p.kind!=='owner'||p.revoked!==false||!opaque(p.ownerId)||!opaque(p.sessionId)||!opaque(ctx.recipientScope)||!integer(ctx.authorityEpoch)||!integer(ctx.recoveryEpoch)||!integer(ctx.configRevision)||!integer(now,0)||!integer(ctx.requestNowMs,0)||ctx.requestNowMs>now||!integer(p.expiresAtMs)||p.expiresAtMs<=now||!integer(ctx.scopeExpiresAtMs)||ctx.scopeExpiresAtMs<=now||ctx.scopeExpiresAtMs>p.expiresAtMs||b.ownerScope!==p.ownerId||b.sessionId!==p.sessionId||b.recipientScope!==ctx.recipientScope||b.authorityEpoch!==ctx.authorityEpoch||b.recoveryEpoch!==ctx.recoveryEpoch||b.expiresAtMs!==ctx.scopeExpiresAtMs||(cursor!==null&&!opaque(cursor))||!integer(limit)||limit>100)return null;
 return [p.ownerId,p.sessionId,p.issuer,p.subject,ctx.authorityEpoch,p.expiresAtMs,now,ctx.scopeExpiresAtMs,ctx.recipientScope,ctx.recoveryEpoch,ctx.configRevision,p.ownerId,ctx.recipientScope,cursor??'',limit+1,ctx.recoveryEpoch];
}
// Bind a fresh independently verified application context per request. Existing
// service performs final canonical notification/DTO validation. No direct route.
type PageVerifier=(query:PageQuery,targets:readonly PageTarget[])=>Promise<number|null>;
// Legacy target-only adapter remains unmounted. Assembly must use query-bound constructor.
export function createInboxReadStorage(db:PreferencesDatabase,context:PreferenceBinding,retention:InboxRetentionProof,clock:()=>number=Date.now):Pick<InboxStore,'list'>{return createStorage(db,context,retention,null,clock);}
export function createInboxPageReadStorage(db:PreferencesDatabase,context:PreferenceBinding,verify:PageVerifier,clock:()=>number=Date.now):Pick<InboxStore,'list'>{return createStorage(db,context,null,verify,clock);}
function createStorage(db:PreferencesDatabase,context:PreferenceBinding,retention:InboxRetentionProof|null,pageVerifier:PageVerifier|null,clock:()=>number):Pick<InboxStore,'list'>{
 const ctx=structuredClone(context);
 return Object.freeze({async list(binding:InboxBinding,cursor:string|null,limit:number,requestNow:number){
  try{
   const b=structuredClone(binding),start=clock(),values=args(ctx,b,start,cursor,limit);if(!values||!integer(requestNow,0)||requestNow>start||requestNow<ctx.requestNowMs)return null;
   const out=await db.batch([db.prepare(INBOX_READ_SQL).bind(...values)]),r=out[0];
   if(out.length!==1||r?.success!==true||!Array.isArray(r.results)||r.results.length<1||r.results.length>limit+1)return null;
   const rows=r.results;if(rows.some(x=>!object(x)||x.ok!==1))return null;
   const empty=rows.length===1&&object(rows[0])&&rows[0].record_key===null;
   if(empty&&!pageVerifier){const end=clock();return integer(end,0)&&end>=start&&end<ctx.scopeExpiresAtMs?{items:[],nextCursor:null}:null;}
   const items:Notification[]=[],targets:Target[]=[],pageTargets:PageTarget[]=[];let last=cursor??'';
   for(const raw of empty?[]:rows){if(!object(raw)||raw.retained!==1||raw.owner!==b.ownerScope||raw.recipient!==b.recipientScope||raw.state!=='delivered'||typeof raw.record_key!=='string'||typeof raw.source_key!=='string'||!integer(raw.revision)||!integer(raw.generation,0)||!opaque(raw.receipt_id)||raw.receipt_id<=last||typeof raw.payload!=='string'||new TextEncoder().encode(raw.payload).length>16384)return null;
    const n=JSON.parse(raw.payload) as Notification;
    if(!object(n)||!object(n.identity)||n.recordKey!==raw.record_key||n.ownerScope!==raw.owner||n.recipientScope!==raw.recipient||n.state!==raw.state||n.revision!==raw.revision||n.identity.generation!==raw.generation||n.identity.channel!=='in_app'||n.receiptId!==raw.receipt_id||raw.source_key!==JSON.stringify([b.ownerScope,n.identity.type,n.identity.sourceId]))return null;
    last=raw.receipt_id;items.push(n);targets.push({sourceKey:raw.source_key,recordKey:raw.record_key,revision:raw.revision});pageTargets.push({sourceKey:raw.source_key,recordKey:raw.record_key,sortKey:raw.receipt_id,revision:raw.revision});
   }
   const proofAt=clock();if(!integer(proofAt,0)||proofAt<start||proofAt>=ctx.scopeExpiresAtMs)return null;
   const nextCursor=items.length>limit?items[limit-1]!.receiptId:null;
   const expiresAtMs=pageVerifier?await pageVerifier({domain:'inbox',kind:null,id:null,cursor,after:cursor,limit,nextBoundary:nextCursor},pageTargets):(await retention?.allow(structuredClone(ctx),structuredClone(targets),proofAt))?.expiresAtMs;
   const checkAt=clock();if(!integer(expiresAtMs)||!integer(checkAt,0)||checkAt<proofAt||expiresAtMs<=checkAt||expiresAtMs>ctx.scopeExpiresAtMs)return null;
   // Repeat the same bounded primary read after independent target proof; never
   // return a page changed or revoked while proof was acquired.
   const again=args(ctx,b,checkAt,cursor,limit);if(!again)return null;
   const verified=await db.batch([db.prepare(INBOX_READ_SQL).bind(...again)]);
   if(verified.length!==1||verified[0]?.success!==true||JSON.stringify(verified[0].results)!==JSON.stringify(rows))return null;
   const end=clock();if(!integer(end,0)||end<checkAt||end>=expiresAtMs)return null;
   // Only the returned page is exposed, with strict forward-only cursor.
   return {items:items.slice(0,limit),nextCursor};
  }catch{return null;}
 }});
}
