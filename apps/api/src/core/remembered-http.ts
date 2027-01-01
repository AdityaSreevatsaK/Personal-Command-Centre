// The pages and cookies of a second trusted computer: setting it up at /join, keeping it
// signed in, and signing it out. No scripts, and nothing from a request is ever shown.
import type {RememberedBrowsers} from '../auth/remembered-browsers';
import {REMEMBERED_TTL_MS,LINK_TTL_MS,rememberedBrowserId} from '../auth/remembered-browsers';
import {randomSecret,secret} from '../auth/oidc-flow';
import type {Principal} from '../auth/context';
import {emptyBody} from './empty-body';
import {linkPage,type FixedMessage} from './sign-in-page';
export const JOIN_PATH='/join';
const REMEMBERED='__Host-pcc-remembered',JOIN='__Host-pcc-join',SESSION='__Host-pcc-session',LOGIN='__Host-pcc-login';
const setCookie=(name:string,value:string,seconds:number)=>`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
const clear=(name:string)=>setCookie(name,'',0);
function cookie(request:Request,name:string):string|null{
 const raw=request.headers.get('Cookie');if(!raw||raw.length>8192)return null;
 const found=raw.split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));
 return found.length===1?found[0]!.slice(name.length+1):null;
}
function headers():Headers{return new Headers({'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow'});}
type Page=FixedMessage&Readonly<{status:number}>;
const go=(label:string)=>'<a class="action" href="/">'+label+'</a>',press=(label:string)=>'<form action="/join" method="post"><button class="action" type="submit">'+label+'</button></form>';
// Fixed text only, so there is nothing to escape.
const LATER={heading:'That did not work just now',notes:['Nothing is lost. Wait a minute, then try again.']} as const;
const PAGES={
 setup:{status:200,heading:'Set up this computer',notes:['This computer will open Taiyou Home without asking you to sign in each time.','Only do this on your own computer. Anyone who can use it will be able to open everything in Taiyou Home.'],action:press('Set up this computer')},
 already:{status:200,heading:'You are already signed in',notes:['This computer can already open Taiyou Home, so there is nothing to set up.','If the link is for another computer, open it there.'],action:go('Open Taiyou Home')},
 missing:{status:400,heading:'Open your link again',notes:['This page only works from the link you were sent. Open that link again, or copy all of it into the address bar.']},
 spent:{status:410,heading:'This link no longer works',notes:['A link works once, and only for an hour. Ask for a new one.']},
 ended:{status:403,heading:'This computer needs a new link',notes:['It can no longer open Taiyou Home. Ask for a new link, then open it here.'],action:go('Go to the sign-in page')},
 later:{...LATER,status:503,action:press('Try again')},
 // Not 503: the hosted entry replaces every 503 of an app page with its own fixed page.
 busy:{...LATER,status:429,action:go('Try again')},
 refused:{status:403,heading:'Open your link again',notes:['That did not go through. Open the link you were sent once more.']}
} as const satisfies Readonly<Record<string,Page>>;
async function page(name:keyof typeof PAGES,now:number,cookies:readonly string[]=[]):Promise<Response>{
 const words:Page=PAGES[name],h=headers(),{html,styleSource}=await linkPage(words,now);
 h.set('Content-Type','text/html; charset=utf-8');h.set('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; style-src "+styleSource);
 for(const value of cookies)h.append('Set-Cookie',value);
 return new Response(html,{status:words.status,headers:h});
}
function redirect(to:string,cookies:readonly string[]):Response{const h=headers();h.set('Location',to);for(const value of cookies)h.append('Set-Cookie',value);return new Response(null,{status:303,headers:h});}
const refusal=(status:403|503,code:string)=>{const h=headers();h.set('Content-Type','application/json; charset=utf-8');return new Response(JSON.stringify({code}),{status,headers:h});};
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
   // Opened again, it keeps this browser's own value: if the button's answer was lost, that
   // value is already the computer's secret and is what lets a second press succeed.
   if(url.search){
    const token=/^\?k=([a-f0-9]{64})$/.exec(url.search)?.[1],kept=pending(request);
    return redirect(JOIN_PATH,[token?setCookie(JOIN,token+'.'+(kept?.token===token?kept.candidate:randomSecret()),LINK_TTL_MS/1000):clear(JOIN)]);
   }
   if(await set(request))return page('already',clock(),[clear(JOIN)]);
   return page(pending(request)?'setup':'missing',clock());
  }
  if(request.method!=='POST'){const h=headers();h.set('Allow','GET, POST');return new Response(null,{status:405,headers:h});}
  if(url.search||!ownForm(request)||!await emptyBody(request))return page('refused',clock());
  if(await set(request))return page('already',clock(),[clear(JOIN)]);
  const link=pending(request);if(!link)return page('missing',clock());
  const kept=await browsers.redeem(link.token,link.candidate);
  return kept===null?page('spent',clock(),[clear(JOIN)]):redirect('/',[setCookie(REMEMBERED,kept,REMEMBERED_TTL_MS/1000),clear(JOIN)]);
 }
 return Object.freeze({
  async join(request:Request):Promise<Response>{try{return await joinPage(request);}catch{return page('later',clock());}},
  // For a page visit that found no session. Null leaves the ordinary sign-in page in place,
  // which is also what happens whenever the table is missing or cannot be read. A computer that
  // only has to try again is told so: the person there may have no account to sign in with.
  async renew(request:Request,path:string):Promise<Response|null>{
   const kept=cookie(request,REMEMBERED);if(kept===null)return null;
   try{
    // A live session that was still refused has another cause; a new one would only loop.
    if(await signedIn(request))return null;
    const result=await browsers.renew(kept);
    if(result.state!=='session')return result.state==='ended'?page('ended',clock(),[clear(REMEMBERED)]):result.state==='busy'?page('busy',clock()):null;
    const seconds=Math.floor((result.expiresAtMs-clock())/1000);if(seconds<1)return null;
    return redirect(path,[setCookie(SESSION,result.token,seconds),...(result.cookie===null?[]:[setCookie(REMEMBERED,result.cookie,REMEMBERED_TTL_MS/1000)])]);
   }catch{return null;}
  },
  // Signing out on a remembered computer also ends its access, whoever is signed in there.
  // That comes first: otherwise the next page visit would sign it straight back in. When it
  // cannot be done, nothing is changed and the answer is 503, so that it can be tried again.
  // Its own session proves which computer it is. A cookie only names one, so that name counts
  // for the owner alone, who may cancel any of them.
  async signOut(request:Request):Promise<Response|null>{
   const kept=cookie(request,REMEMBERED),session=await resolve(request);
   // The session check above includes the origin and the CSRF value.
   if(session?.principal.kind!=='owner')return await auth(request);
   const own=rememberedBrowserId(session.principal.sessionId),id=own??(kept===null?null:await browsers.named(kept));
   if(id===null)return await auth(request);
   if(new URL(request.url).search||!await emptyBody(request))return refusal(403,'FORBIDDEN');
   let ended=false;
   try{ended=await browsers.cancel(id,'signed-out')&&own!==null;}
   // Without the table there is no remembered access to end.
   catch{if(await browsers.ready().catch(()=>true))return refusal(503,'UNAVAILABLE');}
   // The same transaction ended this session.
   if(ended){const h=headers();for(const name of [SESSION,LOGIN,REMEMBERED])h.append('Set-Cookie',clear(name));return new Response(null,{status:204,headers:h});}
   const response=await auth(new Request(request.url,{method:'POST',headers:request.headers,signal:request.signal}));
   if(kept===null||response?.status!==204)return response;
   const h=new Headers(response.headers);h.append('Set-Cookie',clear(REMEMBERED));return new Response(null,{status:204,headers:h});
  }
 });
}
export type RememberedHttp=ReturnType<typeof createRememberedHttp>;
