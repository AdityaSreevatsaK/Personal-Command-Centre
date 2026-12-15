// Inactive S08 mark-read adapter. Core owns admission, shared epoch and routes.
import type {InboxBinding,InboxStore,ReadCommand,ReadReceipt} from './inbox';
import type {PreferenceBinding,PreferencesDatabase} from '../core/preferences-storage';
import type {InboxRetentionProof} from './storage';
import type {Notification} from './transitions';
type Value=string|number|null;
type Statement=ReturnType<PreferencesDatabase['prepare']>;
export type Predicate=Readonly<{sql:string;args:readonly Value[]}>;
export type Target=Readonly<{sourceKey:string;recordKey:string;generation:number;revision:number;receiptId:string}>;
export type AdmittedMutation=Readonly<{before:Predicate;execute:Predicate;effects:readonly Statement[];after:Predicate}>;
export interface NotificationAdmission {
 // Trusted core only: cannot mint or restore a permit. Core effects consume the
 // held attempt and write terminal shared epoch/event/outbox and markers 3/4.
 prepare(binding:PreferenceBinding,command:Readonly<ReadCommand>,target:Target,nowMs:number):Promise<AdmittedMutation|null>;
 // Independent exact retained committed proof, NOT a normal GET or replay.
 reconcile(binding:PreferenceBinding,command:Readonly<ReadCommand>,nowMs:number):Promise<ReadReceipt|null>;
}
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const int=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const sha256=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const authSql=`EXISTS(SELECT 1 FROM auth_session s JOIN auth_owner_authority a ON a.owner=s.owner AND a.issuer=s.issuer AND a.subject=s.subject AND a.epoch=s.epoch JOIN app_owner_scope b ON b.owner=s.owner AND b.authority_epoch=s.epoch WHERE s.owner=? AND s.session_id=? AND s.issuer=? AND s.subject=? AND s.epoch=? AND s.expires_at=? AND s.revoked=0 AND s.issued_at<=${dbNow} AND ${dbNow}>=? AND s.expires_at>${dbNow} AND ${dbNow}<? AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND b.enabled=1 AND b.reconciled=1)`;
const retained='EXISTS(SELECT 1 FROM tx_retention r WHERE r.source_key=? AND r.owner=? AND r.recipient=? AND r.recovery_epoch=? AND r.allowed=1)';
const exactRow=`EXISTS(SELECT 1 FROM tx_occurrence WHERE record_key=? AND source_key=? AND owner=? AND recipient=? AND generation=? AND revision=? AND state=? AND payload=?)`;
const absentReceipt='NOT EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=?)';
const bind=(db:PreferencesDatabase,sql:string,args:readonly Value[]=[])=>db.prepare(sql).bind(...args);
function authArgs(ctx:PreferenceBinding,b:InboxBinding,now:number):Value[]|null{
 const p=ctx.principal;
 if(p.kind!=='owner'||p.revoked!==false||!opaque(p.ownerId)||!opaque(p.sessionId)||!opaque(ctx.recipientScope)||!int(ctx.authorityEpoch)||!int(ctx.recoveryEpoch)||!int(ctx.configRevision)||!int(now,0)||!int(ctx.requestNowMs,0)||ctx.requestNowMs>now||!int(p.expiresAtMs)||p.expiresAtMs<=now||!int(ctx.scopeExpiresAtMs)||ctx.scopeExpiresAtMs<=now||ctx.scopeExpiresAtMs>p.expiresAtMs||b.ownerScope!==p.ownerId||b.sessionId!==p.sessionId||b.recipientScope!==ctx.recipientScope||b.authorityEpoch!==ctx.authorityEpoch||b.recoveryEpoch!==ctx.recoveryEpoch||b.expiresAtMs!==ctx.scopeExpiresAtMs)return null;
 return [p.ownerId,p.sessionId,p.issuer,p.subject,ctx.authorityEpoch,p.expiresAtMs,now,ctx.scopeExpiresAtMs,ctx.recipientScope,ctx.recoveryEpoch,ctx.configRevision];
}
const validCommand=(c:ReadCommand)=>opaque(c.id)&&opaque(c.key)&&int(c.expectedRevision)&&c.expectedRevision<Number.MAX_SAFE_INTEGER;
const validReceipt=(r:ReadReceipt,c:ReadCommand,now:number)=>r.id===c.id&&(r.revision===c.expectedRevision||r.revision===c.expectedRevision+1)&&instant(r.readAt)&&Date.parse(r.readAt)<=now;
function decode(raw:unknown,b:InboxBinding,id:string):{target:Target;notification:Notification;values:Value[]}|null{
 if(!obj(raw)||typeof raw.record_key!=='string'||typeof raw.source_key!=='string'||raw.owner!==b.ownerScope||raw.recipient!==b.recipientScope||!int(raw.generation,0)||!int(raw.revision)||raw.state!=='delivered'||typeof raw.payload!=='string'||new TextEncoder().encode(raw.payload).length>16384)return null;
 const n=JSON.parse(raw.payload) as Notification,i=n.identity;
 if(!obj(n)||!obj(i)||i.ownerScope!==b.ownerScope||i.recipientScope!==b.recipientScope||i.domain!=='productivity'||(i.type!=='task'&&i.type!=='goal')||!opaque(i.sourceId)||i.ruleId!==i.type+'.due'||i.logicalOccurrenceId!=='due'||i.channel!=='in_app'||i.generation!==raw.generation||n.ownerScope!==b.ownerScope||n.recipientScope!==b.recipientScope||n.state!=='delivered'||n.intent!==false||n.lease!==null||n.revision!==raw.revision||n.receiptId!==id||n.recordKey!==raw.record_key||n.recordKey!==JSON.stringify([i.ownerScope,i.recipientScope,i.domain,i.type,i.sourceId,i.ruleId,i.logicalOccurrenceId,i.generation,i.channel])||raw.source_key!==JSON.stringify([b.ownerScope,i.type,i.sourceId])||!instant(n.scheduledForUtc)||(n.readAt!==null&&!instant(n.readAt)))return null;
 const target={sourceKey:raw.source_key,recordKey:raw.record_key,generation:raw.generation,revision:raw.revision,receiptId:id};
 return {target,notification:n,values:[raw.record_key,raw.source_key,b.ownerScope,b.recipientScope,raw.generation,raw.revision,'delivered',raw.payload]};
}
const fail={ok:false,code:'UNAVAILABLE'} as const;
export function createInboxMutationStorage(db:PreferencesDatabase,context:PreferenceBinding,retention:InboxRetentionProof,admission:NotificationAdmission,clock:()=>number=Date.now):Pick<InboxStore,'markRead'|'reconcile'>{
 const ctx=structuredClone(context);
 return Object.freeze({
  async markRead(binding:InboxBinding,command:ReadCommand,requestNow:number){try{
   const b=structuredClone(binding),c=structuredClone(command),start=clock(),a=authArgs(ctx,b,start);
   if(!a||!validCommand(c)||!int(requestNow,0)||requestNow>start||requestNow<ctx.requestNowMs)return fail;
   const raw=await db.batch([bind(db,`SELECT record_key,source_key,owner,recipient,generation,revision,state,CASE WHEN length(CAST(payload AS BLOB))<=16384 THEN payload ELSE NULL END AS payload FROM tx_occurrence WHERE owner=? AND recipient=? AND state='delivered' AND json_extract(payload,'$.identity.channel')='in_app' AND json_extract(payload,'$.receiptId')=? AND ${authSql} LIMIT 2`,[b.ownerScope,b.recipientScope,c.id,...a])]);
   if(raw.length!==1||raw[0]?.success!==true||!Array.isArray(raw[0].results)||raw[0].results.length!==1)return fail;
   const row=decode(raw[0].results[0],b,c.id);if(!row||row.target.revision!==c.expectedRevision)return fail;
   const proofAt=clock();if(!authArgs(ctx,b,proofAt)||proofAt<start)return fail;
   const grant=await retention.allow(structuredClone(ctx),[{sourceKey:row.target.sourceKey,recordKey:row.target.recordKey,revision:row.target.revision}],proofAt),now=clock(),args=authArgs(ctx,b,now);
   if(!args||!grant||!int(grant.expiresAtMs)||now<proofAt||grant.expiresAtMs<=now||grant.expiresAtMs>ctx.scopeExpiresAtMs)return fail;
   const n=row.notification,readAt=n.readAt??new Date(now).toISOString();if(!instant(readAt)||Date.parse(readAt)>now)return fail;
   const data:ReadReceipt={id:c.id,revision:n.readAt===null?n.revision+1:n.revision,readAt};
   const payload=JSON.stringify({...n,revision:data.revision,readAt});if(new TextEncoder().encode(payload).length>16384)return fail;
   const key=JSON.stringify([b.ownerScope,b.recipientScope,`PATCH:notification:${c.id}`,c.key]),digest=await sha256(JSON.stringify(['pcc-notification-mark-read-v1',c.id,c.expectedRevision]));
   const receipt=JSON.stringify({recordKey:key,digest,data});
   const permit=await admission.prepare(structuredClone(ctx),structuredClone(c),structuredClone(row.target),now);
   const ready=clock();if(!permit||!int(ready,0)||ready<now||ready>=grant.expiresAtMs)return fail;
   const retentionArgs=[row.target.sourceKey,b.ownerScope,b.recipientScope,b.recoveryEpoch];
   const common=`${authSql} AND ${retained} AND ${dbNow}<?`;
   const commonArgs=[...args,...retentionArgs,grant.expiresAtMs];
   // Core's before/execute predicates evaluated before any effects. Markers 3/4
   // and core after predicate must attest exact consumed permit/terminal/epoch.
   const before=`NOT EXISTS(SELECT 1 FROM tx_batch_guard WHERE id IN(1,2,3,4)) AND ${common} AND ${exactRow} AND ${absentReceipt} AND (${permit.before.sql}) AND (${permit.execute.sql})`;
   const afterRow=[...row.values];afterRow[5]=data.revision;afterRow[7]=payload;
   const after=`${common} AND ${exactRow} AND EXISTS(SELECT 1 FROM tx_receipt WHERE record_key=? AND owner=? AND recipient=? AND source_key=? AND digest=? AND payload=?) AND (SELECT count(*) FROM tx_batch_guard WHERE id IN(1,3,4) AND ok=1)=3 AND (${permit.after.sql})`;
   const receiptValues=[key,b.ownerScope,b.recipientScope,row.target.sourceKey,digest,receipt];
   const statements=[bind(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(1,CASE WHEN ${before} THEN 1 ELSE 0 END)`,[...commonArgs,...row.values,key,...permit.before.args,...permit.execute.args]),
    bind(db,'UPDATE tx_occurrence SET revision=?,payload=? WHERE record_key=? AND revision=? AND payload=?',[data.revision,payload,row.target.recordKey,row.target.revision,row.values[7]!]),
    bind(db,'INSERT INTO tx_receipt(record_key,owner,recipient,source_key,digest,payload) VALUES(?,?,?,?,?,?)',receiptValues),...permit.effects,
    bind(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(2,CASE WHEN ${after} THEN 1 ELSE 0 END)`,[...commonArgs,...afterRow,...receiptValues,...permit.after.args]),bind(db,'DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)')];
   const result=await db.batch(statements),end=clock();
   return result.length===statements.length&&result.every(x=>x.success===true)&&int(end,0)&&end>=ready&&end<grant.expiresAtMs?{ok:true as const,data}:fail;
  }catch{return fail;}},
  async reconcile(binding:InboxBinding,command:ReadCommand,requestNow:number){try{
   const b=structuredClone(binding),c=structuredClone(command),start=clock();if(!authArgs(ctx,b,start)||!validCommand(c)||!int(requestNow,0)||requestNow>start||requestNow<ctx.requestNowMs)return null;
   const receipt=await admission.reconcile(structuredClone(ctx),structuredClone(c),start),end=clock();
   return receipt&&end>=start&&authArgs(ctx,b,end)&&validReceipt(receipt,c,end)?receipt:null;
  }catch{return null;}}
 });
}
