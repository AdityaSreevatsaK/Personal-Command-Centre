// Auth transport composition: public fixed sign-in shell only, not public app assets.
import type {ApplicationContext} from './application';
const callback='/api/v1/auth/callback',status='/api/v1/auth/session';
const authPaths=new Set(['/api/v1/auth/start','/api/v1/auth/logout',callback]);
const headers=()=>new Headers({'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'});
function rejected(code:'FORBIDDEN'|'UNAUTHENTICATED'|'UNAVAILABLE',status:number){return Response.json({ok:false,error:{code,correlationId:crypto.randomUUID()}},{status,headers:headers()});}
function signInShell(enabled:boolean){
 const h=headers();h.set('Content-Type','text/html; charset=utf-8');
 // The public root form POST must carry its real same-origin Origin header.
 // no-referrer on a navigation POST makes Origin null; keep cross-origin referrers suppressed.
 h.set('Referrer-Policy','same-origin');
 // Static, non-sensitive, no scripts, styles, identifiers or CSRF token.
 const action=enabled?'<form action="/api/v1/auth/start" method="post"><button type="submit">Sign in</button></form>':'<p>Sign-in is not configured.</p>';
 return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Personal Command Centre</title><main><h1>Personal Command Centre</h1><p>Sign in to access your workspace.</p>'+action+'<p><a href="/">Verify access</a></p></main></html>',{headers:h});
}
export type EntryPorts=Readonly<{origin:string;allowSignIn:boolean;auth:(r:Request)=>Promise<Response|null>;resolve:(r:Request)=>Promise<ApplicationContext|null>;app:(r:Request)=>Promise<Response>;clock:()=>number}>;
export function createApplicationEntry(ports:EntryPorts){
 const origin=new URL(ports.origin);if(origin.protocol!=='https:'||origin.origin!==ports.origin)throw Error('canonical origin');
 return Object.freeze({async fetch(request:Request):Promise<Response>{
  try{const url=new URL(request.url),path=url.pathname;
   if(url.origin!==ports.origin||request.url.length>8192||url.username||url.password||url.hash)return rejected('FORBIDDEN',403);
   // Only the auth transport may consume the cross-site OAuth callback.
   if(authPaths.has(path))return await ports.auth(request)??rejected('UNAVAILABLE',503);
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
   if(path==='/'&&request.method==='GET'&&!url.search&&(response.status===401||response.status===403))return signInShell(ports.allowSignIn);
   return response;
  }catch{return rejected('UNAVAILABLE',503);}
 }});
}
