import { SOURCES, type Batch, type Rights } from './recorded-sources.ts';
import type { IntelligenceReadStore } from './read-service.ts';

// Bind only a reviewed, server-owned primary SELECT. No route, schema, writes or provider calls.
export const MAX_SNAPSHOT_BYTES = 96 * 1024;
export interface PrimaryDatabase {
  prepare(sql: string): { bind(...values: unknown[]): { first<T>(): Promise<T | null> } };
}
export interface IndependentAuthority {
  readCurrent(binding: RequestBinding): Promise<unknown>;
}
export type RequestBinding = Readonly<{
  principal: Readonly<{kind:'owner';ownerId:string;sessionId:string;issuer:string;subject:string;expiresAtMs:number;revoked:false}>;
  recipientScope:string; authorityEpoch:number; recoveryEpoch:number; configRevision:number;
  requestNowMs:number; scopeExpiresAtMs:number;
}>;
export interface BoundIntelligenceReadStore extends IntelligenceReadStore {
  recheckCurrent():Promise<boolean>;
  validAt(now:number, projectedAt:number):boolean;
}
type Authority = Readonly<{
  ownerScope: string; authorityEpoch: number; purgeEpoch: number; recoveryEpoch: number;
  stateRevision: number; admittedSnapshotDigest:string; authorityExpiresAtMs:number; reconciled: true; revoked: false;
  retainFromLocalDate: string; purgedThroughLocalDate: string | null; rights: readonly Rights[];
}>;
const enc = new TextEncoder();
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const exact = (v: unknown, keys: readonly string[]): v is Record<string, unknown> => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const opaque = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 128 && !/[^A-Za-z0-9_-]/.test(v);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && v.trim() === v && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
function instant(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
}
const digest = (v:unknown):v is string => typeof v==='string' && /^[0-9a-f]{64}$/.test(v);
const ms = (v:unknown):v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=0 && v<=8640000000000000;
const identity=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(v);
const date = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && instant(`${v}T00:00:00.000Z`);
// A revoked/expired policy remains valid authority metadata, not display permission.
function rights(v: unknown): Rights | null {
  if (!exact(v,['source','revision','validUntil','display','store','verifiedFirstParty','document','edition','region','kind']) ||
      (v.source !== 'arxiv' && v.source !== 'cag-holidays') || !positive(v.revision) || !instant(v.validUntil) ||
      typeof v.display !== 'boolean' || typeof v.store !== 'boolean' || typeof v.verifiedFirstParty !== 'boolean' ||
      v.document !== SOURCES[v.source].document || !text(v.edition,32) || !text(v.region,96) || v.kind !== 'recorded') return null;
  return {source:v.source,revision:v.revision,validUntil:v.validUntil,display:v.display,store:v.store,
    verifiedFirstParty:v.verifiedFirstParty,document:SOURCES[v.source].document,edition:v.edition,region:v.region,kind:'recorded'};
}
function authority(v: unknown, scope: string): Authority | null {
  if (!exact(v,['ownerScope','authorityEpoch','purgeEpoch','recoveryEpoch','stateRevision','admittedSnapshotDigest','authorityExpiresAtMs','reconciled','revoked','retainFromLocalDate','purgedThroughLocalDate','rights']) ||
      v.ownerScope !== scope || !positive(v.authorityEpoch) || !positive(v.purgeEpoch) || !positive(v.recoveryEpoch) || !positive(v.stateRevision) || !digest(v.admittedSnapshotDigest) || !ms(v.authorityExpiresAtMs) ||
      v.reconciled !== true || v.revoked !== false || !date(v.retainFromLocalDate) || !(v.purgedThroughLocalDate === null || date(v.purgedThroughLocalDate)) ||
      !Array.isArray(v.rights) || v.rights.length > 2) return null;
  const policies: Rights[] = [];
  for (const raw of v.rights) { const p=rights(raw); if(!p || policies.some(x=>x.source===p.source))return null; policies.push(p); }
  policies.sort((a,b)=>a.source.localeCompare(b.source));
  return {ownerScope:scope,authorityEpoch:v.authorityEpoch,purgeEpoch:v.purgeEpoch,recoveryEpoch:v.recoveryEpoch,stateRevision:v.stateRevision,admittedSnapshotDigest:v.admittedSnapshotDigest,authorityExpiresAtMs:v.authorityExpiresAtMs,
    reconciled:true,revoked:false,retainFromLocalDate:v.retainFromLocalDate,purgedThroughLocalDate:v.purgedThroughLocalDate,rights:policies};
}
function batches(v: unknown, a: Authority): {batches:Batch[];runFailed:boolean} | null {
  if (typeof v !== 'string' || v.length > MAX_SNAPSHOT_BYTES || enc.encode(v).length > MAX_SNAPSHOT_BYTES) return null;
  let parsed: unknown; try { parsed=JSON.parse(v); } catch { return null; }
  if (!exact(parsed,['batches','runFailed']) || !Array.isArray(parsed.batches) || parsed.batches.length>2 || typeof parsed.runFailed!=='boolean') return null;
  const out: Batch[]=[];
  for (const raw of parsed.batches) {
    if(!exact(raw,['rights','observedAt','headlines','events']) || !instant(raw.observedAt) || !Array.isArray(raw.headlines) || raw.headlines.length>4 || !Array.isArray(raw.events) || raw.events.length>100) return null;
    const p=rights(raw.rights); if(!p || out.some(x=>x.rights.source===p.source)) return null;
    const localDay=new Date(Date.parse(raw.observedAt)+330*60_000).toISOString().slice(0,10);
    if(localDay<a.retainFromLocalDate || (a.purgedThroughLocalDate!==null && localDay<=a.purgedThroughLocalDate)) return null;
    // The existing readIntelligence/projectRecorded validates each source row and copies only safe DTO fields.
    // These bounded arrays are admitted storage input, not authenticated by JSON parsing; never expose them directly.
    out.push({rights:p,observedAt:raw.observedAt,headlines:raw.headlines as Batch['headlines'],events:raw.events as Batch['events']});
  }
  return {batches:out,runFailed:parsed.runFailed};
}
/** Request-bound primary read. S01 supplies a reviewed static SELECT which joins
 * auth_session, auth_owner_authority and app_owner_scope in the SAME statement.
 * The DB clock gates session/scope/authority expiry, issue time and request time.
 * No raw session secret or CSRF is copied. Snapshot digest comes from independently
 * verified admitted state, not merely a digest column in the restored database.
 * Each store instance serves exactly one request/read; do not share it across requests.
 */
export function createPersistentIntelligenceStore(db:PrimaryDatabase, primarySelect:string, independent:IndependentAuthority,
  input:RequestBinding, clock:()=>number=Date.now):BoundIntelligenceReadStore {
  const q=input.principal;
  const b:RequestBinding=Object.freeze({principal:Object.freeze({kind:q.kind,ownerId:q.ownerId,sessionId:q.sessionId,issuer:q.issuer,subject:q.subject,expiresAtMs:q.expiresAtMs,revoked:q.revoked}),
    recipientScope:input.recipientScope,authorityEpoch:input.authorityEpoch,recoveryEpoch:input.recoveryEpoch,configRevision:input.configRevision,
    requestNowMs:input.requestNowMs,scopeExpiresAtMs:input.scopeExpiresAtMs});
  const p=b.principal;
  const scope=p.ownerId;
  let attempted=false, accepted:Authority|null=null, lastChecked:number|null=null;
  function bindingValid(now:number):boolean {
    return p.kind==='owner'&&p.revoked===false&&opaque(scope)&&opaque(p.sessionId)&&identity(p.issuer)&&identity(p.subject)&&
      opaque(b.recipientScope)&&positive(b.authorityEpoch)&&positive(b.recoveryEpoch)&&positive(b.configRevision)&&
      ms(now)&&ms(b.requestNowMs)&&now>=b.requestNowMs&&ms(p.expiresAtMs)&&ms(b.scopeExpiresAtMs)&&
      b.scopeExpiresAtMs<=p.expiresAtMs&&now<b.scopeExpiresAtMs&&now<p.expiresAtMs;
  }
  function current(a:Authority|null,now:number):a is Authority {
    return a!==null&&bindingValid(now)&&a.authorityEpoch===b.authorityEpoch&&a.recoveryEpoch===b.recoveryEpoch&&
      now<a.authorityExpiresAtMs;
  }
  function validAt(now:number,projectedAt:number):boolean {
    if(!current(accepted,now)||lastChecked===null||!ms(projectedAt)||projectedAt<b.requestNowMs||now<projectedAt||now<lastChecked)return false;
    // A projection must not survive a source rights expiry crossed since projection.
    return accepted.rights.every(r=>{const expires=Date.parse(r.validUntil);return expires<=projectedAt||expires>now;});
  }
  return Object.freeze({
    async readVerified(ownerScope:string) {
      if(attempted||ownerScope!==scope)return null;attempted=true;
      try {
        const start=clock();if(!bindingValid(start))return null;
        const before=authority(await independent.readCurrent(b),scope);const queryNow=clock();
        if(queryNow<start||!current(before,queryNow))return null;
        const row=await db.prepare(primarySelect).bind(scope,before.authorityEpoch,before.purgeEpoch,before.recoveryEpoch,before.stateRevision,
          before.admittedSnapshotDigest,MAX_SNAPSHOT_BYTES,p.sessionId,p.issuer,p.subject,p.expiresAtMs,b.recipientScope,b.configRevision,
          b.scopeExpiresAtMs,before.authorityExpiresAtMs,queryNow).first<unknown>();
        if(!exact(row,['owner_scope','authority_epoch','purge_epoch','recovery_epoch','state_revision','snapshot_json','admitted_snapshot_digest'])||
          row.owner_scope!==scope||row.authority_epoch!==before.authorityEpoch||row.purge_epoch!==before.purgeEpoch||
          row.recovery_epoch!==before.recoveryEpoch||row.state_revision!==before.stateRevision||row.admitted_snapshot_digest!==before.admittedSnapshotDigest||
          typeof row.snapshot_json!=='string'||row.snapshot_json.length>MAX_SNAPSHOT_BYTES||/[\p{Cs}]/u.test(row.snapshot_json))return null;
        const bytes=enc.encode(row.snapshot_json);if(bytes.length>MAX_SNAPSHOT_BYTES)return null;
        const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
        if(actual!==before.admittedSnapshotDigest)return null;
        const state=batches(row.snapshot_json,before);if(!state)return null;
        const after=authority(await independent.readCurrent(b),scope),end=clock();
        if(end<queryNow||!current(after,end)||JSON.stringify(after)!==JSON.stringify(before))return null;
        accepted=after;lastChecked=end;
        return {ownerScope:scope,reconciled:true,revoked:false,rights:after.rights,batches:state.batches,runFailed:state.runFailed};
      }catch{return null;}
    },
    async recheckCurrent() {
      if(!accepted||lastChecked===null)return false;
      try{const a=authority(await independent.readCurrent(b),scope),end=clock();
        if(end<lastChecked||!current(a,end)||JSON.stringify(a)!==JSON.stringify(accepted)){accepted=null;return false;}
        lastChecked=end;return true;
      }catch{accepted=null;return false;}
    },validAt
  });
}
