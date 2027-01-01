// Auth transport composition: public fixed sign-in shell only, not public app assets.
import type {ApplicationContext} from './application';
import {isAppPath} from '../../../../packages/shared-core/app-paths';
import {OFFLINE_APP,OFFLINE_REMOVAL,OFFLINE_WORKER_PATH} from '../../../../packages/shared-core/offline-app';
import {signInPage} from './sign-in-page';
const callback='/api/v1/auth/callback',status='/api/v1/auth/session';
const authPaths=new Set(['/api/v1/auth/start','/api/v1/auth/logout',callback]);
// The provider always returns to the root. This remembers the page asked for while
// signed out; only an app page is ever read back from it.
const RETURN='__Host-pcc-return',cookieTail='; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=';
function returnPath(request:Request):string|null{
 const found=(request.headers.get('Cookie')??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(RETURN+'='));
 const path=found.length===1?found[0]!.slice(RETURN.length+1):'';
 return path!=='/'&&isAppPath(path)?path:null;
}
const headers=()=>new Headers({'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'});
function rejected(code:'FORBIDDEN'|'UNAUTHENTICATED'|'UNAVAILABLE',status:number){return Response.json({ok:false,error:{code,correlationId:crypto.randomUUID()}},{status,headers:headers()});}
async function signInShell(enabled:boolean,authorizationOrigin:string|null,now:number){
 const h=headers();h.set('Content-Type','text/html; charset=utf-8');
 // Chromium applies form-action to the redirect chain of a native POST.
 // Permit only the configured HTTPS provider origin on this public shell.
 // All other responses keep the original policy. No request-derived destination.
 const {html,styleSource}=await signInPage(enabled?'sign-in':'not-configured',now);
 h.set('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"+(enabled&&authorizationOrigin?' '+authorizationOrigin:'')+"; style-src "+styleSource);
 // The public root form POST must carry its real same-origin Origin header.
 // no-referrer on a navigation POST makes Origin null; keep cross-origin referrers suppressed.
 h.set('Referrer-Policy','same-origin');
 return new Response(html,{headers:h});
}
// A person whose sign-in failed, was cancelled or expired sees a page with a way back.
// Same status, cookies and other headers as the refusal it replaces, and one fixed
// wording, so it says no more than the refusal did. no-referrer stays: this address
// holds the provider's code and state.
async function failedSignIn(refusal:Response,now:number){
 const {html,styleSource}=await signInPage('failed',now),h=new Headers(refusal.headers);
 h.delete('Content-Length');h.set('Content-Type','text/html; charset=utf-8');
 h.set('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; style-src "+styleSource);
 if(refusal.body)void refusal.body.cancel().catch(()=>{});
 return new Response(html,{status:refusal.status,headers:h});
}
// Reuse the scoped status predicate; cookie recognition alone is not admission.
const scoped=(ctx:ApplicationContext|null,now:number)=>!!ctx&&ctx.principal.kind==='owner'&&ctx.principal.revoked===false&&Number.isSafeInteger(now)&&Number.isSafeInteger(ctx.scopeExpiresAtMs)&&ctx.scopeExpiresAtMs>now&&ctx.scopeExpiresAtMs<=ctx.principal.expiresAtMs;
async function workspaceUnavailable(now:number,status=403){
 const {html,styleSource}=await signInPage('unavailable',now),h=headers();
 h.set('Content-Type','text/html; charset=utf-8');h.set('Content-Security-Policy',h.get('Content-Security-Policy')+'; style-src '+styleSource);
 return new Response(html,{status,headers:h});
}
export type EntryPorts=Readonly<{origin:string;allowSignIn:boolean;authorizationEndpoint?:string;auth:(r:Request)=>Promise<Response|null>;resolve:(r:Request)=>Promise<ApplicationContext|null>;app:(r:Request)=>Promise<Response>;offlineApp?:'on'|'off';clock:()=>number;join?:(r:Request)=>Promise<Response>;renew?:(r:Request,path:string)=>Promise<Response|null>}>;
export function createApplicationEntry(ports:EntryPorts){
 const origin=new URL(ports.origin);if(origin.protocol!=='https:'||origin.origin!==ports.origin)throw Error('canonical origin');
 const endpoint=ports.authorizationEndpoint===undefined?null:new URL(ports.authorizationEndpoint);
 // CSP source tokens must be strictly ASCII DNS labels (including IPv4),
 // not merely WHATWG-valid hosts: semicolons, quotes and wildcards are unsafe.
 const safeHost=(host:string)=>host.length<=253&&host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
 if(endpoint&&(endpoint.protocol!=='https:'||!safeHost(endpoint.hostname)||endpoint.href!==ports.authorizationEndpoint||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.href.length>2048))throw Error('canonical authorization endpoint');
 const authorizationOrigin=endpoint&&endpoint.origin!==origin.origin?endpoint.origin:null;
 return Object.freeze({async fetch(request:Request):Promise<Response>{
  try{const url=new URL(request.url),path=url.pathname;
   if(url.origin!==ports.origin||request.url.length>8192||url.username||url.password||url.hash)return rejected('FORBIDDEN',403);
   // Switched off, the worker's address must also reach a browser that cannot sign in. Fixed text, no session or file read.
   if(path===OFFLINE_WORKER_PATH&&(ports.offlineApp??OFFLINE_APP)==='off'&&request.method==='GET'&&!url.search){const h=headers();h.set('Content-Type','text/javascript; charset=utf-8');return new Response(OFFLINE_REMOVAL,{headers:h});}
   // Only the auth transport may consume the cross-site OAuth callback.
   if(authPaths.has(path)){
    const response=await ports.auth(request)??rejected('UNAVAILABLE',503);
    // Only the fixed native same-origin form navigation may recover a 409.
    // The auth handler has already checked the origin, empty body and live cookie.
    // Resolve a read-only request carrying that same cookie; resolving the POST
    // itself would require CSRF, and must never weaken mutation authorisation.
    if(path==='/api/v1/auth/start'&&response.status===409&&ports.allowSignIn&&request.method==='POST'&&!url.search&&request.headers.get('Origin')===ports.origin&&request.headers.get('Sec-Fetch-Site')==='same-origin'&&request.headers.get('Sec-Fetch-Mode')==='navigate'&&request.headers.get('Sec-Fetch-Dest')==='document'){
     const cookie=request.headers.get('Cookie');
     if(!cookie||request.signal.aborted)return await workspaceUnavailable(ports.clock());
     const read=new Request(ports.origin+'/',{method:'GET',headers:{Cookie:cookie,'Sec-Fetch-Site':'same-origin'},signal:request.signal});
     let ctx:ApplicationContext|null;
     try{ctx=await ports.resolve(read);}catch{return await workspaceUnavailable(ports.clock(),503);}
     if(response.body)void response.body.cancel().catch(()=>{});
     if(request.signal.aborted||!scoped(ctx,ports.clock()))return await workspaceUnavailable(ports.clock());
     const h=headers();h.set('Location','/');
     return new Response(null,{status:303,headers:h});
    }
    if(path==='/api/v1/auth/start'&&response.status===303&&endpoint){
     const location=response.headers.get('Location'),target=location===null?null:new URL(location);
     if(!target||target.href!==location||target.origin!==endpoint.origin||target.pathname!==endpoint.pathname||target.username||target.password||target.hash)return rejected('UNAVAILABLE',503);
    }
    // Scripts, frames and other tools keep the plain refusal.
    if(path===callback&&response.status>=400&&request.method==='GET'&&request.headers.get('Sec-Fetch-Mode')==='navigate'&&request.headers.get('Sec-Fetch-Dest')==='document')return await failedSignIn(response,ports.clock());
    return response;
   }
   // Setting up a second trusted computer; see remembered-http.ts.
   if(path==='/join'&&ports.join)return await ports.join(request);
   if(path===status){
    if(request.method!=='GET'){const h=headers();h.set('Allow','GET');return new Response(null,{status:405,headers:h});}
    const o=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
    if(url.search||(o!==null&&o!==ports.origin)||(site!==null&&!['same-origin','none'].includes(site)))return rejected('FORBIDDEN',403);
    const ctx=await ports.resolve(request),now=ports.clock();
    if(!ctx||!scoped(ctx,now))return rejected('UNAUTHENTICATED',401);
    // Preserve exact S06 status DTO; expiry reflects independent scope, not raw cookie TTL.
    return Response.json({authenticated:true,csrf:ctx.principal.csrf,expiresAtMs:ctx.scopeExpiresAtMs},{headers:headers()});
   }
   // An unknown address opened in the browser goes to the homepage. API, asset,
   // protocol and file paths keep their own responses.
   const page=isAppPath(path),visit=request.method==='GET'&&request.headers.get('Sec-Fetch-Dest')==='document';
   if(!page&&visit&&!/^\/(?:api|assets|\.well-known)(?:\/|$)/.test(path)&&!path.includes('.')){const h=headers();h.set('Location','/');return new Response(null,{status:303,headers:h});}
   // OAuth redirects retain cross-site Fetch Metadata across the navigation chain.
   // Normalise ONLY an exact top-level GET document navigation of an app page.
   // The application still resolves the actual HttpOnly session cookie and
   // independent owner scope; no cross-site API, asset, iframe or write grant.
   const rootNavigation=page&&request.method==='GET'&&!url.search&&request.headers.get('Origin')===null&&['cross-site','same-site'].includes(request.headers.get('Sec-Fetch-Site')??'')&&request.headers.get('Sec-Fetch-Mode')==='navigate'&&request.headers.get('Sec-Fetch-Dest')==='document';
   const cookie=rootNavigation?request.headers.get('Cookie'):null;
   const scopedRequest=rootNavigation&&cookie?new Request(ports.origin+path,{method:'GET',headers:{Cookie:cookie,'Sec-Fetch-Site':'same-origin'},signal:request.signal}):request;
   const response=await ports.app(scopedRequest);
   // Only a page visit may renew a remembered computer, never an API call or a file.
   if(page&&visit&&!url.search&&response.status===401){const renewed=await ports.renew?.(request,path);if(renewed)return renewed;}
   if(page&&request.method==='GET'&&!url.search&&(response.status===401||response.status===403)){
    const shell=await signInShell(ports.allowSignIn,authorizationOrigin,ports.clock());
    if(path!=='/'&&ports.allowSignIn)shell.headers.append('Set-Cookie',RETURN+'='+path+cookieTail+'600');
    return shell;
   }
   const back=path==='/'&&visit&&!url.search&&response.status===200?returnPath(request):null;
   if(back){
    if(response.body)void response.body.cancel().catch(()=>{});
    const h=headers();h.set('Location',back);h.set('Set-Cookie',RETURN+'='+cookieTail+'0');
    return new Response(null,{status:303,headers:h});
   }
   return response;
  }catch{return rejected('UNAVAILABLE',503);}
 }});
}
