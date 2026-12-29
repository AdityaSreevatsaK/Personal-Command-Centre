import type {CallbackMark} from './callback-diagnostic';
// Unmounted auth transport for trusted same-origin core composition. No provider defaults.
import {createOidcFlow,secret,instant,type OidcConfig,type OidcVerifier,type LoginStore} from './oidc-flow';
import {createSessionService,SessionStoreError,type SessionStore} from './session-service';
import type {Statement} from './auth-storage';
const SESSION='__Host-pcc-session',LOGIN='__Host-pcc-login';
const START='/api/v1/auth/start',STATUS='/api/v1/auth/session',LOGOUT='/api/v1/auth/logout';
function cookie(req:Request,name:string):string|null{
 const raw=req.headers.get('cookie');if(!raw||raw.length>8192)return null;
 const matches=raw.split(';').map(v=>v.trim()).filter(v=>v.split('=')[0]===name);if(matches.length!==1)return null;
 const value=matches[0]!.slice(name.length+1);return secret(value)?value:null;
}
async function emptyBody(req:Request){
 if(req.body===null)return true;const reader=req.body.getReader();try{const first=await reader.read();return first.done===true;}finally{void reader.cancel().catch(()=>{});}
}
function headers(){return new Headers({'Cache-Control':'no-store','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});}
function json(status:number,value:object){const h=headers();h.set('Content-Type','application/json; charset=utf-8');return new Response(JSON.stringify(value),{status,headers:h});}
function setCookie(h:Headers,name:string,value:string,maxAge:number){h.append('Set-Cookie',`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`);}
function redirect(url:string,h=headers()){h.set('Location',url);return new Response(null,{status:303,headers:h});}
const denied=()=>json(403,{code:'FORBIDDEN'}),unavailable=()=>json(503,{code:'UNAVAILABLE'}),unauthenticated=()=>json(401,{code:'UNAUTHENTICATED'});
export function createAuthHttp(config:Readonly<{origin:string;oidc:OidcConfig}>,ports:Readonly<{login:LoginStore;session:SessionStore;verifier:OidcVerifier|null}>,clock:()=>number,mark:CallbackMark=()=>{}){
 const c=structuredClone(config),origin=new URL(c.origin),callback=new URL(c.oidc.redirectUri);
 if(origin.protocol!=='https:'||origin.origin!==c.origin||callback.origin!==c.origin||callback.search||callback.hash||callback.username||callback.password||[START,STATUS,LOGOUT,'/'].includes(callback.pathname))throw Error('auth origin/callback');
 const service=createSessionService(ports.session,clock),flow=ports.verifier?createOidcFlow(c.oidc,ports.login,ports.verifier,clock,mark):null;
 const url=(req:Request)=>{const u=new URL(req.url);return u.origin===c.origin&&!u.username&&!u.password&&!u.hash&&req.url.length<=8192?u:null;};
 const originOK=(req:Request,required:boolean)=>{const o=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');return (required?o===c.origin:o===null||o===c.origin)&&(site===null||site==='same-origin'||(!required&&site==='none'));};
 // Null refuses. Rejects with SessionStoreError when the session could not be read; handle() answers that with 503.
 async function resolve(req:Request,also?:readonly Statement[]){try{
  const write=['POST','PUT','PATCH','DELETE'].includes(req.method);if(!url(req)||(!write&&!['GET','HEAD'].includes(req.method))||!originOK(req,write))return null;
  const token=cookie(req,SESSION);if(!token)return null;const r=await service.resolve(token,also);if(!r||(write&&req.headers.get('x-csrf-token')!==r.principal.csrf))return null;return r;
 }catch(error){if(error instanceof SessionStoreError)throw error;return null;}}
 // S01 dispatches only these explicit paths. No fallback login, bearer header, or demo principal.
 async function handle(req:Request):Promise<Response|null>{try{
  const u=url(req);if(!u)return denied();const path=u.pathname;
  if(![START,STATUS,LOGOUT,callback.pathname].includes(path))return null;
  if(path===callback.pathname){
   if(req.method!=='GET')return json(405,{code:'METHOD_NOT_ALLOWED'});if(!flow)return unavailable();
   mark('QUERY');const q=u.searchParams,keys:string[]=[];q.forEach((_v,k)=>keys.push(k));if(keys.length<2||keys.length>3||keys.some(k=>!['code','state','iss'].includes(k))||q.getAll('state').length!==1||q.getAll('code').length!==1||q.getAll('iss').length>1||(q.has('iss')&&q.get('iss')!==c.oidc.issuer))return denied();
   mark('COOKIE');const browser=cookie(req,LOGIN);if(!browser)return denied();
   mark('ACTIVE_SESSION');const old=cookie(req,SESSION);if(old&&await service.resolve(old))return denied();
   const proof=await flow.complete(q.get('state'),browser,q.get('code'));if(!proof)return denied();
   mark('SESSION_ISSUE');const issued=await service.issue(proof),now=clock();if(!issued||!instant(now)||issued.expiresAtMs-now<1000)return unavailable();
   const h=headers();setCookie(h,LOGIN,'',0);setCookie(h,SESSION,issued.token,Math.floor((issued.expiresAtMs-now)/1000));mark('COMPLETE');return redirect('/',h);
  }
  if(u.search)return denied();
  if(path===START){if(req.method!=='POST')return json(405,{code:'METHOD_NOT_ALLOWED'});if(!originOK(req,true)||!await emptyBody(req))return denied();if(!flow)return unavailable();
   const old=cookie(req,SESSION);if(old&&await service.resolve(old))return json(409,{code:'ALREADY_AUTHENTICATED'});
   const started=await flow.begin(),now=clock();if(!started||!instant(now)||started.expiresAtMs-now<1000)return unavailable();
   const h=headers();setCookie(h,LOGIN,started.browserSecret,Math.floor((started.expiresAtMs-now)/1000));return redirect(started.authorizationUrl,h);
  }
  if(path===STATUS){if(req.method!=='GET')return json(405,{code:'METHOD_NOT_ALLOWED'});if(!originOK(req,false))return denied();const r=await resolve(req);return r?json(200,{authenticated:true,csrf:r.principal.csrf,expiresAtMs:r.principal.expiresAtMs}):unauthenticated();}
  if(req.method!=='POST')return json(405,{code:'METHOD_NOT_ALLOWED'});if(!originOK(req,true)||!await emptyBody(req))return denied();
  const r=await resolve(req),token=cookie(req,SESSION);if(!r||!token)return denied();if(!await service.logout(token,r.principal.csrf))return unavailable();
  const h=headers();setCookie(h,SESSION,'',0);setCookie(h,LOGIN,'',0);return new Response(null,{status:204,headers:h});
 }catch{return unavailable();}}
 return Object.freeze({handle,resolve});
}
