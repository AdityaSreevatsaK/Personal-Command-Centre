// The pages and cookies of a second trusted computer: setting it up at /join, keeping it
// signed in, and signing it out. No scripts, and nothing from a request is ever shown.
import type {RememberedBrowsers} from '../auth/remembered-browsers';
import {REMEMBERED_TTL_MS,LINK_TTL_MS,isRememberedSession,rememberedBrowserId} from '../auth/remembered-browsers';
import {randomSecret,secret} from '../auth/oidc-flow';
import type {Principal} from '../auth/context';
import {emptyBody} from './empty-body';
export const JOIN_PATH='/join';
const REMEMBERED='__Host-pcc-remembered',JOIN='__Host-pcc-join',SESSION='__Host-pcc-session',LOGIN='__Host-pcc-login';
const setCookie=(name:string,value:string,seconds:number)=>`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
const clear=(name:string)=>setCookie(name,'',0);
function cookie(request:Request,name:string):string|null{
 const raw=request.headers.get('Cookie');if(!raw||raw.length>8192)return null;
 const found=raw.split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));
 return found.length===1?found[0]!.slice(name.length+1):null;
}
const CSS=":root{color-scheme:light dark;--bg:#f1e9db;--card:#faf2e5;--line:#e5d7c1;--text:#403529;--soft:#6e5e4e;--go:#645c7a;--on:#fff}@media(prefers-color-scheme:dark){:root{--bg:#0c1527;--card:#14243b;--line:#30425e;--text:#e9f0fc;--soft:#b3c3da;--go:#b5c9eb;--on:#14213a}}*{box-sizing:border-box}body{margin:0;min-width:300px;background:var(--bg);color:var(--text);font:17px/1.6 Inter,\"Segoe UI\",-apple-system,Arial,sans-serif}main{min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px 16px}section{width:min(100%,480px);background:var(--card);border:1px solid var(--line);border-radius:18px;padding:clamp(24px,6vw,40px)}h1{font:500 clamp(27px,7vw,34px)/1.2 Georgia,serif;margin:0 0 12px}p{margin:0 0 14px;color:var(--soft)}form{margin:24px 0 0}button,a{display:block;width:100%;min-height:52px;padding:13px 20px;border:0;border-radius:11px;background:var(--go);color:var(--on);font-family:inherit;font-size:17px;font-weight:600;line-height:1.5;text-align:center;text-decoration:none;cursor:pointer}a{margin-top:24px}button:focus-visible,a:focus-visible{outline:3px solid var(--text);outline-offset:3px}";
let styleHash:Promise<string>|undefined;
const hashOfCSS=()=>styleHash??=crypto.subtle.digest('SHA-256',new TextEncoder().encode(CSS)).then(d=>btoa(String.fromCharCode(...new Uint8Array(d))));
function headers():Headers{return new Headers({'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow'});}
type Page=Readonly<{status:number;title:string;text:readonly string[];action?:string}>;
const HOME='<a href="/">Open Taiyou Home</a>';
// Fixed text only, so there is nothing to escape.
const PAGES={
 setup:{status:200,title:'Set up this computer',text:['This computer will open Taiyou Home without asking you to sign in each time.','Only do this on your own computer. Anyone who can use it will be able to open everything in Taiyou Home.'],action:'<form action="/join" method="post"><button type="submit">Set up this computer</button></form>'},
 already:{status:200,title:'You are already signed in',text:['This computer can already open Taiyou Home, so there is nothing to set up.','If the link is for another computer, open it there.'],action:HOME},
 missing:{status:400,title:'Open your link again',text:['This page only works from the link you were sent. Open that link again, or copy all of it into the address bar.']},
 spent:{status:410,title:'This link no longer works',text:['A link works once, and only for an hour. Ask for a new one.']},
 ended:{status:403,title:'This computer needs a new link',text:['It can no longer open Taiyou Home. Ask for a new link, then open it here.'],action:'<a href="/">Go to the sign-in page</a>'},
 later:{status:503,title:'That did not work just now',text:['Nothing is lost. Wait a minute, then try again.'],action:'<form action="/join" method="post"><button type="submit">Try again</button></form>'},
 refused:{status:403,title:'Open your link again',text:['This request was not accepted. Open the link you were sent once more.']}
} as const satisfies Readonly<Record<string,Page>>;
async function page(name:keyof typeof PAGES,cookies:readonly string[]=[]):Promise<Response>{
 const {status,title,text,action=''}:Page=PAGES[name],h=headers();
 h.set('Content-Type','text/html; charset=utf-8');h.set('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'sha256-"+await hashOfCSS()+"'");
 for(const value of cookies)h.append('Set-Cookie',value);
 return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Taiyou Home</title><style>'+CSS+'</style></head><body><main><section><h1>'+title+'</h1>'+text.map(line=>'<p>'+line+'</p>').join('')+action+'</section></main></body></html>',{status,headers:h});
}
function redirect(to:string,cookies:readonly string[]):Response{const h=headers();h.set('Location',to);for(const value of cookies)h.append('Set-Cookie',value);return new Response(null,{status:303,headers:h});}
type Session=Readonly<{principal:Principal}>;
export type RememberedHttpPorts=Readonly<{origin:string;browsers:RememberedBrowsers;resolve:(request:Request)=>Promise<Session|null>;auth:(request:Request)=>Promise<Response|null>;clock:()=>number}>;
export function createRememberedHttp({origin,browsers,resolve,auth,clock}:RememberedHttpPorts){
 // Reads the session cookie alone: a link opened from an email arrives as a cross-site visit.
 async function signedIn(request:Request):Promise<boolean>{
  const sent=request.headers.get('Cookie');
  return !!sent&&await resolve(new Request(origin+'/',{headers:{Cookie:sent,'Sec-Fetch-Site':'same-origin'},signal:request.signal}))!==null;
 }
 async function set(request:Request):Promise<boolean>{
  if(await signedIn(request))return true;
  const kept=cookie(request,REMEMBERED);return kept!==null&&await browsers.recognises(kept);
 }
 function pending(request:Request):Readonly<{token:string;candidate:string}>|null{
  const parts=(cookie(request,JOIN)??'').split('.'),[token,candidate]=parts;
  return parts.length===2&&secret(token)&&secret(candidate)?{token,candidate}:null;
 }
 // This page sends no referrer, so browsers label its form "Origin: null". Fetch metadata,
 // which no page or script can set, then proves that the button on this page was pressed.
 function ownForm(request:Request):boolean{
  const from=request.headers.get('Origin'),h=(name:string)=>request.headers.get('Sec-Fetch-'+name);
  return (from===origin||from==='null')&&h('Site')==='same-origin'&&h('Mode')==='navigate'&&h('Dest')==='document';
 }
 async function joinPage(request:Request):Promise<Response>{
  const url=new URL(request.url);
  if(request.method==='GET'){
   // The link itself changes nothing here, so a preview cannot use it up. It moves into a
   // cookie at once, which takes it out of the address bar and out of later addresses.
   if(url.search){const token=/^\?k=([a-f0-9]{64})$/.exec(url.search)?.[1];return redirect(JOIN_PATH,[token?setCookie(JOIN,token+'.'+randomSecret(),LINK_TTL_MS/1000):clear(JOIN)]);}
   if(await set(request))return page('already',[clear(JOIN)]);
   return page(pending(request)?'setup':'missing');
  }
  if(request.method!=='POST'){const h=headers();h.set('Allow','GET, POST');return new Response(null,{status:405,headers:h});}
  if(url.search||!ownForm(request)||!await emptyBody(request))return page('refused');
  if(await set(request))return page('already',[clear(JOIN)]);
  const link=pending(request);if(!link)return page('missing');
  const kept=await browsers.redeem(link.token,link.candidate);
  return kept===null?page('spent',[clear(JOIN)]):redirect('/',[setCookie(REMEMBERED,kept,REMEMBERED_TTL_MS/1000),clear(JOIN)]);
 }
 return Object.freeze({
  async join(request:Request):Promise<Response>{try{return await joinPage(request);}catch{return page('later');}},
  // For a page visit that found no session. Null leaves the ordinary sign-in page in place,
  // which is also what happens whenever the table is missing or cannot be read.
  async renew(request:Request,path:string):Promise<Response|null>{
   const kept=cookie(request,REMEMBERED);if(kept===null)return null;
   try{
    // A live session that was still refused has another cause; a new one would only loop.
    if(await signedIn(request))return null;
    const result=await browsers.renew(kept);
    if(result.state==='unavailable')return null;
    if(result.state==='ended')return page('ended',[clear(REMEMBERED)]);
    const seconds=Math.floor((result.expiresAtMs-clock())/1000);if(seconds<1)return null;
    return redirect(path,[setCookie(SESSION,result.token,seconds),...(result.cookie===null?[]:[setCookie(REMEMBERED,result.cookie,REMEMBERED_TTL_MS/1000)])]);
   }catch{return null;}
  },
  // Signing out on a remembered computer also ends its access. Without the cookie below, the
  // next page visit would sign it straight back in.
  async signOut(request:Request):Promise<Response|null>{
   const kept=cookie(request,REMEMBERED),session=await resolve(request);
   if(session?.principal.kind==='owner'&&isRememberedSession(session.principal.sessionId)&&!new URL(request.url).search&&await emptyBody(request)){
    const id=rememberedBrowserId(session.principal.sessionId),ended=id!==null&&await browsers.cancel(id,'signed-out').catch(()=>false);
    if(ended){const h=headers();for(const name of [SESSION,LOGIN,REMEMBERED])h.append('Set-Cookie',clear(name));return new Response(null,{status:204,headers:h});}
    // The table could not be written: end at least this session, and drop the cookie here.
    request=new Request(request.url,{method:'POST',headers:request.headers,signal:request.signal});
   }
   const response=await auth(request);
   if(kept===null||response?.status!==204)return response;
   await browsers.forget(kept).catch(()=>{});
   const h=new Headers(response.headers);h.append('Set-Cookie',clear(REMEMBERED));return new Response(null,{status:204,headers:h});
  }
 });
}
export type RememberedHttp=ReturnType<typeof createRememberedHttp>;
