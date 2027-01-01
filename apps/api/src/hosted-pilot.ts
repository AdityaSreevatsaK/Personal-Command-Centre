import {ownerDisplayName} from '../../../packages/shared-core/owner-presentation';
import {isAppPath} from '../../../packages/shared-core/app-paths';
import {initialisePilot,pilotDenied,integer,object,classifyPilotConfig,CIMD_PATH,PILOT_CALLBACK_PATH,configCurrent,type PilotConfig as Config} from './auth/pilot-readiness';
import {beginInitialisationProbe,diagnosticMode,INIT_PROOF,type InitStage} from './auth/pilot-init-diagnostic';
import {beginPilotCallbackDiagnostic,type CallbackStage} from './auth/callback-diagnostic';
// Hosted, synthetic, read-only pilot entry. No default credentials, fixture
// verifier, domain writes, scheduler, real records or production recovery.
import {parseOwnerPrimaryPolicy,ownerPrimaryCursorKey} from './core/owner-primary-productivity';
import {parseOwnerPrimaryGatewayPolicy} from './core/owner-primary-gateway';
import type {AdmissionDatabase} from './core/productivity-admission';
import type {BatchedScopeAuthority} from './core/authenticated-application';
import {createAssembledApplication,type ReadPorts} from './core/assembled-application';
import {createWeatherRead} from './modules/weather/weather-route';
import {createCalendarRead} from './modules/calendar/calendar-route';
import {createGitHubRead} from './modules/github/github-route';
import {createPrivateRecordBox} from './core/private-records';
import {readPublicNewsPolicy} from './modules/intelligence/public-news-cache';
import {handleNewsSchedule,NEWS_SCHEDULE_PATH} from './modules/intelligence/news-scheduler';
import {readSchedulerToken} from './core/scheduler-call';
import {BACKUP_PATH,createBackupStatus,handleBackupRun,type BackupBindings} from './modules/backup/backup-run';
import {handleTaskDigest,readTaskEmailConfig,TASK_DIGEST_PATH,type TaskEmailSettings} from './modules/notifications/task-digest';
import type {SmtpConnect} from './modules/notifications/smtp';
import type {V2PrimaryDatabase} from './modules/intelligence/v2-primary-read';
import {createRs256OidcVerifier,type VerifierFailure} from './auth/oidc-rs256';
import type {AuthDatabase} from './auth/auth-storage';
import type {PreferencesDatabase} from './core/preferences-storage';
type DB=AuthDatabase&PreferencesDatabase&V2PrimaryDatabase&AdmissionDatabase;
const verifierStages:Readonly<Record<VerifierFailure,CallbackStage>>=Object.freeze({
 exchange_input:'TOKEN_INPUT',token_transport:'TOKEN_TRANSPORT',token_http:'TOKEN_HTTP',token_body:'TOKEN_BODY',
 id_token_shape:'TOKEN_SHAPE',jwt_header:'JWT_HEADER',jwks_transport:'JWKS_TRANSPORT',jwks_http:'JWKS_HTTP',
 jwks_body:'JWKS_BODY',jwk_selection:'JWKS_SELECTION',jwk_material:'JWKS_KEY',signature:'SIGNATURE',
 claims_clock:'CLAIMS_CLOCK',claims_issuer:'CLAIMS_ISSUER',claims_subject:'CLAIMS_SUBJECT',claims_audience:'CLAIMS_AUDIENCE',
 claims_nonce:'CLAIMS_NONCE',claims_time:'CLAIMS_TIME',claims_hash:'TOKEN_HASH',final_clock:'TOKEN_TIME'
});
export type PilotBindings=Readonly<{DB:DB;ASSETS:{fetch(r:Request):Promise<Response>};PCC_PILOT_CONFIG?:string;PCC_AUTH_KEY_HEX?:string;PCC_OIDC_CLIENT_SECRET?:string;PCC_CALLBACK_DIAGNOSTIC?:string;PCC_OWNER_PRIMARY_TASKS_POLICY?:string;PCC_OWNER_PRIMARY_GATEWAY_POLICY?:string;PCC_PUBLIC_NEWS_POLICY?:string;PCC_OWNER_PRESENTATION?:string;PCC_WEATHER_LOCATION?:string;PCC_GOOGLE_CALENDAR_ICS_URL?:string;PCC_PRIVATE_DATA_KEY?:string;PCC_NEWS_SCHEDULER_TOKEN?:string}>&BackupBindings&TaskEmailSettings;
const issuer='https://huggingface.co',authorizationEndpoint=issuer+'/oauth/authorize',tokenEndpoint=issuer+'/oauth/token',jwksUri=issuer+'/oauth/jwks';
async function readinessStatus(db:DB,c:Config,clock:()=>number):Promise<InitStage>{
 const start=clock();if(!configCurrent(c,start))return 'D1_CLOCK_UNVERIFIED';
 let rows;try{rows=await db.batch([db.prepare('SELECT 1 AS ready FROM auth_owner_authority a JOIN app_owner_scope s ON s.owner=a.owner AND s.authority_epoch=a.epoch WHERE a.owner=? AND a.issuer=? AND a.subject=? AND a.epoch=? AND a.active=1 AND a.reconciled=1 AND s.recipient=? AND s.recovery_epoch=? AND s.config_revision=? AND s.enabled=1 AND s.reconciled=1').bind(c.ownerId,issuer,c.subject,c.authorityEpoch,c.recipient,c.recoveryEpoch,c.configRevision)]);}catch{return 'D1_QUERY_UNAVAILABLE';}
 const end=clock();
 if(end<start||!configCurrent(c,end))return 'D1_CLOCK_UNVERIFIED';
 if(!Array.isArray(rows)||rows.length!==1)return 'D1_RESULT_UNVERIFIED';
 const r=rows[0],x=r?.results?.[0];if(r?.success!==true||!Array.isArray(r.results))return 'D1_RESULT_UNVERIFIED';
 if(r.results.length===0)return 'D1_AUTHORITY_NOT_READY';
 return r.results.length===1&&object(x)&&x.ready===1?'ROOT_READY':'D1_RESULT_UNVERIFIED';
}
// Optional private owner presentation configuration; invalid values leave login intact.
function configuredDisplayName(raw:unknown,c:Config):string|null{
 try{
  if(c.mode!=='owner-read-only'||typeof raw!=='string'||raw.length>1024)return null;
  const x:unknown=JSON.parse(raw);
  if(!object(x)||Object.keys(x).length!==6||!['mode','origin','owner','recipient','configRevision','displayName'].every(k=>Object.hasOwn(x,k))||x.mode!=='owner-presentation-v1'||x.origin!==c.origin||x.owner!==c.ownerId||x.recipient!==c.recipient||x.configRevision!==c.configRevision)return null;
  return ownerDisplayName(x.displayName);
 }catch{return null;}
}
export function createHostedPilot(transport:typeof fetch=fetch,clock:()=>number=Date.now,mail?:SmtpConnect){
 const weather=createWeatherRead(transport,clock),calendar=createCalendarRead(transport,clock),github=createGitHubRead(transport,clock);
 return Object.freeze({async fetch(request:Request,env:PilotBindings):Promise<Response>{
 const mode=diagnosticMode(env.PCC_CALLBACK_DIAGNOSTIC);
 const probe=mode?await beginInitialisationProbe(request,env.PCC_CALLBACK_DIAGNOSTIC,clock):null;
 if(mode&&!probe||!mode&&request.headers.has(INIT_PROOF))return pilotDenied(request);
 const deny=async(stage:InitStage,status=503)=>probe?probe.finish(stage):pilotDenied(request,status);
 let stage:InitStage='INITIALISATION_UNAVAILABLE';
 try{
 const u=new URL(request.url),root=request.method==='GET'&&isAppPath(u.pathname)&&!u.search&&!u.username&&!u.password&&!u.hash;
 const hasDb=!!env.DB&&typeof env.DB.prepare==='function'&&typeof env.DB.batch==='function',hasAssets=!!env.ASSETS&&typeof env.ASSETS.fetch==='function';
 if(probe){const configStage=classifyPilotConfig(env.PCC_PILOT_CONFIG,clock());if(configStage!=='CONFIG_READY')return deny(configStage);if(!hasDb)return deny('DB_BINDING_UNAVAILABLE');if(!hasAssets)return deny('ASSETS_BINDING_UNAVAILABLE');}
 const init=await initialisePilot(env,hasDb&&hasAssets,clock,request);
 if(!init.ok)return deny(init.stage,init.stage==='REQUEST_FORBIDDEN'?403:503);
 const {config:c,authKey,secret}=init;
 const displayName=configuredDisplayName(env.PCC_OWNER_PRESENTATION,c);
 // Public registration metadata only for the configured exact origin.
 // No request-derived host, provider credentials, identity, session or asset reads.
 if(u.pathname===CIMD_PATH){
  if(probe||request.method!=='GET'||request.url!==c.origin+CIMD_PATH||c.clientId!==c.origin+CIMD_PATH||!configCurrent(c,clock()))return pilotDenied(request,404);
  return Response.json({client_id:c.clientId,client_name:'Personal Command Centre',redirect_uris:[c.origin+PILOT_CALLBACK_PATH],token_endpoint_auth_method:'none',client_uri:c.origin},{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'no-referrer'}});
 }
 // Token-only routes for unattended work. They never reach sessions or assets.
 const schedulerToken=readSchedulerToken(env.PCC_NEWS_SCHEDULER_TOKEN);
 if(u.pathname===NEWS_SCHEDULE_PATH){const policy=readPublicNewsPolicy(env.PCC_PUBLIC_NEWS_POLICY,c,clock());return probe?pilotDenied(request,404):handleNewsSchedule(request,{origin:c.origin,token:schedulerToken,port:policy?{db:env.DB,policy,fetcher:transport}:null,clock});}
 if(u.pathname===BACKUP_PATH)return probe||c.mode!=='owner-read-only'?pilotDenied(request,404):handleBackupRun(request,env,{origin:c.origin,db:env.DB,transport,clock});
 // Token-only route for the unattended task email, inert until every setting and the tasks policy exist.
 if(u.pathname===TASK_DIGEST_PATH)return probe?pilotDenied(request,404):handleTaskDigest(request,{origin:c.origin,config:readTaskEmailConfig(env),policy:parseOwnerPrimaryPolicy(env.PCC_OWNER_PRIMARY_TASKS_POLICY,c),db:env.DB,box:()=>createPrivateRecordBox(env.PCC_PRIVATE_DATA_KEY),connect:mail,clock});
 if(root||u.pathname==='/api/v1/auth/start'&&request.method==='POST'||u.pathname===PILOT_CALLBACK_PATH&&request.method==='GET'){stage=await readinessStatus(env.DB,c,clock);if(stage!=='ROOT_READY')return deny(stage);}
 stage='COMPOSITION_UNAVAILABLE';
 const oidc={issuer,clientId:c.clientId,authorizationEndpoint,redirectUri:c.origin+PILOT_CALLBACK_PATH,...(c.clientId===c.origin+CIMD_PATH?{scope:'openid profile' as const}:{}),owner:{ownerId:c.ownerId,issuer,subject:c.subject}};
 const diagnostic=await beginPilotCallbackDiagnostic(env.DB,request,c.origin,env.PCC_CALLBACK_DIAGNOSTIC==='1');
 const verifier=createRs256OidcVerifier({issuer,clientId:c.clientId,redirectUri:oidc.redirectUri,tokenEndpoint,jwksUri,...(secret===undefined?{}:{clientSecret:secret})},transport,clock,diagnostic?(stage=>diagnostic.mark(verifierStages[stage])):undefined);
 // Exact independently configured owner identity and scope must still match D1.
 // Durable identity mode grants only the existing read-only base, never a domain grant.
 const scopeAuthority:BatchedScopeAuthority={
 statement:()=>env.DB.prepare('SELECT recipient,authority_epoch,recovery_epoch,config_revision,enabled,reconciled FROM app_owner_scope WHERE owner=? AND recipient=? AND authority_epoch=? AND recovery_epoch=? AND config_revision=? AND enabled=1 AND reconciled=1').bind(c.ownerId,c.recipient,c.authorityEpoch,c.recoveryEpoch,c.configRevision),
 decide(p,epoch,now,r){
 if(p.ownerId!==c.ownerId||p.issuer!==issuer||p.subject!==c.subject||p.revoked!==false||epoch!==c.authorityEpoch||!configCurrent(c,now))return null;
 const row=r?.results?.[0],end=clock(),deadline=c.mode==='owner-read-only'?p.expiresAtMs:Math.min(c.expiresAtMs,p.expiresAtMs);
 if(r?.success!==true||!Array.isArray(r.results)||r.results.length!==1||!object(row)||row.recipient!==c.recipient||row.authority_epoch!==c.authorityEpoch||row.recovery_epoch!==c.recoveryEpoch||row.config_revision!==c.configRevision||row.enabled!==1||row.reconciled!==1||!integer(end,0)||end<now||end>=deadline)return null;
 return Object.freeze({ownerId:c.ownerId,sessionId:p.sessionId,authorityEpoch:c.authorityEpoch,recipientScope:c.recipient,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,expiresAtMs:deadline,...(displayName===null?{}:{displayName})});
 }};
 // A current independent recorded inventory must be explicitly provisioned in
 // the existing private lease. The primary DB is never its issuer. No live feed,
 // domain write, fixture grant, extra binding or legacy V1 fallback is mounted.
 const newsPolicy=readPublicNewsPolicy(env.PCC_PUBLIC_NEWS_POLICY,c,clock());
 const recordedPorts:ReadPorts=c.mode==='synthetic-read-only'&&c.publicV2!==undefined?{intelligence:{db:env.DB,v2:{db:env.DB,async readAuthority(binding,signal){
  const now=clock(),p=binding.principal,a=c.publicV2;
  if(signal.aborted||!integer(now,0)||now<c.issuedAtMs||now>=c.expiresAtMs||now>=binding.scopeExpiresAtMs||p.kind!=='owner'||p.revoked!==false||p.ownerId!==c.ownerId||p.issuer!==issuer||p.subject!==c.subject||binding.recipientScope!==c.recipient||binding.authorityEpoch!==c.authorityEpoch||binding.recoveryEpoch!==c.recoveryEpoch||binding.configRevision!==c.configRevision||!object(a)||!integer(a.authorityExpiresAtMs)||now>=a.authorityExpiresAtMs)return null;
  return structuredClone(a);
 }}}}:{};
 // Separate optional policy, never part of the working auth config. Invalid/absent policy leaves base login intact.
 const readPorts:ReadPorts={...recordedPorts,...(newsPolicy?{publicNewsCache:{db:env.DB,policy:newsPolicy,fetcher:transport,scheduled:schedulerToken!==null}}:{})};
 const primaryPolicy=parseOwnerPrimaryPolicy(env.PCC_OWNER_PRIMARY_TASKS_POLICY,c);
 // Failure of the optional domain key cannot break the verified base login.
 const primary=primaryPolicy?await ownerPrimaryCursorKey(primaryPolicy).then(cursorKey=>({db:env.DB,policy:primaryPolicy,cursorKey}),()=>undefined):undefined;
 const gatewayPolicy=parseOwnerPrimaryGatewayPolicy(env.PCC_OWNER_PRIMARY_GATEWAY_POLICY,c);
 // Optional: without a valid key only private records are unavailable.
 const privateBox=c.mode==='owner-read-only'?await createPrivateRecordBox(env.PCC_PRIVATE_DATA_KEY):null;
 const app=createAssembledApplication({origin:c.origin,oidc,db:env.DB,authKey,verifier,scopeAuthority,readPorts,...(c.mode==='owner-read-only'?{allowPreferenceWrites:true,ownerNotes:true,festivals:true,weather:weather(env.PCC_WEATHER_LOCATION),calendar:calendar(env.PCC_GOOGLE_CALENDAR_ICS_URL),github,backup:createBackupStatus(env,transport,clock)}:{}),...(primary?{ownerPrimaryProductivity:primary}:{}),...(gatewayPolicy?{ownerPrimaryGateway:{db:env.DB,policy:gatewayPolicy}}:{}),...(privateBox?{privateRecords:{db:env.DB,box:privateBox}}:{}),assets:r=>env.ASSETS.fetch(r),clock,...(diagnostic?{callbackMark:diagnostic.mark}:{})});
 stage='ROOT_RESPONSE_UNVERIFIED';
 // A diagnostic request cannot carry a session or be passed to OAuth; only
 // exercise the anonymous static entry on the exact query-free root.
 const response=await app.fetch(probe?new Request(u.href,{method:'GET'}):request);
 await diagnostic?.finish();
 if(probe){const ok=response.status===200&&!response.headers.has('Set-Cookie')&&!response.headers.has('Location');void response.body?.cancel().catch(()=>{});return deny(!configCurrent(c,clock())?'CONFIG_EXPIRED':ok?'ROOT_READY':'ROOT_RESPONSE_UNVERIFIED');}
 if(!configCurrent(c,clock())||root&&response.status===503){void response.body?.cancel().catch(()=>{});return pilotDenied(request);}return response;
 }catch{return deny(stage);}
 }});
}
export default createHostedPilot();
