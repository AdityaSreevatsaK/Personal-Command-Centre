// Real application composition. No default verifier, persistence, module or fixture mount.
import {authorize,type Principal} from '../auth/context';
import {HTTP_STATUS,revisionHeader,type ErrorCode} from '../../../../packages/shared-core/contracts';
import {FEATURE_IDS,object,opaque,positive,preferences,summary,unavailable,type FeatureId,type ApplicationHome,type ApplicationSession} from './application-contract';
export type ApplicationContext=Readonly<{principal:Extract<Principal,{kind:'owner'}>;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;scopeExpiresAtMs:number}>;
export type ModuleHandler=(request:Request,context:ApplicationContext,correlationId:string)=>Promise<Response>;
// Reconcile is exclusively a read-only exact terminal-proof lookup, never a write handler.
export type FeaturePort=Readonly<{enabled:true;read:ModuleHandler;mutate?:ModuleHandler;reconcile?:ModuleHandler;home?:(context:ApplicationContext,signal:AbortSignal)=>Promise<unknown>}>;
export type FeatureRegistry=Readonly<Partial<Record<FeatureId,FeaturePort>>>;
export interface PreferencesPort {read(context:ApplicationContext):Promise<unknown>}
export type ApplicationPorts=Readonly<{origin:string;verify:(request:Request)=>Promise<ApplicationContext|null>;preferences:PreferencesPort;features:FeatureRegistry;assets:(request:Request)=>Promise<Response>;clock?:()=>number}>;
const roots:Readonly<Record<string,FeatureId>>=Object.freeze({briefing:'intelligence',calendar:'intelligence',tasks:'productivity',goals:'productivity',notes:'productivity',health:'health',notifications:'automation',automation:'automation'});
const writes:Readonly<Record<string,readonly string[]>>=Object.freeze({tasks:['POST','PATCH','DELETE'],goals:['POST','PATCH','DELETE'],notes:['POST','PATCH','DELETE'],health:['PUT'],notifications:['PATCH']});
const CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
function secure(r:Response,api=true):Response{
 const h=new Headers();for(const k of ['Content-Type','ETag','Allow']){const v=r.headers.get(k);if(v!==null)h.set(k,v);}
 h.set('Cache-Control','private, no-store');h.set('Content-Security-Policy',CSP);h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','no-referrer');h.set('Cross-Origin-Resource-Policy','same-origin');
 if(api&&((r.status>=300&&r.status<400)||(r.body!==null&&!/^application\/json(?:;|$)/i.test(h.get('Content-Type')??''))))throw Error('invalid module response');
 return new Response(r.body,{status:r.status,headers:h});
}
const fail=(code:ErrorCode,id:string)=>secure(Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]}));
const ok=(data:unknown,revision?:number)=>secure(Response.json({ok:true,data},{headers:revision===undefined?{}:{ETag:revisionHeader(revision)}}));
const method=(allow:string)=>secure(new Response(null,{status:405,headers:{Allow:allow}}));
const writeAllowed=(r:Request,ctx:ApplicationContext,origin:string)=>r.headers.get('Origin')===origin&&ctx.principal.csrf.length>=32&&r.headers.get('X-CSRF-Token')===ctx.principal.csrf;
function current(ctx:ApplicationContext,now:number){return ctx.principal.kind==='owner'&&opaque(ctx.principal.ownerId)&&opaque(ctx.principal.sessionId)&&opaque(ctx.recipientScope)&&opaque(ctx.principal.csrf)&&ctx.principal.csrf.length>=32&&positive(ctx.authorityEpoch)&&positive(ctx.recoveryEpoch)&&positive(ctx.configRevision)&&Number.isSafeInteger(ctx.requestNowMs)&&ctx.requestNowMs>=0&&ctx.requestNowMs<=now&&positive(ctx.scopeExpiresAtMs)&&now<ctx.scopeExpiresAtMs&&ctx.scopeExpiresAtMs<=ctx.principal.expiresAtMs&&authorize(ctx.principal,{kind:'owner'},{ownerId:ctx.principal.ownerId},now)==='allow';}
type LauncherRoute='directory'|'scope'|'collection'|'item'|'reconcile';
function launcher(path:string):LauncherRoute|null{
 if(path==='/api/v1/launcher/directory')return 'directory';
 if(path==='/api/v1/launcher/scope')return 'scope';
 if(path==='/api/v1/launcher/reconcile')return 'reconcile';
 if(/^\/api\/v1\/launcher\/(categories|links)$/.test(path))return 'collection';
 if(/^\/api\/v1\/launcher\/(categories|links)\/[A-Za-z0-9_-]{1,128}$/.test(path))return 'item';
 return null;
}
// Fixed route ownership; specialists validate their subpath, query, scope and body.
export function featureFor(path:string):FeatureId|null{
 if(launcher(path))return 'gateway';
 const m=/^\/api\/v1\/([a-z]+)(?:\/[A-Za-z0-9_-]{1,128}){0,4}$/.exec(path);
 if(path==='/api/v1/health/ingest'||path.startsWith('/api/v1/health/ingest/'))return null;
 return m&&Object.hasOwn(roots,m[1]!)?roots[m[1]!]!:null;
}
export function createApplication(ports:ApplicationPorts){
 const origin=new URL(ports.origin);if(origin.protocol!=='https:'||origin.origin!==ports.origin)throw Error('canonical HTTPS origin required');
 const clock=ports.clock??Date.now,features=new Map<FeatureId,FeaturePort>();
 for(const id of FEATURE_IDS){const p=ports.features[id];if(p?.enabled===true&&typeof p.read==='function')features.set(id,Object.freeze({...p}));}
 async function project(ctx:ApplicationContext):Promise<ApplicationHome|null>{
  const pref=preferences(await ports.preferences.read(ctx));if(!pref)return null;
  const entries=await Promise.all(FEATURE_IDS.map(async id=>{
   const p=features.get(id);let data=unavailable();
   if(p?.home){const abort=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
    try{const value=await Promise.race([p.home(ctx,abort.signal),new Promise<null>(resolve=>{timer=setTimeout(()=>{abort.abort();resolve(null);},1500);})]);
     if(object(value)&&value.ownerScope===ctx.principal.ownerId&&value.recipientScope===ctx.recipientScope)data=summary(value.projection,clock());
    }catch{}finally{if(timer!==undefined)clearTimeout(timer);abort.abort();}
   }return {id,enabled:!!p,summary:data};
  }));const now=clock();if(!current(ctx,now))return null;return {preferences:pref,generatedAt:new Date(now).toISOString(),features:entries};
 }
 return {async fetch(request:Request):Promise<Response>{
  const id=crypto.randomUUID();try{
   const url=new URL(request.url),path=url.pathname,headerOrigin=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
   if(url.origin!==ports.origin||(headerOrigin!==null&&headerOrigin!==ports.origin)||(site!==null&&!['same-origin','none'].includes(site)))return fail('FORBIDDEN',id);
   const verified=await ports.verify(request);if(!verified)return fail('UNAUTHENTICATED',id);
   const clone=structuredClone(verified),ctx=Object.freeze({...clone,principal:Object.freeze(clone.principal)});
   if(!current(ctx,clock()))return fail('FORBIDDEN',id);
   if(path==='/api/v1/me'||path==='/api/v1/home'||path==='/api/v1/preferences'){
    if(url.search)return fail('INVALID_INPUT',id);
    if(path==='/api/v1/me'){if(request.method!=='GET')return method('GET');const data:ApplicationSession={capabilities:[...features.keys()],csrf:ctx.principal.csrf,expiresAtMs:ctx.scopeExpiresAtMs};return ok(data);}
    if(path==='/api/v1/home'){if(request.method!=='GET')return method('GET');const data=await project(ctx);return data?ok(data):fail('UNAVAILABLE',id);}
    // APP-03: no persistent preference write until a reviewed shared owner-wide
    // admission, effect/receipt/epoch and recovery contract is actually wired.
    if(request.method!=='GET')return method('GET');
    const v=preferences(await ports.preferences.read(ctx));return v&&current(ctx,clock())?ok(v,v.revision):fail('UNAVAILABLE',id);
   }
   if(path.startsWith('/api/')){
    const feature=featureFor(path),p=feature?features.get(feature):undefined;if(!p)return fail('NOT_FOUND',id);
    if(url.search.length>2048)return fail('INVALID_INPUT',id);
    const route=launcher(path);
    if(route){
     if(url.search)return fail('INVALID_INPUT',id);
     if(route==='directory'||route==='scope'){if(request.method!=='GET')return method('GET');const response=await p.read(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);}
     if(route==='reconcile'){
      if(request.method!=='POST')return method('POST');if(!p.reconcile)return fail('UNAVAILABLE',id);
      if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
      const response=await p.reconcile(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);
     }
     const allowed=route==='collection'?['POST']:['PATCH','DELETE'];
     if(!allowed.includes(request.method))return method(allowed.join(', '));if(!p.mutate)return fail('UNAVAILABLE',id);
     if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);
     const response=await p.mutate(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);
    }
    if(request.method==='GET'){const response=await p.read(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);}
    const root=path.split('/')[3]!,allowed=p.mutate&&Object.hasOwn(writes,root)?writes[root]!:[];
    if(!p.mutate||!allowed.includes(request.method))return method(['GET',...allowed].join(', '));
    if(!writeAllowed(request,ctx,ports.origin))return fail('FORBIDDEN',id);const response=await p.mutate(request,ctx,id);return current(ctx,clock())?secure(response):fail('UNAVAILABLE',id);
   }
   if(request.method!=='GET'||url.search||!(path==='/'||/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(path)))return fail('NOT_FOUND',id);
   const response=await ports.assets(request);return current(ctx,clock())?secure(response,false):fail('UNAVAILABLE',id);
  }catch{return fail('INTERNAL',id);}
 }};
}
