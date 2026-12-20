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
    if(path==='/api/v1/auth/start'&&response.status===303&&endpoint){
     const location=response.headers.get('Location'),target=location===null?null:new URL(location);
     if(!target||target.href!==location||target.origin!==endpoint.origin||target.pathname!==endpoint.pathname||target.username||target.password||target.hash)return rejected('UNAVAILABLE',503);
    }
    // Native same-origin form recovery only. The auth transport has already
    // validated POST origin, empty body and the existing session cookie.
    // Never turn an API conflict into success or initiate another OAuth flow.
    if(path==='/api/v1/auth/start'&&response.status===409&&request.method==='POST'&&!url.search&&request.headers.get('Origin')===ports.origin&&request.headers.get('Sec-Fetch-Site')==='same-origin'&&request.headers.get('Sec-Fetch-Mode')==='navigate'&&request.headers.get('Sec-Fetch-Dest')==='document'){
     const conflict=await response.clone().json() as {code?:unknown};
     if(conflict.code!=='ALREADY_AUTHENTICATED')return response;
     // START is a POST without CSRF. Only resolve a new read-only root request;
     // never reinterpret this request as an authorised mutation.
     const h=new Headers(),cookie=request.headers.get('Cookie');if(cookie!==null)h.set('Cookie',cookie);
     const ctx=await ports.resolve(new Request(ports.origin+'/',{method:'GET',headers:h,signal:request.signal})),now=ports.clock();
     if(ctx&&ctx.principal.kind==='owner'&&ctx.principal.revoked===false&&Number.isSafeInteger(now)&&Number.isSafeInteger(ctx.scopeExpiresAtMs)&&now<ctx.scopeExpiresAtMs&&ctx.scopeExpiresAtMs<=ctx.principal.expiresAtMs&&!request.signal.aborted){
      const redirect=headers();redirect.set('Location','/');return new Response(null,{status:303,headers:redirect});
     }
     // Recognised cookie without current scope is not authenticated workspace access.
     // No sign-in form, automatic retry, token disclosure or external redirect.
     const denied=headers();denied.set('Content-Type','text/html; charset=utf-8');
     return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Workspace unavailable</title><main><h1>Workspace unavailable</h1><p>Your existing session cannot currently access the workspace. Contact the owner to restore access securely.</p></main></html>',{status:409,headers:denied});
    }
    return response;
   }
   if(path===status){
    if(request.method!=='GET'){const h=headers();h.set('Allow','GET');return new Response(null,{status:405,headers:h});}
    const o=request.headers.get('Origin'),site=request.headers.get('Sec-Fetch-Site');
    if(url.search||(o!==null&&o!==ports.origin)||(site!==null&&!['same-origin','none'].includes(site)))return rejected('FORBIDDEN',403);
    const ctx=await ports.resolve(request),now=ports.clock();
    if(!ctx||ctx.principal.kind!=='owner'||ctx.principal.revoked!==false||!Number.isSafeInteger(now)||!Number.isSafeInteger(ctx.scopeExpiresAtMs)||ctx.scopeExpiresAtMs<=now||ctx.scopeExpiresAtMs>ctx.principal.expiresAtMs)return rejected('UNAUTHENTICATED',401);
    // Preserve exact S06 status DTO; expiry reflects independent scope, not raw cookie TTL.
    return Response.json({authenticated:true,csrf:ctx.principal.csrf,expiresAtMs:ctx.scopeExpiresAtMs},{headers:headers()});
   }
   const response=await ports.app(request);
   if(path==='/'&&request.method==='GET'&&!url.search&&(response.status===401||response.status===403))return signInShell(ports.allowSignIn,authorizationOrigin);
   return response;
  }catch{return rejected('UNAVAILABLE',503);}
 }});
}
