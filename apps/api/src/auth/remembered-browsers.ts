// One trusted person's computer that stays signed in, set up with a one-time link.
// Its sessions carry the owner's identity, so every existing check applies to them, and
// "rb_<browser id>_<random>" as their id, which tells the two people apart on each request.
// The owner's own sign-in never comes here, so a missing or damaged table cannot affect it.
import {ownerDisplayName} from '../../../../packages/shared-core/owner-presentation';
import {computerId,type Computer,type ComputerEnd} from '../../../../packages/shared-core/computer-access';
import {earliestDbTime} from '../core/clock-tolerance';
import {deriveOwnerPrincipal} from '../security/session-guard';
import {DB_NOW,REMEMBERED_PREFIX,openText,sealText,sessionInsert,type AuthDatabase,type Statement,type Value} from './auth-storage';
import {hashSecret,instant,opaque,randomSecret,secret,type OwnerIdentity} from './oidc-flow';
import {SESSION_TTL_MS,type OwnerAuthority} from './session-service';
export const REMEMBERED_TTL_MS=180*24*60*60_000;
export const LINK_TTL_MS=60*60_000;
export const RECENT_SIGN_IN_MS=15*60_000;
// Tabs opened together all send the same cookie; only the first of them rotates it.
export const ROTATION_GRACE_MS=60_000;
export const MAX_BROWSERS=5,MAX_BROWSER_SESSIONS=8;
const KEEP_ENDED_MS=30*24*60*60_000,MAX_LISTED=50;
export type CancelReason=Extract<ComputerEnd,'owner'|'signed-out'|'copied'>;
export type Created=Readonly<{state:'created';token:string;expiresAtMs:number}>|Readonly<{state:'stale'|'full'|'refused'}>;
export type Renewal=Readonly<{state:'session';token:string;expiresAtMs:number;cookie:string|null}>|Readonly<{state:'ended'|'busy'|'unavailable'}>;
type Row=Record<string,unknown>;
type Held=Readonly<{id:string;hash:string}>;
const sessionPrefix=(id:string)=>REMEMBERED_PREFIX+id+'_';
const nameAAD=(id:string,owner:string,epoch:number)=>['remembered-browser-v1',id,owner,epoch];
export const isRememberedSession=(sessionId:string)=>sessionId.startsWith(REMEMBERED_PREFIX);
/** Null for the owner's own sessions. */
export const rememberedBrowserId=(sessionId:string):string|null=>/^rb_([a-f0-9]{32})_[a-f0-9]{64}$/.exec(sessionId)?.[1]??null;
export function createRememberedBrowsers(db:AuthDatabase,key:CryptoKey,identity:OwnerIdentity,clock:()=>number){
 const {ownerId:owner,issuer,subject}=identity;
 async function run(statements:Statement[]){const out=await db.batch(statements);if(out.length!==statements.length||out.some(r=>r?.success!==true))throw Error('UNAVAILABLE');return out;}
 const stmt=(sql:string,args:readonly Value[])=>db.prepare(sql).bind(...args);
 const rows=(result:{results?:unknown[]}|undefined)=>(result?.results??[]) as Row[];
 const changes=(result:{meta?:{changes?:number}}|undefined)=>result?.meta?.changes??0;
 // Raising the authority epoch ends every remembered browser along with every session.
 const authority=(epoch:string)=>`EXISTS(SELECT 1 FROM auth_owner_authority a WHERE a.owner=? AND a.issuer=? AND a.subject=? AND a.epoch=${epoch} AND a.active=1 AND a.reconciled=1)`;
 const authorityArgs=[owner,issuer,subject] as const;
 // Why the computer `b` has ended, or null while its link or its access can still be used.
 const endedReason=`CASE WHEN b.cancelled_at IS NOT NULL THEN b.cancel_reason WHEN b.link_hash IS NOT NULL AND b.link_expires_at<=${DB_NOW} THEN 'unused' WHEN b.expires_at<=${DB_NOW} OR NOT ${authority('b.epoch')} THEN 'expired' END`;
 const usable=`owner=? AND cancelled_at IS NULL AND expires_at>${DB_NOW}`;
 const room=(id:string)=>({sql:`(SELECT count(*) FROM auth_session WHERE owner=? AND revoked=0 AND expires_at>${DB_NOW} AND substr(session_id,1,36)=?)<?`,args:[owner,sessionPrefix(id),MAX_BROWSER_SESSIONS] as const});
 // Cancelling clears the hashes and ends the live sessions in the same transaction.
 const cancelStatements=(id:string,reason:CancelReason,only='',args:readonly Value[]=[])=>[
  stmt(`UPDATE auth_remembered_browser SET cancelled_at=${DB_NOW},cancel_reason=?,link_hash=NULL,secret_hash=NULL,previous_hash=NULL WHERE id=? AND owner=? AND cancelled_at IS NULL${only}`,[reason,id,owner,...args]),
  stmt('UPDATE auth_session SET revoked=1 WHERE owner=? AND substr(session_id,1,36)=? AND revoked=0 AND EXISTS(SELECT 1 FROM auth_remembered_browser WHERE id=? AND owner=? AND cancelled_at IS NOT NULL)',[owner,sessionPrefix(id),id,owner]),
  stmt('SELECT count(*) AS n FROM auth_remembered_browser WHERE id=? AND owner=? AND cancelled_at IS NOT NULL',[id,owner])];
 async function cancel(id:string,reason:CancelReason):Promise<boolean>{
  if(!computerId(id))return false;
  return rows((await run(cancelStatements(id,reason)))[2])[0]?.n===1;
 }
 // Takes an ended computer off the list. True once it is gone, also when it already was. One that
 // ran out by time was never cancelled, so a session it opened may still be live: that ends too.
 // The sessions come second and look for the missing row, so neither can outlive the other.
 async function dismiss(id:string):Promise<boolean>{
  if(!computerId(id))return false;
  const out=await run([
   stmt(`DELETE FROM auth_remembered_browser AS b WHERE b.id=? AND b.owner=? AND ${endedReason} IS NOT NULL`,[id,owner,...authorityArgs]),
   stmt('UPDATE auth_session SET revoked=1 WHERE owner=? AND substr(session_id,1,36)=? AND revoked=0 AND NOT EXISTS(SELECT 1 FROM auth_remembered_browser WHERE id=? AND owner=?)',[owner,sessionPrefix(id),id,owner]),
   stmt('SELECT count(*) AS n FROM auth_remembered_browser WHERE id=? AND owner=?',[id,owner])]);
  return rows(out[2])[0]?.n===0;
 }
 async function held(cookie:string):Promise<Held|null>{
  const parts=cookie.split('.'),[id,value]=parts;
  return parts.length===2&&computerId(id)&&secret(value)?{id,hash:await hashSecret(value)}:null;
 }
 // The database compares hashes, never the secret itself.
 async function find({id,hash}:Held):Promise<Row|null>{
  const [r]=await run([stmt(`SELECT b.epoch,a.epoch AS current_epoch,a.active,a.reconciled,CASE WHEN b.cancelled_at IS NULL AND b.expires_at>${DB_NOW} THEN 1 ELSE 0 END AS usable,CASE WHEN b.secret_hash=? THEN 'current' WHEN b.previous_hash=? AND b.rotated_at>${DB_NOW}-${ROTATION_GRACE_MS} THEN 'just-replaced' WHEN b.previous_hash=? THEN 'previous' WHEN b.rotated_at>${DB_NOW}-${ROTATION_GRACE_MS} THEN 'unsettled' ELSE 'other' END AS match FROM auth_remembered_browser b JOIN auth_owner_authority a ON a.owner=b.owner AND a.issuer=? AND a.subject=? WHERE b.id=? AND b.owner=?`,[hash,hash,hash,issuer,subject,id,owner])]);
  return rows(r)[0]??null;
 }
 const valid=(row:Row)=>row.usable===1&&(row.match==='current'||row.match==='just-replaced'||row.match==='previous');
 async function open(row:Row):Promise<string|null>{
  try{return typeof row.id==='string'&&typeof row.epoch==='number'?ownerDisplayName(await openText(key,row.sealed_name,nameAAD(row.id,owner,row.epoch))):null;}catch{return null;}
 }
 async function session(id:string,epoch:number,limit:Readonly<{sql:string;args:readonly Value[]}>){
  // Dated one second back, whole: a session can be read only once the database's own clock has
  // reached its start, and that clock may run behind. A session unreadable at first would be
  // renewed again and again.
  const now=clock(),issued=earliestDbTime(now),token=randomSecret(),live:OwnerAuthority={...identity,authorityEpoch:epoch,active:true};
  const record=Object.freeze({...identity,sessionId:sessionPrefix(id)+randomSecret(),authorityEpoch:epoch,issuedAtMs:issued,expiresAtMs:issued+SESSION_TTL_MS,csrf:randomSecret(),revoked:false});
  if(!instant(now)||!deriveOwnerPrincipal(record,live,null,now))throw Error('UNAVAILABLE');
  return {token,expiresAtMs:record.expiresAtMs,insert:await sessionInsert(db,key,await hashSecret(token),record,live,issued,limit)};
 }
 return Object.freeze({
  // False until the owner has applied the table.
  async ready():Promise<boolean>{const [r]=await run([stmt("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name=?",['auth_remembered_browser'])]);return rows(r)[0]?.n===1;},
  // Computers with access come first: they are few, and the limit must never hide one.
  async list():Promise<readonly Computer[]>{
   const [r]=await run([stmt(`SELECT b.*,${endedReason} AS reason FROM auth_remembered_browser b WHERE b.owner=? AND COALESCE(b.cancelled_at,b.expires_at,b.link_expires_at)>${DB_NOW}-${KEEP_ENDED_MS} ORDER BY reason IS NOT NULL,b.created_at DESC,b.id LIMIT ${MAX_LISTED}`,[...authorityArgs,owner])]);
   return Promise.all(rows(r).map(async row=>{
    const end=row.expires_at??row.link_expires_at;
    if(!computerId(row.id)||!instant(row.created_at)||!instant(end)||(row.last_used_at!==null&&!instant(row.last_used_at)))throw Error('UNAVAILABLE');
    const reason=row.reason as ComputerEnd|null;
    return Object.freeze({id:row.id,name:await open(row),state:reason!==null?'ended' as const:row.link_hash!==null?'waiting' as const:'active' as const,reason,createdAtMs:row.created_at,lastUsedAtMs:row.last_used_at,expiresAtMs:end});
   }));
  },
  /** Whether this owner session is fresh enough to create a link. */
  async recent(sessionId:string):Promise<boolean>{
   const [r]=await run([stmt(`SELECT count(*) AS n FROM auth_session WHERE session_id=? AND owner=? AND revoked=0 AND issued_at>${DB_NOW}-${RECENT_SIGN_IN_MS}`,[sessionId,owner])]);return rows(r)[0]?.n===1;
  },
  // Only a recent sign-in may create a link: otherwise a copied session cookie, which ends
  // within hours, could be turned into access that lasts.
  async create(name:unknown,sessionId:string,epoch:number):Promise<Created>{
   const shown=ownerDisplayName(name);if(shown===null||!opaque(sessionId)||isRememberedSession(sessionId)||!instant(epoch)||epoch<1)return {state:'refused'};
   const id=randomSecret().slice(0,32),token=randomSecret(),sealed=await sealText(key,shown,nameAAD(id,owner,epoch));
   const recent=`EXISTS(SELECT 1 FROM auth_session WHERE session_id=? AND owner=? AND epoch=? AND revoked=0 AND expires_at>${DB_NOW} AND issued_at>${DB_NOW}-${RECENT_SIGN_IN_MS})`;
   const used=`(SELECT count(*) FROM auth_remembered_browser WHERE owner=? AND epoch=? AND cancelled_at IS NULL AND COALESCE(expires_at,link_expires_at)>${DB_NOW})`;
   const out=await run([
    stmt(`DELETE FROM auth_remembered_browser WHERE owner=? AND COALESCE(cancelled_at,expires_at,link_expires_at)<=${DB_NOW}-${KEEP_ENDED_MS}`,[owner]),
    stmt(`INSERT INTO auth_remembered_browser(id,owner,epoch,sealed_name,link_hash,link_expires_at,created_at) SELECT ?,?,?,?,?,${DB_NOW}+${LINK_TTL_MS},${DB_NOW} WHERE ${authority('?')} AND ${recent} AND ${used}<?`,[id,owner,epoch,sealed,await hashSecret(token),...authorityArgs,epoch,sessionId,owner,epoch,owner,epoch,MAX_BROWSERS]),
    stmt(`SELECT ${recent} AS recent,${used} AS used,(SELECT link_expires_at FROM auth_remembered_browser WHERE id=?) AS until`,[sessionId,owner,epoch,owner,epoch,id])]);
   const after=rows(out[2])[0]??{},until=after.until;
   if(changes(out[1])===1&&instant(until))return {state:'created',token,expiresAtMs:until};
   return {state:after.recent!==1?'stale':Number(after.used)>=MAX_BROWSERS?'full':'refused'};
  },
  cancel,
  dismiss,
  // `candidate` is a random value only this browser holds; it becomes its first secret. The
  // link works once. A second press in the same browser finds that same secret and succeeds
  // again, so a double click or a lost answer does not strand the person.
  async redeem(token:string,candidate:string):Promise<string|null>{
   if(!secret(token)||!secret(candidate))return null;
   const hash=await hashSecret(candidate);
   const [taken]=await run([stmt(`UPDATE auth_remembered_browser SET link_hash=NULL,secret_hash=?,rotated_at=${DB_NOW},last_used_at=${DB_NOW},expires_at=${DB_NOW}+${REMEMBERED_TTL_MS} WHERE link_hash=? AND owner=? AND cancelled_at IS NULL AND link_expires_at>${DB_NOW} AND ${authority('auth_remembered_browser.epoch')} RETURNING id`,[hash,await hashSecret(token),owner,...authorityArgs])]);
   const [again]=rows(taken).length?[taken]:await run([stmt(`SELECT id FROM auth_remembered_browser WHERE ${usable} AND (secret_hash=? OR previous_hash=?)`,[owner,hash,hash])]);
   const id=rows(again)[0]?.id;return computerId(id)?id+'.'+candidate:null;
  },
  /** Whether this cookie would still open the app. Changes nothing. */
  async recognises(cookie:string):Promise<boolean>{
   const h=await held(cookie),row=h&&await find(h);return !!row&&valid(row)&&row.epoch===row.current_epoch;
  },
  async renew(cookie:string):Promise<Renewal>{
   const h=await held(cookie);if(!h)return {state:'ended'};
   const {id,hash}=h;
   // A sibling tab may rotate between the read and the write, so the decision is made again.
   for(let attempt=0;attempt<3;attempt++){
    const row=await find(h);
    if(!row||row.usable!==1||row.epoch!==row.current_epoch)return {state:'ended'};
    if(row.active!==1||row.reconciled!==1||typeof row.epoch!=='number')return {state:'unavailable'};
    // Requests of one browser can overtake each other just after a renewal, so an older secret
    // proves nothing yet. It opens nothing either.
    if(row.match==='unsettled')return {state:'busy'};
    if(row.match==='other'){
     // Every newer secret went to one browser only, so an older one means a copied cookie.
     const out=await run(cancelStatements(id,'copied',` AND secret_hash IS NOT NULL AND rotated_at<=${DB_NOW}-${ROTATION_GRACE_MS} AND secret_hash<>? AND (previous_hash IS NULL OR previous_hash<>?)`,[hash,hash]));
     if(rows(out[2])[0]?.n===1)return {state:'ended'};
     continue;
    }
    const limit=room(id),still=(held:string,args:readonly Value[])=>({sql:`EXISTS(SELECT 1 FROM auth_remembered_browser WHERE id=? AND ${usable} AND ${held}) AND ${limit.sql}`,args:[id,owner,...args,...limit.args]});
    if(row.match==='just-replaced'){
     const s=await session(id,row.epoch,still(`previous_hash=? AND rotated_at>${DB_NOW}-${ROTATION_GRACE_MS}`,[hash]));
     if(changes((await run([s.insert]))[0])===1)return {state:'session',token:s.token,expiresAtMs:s.expiresAtMs,cookie:null};
     continue;
    }
    // The replaced secret stays valid until the new one is used, in case this answer is lost.
    const next=randomSecret(),nextHash=await hashSecret(next),s=await session(id,row.epoch,still('secret_hash=?',[nextHash]));
    const out=await run([
     stmt(`UPDATE auth_remembered_browser SET secret_hash=?,previous_hash=?,rotated_at=${DB_NOW},last_used_at=${DB_NOW},expires_at=${DB_NOW}+${REMEMBERED_TTL_MS} WHERE id=? AND ${usable} AND (secret_hash=? OR (previous_hash=? AND rotated_at<=${DB_NOW}-${ROTATION_GRACE_MS})) AND ${authority('auth_remembered_browser.epoch')} AND ${limit.sql}`,[nextHash,hash,id,owner,hash,hash,...authorityArgs,...limit.args]),
     s.insert]);
    if(changes(out[0])===1&&changes(out[1])===1)return {state:'session',token:s.token,expiresAtMs:s.expiresAtMs,cookie:id+'.'+next};
   }
   // Still valid, but too many tabs at once: the session one of them got soon serves them all.
   return {state:'busy'};
  },
  /** The computer a cookie names. Whether its secret is still valid is not checked, so this proves nothing. */
  async named(cookie:string):Promise<string|null>{return (await held(cookie))?.id??null;},
  async name(sessionId:string):Promise<string|null>{
   const id=rememberedBrowserId(sessionId);if(id===null)return null;
   const [r]=await run([stmt('SELECT id,epoch,sealed_name FROM auth_remembered_browser WHERE id=? AND owner=? AND cancelled_at IS NULL',[id,owner])]),row=rows(r)[0];return row?open(row):null;
  }
 });
}
export type RememberedBrowsers=ReturnType<typeof createRememberedBrowsers>;
