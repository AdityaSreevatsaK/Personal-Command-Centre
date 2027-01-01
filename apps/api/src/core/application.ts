import {ownerDisplayName} from '../../../../packages/shared-core/owner-presentation';
import {isFestivalAsset} from '../../../../packages/shared-core/festival-assets';
import {CONTROLLER_OPERATIONS,resolveControllerRoute} from '../../../../packages/shared-core/controller-routes';
import {NEWS_IMAGE_PATH} from '../../../../packages/shared-core/news-image';
import {secureNewsImage} from '../modules/intelligence/news-image';
// Real application composition. No default verifier, persistence, module or fixture mount.
import {authorize,type Principal} from '../auth/context';
import {workspaceOperations} from '../../../../packages/shared-core/daily-overview';
import {HTTP_STATUS,revisionHeader,type ErrorCode} from '../../../../packages/shared-core/contracts';
import {WEATHER_PATH} from '../../../../packages/shared-core/weather';
import {CALENDAR_PATH} from '../../../../packages/shared-core/calendar';
import {isAppPath} from '../../../../packages/shared-core/app-paths';
import {GITHUB_PATH} from '../../../../packages/shared-core/github-attention';
import {BACKUP_STATUS_PATH} from '../../../../packages/shared-core/backup-status';
import {APP_HEADERS} from '../../../../packages/shared-core/page-headers';
import {OFFLINE_APP,OFFLINE_HEADER,OFFLINE_WITH_COPY,OFFLINE_WORKER_FILE,OFFLINE_WORKER_PATH,PROFILE_HEADER} from '../../../../packages/shared-core/offline-app';
import {isAccessPath,ACCESS_PATH} from '../../../../packages/shared-core/computer-access';
import {isRememberedSession} from '../auth/remembered-browsers';
import {ICON_PATH} from '../../../../packages/shared-core/link-icons';
import {TASK_SEALING_PATH} from './task-sealing-route';
import {FEATURE_IDS,object,opaque,positive,preferences,summary,unavailable,type FeatureId,type ApplicationHome,type ApplicationSession} from './application-contract';
export type ApplicationContext=Readonly<{principal:Extract<Principal,{kind:'owner'}>;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;scopeExpiresAtMs:number;displayName?:string}>;
export type ModuleHandler=(request:Request,context:ApplicationContext,correlationId:string)=>Promise<Response>;
// Reconcile is exclusively a read-only exact terminal-proof lookup, never a write handler.
export type PreparedHome=Readonly<{finalize():Promise<unknown>}>;
// Only the intelligence slot accepts a late finalizer. Adding other finalizers
// requires an aggregate independent-proof protocol, not sequential stale release.
// `combined` is one read of this feature and gateway-shortcuts from a single snapshot.
export type FeaturePort=Readonly<{enabled:true;read:ModuleHandler;combined?:ModuleHandler;mutate?:ModuleHandler;reconcile?:ModuleHandler;selectProfile?:ModuleHandler;home?:(context:ApplicationContext,signal:AbortSignal)=>Promise<unknown>;prepareHome?:(request:Request,context:ApplicationContext,signal:AbortSignal)=>Promise<PreparedHome|null>}>;
export type FeatureRegistry=Readonly<Partial<Record<FeatureId,FeaturePort>>>;
export interface PreferencesPort {read(context:ApplicationContext,report?:(reason:string)=>void):Promise<unknown>;update?(context:ApplicationContext,expected:number,next:Readonly<{theme:'light'|'dark';density:'comfortable'|'compact'}>):Promise<{ok:true;data:unknown}|{ok:false;code:'INVALID_INPUT'|'PRECONDITION_FAILED'|'UNAVAILABLE'}>}
// `name` is what the owner called a remembered computer's person.
export type AccessPort=Readonly<{handle:ModuleHandler;name(context:ApplicationContext):Promise<string|null>}>;
export type ApplicationPorts=Readonly<{access?:AccessPort;origin:string;verify:(request:Request)=>Promise<ApplicationContext|null>;preferences:PreferencesPort;features:FeatureRegistry;weather?:ModuleHandler;calendar?:ModuleHandler;github?:ModuleHandler;backup?:ModuleHandler;assets:(request:Request)=>Promise<Response>;clock?:()=>number}>;
const roots:Readonly<Record<string,FeatureId>>=Object.freeze({briefing:'intelligence',calendar:'intelligence',tasks:'productivity',goals:'productivity',notes:'productivity',library:'notes',health:'health',notifications:'automation',automation:'automation'});
const writes:Readonly<Record<string,readonly string[]>>=Object.freeze({tasks:['POST','PATCH','DELETE'],goals:['POST','PATCH','DELETE'],notes:['POST','PATCH','DELETE'],library:['POST','PATCH','DELETE'],health:['PUT'],notifications:['PATCH']});
function secure(r:Response,api=true):Response{
 const h=new Headers();for(const k of ['Content-Type','ETag','Allow','X-PCC-Reason']){const v=r.headers.get(k);if(v!==null)h.set(k,v);}
 h.set('Cache-Control','private, no-store');for(const [k,v] of Object.entries(APP_HEADERS))h.set(k,v);
 if(api&&((r.status>=300&&r.status<400)||(r.body!==null&&!/^application\/json(?:;|$)/i.test(h.get('Content-Type')??''))))throw Error('invalid module response');
 return new Response(r.body,{status:r.status,headers:h});
}
// Exact public files whose names stay the same when a release changes their content.
const FIXED_ASSETS:ReadonlySet<string>=new Set(["/assets/taiyou-sun-dark.webp","/assets/taiyou-sun-light.webp","/assets/taiyou-favicon-transparent-dark.svg","/assets/taiyou-favicon-transparent-light.svg","/assets/pcc-scene-dawn-v2.webp","/assets/pcc-scene-day.webp","/assets/pcc-scene-dusk-v2.webp","/assets/pcc-scene-night-v2.webp","/assets/pcc-scene-night-phone-v2.webp","/assets/pcc-moon.webp","/assets/pcc-weather-clouds.webp","/assets/pcc-weather-deck.webp","/assets/pcc-weather-mist.webp","/assets/taiyou.webmanifest"]);
const isFixedAsset=(path:string)=>FIXED_ASSETS.has(path)||isFestivalAsset(path);
const ASSET_TYPES:Readonly<Record<string,RegExp>>=Object.freeze({js:/^(?:application|text)\/javascript(?:;|$)/i,css:/^text\/css(?:;|$)/i,webp:/^image\/webp(?:;|$)/i,svg:/^image\/svg\+xml(?:;|$)/i,webmanifest:/^application\/manifest\+json(?:;|$)/i});
// How long the owner's browser may keep a public app file. Null keeps no-store.
// Always private: these files sit behind sign-in, so no shared cache may hold them.
function assetCache(path:string,request:Request,response:Response):string|null{
 // The build puts an eight-character content hash in script and style names.
 const policy=/^\/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.(?:js|css)$/.test(path)?'private, max-age=31536000, immutable':isFixedAsset(path)?'private, max-age=3600, stale-while-revalidate=604800':null;
 if(policy===null)return null;
 if(response.status===304)return request.headers.has('If-None-Match')?policy:null;
 // Pages answers a missing file with the app page and status 200. Storing that
 // under a script or picture name would break the app, so the type must match.
 const type=ASSET_TYPES[path.slice(path.lastIndexOf('.')+1)];
 return response.status===200&&type?.test(response.headers.get('Content-Type')??'')?policy:null;
}
const fail=(code:ErrorCode,id:string)=>secure(Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]}));
const ok=(data:unknown,revision?:number)=>secure(Response.json({ok:true,data},{headers:revision===undefined?{}:{ETag:revisionHeader(revision)}}));
// Tells the browser only whether a copy on the device belongs to the person who is signed in. A header, because an
// open page of an earlier release refuses a scope with a field that it does not know.
async function profileMark({principal:{ownerId,issuer,subject}}:ApplicationContext):Promise<string>{
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['pcc-device-copy-v1',ownerId,issuer,subject])));
 return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
const method=(allow:string)=>secure(new Response(null,{status:405,headers:{Allow:allow}}));
// Every time limit of a save starts only when this first check is done, and a page calls a save without an
// answer "not saved" after 30 seconds. A save whose check took longer than this is therefore not begun.
// The page still looks the save up: a request can arrive twice, and this speaks for one of the two only.
const FIRST_CHECK_MS=10000;
const notStarted=(id:string)=>{const r=fail('UNAVAILABLE',id);r.headers.set('X-PCC-Reason','NOT_STARTED');return r;};
const writeAllowed=(r:Request,ctx:ApplicationContext,origin:string)=>r.headers.get('Origin')===origin&&ctx.principal.csrf.length>=32&&r.headers.get('X-CSRF-Token')===ctx.principal.csrf;
function current(ctx:ApplicationContext,now:number){return ctx.principal.kind==='owner'&&opaque(ctx.principal.ownerId)&&opaque(ctx.principal.sessionId)&&opaque(ctx.recipientScope)&&opaque(ctx.principal.csrf)&&ctx.principal.csrf.length>=32&&positive(ctx.authorityEpoch)&&positive(ctx.recoveryEpoch)&&positive(ctx.configRevision)&&Number.isSafeInteger(ctx.requestNowMs)&&ctx.requestNowMs>=0&&ctx.requestNowMs<=now&&positive(ctx.scopeExpiresAtMs)&&now<ctx.scopeExpiresAtMs&&ctx.scopeExpiresAtMs<=ctx.principal.expiresAtMs&&authorize(ctx.principal,{kind:'owner'},{ownerId:ctx.principal.ownerId},now)==='allow';}
type LauncherRoute='directory'|'scope'|'collection'|'item'|'reconcile'|'icons';
function launcher(path:string):LauncherRoute|null{
 if(path==='/api/v1/launcher/directory')return 'directory';
 if(path==='/api/v1/launcher/scope')return 'scope';
 if(path==='/api/v1/launcher/reconcile')return 'reconcile';
 if(path===ICON_PATH)return 'icons';
 if(path==='/api/v1/launcher/import'||path==='/api/v1/launcher/import/rollback')return 'collection';
 if(/^\/api\/v1\/launcher\/(categories|links)$/.test(path))return 'collection';
 if(/^\/api\/v1\/launcher\/(categories|links)\/[A-Za-z0-9_-]{1,128}$/.test(path))return 'item';
 return null;
}
// Fixed route ownership; specialists validate their subpath, query, scope and body.
export function featureFor(path:string):FeatureId|null{
 if(path===workspaceOperations.getDailyPriorities.path)return 'productivity';
 if(['/api/v1/launcher/shortcuts','/api/v1/launcher/shortcuts/write-status','/api/v1/launcher/shortcuts/reconcile'].includes(path))return 'gateway-shortcuts';
 if(path===CONTROLLER_OPERATIONS.getApplications.path||launcher(path))return 'gateway';
 if(['/api/v1/finance/ledger','/api/v1/finance/write-status','/api/v1/finance/commands','/api/v1/finance/reconcile'].includes(path))return 'finance';
 if(path==='/api/v1/intelligence/v2'||path==='/api/v1/intelligence/calendar'||path.startsWith(NEWS_IMAGE_PATH))return 'intelligence';
 if(path==='/api/v1/productivity/write-status'||path==='/api/v1/productivity/reconcile'||path===TASK_SEALING_PATH)return 'productivity';
 // One part longer than any other address, so the general rule below does not know it.
 if(/^\/api\/v1\/health\/wellness\/[A-Za-z0-9_-]{1,60}\/workouts\/pictures\/[0-9a-f-]{36}$/.test(path))return 'health';
 const m=/^\/api\/v1\/([a-z]+)(?:\/[A-Za-z0-9_-]{1,128}){0,4}$/.exec(path);
 if(path==='/api/v1/health/ingest'||path.startsWith('/api/v1/health/ingest/'))return null;
 return m&&Object.hasOwn(roots,m[1]!)?roots[m[1]!]!:null;
}
export function createApplication(ports:ApplicationPorts){
 const origin=new URL(ports.origin);if(origin.protocol!=='https:'||origin.origin!==ports.origin)throw Error('canonical HTTPS origin required');
 const clock=ports.clock??Date.now,features=new Map<FeatureId,FeaturePort>();
 for(const id of FEATURE_IDS){const p=ports.features[id];if(p?.enabled===true&&typeof p.read==='function')features.set(id,Object.freeze({...p}));}
 const scopeKey=(c:ApplicationContext)=>JSON.stringify([c.principal.kind,c.principal.ownerId,c.principal.sessionId,c.principal.issuer,c.principal.subject,c.principal.revoked,c.principal.expiresAtMs,c.principal.csrf,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
 async function freshRelease(request:Request,ctx:ApplicationContext):Promise<boolean>{
  try{if(request.signal.aborted)return false;const next=await ports.verify(request),now=clock();return !request.signal.aborted&&!!next&&current(ctx,now)&&current(next,now)&&next.requestNowMs>=ctx.requestNowMs&&scopeKey(next)===scopeKey(ctx);}catch{return false;}
 }
 async function project(request:Request,ctx:ApplicationContext,id:string):Promise<Response>{
  const abort=new AbortController(),signal=AbortSignal.any([request.signal,abort.signal]),timer=setTimeout(()=>abort.abort(),1500);
  const stopped=new Promise<null>(resolve=>{if(signal.aborted)resolve(null);else signal.addEventListener('abort',()=>resolve(null),{once:true});});
  const bounded=<T,>(work:()=>Promise<T>):Promise<T|null>=>signal.aborted?Promise.resolve(null):Promise.race([Promise.resolve().then(()=>signal.aborted?null:work()).catch(()=>null),stopped]);
  const fresh=async()=>{const next=await ports.verify(request),now=clock();return !signal.aborted&&!!next&&current(ctx,now)&&current(next,now)&&next.requestNowMs>=ctx.requestNowMs&&scopeKey(next)===scopeKey(ctx);};
  try{
   const pref=preferences(await bounded(()=>ports.preferences.read(ctx)));if(!pref||signal.aborted)return fail('UNAVAILABLE',id);
   const prepare=features.get('intelligence')?.prepareHome;
   const pending=prepare?bounded(()=>prepare(request,ctx,signal)):Promise.resolve(null);
   const [entries,handle]=await Promise.all([Promise.all(FEATURE_IDS.map(async featureId=>{
    const p=features.get(featureId);let data=unavailable();
    const legacy=p?.home;
    if(legacy&&!(featureId==='intelligence'&&prepare)){
     const value=await bounded(()=>legacy(ctx,signal));
     if(!signal.aborted&&object(value)&&value.ownerScope===ctx.principal.ownerId&&value.recipientScope===ctx.recipientScope)data=summary(value.projection,clock());
    }
    return {id:featureId,enabled:!!p,summary:data};
   })),pending]);
   if(!await bounded(fresh)||signal.aborted)return fail('UNAVAILABLE',id);
   if(handle){
    // One private finalizer, after preferences and all other awaited work.
    const accepted=await bounded(()=>handle.finalize());
    const now=clock();
    if(!signal.aborted&&current(ctx,now)&&object(accepted)&&accepted.ownerScope===ctx.principal.ownerId&&accepted.recipientScope===ctx.recipientScope){
     const projection=summary(accepted.projection,now);
     if(projection.data!==null){
      const entry=entries.find(x=>x.id==='intelligence');
      if(!entry||!entry.enabled)return fail('UNAVAILABLE',id);
      entry.summary=projection;
      // No await after accepting the final independent proof. Serialize here.
      const data:ApplicationHome={preferences:pref,generatedAt:new Date(now).toISOString(),features:entries};
      return ok(data);
     }
    }
    // No accepted summary. Recheck scope before releasing even the fallback.
    if(!await bounded(fresh)||signal.aborted)return fail('UNAVAILABLE',id);
   }
   const now=clock();if(signal.aborted||!current(ctx,now))return fail('UNAVAILABLE',id);
   const data:ApplicationHome={preferences:pref,generatedAt:new Date(now).toISOString(),features:entries};
   return ok(data);
  }finally{clearTimeout(timer);abort.abort();}
 }
 return {async fetch(request:Request):Promise<Response>{
  const id=crypto.randomUUID();try{
   const url=new URL(request.url),headerOrigin=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');let path=url.pathname;
   if(url.origin!==ports.origin||(headerOrigin!==null&&headerOrigin!==ports.origin)||(site!==null&&!['same-origin','none'].includes(site)))return fail('FORBIDDEN',id);
   const arrived=clock();let verified:ApplicationContext|null;
   // Without an answer about the session nothing is released or begun, but it has not ended either.
   try{verified=await ports.verify(request);}catch{return request.method==='GET'?fail('UNAVAILABLE',id):notStarted(id);}
   if(!verified)return fail('UNAUTHENTICATED',id);
   const clone=structuredClone(verified),ctx=Object.freeze({...clone,principal:Object.freeze(clone.principal)});
   if(!current(ctx,clock()))return fail('FORBIDDEN',id);
   if(request.method!=='GET'&&clock()-arrived>FIRST_CHECK_MS)return notStarted(id);
   const controller=resolveControllerRoute(path,request.method);
   if(controller?.kind==='invalid')return fail('INVALID_INPUT',id);
   if(controller?.kind==='method')return method(controller.allow);
   if(controller?.kind==='route'&&controller.legacyPath!==path){path=controller.legacyPath;url.pathname=path;request=new Request(url.href,request);}
   if(path==='/api/v1/me'||path==='/api/v1/home'||path==='/api/v1/preferences'){
    if(url.search)return fail('INVALID_INPUT',id);
    if(path==='/api/v1/me'){if(request.method!=='GET')return method('GET');
     // Never the owner's name on somebody else's computer; a name that cannot be opened is left out. A lookup without
     // an answer fails the request: the page would take a missing name for another session and close.
     const remembered=isRememberedSession(ctx.principal.sessionId),displayName=ownerDisplayName(remembered?await ports.access?.name(ctx):ctx.displayName);
     const data:ApplicationSession={...(displayName===null?{}:{displayName}),capabilities:[...features.keys()],csrf:ctx.principal.csrf,expiresAtMs:ctx.scopeExpiresAtMs,...(ports.preferences.update?{preferencesWritable:true as const}:{}),...(remembered?{remembered:true as const}:{})};const sent=ok(data);sent.headers.set(PROFILE_HEADER,await profileMark(ctx));return sent;}
    if(path==='/api/v1/home'){if(request.method!=='GET')return method('GET');return await project(request,ctx,id);}
    // Only explicit hosted owner preference admission. Exact current scope and
    // atomic revision CAS; no automatic replay after an ambiguous outcome.
    if(request.method==='PATCH'&&ports.preferences.update){
     if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
     const match=request.headers.get('If-Match');if(match===null)return fail('PRECONDITION_REQUIRED',id);
     if(!/^"[1-9][0-9]{0,15}"$/.test(match)||!Number.isSafeInteger(Number(match.slice(1,-1))))return fail('INVALID_INPUT',id);
     if(request.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!request.body)return fail('INVALID_INPUT',id);
     const reader=request.body.getReader(),chunks:Uint8Array[]=[];let size=0;
     try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256||request.signal.aborted){await reader.cancel();return fail('INVALID_INPUT',id);}chunks.push(value);}}finally{reader.releaseLock();}
     const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
     let next:unknown;try{next=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return fail('INVALID_INPUT',id);}
     if(!object(next)||Object.keys(next).length!==2||(next.theme!=='light'&&next.theme!=='dark')||(next.density!=='comfortable'&&next.density!=='compact'))return fail('INVALID_INPUT',id);
     if(!await freshRelease(request,ctx)||request.signal.aborted)return fail('UNAVAILABLE',id);
     const result=await ports.preferences.update(ctx,Number(match.slice(1,-1)),{theme:next.theme,density:next.density});
     if(!await freshRelease(request,ctx))return fail('UNAVAILABLE',id);
     if(!result.ok)return fail(result.code,id);
     const v=preferences(result.data);return v?ok(v,v.revision):fail('UNAVAILABLE',id);
    }
    if(request.method!=='GET')return method(ports.preferences.update?'GET, PATCH':'GET');
    let reason='RESULT_INVALID';
    const v=preferences(await ports.preferences.read(ctx,code=>{reason=code;}));if(v){if(await freshRelease(request,ctx))return ok(v,v.revision);reason='SCOPE_CHANGED';}
    // A fixed code for the signed-in owner's network log; the error body is unchanged.
    const refused=fail('UNAVAILABLE',id);refused.headers.set('X-PCC-Reason',reason);return refused;
   }
   if(isAccessPath(path)&&ports.access){
    if(url.search)return fail('INVALID_INPUT',id);
    const allow=path===ACCESS_PATH?'GET':'POST';if(request.method!==allow)return method(allow);
    if(allow==='POST'&&!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
    const response=await ports.access.handle(request,ctx,id);if(!await freshRelease(request,ctx))return fail('UNAVAILABLE',id);
    return secure(response);
   }
   // Owner-only reads of one outside source, each rechecked before release.
   const outside=path===WEATHER_PATH?ports.weather:path===CALENDAR_PATH?ports.calendar:path===GITHUB_PATH?ports.github:path===BACKUP_STATUS_PATH?ports.backup:undefined;
   if(outside){
    if(url.search)return fail('INVALID_INPUT',id);if(request.method!=='GET')return method('GET');
    const response=await outside(request,ctx,id);if(!await freshRelease(request,ctx))return fail('UNAVAILABLE',id);
    return secure(response);
   }
   if(path.startsWith('/api/')){
    const feature=featureFor(path),p=feature?features.get(feature):undefined;if(!p)return fail('NOT_FOUND',id);
    if(url.search.length>2048)return fail('INVALID_INPUT',id);
    if(feature==='finance'){
     if(url.search)return fail('INVALID_INPUT',id);
     const read=path==='/api/v1/finance/ledger'||path==='/api/v1/finance/write-status';
     if(request.method!==(read?'GET':'POST'))return method(read?'GET':'POST');
     const handler=read?p.read:path==='/api/v1/finance/reconcile'?p.reconcile:p.mutate;
     if(!handler)return fail('UNAVAILABLE',id);
     if(!read&&!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
     const response=await handler(request,ctx,id);
     // The delegated finance route performs final independent proof/scope checks.
     // No intervening asynchronous release step after accepting its bounded acknowledgement.
     return current(ctx,clock())&&!request.signal.aborted?secure(response):fail('UNAVAILABLE',id);
    }
    if(feature==='productivity'&&(path==='/api/v1/notes/reconcile'||path==='/api/v1/productivity/reconcile')){
     if(url.search)return fail('INVALID_INPUT',id);
     if(request.method!=='POST')return method('POST');
     if(!p.reconcile)return fail('UNAVAILABLE',id);
     if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
     const response=await p.reconcile(request,ctx,id);
     return current(ctx,clock())&&!request.signal.aborted?secure(response):fail('UNAVAILABLE',id);
    }
    if(feature==='gateway-shortcuts'){
     if(url.search)return fail('INVALID_INPUT',id);
     const allowed=path.endsWith('/reconcile')?['POST']:path.endsWith('/write-status')?['GET']:['GET','PUT'];
     if(!allowed.includes(request.method))return method(allowed.join(', '));
     const read=request.method==='GET',handler=read?p.read:path.endsWith('/reconcile')?p.reconcile:p.mutate;
     if(!handler)return fail('UNAVAILABLE',id);
     if(!read&&!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
     const response=await handler(request,ctx,id);
     return current(ctx,clock())&&!request.signal.aborted?secure(response):fail('UNAVAILABLE',id);
    }
    if(path===CONTROLLER_OPERATIONS.getApplications.path){
     if(url.search)return fail('INVALID_INPUT',id);
     // Absent unless one mount can answer for both capabilities; the browser then reads each part separately.
     if(!p.combined||!features.has('gateway-shortcuts'))return fail('NOT_FOUND',id);
     const response=await p.combined(request,ctx,id);
     return current(ctx,clock())&&!request.signal.aborted?secure(response):fail('UNAVAILABLE',id);
    }
    const route=launcher(path);
    if(route){
     if(url.search)return fail('INVALID_INPUT',id);
     if(route==='directory'||route==='scope'){if(request.method!=='GET')return method('GET');const response=await p.read(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);}
     if(route==='reconcile'){
      if(request.method!=='POST')return method('POST');if(!p.reconcile)return fail('UNAVAILABLE',id);
      if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
      const response=await p.reconcile(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);
     }
     if(route==='icons'&&request.method==='GET'){const response=await p.read(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);}
     const allowed=route==='collection'?['POST']:route==='icons'?['PUT']:['PATCH','DELETE'];
     if(!allowed.includes(request.method))return method(allowed.join(', '));if(!p.mutate)return fail('UNAVAILABLE',id);
     if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
     const response=await p.mutate(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);
    }
    if(feature==='health'&&(path==='/api/v1/health/profiles'||path==='/api/v1/health/profile/select')){
     if(url.search)return fail('INVALID_INPUT',id);
     if(!p.selectProfile)return fail('NOT_FOUND',id);
     const read=path==='/api/v1/health/profiles';
     if(request.method!==(read?'GET':'POST'))return method(read?'GET':'POST');
     if(!read&&!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
     const response=await p.selectProfile(request,ctx,id);
     return current(ctx,clock())&&!request.signal.aborted?secure(response):fail('UNAVAILABLE',id);
    }
    if(feature==='health'&&/^\/api\/v1\/health\/[A-Za-z0-9_-]{1,128}\/reconcile$/.test(path)){
     if(request.method!=='POST')return method('POST');if(!p.reconcile)return fail('UNAVAILABLE',id);
     if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
     const response=await p.reconcile(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);
    }
    if(path.startsWith(NEWS_IMAGE_PATH)){if(request.method!=='GET')return method('GET');const response=await p.read(request,ctx,id);return !current(ctx,clock())?fail('UNAVAILABLE',id):response.status===200?secureNewsImage(response):secure(response);}
    if(request.method==='GET'){const response=await p.read(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);}
    const root=path.split('/')[3]!,allowed=(path==='/api/v1/intelligence/v2'||path===TASK_SEALING_PATH)&&p.mutate?['POST']:p.mutate&&Object.hasOwn(writes,root)?writes[root]!:[];
    if(!p.mutate||!allowed.includes(request.method))return method(['GET',...allowed].join(', '));
    if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);const response=await p.mutate(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);
   }
   if(request.method!=='GET'||url.search||!(isAppPath(path)||path===OFFLINE_WORKER_PATH||/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(path)||isFixedAsset(path)))return fail('NOT_FOUND',id);
   // Every app page is the same document; the browser chooses the view from the address.
   const page=isAppPath(path),file=page?'/':path===OFFLINE_WORKER_PATH?OFFLINE_WORKER_FILE:path;
   const response=await ports.assets(file===path?request:new Request(ports.origin+file,request));if(!await freshRelease(request,ctx)){if(response.body)void response.body.cancel().catch(()=>{});return fail('UNAVAILABLE',id);}
   const sent=secure(response,false),cache=assetCache(path,request,response);if(cache!==null)sent.headers.set('Cache-Control',cache);
   if(page&&OFFLINE_APP==='on')sent.headers.set(OFFLINE_HEADER,OFFLINE_WITH_COPY);return sent;
  }catch{return fail('INTERNAL',id);}
 }};
}
