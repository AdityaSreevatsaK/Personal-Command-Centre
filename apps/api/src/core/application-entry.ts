// Auth transport composition: public fixed sign-in shell only, not public app assets.
import type {ApplicationContext} from './application';
const callback='/api/v1/auth/callback',status='/api/v1/auth/session';
const authPaths=new Set(['/api/v1/auth/start','/api/v1/auth/logout',callback]);
const headers=()=>new Headers({'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'});
function rejected(code:'FORBIDDEN'|'UNAUTHENTICATED'|'UNAVAILABLE',status:number){return Response.json({ok:false,error:{code,correlationId:crypto.randomUUID()}},{status,headers:headers()});}
function signInShell(enabled:boolean,authorizationOrigin:string|null){
 const h=headers();h.set('Content-Type','text/html; charset=utf-8');
 // Chromium applies form-action to the redirect chain of a native POST.
 // Permit only the configured HTTPS provider origin on this public shell.
 // All other responses keep the original policy. No request-derived destination.
 if(enabled&&authorizationOrigin)h.set('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' "+authorizationOrigin);
 // The public root form POST must carry its real same-origin Origin header.
 // no-referrer on a navigation POST makes Origin null; keep cross-origin referrers suppressed.
 h.set('Referrer-Policy','same-origin');
 // Static, non-sensitive, no scripts, styles, identifiers or CSRF token.
 const action=enabled?'<form action="/api/v1/auth/start" method="post"><button type="submit">Sign in</button></form>':'<p>Sign-in is not configured.</p>';
 return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Personal Command Centre</title><main><h1>Personal Command Centre</h1><p>Sign in to access your workspace.</p>'+action+'<p><a href="/">Verify access</a></p></main></html>',{headers:h});
}
// Reuse the scoped status predicate; cookie recognition alone is not admission.
const scoped=(ctx:ApplicationContext|null,now:number)=>!!ctx&&ctx.principal.kind==='owner'&&ctx.principal.revoked===false&&Number.isSafeInteger(now)&&Number.isSafeInteger(ctx.scopeExpiresAtMs)&&ctx.scopeExpiresAtMs>now&&ctx.scopeExpiresAtMs<=ctx.principal.expiresAtMs;
function workspaceUnavailable(){
 const h=headers();h.set('Content-Type','text/html; charset=utf-8');
 return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Personal Command Centre</title><main><h1>Workspace access unavailable</h1><p>Close this window and use the approved access recovery procedure.</p></main></html>',{status:403,headers:h});
}
export type EntryPorts=Readonly<{origin:string;allowSignIn:boolean;authorizationEndpoint?:string;auth:(r:Request)=>Promise<Response|null>;resolve:(r:Request)=>Promise<ApplicationContext|null>;app:(r:Request)=>Promise<Response>;clock:()=>number}>;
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
   // Only the auth transport may consume the cross-site OAuth callback.
   if(authPaths.has(path)){
    const response=await ports.auth(request)??rejected('UNAVAILABLE',503);
    // Only the fixed native same-origin form navigation may recover a 409.
    // The auth handler has already checked the origin, empty body and live cookie.
    // Resolve a read-only request carrying that same cookie; resolving the POST
    // itself would require CSRF, and must never weaken mutation authorisation.
    if(path==='/api/v1/auth/start'&&response.status===409&&ports.allowSignIn&&request.method==='POST'&&!url.search&&request.headers.get('Origin')===ports.origin&&request.headers.get('Sec-Fetch-Site')==='same-origin'&&request.headers.get('Sec-Fetch-Mode')==='navigate'&&request.headers.get('Sec-Fetch-Dest')==='document'){
     const cookie=request.headers.get('Cookie');
     if(!cookie||request.signal.aborted)return workspaceUnavailable();
     const read=new Request(ports.origin+'/',{method:'GET',headers:{Cookie:cookie,'Sec-Fetch-Site':'same-origin'},signal:request.signal});
     const ctx=await ports.resolve(read);
     if(response.body)void response.body.cancel().catch(()=>{});
     if(request.signal.aborted||!scoped(ctx,ports.clock()))return workspaceUnavailable();
     const h=headers();h.set('Location','/');
     return new Response(null,{status:303,headers:h});
    }
    if(path==='/api/v1/auth/start'&&response.status===303&&endpoint){
     const location=response.headers.get('Location'),target=location===null?null:new URL(location);
     if(!target||target.href!==location||target.origin!==endpoint.origin||target.pathname!==endpoint.pathname||target.username||target.password||target.hash)return rejected('UNAVAILABLE',503);
    }
    return response;
   }
   if(path===status){
    if(request.method!=='GET'){const h=headers();h.set('Allow','GET');return new Response(null,{status:405,headers:h});}
    const o=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
    if(url.search||(o!==null&&o!==ports.origin)||(site!==null&&!['same-origin','none'].includes(site)))return rejected('FORBIDDEN',403);
    const ctx=await ports.resolve(request),now=ports.clock();
    if(!ctx||!scoped(ctx,now))return rejected('UNAUTHENTICATED',401);
    // Preserve exact S06 status DTO; expiry reflects independent scope, not raw cookie TTL.
    return Response.json({authenticated:true,csrf:ctx.principal.csrf,expiresAtMs:ctx.scopeExpiresAtMs},{headers:headers()});
   }
   const response=await ports.app(request);
   if(path==='/'&&request.method==='GET'&&!url.search&&(response.status===401||response.status===403))return signInShell(ports.allowSignIn,authorizationOrigin);
   return response;
  }catch{return rejected('UNAVAILABLE',503);}
 }});
}
