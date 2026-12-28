// Inactive trusted server service. Cookie/HTTP/CSRF transport and persistence not mounted.
import {deriveOwnerPrincipal} from '../security/session-guard';
import {hashSecret,identity,instant,opaque,randomSecret,secret,takeVerifiedOwner,type OwnerIdentity,type VerifiedOwner} from './oidc-flow';
import type {BatchResult,Statement} from './auth-storage';
export const SESSION_TTL_MS=8*60*60_000;
export const MAX_ACTIVE_SESSIONS=5;
export type OwnerAuthority=Readonly<OwnerIdentity & {authorityEpoch:number;active:boolean}>;
export type SessionRecord=Readonly<OwnerIdentity & {sessionId:string;authorityEpoch:number;issuedAtMs:number;expiresAtMs:number;csrf:string;revoked:boolean}>;
/** The store could not answer. That says nothing about the session, and never admits one. */
export class SessionStoreError extends Error{constructor(){super('UNAVAILABLE');}}
/** Trusted primary store. create atomically rechecks exact current active authority,
 * time/expiry, unique tokenHash/sessionId, and max active unexpired sessions of that authority epoch (deny,
 * never evict silently); no overwrite. read returns session and current authority
 * in one snapshot. revoke atomically checks exact tokenHash/session/current authority
 * and CSRF, marks revoked, and never resurrects. Persist only hash of bearer.
 * read returns null only for no live session, and throws SessionStoreError without a usable
 * answer, whether or not the session exists.
 * Independent recovery/revocation ledger and guarded mutation checks required.
 * read may carry the caller's own reads (`also`, never writes) in that snapshot;
 * their results are returned only with a session that passed. */
export interface SessionStore {
 authority(ownerId:string):Promise<OwnerAuthority|null>;
 create(tokenHash:string,session:SessionRecord,expected:OwnerAuthority,now:number,maxActive:number):Promise<boolean>;
 read(tokenHash:string,also?:readonly Statement[]):Promise<Readonly<{session:SessionRecord;authority:OwnerAuthority;also:readonly BatchResult[]}>|null>;
 revoke(tokenHash:string,session:SessionRecord,authority:OwnerAuthority,now:number):Promise<boolean>;
}
export function createSessionService(store:SessionStore,clock:()=>number){
 async function lookup(token:unknown,also?:readonly Statement[]){
  if(!secret(token))return null;const now=clock();if(!instant(now))return null;
  const tokenHash=await hashSecret(token),r=await store.read(tokenHash,also),end=clock();
  if(!r||!instant(end)||end<now)return null;
  const s=structuredClone(r.session),a=structuredClone(r.authority);
  if(!instant(s.issuedAtMs)||!instant(s.expiresAtMs)||s.expiresAtMs-s.issuedAtMs!==SESSION_TTL_MS)return null;
  const principal=deriveOwnerPrincipal(s,a,null,end);return principal?{tokenHash,session:s,authority:a,principal,now:end,also:r.also}:null;
 }
 return Object.freeze({
  async issue(proof:VerifiedOwner):Promise<Readonly<{token:string;csrf:string;expiresAtMs:number}>|null>{
   try{const start=clock(),owner=takeVerifiedOwner(proof,start);if(!owner)return null;
    const a=structuredClone(await store.authority(owner.ownerId)),now=clock();
    if(!a||!instant(now)||now<start||now>=proof.expiresAtMs||!instant(now+SESSION_TTL_MS)||a.active!==true||a.ownerId!==owner.ownerId||a.issuer!==owner.issuer||a.subject!==owner.subject||!instant(a.authorityEpoch)||a.authorityEpoch<1||!opaque(a.ownerId)||!identity(a.issuer)||!identity(a.subject))return null;
    const token=randomSecret(),csrf=randomSecret(),session=Object.freeze({...owner,sessionId:randomSecret(),authorityEpoch:a.authorityEpoch,issuedAtMs:now,expiresAtMs:now+SESSION_TTL_MS,csrf,revoked:false});
    if(!deriveOwnerPrincipal(session,a,null,now)||!await store.create(await hashSecret(token),session,a,now,MAX_ACTIVE_SESSIONS))return null;
    const end=clock();return instant(end)&&end>=now&&end<proof.expiresAtMs&&end<session.expiresAtMs?Object.freeze({token,csrf,expiresAtMs:session.expiresAtMs}):null;
   }catch{return null;}
  },
  // Rejects with SessionStoreError, so that a fault is never taken for a session that ended, or for one that holds.
  async resolve(token:unknown,also?:readonly Statement[]){try{const r=await lookup(token,also);return r?Object.freeze({principal:r.principal,authorityEpoch:r.authority.authorityEpoch,also:r.also}):null;}catch(error){if(error instanceof SessionStoreError)throw error;return null;}},
  async logout(token:unknown,csrf:unknown):Promise<boolean>{
   try{const r=await lookup(token);return !!r&&secret(csrf)&&csrf===r.principal.csrf&&await store.revoke(r.tokenHash,r.session,r.authority,r.now);}catch{return false;}
  }
 });
}
