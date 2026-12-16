// Internal closed-period completion inventory. No HTTP route, history fabrication or scheduler.
export type HistoryBinding=Readonly<{principal:Readonly<{kind:'owner';ownerId:string;sessionId:string;issuer:string;subject:string;expiresAtMs:number;revoked:boolean}>;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;scopeExpiresAtMs:number}>;
export type HistoryWindow=Readonly<{startUtc:string;endUtc:string}>;
export type CompletionTarget=Readonly<{eventId:string;taskId:string;completedAtUtc:string;sourceRevision:number}>;
export type HistoryProof=Readonly<{bindingKey:string;events:readonly CompletionTarget[];observedAtMs:number;validUntilMs:number}>;
// Authority must independently attest completeness for the exact period, including empty windows.
// It receives no primary rows. If any historical event was purged or coverage is uncertain, return null.
export interface HistoryAuthority{readExpected(binding:HistoryBinding,window:HistoryWindow,bindingKey:string,signal:AbortSignal):Promise<HistoryProof|null>}
type Value=string|number|null;
interface Statement{bind(...values:Value[]):Statement}
export interface HistoryDatabase{prepare(sql:string):Statement;batch(statements:Statement[]):Promise<readonly {success:boolean;results?:unknown[]}[]>}
export type HistoryInventory=Readonly<{coverage:HistoryWindow&{complete:true};completions:readonly {ownerScope:string;recipientScope:string;eventId:string;taskId:string;completedAtUtc:string}[]}>;
const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const identity=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(v);
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const sql=`SELECT h.owner AS auth_owner,h.session_id,h.issuer,h.subject,h.epoch AS authority_epoch,h.expires_at,h.revoked,a.active,a.reconciled AS auth_reconciled,b.recipient,b.recovery_epoch,b.config_revision,b.enabled,b.reconciled AS scope_reconciled,${dbNow} AS now_ms,
 e.epoch,e.source_key,e.task_id,e.current_revision,e.payload
 FROM auth_session h JOIN auth_owner_authority a ON a.owner=h.owner AND a.issuer=h.issuer AND a.subject=h.subject AND a.epoch=h.epoch
 JOIN app_owner_scope b ON b.owner=h.owner AND b.authority_epoch=h.epoch
 LEFT JOIN (SELECT ev.owner,ev.epoch,ev.source_key,s.id AS task_id,s.revision AS current_revision,ev.payload FROM tx_event ev JOIN tx_source s ON s.source_key=ev.source_key AND s.owner=ev.owner AND s.kind='task'
 WHERE json_extract(ev.payload,'$.type')='complete' AND json_extract(ev.payload,'$.occurredAtUtc')>=? AND json_extract(ev.payload,'$.occurredAtUtc')<?) e ON e.owner=h.owner
 AND EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=e.source_key AND t.owner=h.owner AND t.recipient=b.recipient AND t.recovery_epoch=b.recovery_epoch AND t.allowed=1)
 WHERE h.owner=? AND h.session_id=? AND h.issuer=? AND h.subject=? AND h.epoch=? AND h.expires_at=? AND h.revoked=0 AND h.issued_at>=0 AND h.issued_at<=${dbNow}
 AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND b.enabled=1 AND b.reconciled=1
 AND ${dbNow}>=? AND ${dbNow}<h.expires_at AND ${dbNow}<? ORDER BY e.epoch LIMIT 201`;
export async function readCompletionHistory(db:HistoryDatabase,authority:HistoryAuthority,binding:HistoryBinding,window:HistoryWindow,signal:AbortSignal,clock:()=>number):Promise<HistoryInventory|null>{
 try{
  const {kind,ownerId,sessionId,issuer,subject,expiresAtMs,revoked}=binding.principal;
  const p={kind,ownerId,sessionId,issuer,subject,expiresAtMs,revoked},owner=p.ownerId;
  const b={principal:p,recipientScope:binding.recipientScope,authorityEpoch:binding.authorityEpoch,recoveryEpoch:binding.recoveryEpoch,configRevision:binding.configRevision,requestNowMs:binding.requestNowMs,scopeExpiresAtMs:binding.scopeExpiresAtMs},w={startUtc:window.startUtc,endUtc:window.endUtc};
  const start=Date.parse(w.startUtc),end=Date.parse(w.endUtc);
  const valid=(now:number)=>!signal.aborted&&integer(now,0)&&integer(b.requestNowMs,0)&&b.requestNowMs<=now&&integer(p.expiresAtMs)&&integer(b.scopeExpiresAtMs)&&now<b.scopeExpiresAtMs&&b.scopeExpiresAtMs<=p.expiresAtMs;
  if(!instant(w.startUtc)||!instant(w.endUtc)||start>=end||end-start>31*86400000||end>b.requestNowMs||p.kind!=='owner'||p.revoked!==false||!opaque(owner)||!opaque(p.sessionId)||!identity(p.issuer)||!identity(p.subject)||!opaque(b.recipientScope)||!integer(b.authorityEpoch)||!integer(b.recoveryEpoch)||!integer(b.configRevision)||!valid(clock()))return null;
  const key=JSON.stringify(['pcc-completion-history-v1',p,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs,w]);
  async function read():Promise<CompletionTarget[]>{
   const before=clock();if(!valid(before))throw Error('authority');
   const result=await db.batch([db.prepare(sql).bind(w.startUtc,w.endUtc,owner,p.sessionId,p.issuer,p.subject,b.authorityEpoch,p.expiresAtMs,b.recipientScope,b.recoveryEpoch,b.configRevision,before,b.scopeExpiresAtMs)]),out=result[0],after=clock();
   if(result.length!==1||out?.success!==true||!Array.isArray(out.results)||out.results.length<1||out.results.length>200||!valid(after)||after<before)throw Error('read');
   const events:CompletionTarget[]=[];let previous=0;
   for(const r of out.results){
    if(!object(r)||r.auth_owner!==owner||r.session_id!==p.sessionId||r.issuer!==p.issuer||r.subject!==p.subject||r.authority_epoch!==b.authorityEpoch||r.expires_at!==p.expiresAtMs||r.revoked!==0||r.active!==1||r.auth_reconciled!==1||r.recipient!==b.recipientScope||r.recovery_epoch!==b.recoveryEpoch||r.config_revision!==b.configRevision||r.enabled!==1||r.scope_reconciled!==1||!integer(r.now_ms,0)||r.now_ms<before||r.now_ms>=b.scopeExpiresAtMs)throw Error('authority');
    if(r.epoch===null){if(out.results.length!==1||r.source_key!==null||r.task_id!==null||r.payload!==null||r.current_revision!==null)throw Error('empty');continue;}
    if(!integer(r.epoch)||r.epoch<=previous||!opaque(r.task_id)||r.source_key!==JSON.stringify([owner,'task',r.task_id])||!integer(r.current_revision)||typeof r.payload!=='string'||new TextEncoder().encode(r.payload).length>2048)throw Error('event');
    const e:unknown=JSON.parse(r.payload);
    if(!object(e)||!exact(e,['type','sourceId','sourceRevision','occurredAtUtc','safeLabel'])||e.type!=='complete'||e.sourceId!==r.task_id||!integer(e.sourceRevision)||e.sourceRevision>r.current_revision||!instant(e.occurredAtUtc)||e.occurredAtUtc<w.startUtc||e.occurredAtUtc>=w.endUtc||e.safeLabel!=='Productivity item updated')throw Error('event');
    previous=r.epoch;events.push({eventId:'completion-'+r.epoch,taskId:r.task_id,completedAtUtc:e.occurredAtUtc,sourceRevision:e.sourceRevision});
   }
   return events;
  }
  const first=await read(),observed=clock();if(!valid(observed))return null;
  const proofSignal=AbortSignal.any([signal,AbortSignal.timeout(Math.min(5000,b.scopeExpiresAtMs-observed))]);
  const proof=await authority.readExpected(structuredClone(b),structuredClone(w),key,proofSignal),checked=clock();
  if(proofSignal.aborted||!valid(checked)||checked<observed||!proof||!object(proof)||!exact(proof,['bindingKey','events','observedAtMs','validUntilMs'])||proof.bindingKey!==key||!Array.isArray(proof.events)||proof.events.length!==first.length||!integer(proof.observedAtMs,0)||proof.observedAtMs<observed||proof.observedAtMs>checked||!integer(proof.validUntilMs)||proof.validUntilMs<=checked||proof.validUntilMs>b.scopeExpiresAtMs)return null;
  if(JSON.stringify(proof.events)!==JSON.stringify(first))return null;
  const deadline=proof.validUntilMs,second=await read(),finished=clock();
  if(proofSignal.aborted||!valid(finished)||finished<checked||finished>=deadline||JSON.stringify(second)!==JSON.stringify(first))return null;
  return {coverage:{...w,complete:true},completions:second.map(({eventId,taskId,completedAtUtc})=>({ownerScope:owner,recipientScope:b.recipientScope,eventId,taskId,completedAtUtc}))};
 }catch{return null;}
}
