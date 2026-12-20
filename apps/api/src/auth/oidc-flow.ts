import type {CallbackMark} from './callback-diagnostic';
// Inactive server building block; never import into the synthetic preview.
export const LOGIN_TTL_MS=5*60_000;
export const instant=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export const opaque=(s:unknown):s is string=>typeof s==='string'&&s.length>=1&&s.length<=128&&!/[^A-Za-z0-9_-]/.test(s);
export const identity=(s:unknown):s is string=>typeof s==='string'&&s.length>=1&&s.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(s);
export const secret=(s:unknown):s is string=>typeof s==='string'&&s.length===64&&!/[^a-f0-9]/.test(s);
export const randomSecret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
export const hashSecret=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
async function challenge(v:string){const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
export type OwnerIdentity=Readonly<{ownerId:string;issuer:string;subject:string}>;
export type VerifiedOwner=Readonly<OwnerIdentity & {expiresAtMs:number}>;
const proofs=new WeakSet<object>();
/** Single-use process-local verified login result; never serialise or accept from a request. */
export function takeVerifiedOwner(proof:VerifiedOwner,now:number):OwnerIdentity|null {
 if(!proof||typeof proof!=='object'||!proofs.delete(proof)||!instant(now)||now>=proof.expiresAtMs)return null;
 return Object.freeze({ownerId:proof.ownerId,issuer:proof.issuer,subject:proof.subject});
}
export type OidcConfig=Readonly<{issuer:string;clientId:string;authorizationEndpoint:string;redirectUri:string;owner:OwnerIdentity;scope?:'openid profile'}>;
export type PendingLogin=Readonly<{stateHash:string;browserHash:string;nonce:string;verifier:string;binding:string;issuedAtMs:number;expiresAtMs:number}>;
/** Trusted protected store: bounded capacity, unique stateHash, atomic insert and
 * consume-if-exact browser/state, unexpired, never return twice. TTL cleanup only
 * for challenges. Encrypt verifier/nonce at rest; never log challenge or browser secret. */
export interface LoginStore {
 insert(row:PendingLogin,now:number):Promise<boolean>;
 consume(stateHash:string,browserHash:string,now:number):Promise<PendingLogin|null>;
}
/** Trusted reviewed OIDC port MUST exchange code at configured token endpoint with
 * exact redirect, client and verifier, verify ID token signature/JWKS/algorithm,
 * issuer, audience, nonce, time, and token response binding. No unsigned JWT or
 * userinfo-only fallback. Return verified claims only, never tokens. */
export interface OidcVerifier {
 exchangeVerified(input:Readonly<{code:string;issuer:string;clientId:string;redirectUri:string;verifier:string;nonce:string}>):Promise<unknown>;
}
function https(v:string,issuer=false):boolean {try{const u=new URL(v);return u.protocol==='https:'&&(u.href===v||(issuer&&u.href===v+'/'))&&!u.username&&!u.password&&!u.search&&!u.hash&&v.length<=2048;}catch{return false;}}
export function createOidcFlow(config:OidcConfig,store:LoginStore,verifier:OidcVerifier,clock:()=>number,mark:CallbackMark=()=>{}){
 const c=structuredClone(config),o=c.owner;
 if(!https(c.authorizationEndpoint)||!https(c.redirectUri)||!https(c.issuer,true)||!identity(c.clientId)||!opaque(o.ownerId)||o.issuer!==c.issuer||!identity(o.subject)||(c.scope!==undefined&&c.scope!=='openid profile'))throw Error('invalid OIDC configuration');
 const binding=JSON.stringify([c.issuer,c.clientId,c.authorizationEndpoint,c.redirectUri,o.ownerId,o.subject,...(c.scope?[c.scope]:[])]);
 return Object.freeze({
  async begin():Promise<Readonly<{authorizationUrl:string;browserSecret:string;expiresAtMs:number}>|null>{
   try{const now=clock();if(!instant(now)||!instant(now+LOGIN_TTL_MS))return null;
    const state=randomSecret(),browserSecret=randomSecret(),nonce=randomSecret(),pkce=randomSecret();
    const row=Object.freeze({stateHash:await hashSecret(state),browserHash:await hashSecret(browserSecret),nonce,verifier:pkce,binding,issuedAtMs:now,expiresAtMs:now+LOGIN_TTL_MS});
    const url=new URL(c.authorizationEndpoint);url.search=new URLSearchParams({response_type:'code',client_id:c.clientId,redirect_uri:c.redirectUri,scope:c.scope??'openid',state,nonce,code_challenge:await challenge(pkce),code_challenge_method:'S256'}).toString();
    if(!await store.insert(row,now))return null;
    const end=clock();return instant(end)&&end>=now&&end<row.expiresAtMs?Object.freeze({authorizationUrl:url.href,browserSecret,expiresAtMs:row.expiresAtMs}):null;
   }catch{return null;}
  },
  async complete(state:unknown,browserSecret:unknown,code:unknown):Promise<VerifiedOwner|null>{
   try{mark('FLOW_INPUT');const now=clock();if(!instant(now)||!secret(state)||!secret(browserSecret)||typeof code!=='string'||code.length<1||code.length>4096||/[\u0000-\u0020\u007f-\u009f]/u.test(code))return null;
    mark('LOGIN_CONSUME');const sh=await hashSecret(state),bh=await hashSecret(browserSecret),r=await store.consume(sh,bh,now);
    if(!r)return null;mark('FLOW_BINDING');const at=clock();if(r.stateHash!==sh||r.browserHash!==bh||r.binding!==binding||!secret(r.nonce)||!secret(r.verifier)||!instant(r.issuedAtMs)||!instant(r.expiresAtMs)||r.expiresAtMs-r.issuedAtMs!==LOGIN_TTL_MS||r.issuedAtMs>now||!instant(at)||at<now||at>=r.expiresAtMs)return null;
    mark('TOKEN_INPUT');const claims=await verifier.exchangeVerified(Object.freeze({code,issuer:c.issuer,clientId:c.clientId,redirectUri:c.redirectUri,verifier:r.verifier,nonce:r.nonce}));
    if(!claims)return null;mark('FLOW_TIME');const end=clock();if(!instant(end)||end<at||end>=r.expiresAtMs||!claims||typeof claims!=='object'||Array.isArray(claims))return null;
    mark('FLOW_IDENTITY');const x=claims as Record<string,unknown>;
    // Deliberately only one audience; azp, if present, must match. Verified port owns JOSE.
    if(x.iss!==c.issuer||x.sub!==o.subject||!(x.aud===c.clientId||(Array.isArray(x.aud)&&x.aud.length===1&&x.aud[0]===c.clientId))||(x.azp!==undefined&&x.azp!==c.clientId)||x.nonce!==r.nonce||!instant(x.iat)||!instant(x.exp)||x.iat>Math.floor(end/1000)||x.exp<=Math.floor(end/1000)||x.exp<=x.iat||!instant(x.exp*1000))return null;
    const proof=Object.freeze({...o,expiresAtMs:Math.min(r.expiresAtMs,x.exp*1000)});proofs.add(proof);return proof;
   }catch{return null;}
  }
 });
}
