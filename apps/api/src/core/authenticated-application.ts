import {ownerDisplayName} from '../../../../packages/shared-core/owner-presentation';
import type {CallbackMark} from '../auth/callback-diagnostic';
// Explicit real application composition, intentionally not the default Worker.
import {createAuthStorage,type AuthDatabase,type BatchResult,type Statement} from '../auth/auth-storage';
import {createAuthHttp} from '../auth/auth-http';
import {SessionStoreError} from '../auth/session-service';
import type {OidcConfig,OidcVerifier} from '../auth/oidc-flow';
import type {Principal} from '../auth/context';
import {createRememberedBrowsers,isRememberedSession} from '../auth/remembered-browsers';
import {createRememberedHttp} from './remembered-http';
import {createAccessRoute} from './access-route';
import {createApplicationEntry} from './application-entry';
import {createApplication,type ApplicationContext,type FeatureRegistry,type ModuleHandler} from './application';
import {createPreferencesStorage,type PreferencesDatabase} from './preferences-storage';
export type OwnerPrincipal=Extract<Principal,{kind:'owner'}>;
export type ScopeGrant=Readonly<{ownerId:string;sessionId:string;authorityEpoch:number;recipientScope:string;recoveryEpoch:number;configRevision:number;expiresAtMs:number;displayName?:string}>;
// This must be backed by independent current authority/restore reconciliation,
// not by untrusted request claims or solely the same restored SQL database.
export interface SeparateScopeAuthority {resolve(principal:OwnerPrincipal,authorityEpoch:number,now:number):Promise<ScopeGrant|null>}
// For a scope kept in the same database. `statement` may use configuration only,
// never the request, because it is read in one batch with the session. `decide`
// sees the result only after the session, and CSRF for a write, have passed.
export interface BatchedScopeAuthority {statement():Statement;decide(principal:OwnerPrincipal,authorityEpoch:number,now:number,result:BatchResult|undefined):ScopeGrant|null}
export type ScopeAuthority=SeparateScopeAuthority|BatchedScopeAuthority;
export type CompositionOptions=Readonly<{origin:string;oidc:OidcConfig;db:AuthDatabase&PreferencesDatabase;authKey:CryptoKey;verifier:OidcVerifier|null;scopeAuthority:ScopeAuthority;features:FeatureRegistry;featureFactory?:(resolve:(request:Request)=>Promise<ApplicationContext|null>)=>FeatureRegistry;assets:(r:Request)=>Promise<Response>;clock?:()=>number;callbackMark?:CallbackMark;allowPreferenceWrites?:boolean;weather?:ModuleHandler;calendar?:ModuleHandler;github?:ModuleHandler;backup?:ModuleHandler}>;
const callback='/api/v1/auth/callback',logout='/api/v1/auth/logout';
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const integer=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
export function createAuthenticatedApplication(options:CompositionOptions){
 const origin=new URL(options.origin);
 if(origin.protocol!=='https:'||origin.origin!==options.origin||options.oidc.redirectUri!==options.origin+callback)throw Error('exact auth callback required');
 const clock=options.clock??Date.now,storage=createAuthStorage(options.db,options.authKey,options.callbackMark);
 const auth=createAuthHttp({origin:options.origin,oidc:options.oidc},{...storage,verifier:options.verifier},clock,options.callbackMark);
 // A second trusted computer. It does nothing until its optional table exists.
 const browsers=createRememberedBrowsers(options.db,options.authKey,options.oidc.owner,clock),remembered=createRememberedHttp({origin:options.origin,browsers,resolve:auth.resolve,auth:auth.handle,clock});
 // Null: not admitted. Throws only when the session store gave no answer, so that a failed read is not
 // reported as an ended session.
 async function identify(request:Request):Promise<ApplicationContext|null>{
   try{
    const scope=options.scopeAuthority;
    const session=await auth.resolve(request,'statement' in scope?[scope.statement()]:[]),now=clock();if(!session||!integer(now,0))return null;
    const p=session.principal;if(p.kind!=='owner'||!integer(session.authorityEpoch)||p.revoked!==false||!integer(p.expiresAtMs)||p.expiresAtMs<=now)return null;
    const grant='statement' in scope?scope.decide(p,session.authorityEpoch,now,session.also[0]):await scope.resolve(p,session.authorityEpoch,now),end=clock();
    if(!grant||!integer(end,0)||end<now||end>=p.expiresAtMs||!integer(grant.expiresAtMs)||grant.expiresAtMs<=end||grant.expiresAtMs>p.expiresAtMs||grant.ownerId!==p.ownerId||grant.sessionId!==p.sessionId||grant.authorityEpoch!==session.authorityEpoch||!opaque(grant.recipientScope)||!integer(grant.recoveryEpoch)||!integer(grant.configRevision))return null;
    const displayName=isRememberedSession(p.sessionId)?null:ownerDisplayName(grant.displayName);
    return Object.freeze({...(displayName===null?{}:{displayName}),principal:p,recipientScope:grant.recipientScope,authorityEpoch:session.authorityEpoch,recoveryEpoch:grant.recoveryEpoch,configRevision:grant.configRevision,requestNowMs:end,scopeExpiresAtMs:grant.expiresAtMs});
   }catch(error){if(error instanceof SessionStoreError)throw error;return null;}
 }
 // Features check again within a request, where every refusal already reads as unavailable.
 const resolve=(request:Request)=>identify(request).catch(()=>null);
 const preferences=createPreferencesStorage(options.db,clock);
 const app=createApplication({origin:options.origin,preferences:{read:preferences.read,...(options.allowPreferenceWrites===true?{update:preferences.update}:{})},features:options.featureFactory?options.featureFactory(resolve):options.features,...(options.weather?{weather:options.weather}:{}),...(options.calendar?{calendar:options.calendar}:{}),...(options.github?{github:options.github}:{}),...(options.backup?{backup:options.backup}:{}),assets:options.assets,clock,verify:identify,access:{handle:createAccessRoute(browsers,options.origin),name:context=>browsers.name(context.principal.sessionId)}});
 return createApplicationEntry({origin:options.origin,allowSignIn:options.verifier!==null,authorizationEndpoint:options.oidc.authorizationEndpoint,auth:request=>request.method==='POST'&&new URL(request.url).pathname===logout?remembered.signOut(request):auth.handle(request),resolve:identify,app:app.fetch,clock,join:remembered.join,renew:remembered.renew});
}
