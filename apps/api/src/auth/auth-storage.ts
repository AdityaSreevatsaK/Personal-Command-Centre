import type {CallbackMark} from './callback-diagnostic';
// Primary SQL adapter; route, migration, key custody and independent recovery authority are external.
import {instant,secret,opaque,identity,LOGIN_TTL_MS,type LoginStore,type PendingLogin} from './oidc-flow';
import {SESSION_TTL_MS,MAX_ACTIVE_SESSIONS,SessionStoreError,type SessionStore,type OwnerAuthority,type SessionRecord} from './session-service';
import {deriveOwnerPrincipal} from '../security/session-guard';
import {CLOCK_TOLERANCE_MS,earliestDbTime} from '../core/clock-tolerance';
export type Value=string|number|null;
type Row=Record<string,unknown>;
export interface Statement {bind(...values:Value[]):Statement}
export type BatchResult={success:boolean;results?:unknown[];meta?:{changes?:number}};
export interface AuthDatabase {prepare(sql:string):Statement;batch(statements:Statement[]):Promise<readonly BatchResult[]>}
export const DB_NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
// Open sign-ins kept at most. A new one is never refused for lack of room: the oldest makes way.
const MAX_PENDING=4000;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
function unhex(v:string){if(v.length%2||/[^a-f0-9]/.test(v))throw Error('sealed record');return Uint8Array.from(v.match(/../g)??[],x=>parseInt(x,16));}
function record(v:unknown):v is Row{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function authority(r:Row):OwnerAuthority|null{
 if(!opaque(r.owner)||!identity(r.issuer)||!identity(r.subject)||!instant(r.epoch)||r.epoch<1||![0,1].includes(Number(r.active))||![0,1].includes(Number(r.reconciled)))return null;
 return Object.freeze({ownerId:r.owner,issuer:r.issuer,subject:r.subject,authorityEpoch:r.epoch,active:r.active===1&&r.reconciled===1});
}
const validLogin=(r:PendingLogin)=>secret(r.stateHash)&&secret(r.browserHash)&&secret(r.nonce)&&secret(r.verifier)&&typeof r.binding==='string'&&enc.encode(r.binding).length<=8192&&instant(r.issuedAtMs)&&instant(r.expiresAtMs)&&r.expiresAtMs-r.issuedAtMs===LOGIN_TTL_MS;
const sameAuthority=(a:OwnerAuthority)=>[a.ownerId,a.issuer,a.subject,a.authorityEpoch];
const live=`EXISTS(SELECT 1 FROM auth_owner_authority a WHERE a.owner=? AND a.issuer=? AND a.subject=? AND a.epoch=? AND a.active=1 AND a.reconciled=1)`;
const sameSession=(s:SessionRecord)=>[s.sessionId,s.ownerId,s.issuer,s.subject,s.authorityEpoch,s.issuedAtMs,s.expiresAtMs];
const sessionAAD=(h:string,s:SessionRecord)=>['session-v1',h,...sameSession(s)];
const loginAAD=(r:PendingLogin)=>['login-v1',r.stateHash,r.browserHash,r.issuedAtMs,r.expiresAtMs];
export async function sealText(key:CryptoKey,value:string,aad:unknown[]):Promise<string>{const bytes=enc.encode(value);if(bytes.length>16384)throw Error('record size');const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(JSON.stringify(aad)),tagLength:128},key,bytes);return hex(iv)+hex(new Uint8Array(cipher));}
export async function openText(key:CryptoKey,value:unknown,aad:unknown[]):Promise<string>{if(typeof value!=='string'||value.length<56||value.length>32824)throw Error('record size');const bytes=unhex(value);return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:enc.encode(JSON.stringify(aad)),tagLength:128},key,bytes.slice(12)));}
// Sessions of a remembered browser carry this prefix in their id and have a limit of their own,
// so neither person can use up the other's. The owner's ids are plain hexadecimal.
export const REMEMBERED_PREFIX='rb_';
export type SessionLimit=Readonly<{sql:string;args:readonly Value[]}>;
/** One insert for both kinds of session. It rechecks the authority and the caller's own limit in the same statement. */
export async function sessionInsert(db:Pick<AuthDatabase,'prepare'>,key:CryptoKey,h:string,s:SessionRecord,a:OwnerAuthority,earliest:number,limit:SessionLimit):Promise<Statement>{
 const sealed=await sealText(key,s.csrf,sessionAAD(h,s));
 return db.prepare(`INSERT INTO auth_session(token_hash,session_id,owner,issuer,subject,epoch,issued_at,expires_at,sealed_csrf,revoked) SELECT ?,?,?,?,?,?,?,?,?,0 WHERE ${live} AND ${DB_NOW}>=? AND ${DB_NOW}<? AND ${limit.sql} ON CONFLICT DO NOTHING`).bind(h,...sameSession(s),sealed,...sameAuthority(a),earliest,s.expiresAtMs,...limit.args);
}
/** Nonextractable AES-256-GCM key injected by trusted core; fresh random IV, row-bound AAD.
 * No default key, no persistent key in DB. Rotation/recovery and usage limits need reviewed custody. */
export function createAuthStorage(db:AuthDatabase,key:CryptoKey,mark:CallbackMark=()=>{}):Readonly<{login:LoginStore;session:SessionStore}>{
 if(key.type!=='secret'||key.extractable||key.algorithm.name!=='AES-GCM'||(key.algorithm as AesKeyAlgorithm).length!==256||!key.usages.includes('encrypt')||!key.usages.includes('decrypt'))throw Error('auth storage key');
 const stmt=(sql:string,args:Value[]=[])=>db.prepare(sql).bind(...args);
 function only(r:BatchResult|undefined):Row|null{const row=r?.success===true&&Array.isArray(r.results)&&r.results.length===1?r.results[0]:null;return record(row)?row:null;}
 async function one(sql:string,args:Value[]):Promise<Row|null>{const out=await db.batch([stmt(sql,args)]);return out.length===1?only(out[0]):null;}
 async function changed(statement:Statement):Promise<boolean>{const out=await db.batch([statement]);return out.length===1&&out[0]?.success===true&&out[0].meta?.changes===1;}
 const seal=(value:string,aad:unknown[])=>sealText(key,value,aad),open=(value:unknown,aad:unknown[])=>openText(key,value,aad);
 const login:LoginStore={
  async insert(input,now){try{const r=structuredClone(input);if(!validLogin(r)||!instant(now)||r.issuedAtMs!==now)return false;
   const sealed=await seal(JSON.stringify({nonce:r.nonce,verifier:r.verifier,binding:r.binding}),loginAAD(r));
   const out=await db.batch([stmt(`DELETE FROM auth_login WHERE expires_at<=${DB_NOW}`),stmt(`INSERT INTO auth_login(state_hash,browser_hash,issued_at,expires_at,sealed) SELECT ?,?,?,?,? WHERE ${DB_NOW}>=? AND ${DB_NOW}<? ON CONFLICT DO NOTHING`,[r.stateHash,r.browserHash,r.issuedAtMs,r.expiresAtMs,sealed,earliestDbTime(now),r.expiresAtMs]),
    // A new row gets the highest rowid, so this reads only the rows it removes, however many are open.
    stmt('DELETE FROM auth_login WHERE rowid<=(SELECT max(rowid) FROM auth_login)-?',[MAX_PENDING])]);
   return out.length===3&&out.every(x=>x.success===true)&&out[1]?.meta?.changes===1;
  }catch{return false;}},
  async consume(stateHash,browserHash,now){try{if(!secret(stateHash)||!secret(browserHash)||!instant(now))return null;
   mark('LOGIN_CONSUME');const r=await one(`DELETE FROM auth_login WHERE state_hash=? AND browser_hash=? AND issued_at<=? AND ${DB_NOW}>=? AND expires_at>${DB_NOW} RETURNING state_hash,browser_hash,issued_at,expires_at,sealed`,[stateHash,browserHash,now,earliestDbTime(now)]);
   if(!r)return null;mark('LOGIN_ROW');if(r.state_hash!==stateHash||r.browser_hash!==browserHash||!instant(r.issued_at)||!instant(r.expires_at)||r.expires_at<=now||r.issued_at>now)return null;
   const partial={stateHash,browserHash,issuedAtMs:r.issued_at,expiresAtMs:r.expires_at,nonce:'',verifier:'',binding:''};
   mark('LOGIN_DECRYPT');const data=JSON.parse(await open(r.sealed,loginAAD(partial)));const out={...partial,nonce:data.nonce,verifier:data.verifier,binding:data.binding};return validLogin(out)?Object.freeze(out):null;
  }catch{return null;}}
 };
 async function read(tokenHash:string,also:readonly Statement[]=[]){if(!secret(tokenHash))return null;
  let out:readonly BatchResult[];
  try{out=await db.batch([stmt(`SELECT s.*,a.active,a.reconciled FROM auth_session s JOIN auth_owner_authority a ON a.owner=s.owner AND a.issuer=s.issuer AND a.subject=s.subject AND a.epoch=s.epoch WHERE s.token_hash=? AND s.revoked=0 AND s.issued_at<=${DB_NOW}+${CLOCK_TOLERANCE_MS} AND s.expires_at>${DB_NOW} AND a.active=1 AND a.reconciled=1`,[tokenHash]),...also]);}catch{throw new SessionStoreError();}
  // Judged for the whole batch before any row is looked at, so a fault says nothing about whether the session exists.
  if(out.length!==1+also.length||out.some(x=>x?.success!==true||!Array.isArray(x.results)))throw new SessionStoreError();
  const r=only(out[0]);
  if(!r||r.token_hash!==tokenHash||!opaque(r.session_id)||!instant(r.issued_at)||!instant(r.expires_at)||r.expires_at-r.issued_at!==SESSION_TTL_MS||r.revoked!==0)return null;
  const a=authority(r);if(!a?.active)return null;
  const s={ownerId:a.ownerId,issuer:a.issuer,subject:a.subject,authorityEpoch:a.authorityEpoch,sessionId:r.session_id,issuedAtMs:r.issued_at,expiresAtMs:r.expires_at,revoked:false,csrf:''};
  const csrf=await open(r.sealed_csrf,sessionAAD(tokenHash,s));if(!secret(csrf))return null;
  return {session:Object.freeze({...s,csrf}),authority:a,sealed:r.sealed_csrf as string,also:out.slice(1)};
 }
 const session:SessionStore={
  async authority(ownerId){try{if(!opaque(ownerId))return null;const r=await one('SELECT owner,issuer,subject,epoch,active,reconciled FROM auth_owner_authority WHERE owner=?',[ownerId]);return r&&r.owner===ownerId?authority(r):null;}catch{return null;}},
  async create(h,input,expected,now,maxActive){try{const s=structuredClone(input),a=structuredClone(expected);if(!secret(h)||!secret(s.csrf)||!secret(s.sessionId)||!instant(now)||s.issuedAtMs!==now||s.expiresAtMs-now!==SESSION_TTL_MS||maxActive!==MAX_ACTIVE_SESSIONS||!deriveOwnerPrincipal(s,a,null,now))return false;
   return await changed(await sessionInsert(db,key,h,s,a,earliestDbTime(now),{sql:`(SELECT count(*) FROM auth_session WHERE owner=? AND epoch=? AND revoked=0 AND expires_at>${DB_NOW} AND session_id NOT GLOB '${REMEMBERED_PREFIX}*')<?`,args:[s.ownerId,s.authorityEpoch,maxActive]}));
  }catch{return false;}},
  async read(h,also){try{const r=await read(h,also);return r?Object.freeze({session:r.session,authority:r.authority,also:r.also}):null;}catch(error){if(error instanceof SessionStoreError)throw error;return null;}},
  async revoke(h,input,expected,now){try{const s=structuredClone(input),a=structuredClone(expected);if(!instant(now)||!deriveOwnerPrincipal(s,a,null,now))return false;
   const r=await read(h);if(!r||r.session.csrf!==s.csrf||JSON.stringify(sameSession(r.session))!==JSON.stringify(sameSession(s))||JSON.stringify(sameAuthority(r.authority))!==JSON.stringify(sameAuthority(a)))return false;
   return await changed(stmt(`UPDATE auth_session SET revoked=1 WHERE token_hash=? AND session_id=? AND owner=? AND issuer=? AND subject=? AND epoch=? AND issued_at=? AND expires_at=? AND sealed_csrf=? AND revoked=0 AND ${live} AND ${DB_NOW}>=? AND ${DB_NOW}<?`,[h,...sameSession(s),r.sealed,...sameAuthority(a),earliestDbTime(now),s.expiresAtMs]));
  }catch{return false;}}
 };
 return Object.freeze({login:Object.freeze(login),session:Object.freeze(session)});
}
