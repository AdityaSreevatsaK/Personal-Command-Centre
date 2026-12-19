import {beginPilotCallbackDiagnostic,type CallbackStage} from './auth/callback-diagnostic';
// Hosted, synthetic, read-only pilot entry. No default credentials, fixture
// verifier, domain writes, scheduler, real records or production recovery.
import {createAuthenticatedApplication,type CompositionOptions} from './core/authenticated-application';
import {createRs256OidcVerifier,type VerifierFailure} from './auth/oidc-rs256';
import type {AuthDatabase} from './auth/auth-storage';
import type {PreferencesDatabase} from './core/preferences-storage';
type DB=AuthDatabase&PreferencesDatabase;
const verifierStages:Readonly<Record<VerifierFailure,CallbackStage>>=Object.freeze({
 exchange_input:'TOKEN_INPUT',token_transport:'TOKEN_TRANSPORT',token_http:'TOKEN_HTTP',token_body:'TOKEN_BODY',
 id_token_shape:'TOKEN_SHAPE',jwt_header:'JWT_HEADER',jwks_transport:'JWKS_TRANSPORT',jwks_http:'JWKS_HTTP',
 jwks_body:'JWKS_BODY',jwk_selection:'JWKS_SELECTION',jwk_material:'JWKS_KEY',signature:'SIGNATURE',
 claims_clock:'CLAIMS_CLOCK',claims_issuer:'CLAIMS_ISSUER',claims_subject:'CLAIMS_SUBJECT',claims_audience:'CLAIMS_AUDIENCE',
 claims_nonce:'CLAIMS_NONCE',claims_time:'CLAIMS_TIME',claims_hash:'TOKEN_HASH',final_clock:'TOKEN_TIME'
});
export type PilotBindings=Readonly<{DB:DB;ASSETS:{fetch(r:Request):Promise<Response>};PCC_PILOT_CONFIG?:string;PCC_AUTH_KEY_HEX?:string;PCC_OIDC_CLIENT_SECRET?:string;PCC_CALLBACK_DIAGNOSTIC?:string}>;
const issuer='https://huggingface.co',authorizationEndpoint=issuer+'/oauth/authorize',tokenEndpoint=issuer+'/oauth/token',jwksUri=issuer+'/oauth/jwks';
type Config=Readonly<{mode:'synthetic-read-only';origin:string;clientId:string;ownerId:string;subject:string;recipient:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;issuedAtMs:number;expiresAtMs:number}>;
const fields=['mode','origin','clientId','ownerId','subject','recipient','authorityEpoch','recoveryEpoch','configRevision','issuedAtMs','expiresAtMs'] as const;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=512&&!/[\x00-\x20\x7f]/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function parsePilotConfig(raw:unknown,now:number):Config|null{
 try{
 if(typeof raw!=='string'||raw.length>4096||!integer(now,0))return null;
 const q:unknown=JSON.parse(raw);
 if(!object(q)||Object.keys(q).length!==fields.length||!fields.every(k=>Object.hasOwn(q,k))||JSON.stringify(Object.fromEntries(fields.map(k=>[k,q[k]])))!==raw)return null;
 if(q.mode!=='synthetic-read-only'||typeof q.origin!=='string'||q.origin.length>253||!q.origin.startsWith('https://')||new URL(q.origin).origin!==q.origin||!text(q.clientId)||!text(q.subject)||!opaque(q.ownerId)||!opaque(q.recipient)||!integer(q.authorityEpoch)||!integer(q.recoveryEpoch)||!integer(q.configRevision)||!integer(q.issuedAtMs,0)||!integer(q.expiresAtMs)||q.issuedAtMs>now||now>=q.expiresAtMs||q.expiresAtMs-q.issuedAtMs>3600000)return null;
 return Object.freeze({mode:q.mode,origin:q.origin,clientId:q.clientId,ownerId:q.ownerId,subject:q.subject,recipient:q.recipient,authorityEpoch:q.authorityEpoch,recoveryEpoch:q.recoveryEpoch,configRevision:q.configRevision,issuedAtMs:q.issuedAtMs,expiresAtMs:q.expiresAtMs});
 }catch{return null;}
}
const denied=(status=503)=>new Response(null,{status,headers:{'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
// A public readiness page contains no configuration, private data, diagnostic
// enum or credentials. All initialisation failures look identical at the root.
const rootUnavailable=()=>new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Personal Command Centre</title><main><h1>Personal Command Centre</h1><p>Sign-in is currently unavailable.</p></main></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'}});
async function ready(db:DB,c:Config,clock:()=>number):Promise<boolean>{
 const start=clock();
 if(!integer(start,0)||start<c.issuedAtMs||start>=c.expiresAtMs)return false;
 // Read-only exact preflight. Never replace the later independently verified
 // identity, session, current authority or atomic scope checks.
 const rows=await db.batch([db.prepare('SELECT 1 AS ready FROM auth_owner_authority a JOIN app_owner_scope s ON s.owner=a.owner AND s.authority_epoch=a.epoch WHERE a.owner=? AND a.issuer=? AND a.subject=? AND a.epoch=? AND a.active=1 AND a.reconciled=1 AND s.recipient=? AND s.recovery_epoch=? AND s.config_revision=? AND s.enabled=1 AND s.reconciled=1').bind(c.ownerId,issuer,c.subject,c.authorityEpoch,c.recipient,c.recoveryEpoch,c.configRevision)]);
 const r=rows[0],x=r?.results?.[0],end=clock();
 return rows.length===1&&r?.success===true&&Array.isArray(r.results)&&r.results.length===1&&object(x)&&x.ready===1&&integer(end,0)&&end>=start&&end<c.expiresAtMs;
}
export function createHostedPilot(transport:typeof fetch=fetch,clock:()=>number=Date.now){
 return Object.freeze({async fetch(request:Request,env:PilotBindings):Promise<Response>{
 let root=false;const unavailable=()=>root?rootUnavailable():denied();
 try{
 const u=new URL(request.url);root=request.method==='GET'&&u.pathname==='/'&&!u.search&&!u.username&&!u.password&&!u.hash;
 const c=parsePilotConfig(env.PCC_PILOT_CONFIG,clock()),key=env.PCC_AUTH_KEY_HEX,secret=env.PCC_OIDC_CLIENT_SECRET;
 if(!c||!env.DB||typeof env.DB.prepare!=='function'||typeof env.DB.batch!=='function'||!env.ASSETS||typeof env.ASSETS.fetch!=='function'||typeof key!=='string'||key.length!==64||/[^a-f0-9]/.test(key)||key==='0'.repeat(64)||typeof secret!=='string'||secret.length<1||secret.length>4096||/[\x00-\x20\x7f]/.test(secret))return unavailable();
 if(u.origin!==c.origin||request.url.length>8192)return denied(403);
 if((root||u.pathname==='/api/v1/auth/start'&&request.method==='POST')&&!await ready(env.DB,c,clock))return unavailable();
 const bytes=Uint8Array.from(key.match(/../g)!,x=>parseInt(x,16));
 let authKey:CryptoKey;try{authKey=await crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt']);}finally{bytes.fill(0);}
 if(clock()>=c.expiresAtMs)return unavailable();
 const oidc={issuer,clientId:c.clientId,authorizationEndpoint,redirectUri:c.origin+'/api/v1/auth/callback',owner:{ownerId:c.ownerId,issuer,subject:c.subject}};
 const diagnostic=await beginPilotCallbackDiagnostic(env.DB,request,c.origin,env.PCC_CALLBACK_DIAGNOSTIC==='1');
 const verifier=createRs256OidcVerifier({issuer,clientId:c.clientId,redirectUri:oidc.redirectUri,tokenEndpoint,jwksUri,clientSecret:secret},transport,clock,diagnostic?(stage=>diagnostic.mark(verifierStages[stage])):undefined);
 // Separate owner-configured short-lived authority, not a claim of actual
 // production recovery witness. D1 mirror must match; synthetic data only.
 const scopeAuthority:CompositionOptions['scopeAuthority']={async resolve(p,epoch,now){
 if(p.ownerId!==c.ownerId||p.issuer!==issuer||p.subject!==c.subject||p.revoked!==false||epoch!==c.authorityEpoch||now<c.issuedAtMs||now>=c.expiresAtMs)return null;
 const rows=await env.DB.batch([env.DB.prepare('SELECT recipient,authority_epoch,recovery_epoch,config_revision,enabled,reconciled FROM app_owner_scope WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1').bind(c.ownerId,c.recipient,c.authorityEpoch,c.recoveryEpoch,c.configRevision)]);
 const r=rows[0],row=r?.results?.[0],end=clock(),deadline=Math.min(c.expiresAtMs,p.expiresAtMs);
 if(rows.length!==1||r?.success!==true||!Array.isArray(r.results)||r.results.length!==1||!object(row)||row.recipient!==c.recipient||row.authority_epoch!==c.authorityEpoch||row.recovery_epoch!==c.recoveryEpoch||row.config_revision!==c.configRevision||row.enabled!==1||row.reconciled!==1||!integer(end,0)||end<now||end>=deadline)return null;
 return Object.freeze({ownerId:c.ownerId,sessionId:p.sessionId,authorityEpoch:c.authorityEpoch,recipientScope:c.recipient,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,expiresAtMs:deadline});
 }};
 const app=createAuthenticatedApplication({origin:c.origin,oidc,db:env.DB,authKey,verifier,scopeAuthority,features:{},assets:r=>env.ASSETS.fetch(r),clock,...(diagnostic?{callbackMark:diagnostic.mark}:{})});
 const response=await app.fetch(request);
 await diagnostic?.finish();
 return clock()<c.expiresAtMs?(root&&response.status===503?rootUnavailable():response):unavailable();
 }catch{return unavailable();}
 }});
}
export default createHostedPilot();
