import type {RequestBinding} from './persistent-read';
import type {PublicV2Port,V2Admission,V2SnapshotRow} from './upstream/v2-projection';

// S01 supplies one reviewed, static SELECT and independent admission resolver.
// No route, schema, writer, dynamic SQL or extra admission ledger here.
export interface V2PrimaryDatabase {
 prepare(sql:string):{bind(...args:unknown[]):{all<T>():Promise<{success:boolean;results:T[]}>}};
}
const enc=new TextEncoder();
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const identity=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const ms=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000-330*60000;
const allowed=new Set(['pib','un-geneva','arxiv-ai','arxiv-se','nist-it','calendar']);
function current(b:RequestBinding,a:V2Admission,n:number):boolean {
 const p=b.principal;
 return ms(n)&&p.kind==='owner'&&p.revoked===false&&opaque(p.ownerId)&&opaque(p.sessionId)&&identity(p.issuer)&&identity(p.subject)&&opaque(b.recipientScope)&&positive(b.authorityEpoch)&&positive(b.recoveryEpoch)&&positive(b.configRevision)&&ms(b.requestNowMs)&&b.requestNowMs<=n&&ms(p.expiresAtMs)&&ms(b.scopeExpiresAtMs)&&n<b.scopeExpiresAtMs&&b.scopeExpiresAtMs<=p.expiresAtMs&&a.ownerScope===p.ownerId&&a.recipientScope===b.recipientScope&&a.authorityEpoch===b.authorityEpoch&&a.recoveryEpoch===b.recoveryEpoch&&a.configRevision===b.configRevision&&positive(a.purgeEpoch)&&positive(a.stateRevision)&&a.reconciled===true&&a.revoked===false&&ms(a.authorityExpiresAtMs)&&n<a.authorityExpiresAtMs;
}
type Expected=Readonly<{key:V2SnapshotRow['key'];digest:string;revision:number;cap:number}>;
function inventory(a:V2Admission):readonly Expected[]|null {
 if(!Array.isArray(a.news)||a.news.length>4)return null;
 const rows:Expected[]=a.news.map(x=>({key:x.source,digest:x.digest,revision:x.policy.revision,cap:8192}));
 if(a.calendar)rows.push({key:'calendar',digest:a.calendar.digest,revision:a.calendar.revision,cap:32768});
 if(rows.some(x=>!allowed.has(x.key)||!hex(x.digest)||!positive(x.revision))||new Set(rows.map(x=>x.key)).size!==rows.length)return null;
 return rows.sort((x,y)=>x.key.localeCompare(y.key));
}
/** SELECT binds expected inventory JSON and full live session/scope/deadline in the same statement.
 * Returns exact rows {authorized:1,key,digest,snapshotJson}, or exactly one all-null
 * row with authorized:1 for an independently empty inventory. No gate means no rows.
 * It must apply per-row byte cap BEFORE transport and match source revision and exact
 * expected digest from independent authority, never derive expected data from mirror rows.
 * Return null on any missing/extra/duplicate row, mismatch, abort or expiry.
 */
export function createV2PrimaryPort(db:V2PrimaryDatabase,primarySelect:string,readAuthority:PublicV2Port['readAuthority'],clock:()=>number=Date.now):PublicV2Port {
 return Object.freeze({readAuthority,async readExact(b:RequestBinding,a:V2Admission,signal:AbortSignal){try{
  const start=clock();if(signal.aborted||!current(b,a,start))return null;
  const expected=inventory(a);if(!expected)return null;const p=b.principal;
  // The bounded JSON is derived exclusively from independently admitted inventory.
  const expectedJson=JSON.stringify(expected);if(enc.encode(expectedJson).length>2048)return null;
  const result=await db.prepare(primarySelect).bind(expectedJson,p.ownerId,p.sessionId,p.issuer,p.subject,b.authorityEpoch,p.expiresAtMs,b.recipientScope,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs,a.authorityExpiresAtMs,start,a.purgeEpoch,a.stateRevision).all<unknown>();
  const end=clock();if(signal.aborted||end<start||!current(b,a,end)||result.success!==true||!Array.isArray(result.results)||result.results.length!==Math.max(1,expected.length))return null;
  const out:V2SnapshotRow[]=[];
  for(const row of result.results){if(!exact(row,['authorized','key','digest','snapshotJson'])||row.authorized!==1)return null;
   if(expected.length===0)return row.key===null&&row.digest===null&&row.snapshotJson===null?[]:null;
   const e=expected.find(x=>x.key===row.key);if(!e||out.some(x=>x.key===e.key)||row.digest!==e.digest||typeof row.snapshotJson!=='string'||row.snapshotJson.length>e.cap||enc.encode(row.snapshotJson).length>e.cap)return null;
   out.push({key:e.key,digest:e.digest,snapshotJson:row.snapshotJson});
  }return out;
 }catch{return null;}}});
}
