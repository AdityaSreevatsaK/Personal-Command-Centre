// Auth transport composition: public fixed sign-in shell only, not public app assets.
import type {ApplicationContext} from './application';
import {isAppPath} from '../../../../packages/shared-core/app-paths';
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
// Static public design, derived from the canonical Novel Library midnight palette.
// No public application asset, JS, identity, credentials or request-derived CSS.
const loginCSS=":root{color-scheme:dark;font-family:Inter,\"Segoe UI\",-apple-system,BlinkMacSystemFont,Arial,sans-serif;--bg:#0c1527; --surface:#14243b; --border:#30425e;\n  --text:#e9f0fc; --subtext:#b3c3da; --pale:#1d3451;\n  --surface-soft:#263d5b; --reader-paper:#12213b;\n  --accent:#b5c9eb; --accent-ink:#14213a;\n  --shadow:0 16px 50px #0008136b;}*{box-sizing:border-box}body{margin:0;min-width:320px;background:var(--bg);color:var(--text)}main{min-height:100dvh;display:grid;place-items:center;padding:28px;position:relative;overflow:hidden;background:radial-gradient(ellipse at 78% 12%,var(--pale),transparent 65%),var(--bg)}.entry{position:relative;width:min(100%,460px);background:var(--surface);border:1px solid var(--border);border-radius:22px;padding:clamp(28px,6vw,48px);box-shadow:var(--shadow);text-align:center;animation:arrive .3s ease-out}.mark{font:500 48px/1 Georgia,serif;color:var(--accent);margin-bottom:22px}.overline{font-size:10px;font-weight:750;letter-spacing:2.2px;text-transform:uppercase;color:var(--subtext)}h1{font:500 clamp(38px,8vw,52px)/1.12 Georgia,serif;letter-spacing:-1.6px;margin:12px 0}p{font-size:14px;line-height:1.65;color:var(--subtext)}form{margin:28px 0 18px}button{font:650 14px Inter,\"Segoe UI\",sans-serif;width:100%;padding:15px 22px;border:0;border-radius:9px;background:var(--accent);color:var(--accent-ink);cursor:pointer;transition:transform .15s}button:hover{transform:translateY(-2px)}button:focus-visible{outline:3px solid var(--accent);outline-offset:4px}.foot{border-top:1px solid var(--border);padding-top:18px;margin-top:28px;font-size:11px;letter-spacing:.05em}@keyframes arrive{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}";
async function signInShell(enabled:boolean,authorizationOrigin:string|null){
 const h=headers();h.set('Content-Type','text/html; charset=utf-8');
 // Chromium applies form-action to the redirect chain of a native POST.
 // Permit only the configured HTTPS provider origin on this public shell.
 // All other responses keep the original policy. No request-derived destination.
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(loginCSS));
 const styleHash=btoa(String.fromCharCode(...new Uint8Array(digest)));
 h.set('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"+(enabled&&authorizationOrigin?' '+authorizationOrigin:'')+"; style-src 'sha256-"+styleHash+"'");
 // The public root form POST must carry its real same-origin Origin header.
 // no-referrer on a navigation POST makes Origin null; keep cross-origin referrers suppressed.
 h.set('Referrer-Policy','same-origin');
 // Static, non-sensitive, no scripts, identifiers or CSRF token.
 const action=enabled?'<form action="/api/v1/auth/start" method="post"><button type="submit">Sign in with Hugging Face</button></form>':'<p>Sign-in is not configured.</p>';
 return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Taiyou Home</title><style>'+loginCSS+'</style></head><body><main><section class="entry" aria-label="Private workspace sign-in"><div class="mark" aria-hidden="true">✦</div><div class="overline">Your private command centre</div><h1>Taiyou Home</h1><p>A considered space for your plans, knowledge and daily life.</p>'+action+'<p class="foot">Private workspace</p></section></main></body></html>',{headers:h});
}
// Reuse the scoped status predicate; cookie recognition alone is not admission.
const scoped=(ctx:ApplicationContext|null,now:number)=>!!ctx&&ctx.principal.kind==='owner'&&ctx.principal.revoked===false&&Number.isSafeInteger(now)&&Number.isSafeInteger(ctx.scopeExpiresAtMs)&&ctx.scopeExpiresAtMs>now&&ctx.scopeExpiresAtMs<=ctx.principal.expiresAtMs;
function workspaceUnavailable(){
 const h=headers();h.set('Content-Type','text/html; charset=utf-8');
 return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Taiyou Home</title><main><h1>Workspace access unavailable</h1><p>Close this window and use the approved access recovery procedure.</p></main></html>',{status:403,headers:h});
}
export type EntryPorts=Readonly<{origin:string;allowSignIn:boolean;authorizationEndpoint?:string;auth:(r:Request)=>Promise<Response|null>;resolve:(r:Request)=>Promise<ApplicationContext|null>;app:(r:Request)=>Promise<Response>;clock:()=>number;join?:(r:Request)=>Promise<Response>;renew?:(r:Request,path:string)=>Promise<Response|null>}>;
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
    const shell=await signInShell(ports.allowSignIn,authorizationOrigin);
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
