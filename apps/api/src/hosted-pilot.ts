import {initialisePilot,pilotDenied,integer,object,type PilotConfig as Config} from './auth/pilot-readiness';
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
 try{
 const u=new URL(request.url),root=request.method==='GET'&&u.pathname==='/'&&!u.search&&!u.username&&!u.password&&!u.hash;
 const init=await initialisePilot(env,!!env.DB&&typeof env.DB.prepare==='function'&&typeof env.DB.batch==='function'&&!!env.ASSETS&&typeof env.ASSETS.fetch==='function',clock,request);
 if(!init.ok)return pilotDenied(request,init.stage==='REQUEST_FORBIDDEN'?403:503);
 const {config:c,authKey,secret}=init;
 if((root||u.pathname==='/api/v1/auth/start'&&request.method==='POST')&&!await ready(env.DB,c,clock))return pilotDenied(request);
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
 if(clock()>=c.expiresAtMs||root&&response.status===503){void response.body?.cancel().catch(()=>{});return pilotDenied(request);}return response;
 }catch{return pilotDenied(request);}
 }});
}
export default createHostedPilot();
