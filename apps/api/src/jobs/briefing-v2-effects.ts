// Domain effects only. The shared typed executor owns grant, captured command,
// marker 3, receipt/event/outbox, epoch, terminal marker 4 and commit acknowledgement.
// Never execute these statements separately or infer authority from this plan.
type Value=string|number|null;
type Sql=Readonly<{sql:string;args:readonly Value[]}>;
type Source='pib'|'un-geneva'|'arxiv-ai'|'arxiv-se'|'nist-it';
type Snapshot=Readonly<{key:Source|'calendar';digest:string;sourceRevision:number;snapshotJson:string}>;
export type RefreshInput=Readonly<{ownerScope:string;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;mutationEpoch:number;purgeEpoch:number;stateRevision:number;deadlineMs:number;leaseUntilMs:number;authorityExpiresAtMs:number;source:Source;policyRevision:number;policyValidUntil:string;expectedPriorDigest:string|null;observedAt:string;row:Readonly<{key:Source;digest:string;snapshotJson:string}>;inventory:readonly Snapshot[]}>;
export type RefreshEffects=Readonly<{before:Sql;effects:readonly Sql[];after:Sql;stateRevision:number;inventory:readonly Snapshot[];deadlineMs:number;bindingDigest:string}>;
const enc=new TextEncoder();
const sources=['pib','un-geneva','arxiv-ai','arxiv-se','nist-it'];
const safe=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&! /[^A-Za-z0-9_-]/.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)&&v.length===64;
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const day=(n:number)=>new Date(n+330*60000).toISOString().slice(0,10);
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const marker='EXISTS(SELECT 1 FROM tx_batch_guard WHERE id=3 AND ok=1)';
const scope='owner=? AND recipient=?';
const rowMatch='(key=? AND digest=? AND source_revision=? AND snapshot_json=?)';
const rowArgs=(r:Snapshot):Value[]=>[r.key,r.digest,r.sourceRevision,r.snapshotJson];
async function validRow(r:Snapshot){
 if(!r||(!sources.includes(r.key)&&r.key!=='calendar')||!hex(r.digest)||!safe(r.sourceRevision)||typeof r.snapshotJson!=='string'||enc.encode(r.snapshotJson).length>(r.key==='calendar'?32768:8192)||await sha(r.snapshotJson)!==r.digest)return false;
 const v=JSON.parse(r.snapshotJson);return !!v&&typeof v==='object'&&!Array.isArray(v)&&(r.key==='calendar'?instant(v.observedAt)&&Array.isArray(v.rows):v.policy?.source===r.key&&v.policy?.revision===r.sourceRevision&&instant(v.observedAt)&&Array.isArray(v.items));
}
// Match the entire independently admitted inventory, including absence, exact bytes,
// and the common state revision. The independent inventory MUST NOT be DB-derived.
function inventoryPredicate(x:RefreshInput,rows:readonly Snapshot[],revision:number,deadline:number):Sql{
 const rowsCondition=rows.length?` AND (${rows.map(()=>rowMatch).join(' OR ')})`:' AND 0';
 const sql=`${dbNow}<? AND EXISTS(SELECT 1 FROM tx_authority a JOIN auth_owner_authority o ON o.owner=a.owner AND o.epoch=a.authority_epoch JOIN app_owner_scope b ON b.owner=a.owner AND b.authority_epoch=a.authority_epoch WHERE a.owner=? AND a.recipient=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=? AND a.enabled=1 AND a.reconciled=1 AND o.active=1 AND o.reconciled=1 AND b.recipient=a.recipient AND b.recovery_epoch=a.recovery_epoch AND b.config_revision=a.config_revision AND b.enabled=1 AND b.reconciled=1) AND (SELECT count(*) FROM intelligence_v2_snapshot WHERE ${scope})=? AND (SELECT count(*) FROM intelligence_v2_snapshot WHERE ${scope} AND recovery_epoch=? AND purge_epoch=? AND state_revision=?${rowsCondition})=?`;
 return {sql,args:[deadline,x.ownerScope,x.recipientScope,x.authorityEpoch,x.recoveryEpoch,x.configRevision,x.ownerScope,x.recipientScope,rows.length,x.ownerScope,x.recipientScope,x.recoveryEpoch,x.purgeEpoch,revision,...rows.flatMap(rowArgs),rows.length]};
}
/** Accept only the current, independently verified capture and actual S03-checked row.
 * S01 must bind bindingDigest in the typed held attempt and compare the expected
 * mutation epoch before the domain effects; after can run following epoch increment.
 * The plan does not validate independent authority or substitute for V2 normalisation. */
export async function prepareBriefingV2Effects(input:RefreshInput,clock:()=>number):Promise<RefreshEffects|null>{try{
 const x=structuredClone(input),now=clock();
 if(!safe(now,0)||now>8640000000000000-330*60000||!opaque(x.ownerScope)||!opaque(x.recipientScope)||![x.authorityEpoch,x.recoveryEpoch,x.configRevision,x.purgeEpoch,x.stateRevision,x.deadlineMs,x.leaseUntilMs,x.authorityExpiresAtMs,x.policyRevision].every(v=>safe(v))||!safe(x.mutationEpoch,0)||x.mutationEpoch===Number.MAX_SAFE_INTEGER||x.stateRevision===Number.MAX_SAFE_INTEGER||!sources.includes(x.source)||!instant(x.policyValidUntil)||!instant(x.observedAt)||!(x.expectedPriorDigest===null||hex(x.expectedPriorDigest))||!Array.isArray(x.inventory)||x.inventory.length>5||!x.row||x.row.key!==x.source)return null;
 const deadline=Math.min(x.deadlineMs,x.leaseUntilMs,x.authorityExpiresAtMs,Date.parse(x.policyValidUntil),(Math.floor((now+330*60000)/86400000)+1)*86400000-330*60000);
 if(now>=deadline||Date.parse(x.observedAt)>now||day(Date.parse(x.observedAt))!==day(now))return null;
 const old=[...x.inventory].sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);if(new Set(old.map(r=>r.key)).size!==old.length||old.filter(r=>r.key!=='calendar').length>4)return null;
 for(const r of old)if(!await validRow(r))return null;
 const prior=old.find(r=>r.key===x.source);if((prior?.digest??null)!==x.expectedPriorDigest||(prior&&prior.sourceRevision>x.policyRevision))return null;
 const row:Snapshot={key:x.source,digest:x.row.digest,sourceRevision:x.policyRevision,snapshotJson:x.row.snapshotJson};if(!await validRow(row))return null;
 const batch=JSON.parse(row.snapshotJson);if(batch.observedAt!==x.observedAt||batch.policy.validUntil!==x.policyValidUntil||batch.policy.display!==true||batch.policy.store!==true||batch.policy.firstPartyMetadataOnly!==true||batch.policy.allowFetch!==true||batch.policy.allowAI!==false)return null;
 const revision=x.stateRevision+1,next=[...old.filter(r=>r.key!==x.source),row].sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
 if(next.length>5||next.filter(r=>r.key!=='calendar').length>4)return null;
 const before=inventoryPredicate(x,old,x.stateRevision,deadline),after=inventoryPredicate(x,next,revision,deadline),effects:Sql[]=[];
 // Core binds exact captured epoch and all before predicates into marker 3.
 const epoch='EXISTS(SELECT 1 FROM tx_authority WHERE owner=? AND recipient=? AND mutation_epoch=?)';
 const epochArgs:Value[]=[x.ownerScope,x.recipientScope,x.mutationEpoch];
 const oldWhere=`${scope} AND recovery_epoch=? AND purge_epoch=? AND state_revision=? AND ${rowMatch} AND ${marker} AND ${epoch} AND ${dbNow}<?`;
 for(const r of old){const n=r.key===x.source?row:r;effects.push({sql:`UPDATE intelligence_v2_snapshot SET digest=?,source_revision=?,snapshot_json=?,state_revision=? WHERE ${oldWhere}`,args:[n.digest,n.sourceRevision,n.snapshotJson,revision,x.ownerScope,x.recipientScope,x.recoveryEpoch,x.purgeEpoch,x.stateRevision,...rowArgs(r),...epochArgs,deadline]});}
 if(!prior)effects.push({sql:`INSERT INTO intelligence_v2_snapshot(owner,recipient,recovery_epoch,key,digest,source_revision,purge_epoch,state_revision,snapshot_json) SELECT ?,?,?,?,?,?,?,?,? WHERE ${marker} AND ${epoch} AND ${dbNow}<? AND NOT EXISTS(SELECT 1 FROM intelligence_v2_snapshot WHERE ${scope} AND key=?)`,args:[x.ownerScope,x.recipientScope,x.recoveryEpoch,row.key,row.digest,row.sourceRevision,x.purgeEpoch,revision,row.snapshotJson,...epochArgs,deadline,x.ownerScope,x.recipientScope,row.key]});
 const bindingDigest=await sha(JSON.stringify(['pcc-intelligence-v2-refresh-effect-v1',x.ownerScope,x.recipientScope,x.authorityEpoch,x.recoveryEpoch,x.configRevision,x.mutationEpoch,x.purgeEpoch,x.stateRevision,revision,deadline,x.source,x.policyRevision,x.policyValidUntil,x.expectedPriorDigest,x.observedAt,old.map(r=>[r.key,r.digest,r.sourceRevision]),next.map(r=>[r.key,r.digest,r.sourceRevision])]));
 const end=clock();if(!safe(end,0)||end<now||end>=deadline||day(end)!==day(now))return null;
 return {before,effects,after,stateRevision:revision,inventory:next,deadlineMs:deadline,bindingDigest};
 }catch{return null;}}
