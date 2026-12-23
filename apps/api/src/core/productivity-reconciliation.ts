// Inactive, read-only reconciliation of an already submitted productivity mutation.
// Inputs are trusted server-captured metadata and independently verified current authority,
// never a browser assertion or a request to execute/replay the original mutation.
import {earliestDbTime} from './clock-tolerance';
import {authorize,type Principal} from '../auth/context';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {deriveOwnerPrincipal} from '../security/session-guard';

type Owner=Extract<Principal,{kind:'owner'}>;
type Kind='task'|'goal';
export type CapturedAttempt=Readonly<{
  input:Readonly<{ownerScope:string;kind:Kind;id:string|null;operation:string;key:string;digest:string;expectedRevision:number|null}>;
  recipientScope:string;authorityEpoch:number;recoveryEpoch:number;
}>;
export type CurrentBinding=Readonly<{principal:Owner;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number}>;
export type Reconciliation=Readonly<{status:'unresolved'}>|Readonly<{status:'committed';receipt:Readonly<{id:string;kind:Kind;revision:number}>}>;
type Value=string|number|null;
interface Statement {bind(...values:Value[]):Statement}
export interface ReadDatabase {prepare(sql:string):Statement;batch(statements:Statement[]):Promise<readonly {success:boolean;results?:unknown[]}[]>}
const unresolved=Object.freeze({status:'unresolved'} as const);
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,fields:readonly string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
function json(v:unknown,max:number):unknown{if(typeof v!=='string'||new TextEncoder().encode(v).length>max)throw Error('bounded JSON');return JSON.parse(v);}
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
// One bounded primary read: receipt and its actual target retention are from the same
// statement snapshot as authority. No read of source history, no writes or no-effect inference.
const lookup=`SELECT a.session,a.authority,a.authority_epoch,a.recovery_epoch,a.config_revision,a.mutation_epoch,
 r.record_key,r.owner,r.recipient,r.source_key,r.digest,r.payload,${dbNow} AS now_ms
 FROM tx_authority a JOIN tx_receipt r ON r.record_key=? AND r.owner=a.owner AND r.recipient=a.recipient
 JOIN tx_retention t ON t.source_key=r.source_key AND t.owner=a.owner AND t.recipient=a.recipient AND t.recovery_epoch=a.recovery_epoch
 WHERE a.owner=? AND a.recipient=? AND a.authority_epoch=? AND a.recovery_epoch=? AND a.config_revision=?
 AND a.enabled=1 AND a.reconciled=1 AND t.allowed=1 AND ${dbNow}>=? AND ${dbNow}<? LIMIT 1`;
/** A committed result proves only this exact retained receipt, never permission to write.
 * The trusted caller must retain actual submission identity durably and match the still
 * unresolved UI attempt; never clear uncertainty merely because a receipt is absent.
 * Production additionally requires independent retention/recovery authority, primary D1
 * semantics, verified token/origin resolution and an authoritative submission ledger.
 */
export async function reconcileProductivityReceipt(db:ReadDatabase,current:CurrentBinding,captured:CapturedAttempt,clock:()=>number,canonical?:Readonly<{deadline:number;issuedAtMs:number}>):Promise<Reconciliation>{
 try{
  const b=structuredClone(current),attempt=structuredClone(captured),x=attempt.input,p=b.principal,now=clock();
  if(!integer(now,0)||!integer(b.requestNowMs,0)||b.requestNowMs>now||authorize(p,{kind:'owner'},{ownerId:x.ownerScope},now)!=='allow'||p.kind!=='owner'
    ||!opaque(x.ownerScope)||!opaque(attempt.recipientScope)||attempt.recipientScope!==b.recipientScope||!opaque(x.key)||!digest(x.digest)
    ||!integer(attempt.authorityEpoch)||!integer(b.authorityEpoch)||b.authorityEpoch<attempt.authorityEpoch||!integer(attempt.recoveryEpoch)||b.recoveryEpoch!==attempt.recoveryEpoch||!integer(b.configRevision)
    ||(x.kind!=='task'&&x.kind!=='goal'))return unresolved;
  let revision:number;
  if(x.id===null){if(x.operation!==`POST:${x.kind}:collection`||x.expectedRevision!==null)return unresolved;revision=1;}
  else{if(!opaque(x.id)||![`PATCH:${x.kind}:${x.id}`,`DELETE:${x.kind}:${x.id}`].includes(x.operation)||!integer(x.expectedRevision)||x.expectedRevision===Number.MAX_SAFE_INTEGER)return unresolved;revision=x.expectedRevision+1;}
  const key=JSON.stringify([x.ownerScope,b.recipientScope,x.operation,x.key]);
  const deadline=canonical?.deadline??p.expiresAtMs;
  if(!integer(deadline)||deadline>p.expiresAtMs||deadline<=now)return unresolved;
  const liveGuard=canonical?canonicalProductivityGuard(b,deadline,canonical.issuedAtMs):null;
  const sql=liveGuard?lookup.replace(' LIMIT 1',' AND a.session IS NULL AND a.authority IS NULL AND '+liveGuard.sql+' LIMIT 1'):lookup;
  const results=await db.batch([db.prepare(sql).bind(key,x.ownerScope,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,earliestDbTime(now),deadline,...(liveGuard?.args??[]))]);
  const result=results[0];if(results.length!==1||result?.success!==true||!Array.isArray(result.results)||result.results.length!==1)return unresolved;
  const r=result.results[0],after=clock();
  if(!record(r)||!integer(r.now_ms,0)||r.now_ms<earliestDbTime(now)||r.now_ms>=deadline||!integer(after,0)||after<now||after>=deadline
    ||r.owner!==x.ownerScope||r.recipient!==b.recipientScope||r.record_key!==key||r.digest!==x.digest||r.authority_epoch!==b.authorityEpoch||r.recovery_epoch!==b.recoveryEpoch||r.config_revision!==b.configRevision||!integer(r.mutation_epoch,0))return unresolved;
  if(canonical){if(r.session!==null||r.authority!==null)return unresolved;}
  else{const authority=json(r.authority,4096),session=json(r.session,4096);
  const live=deriveOwnerPrincipal(session,authority,null,Math.max(after,r.now_ms));
  if(!live||!record(authority)||authority.authorityEpoch!==b.authorityEpoch||live.ownerId!==p.ownerId||live.sessionId!==p.sessionId||live.issuer!==p.issuer||live.subject!==p.subject||live.csrf!==p.csrf||live.expiresAtMs!==p.expiresAtMs)return unresolved;}
  const stored=json(r.payload,4096);
  if(!exact(stored,['recordKey','digest','data'])||stored.recordKey!==key||stored.digest!==x.digest||!exact(stored.data,['id','kind','revision']))return unresolved;
  const d=stored.data;
  if(!opaque(d.id)||d.kind!==x.kind||d.revision!==revision||(x.id!==null&&d.id!==x.id)||r.source_key!==JSON.stringify([x.ownerScope,x.kind,d.id]))return unresolved;
  return Object.freeze({status:'committed',receipt:Object.freeze({id:d.id,kind:x.kind,revision})});
 }catch{return unresolved;}
}
