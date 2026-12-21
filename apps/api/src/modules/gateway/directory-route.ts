import type {ApplicationContext,ModuleHandler} from '../../core/application';
import type {Command} from './domain';
import {bindingIdentity,primaryArguments,type GatewayPrimaryBinding} from './primary-read';
import {decodeDirectoryRequest} from './directory-request';
import {createGatewayStorage,type GatewayDatabase,type GatewayGuard,type GatewayRetentionProof,type GatewayCapture} from './storage';

// The shared provider supplies independently issued capture/allocation and the
// existing atomic owner-wide guard. No primary-row self-grant or alternate ledger.
export type GatewayDirectoryWritePort=Readonly<{
 db:GatewayDatabase;
 prepare(binding:GatewayPrimaryBinding,attemptKey:string,command:Readonly<Command>,signal:AbortSignal):Promise<Readonly<{commandDigest:string;allocatedId:string|null}>|null>;
 guard(binding:GatewayPrimaryBinding,current:()=>Promise<GatewayPrimaryBinding|null>,signal:AbortSignal,deadline:number):GatewayGuard;
}>;
type DirectoryBinding=Omit<GatewayPrimaryBinding,'viewKey'|'principal'>&{principal:GatewayPrimaryBinding['principal']&{revoked:false}};
export type GatewayDirectoryReadPort=Readonly<{
 db:GatewayDatabase;
 viewKey(binding:DirectoryBinding):Promise<string|null>;
 retention:GatewayRetentionProof;
}>;
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail=(code:string,id:string,status=503)=>Response.json({ok:false,error:{code,correlationId:id}},{status,headers});
const ok=(data:unknown)=>Response.json({ok:true,data},{headers});
function base(c:ApplicationContext):DirectoryBinding{
 const {kind,ownerId,sessionId,issuer,subject,expiresAtMs,revoked}=c.principal;
 if(revoked!==false)throw Error('UNAVAILABLE');
 return Object.freeze({principal:Object.freeze({kind,ownerId,sessionId,issuer,subject,expiresAtMs,revoked:false as const}),recipientScope:c.recipientScope,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,requestNowMs:c.requestNowMs,scopeExpiresAtMs:c.scopeExpiresAtMs});
}
const identity=(c:ApplicationContext)=>JSON.stringify([c.principal.kind,c.principal.ownerId,c.principal.sessionId,c.principal.issuer,c.principal.subject,c.principal.expiresAtMs,c.principal.revoked,c.principal.csrf,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
const scope=(b:GatewayPrimaryBinding)=>Object.freeze({ownerId:b.principal.ownerId,viewKey:b.viewKey,authorityEpoch:b.authorityEpoch,visibility:'approved' as const});
export function createMountedDirectoryRoute(read:GatewayDirectoryReadPort,write:GatewayDirectoryWritePort,resolve:(request:Request)=>Promise<ApplicationContext|null>,origin:string,clock:()=>number=Date.now):ModuleHandler{
 if(!Object.is(read.db,write.db)||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('UNAVAILABLE');
 return async(r,c,id)=>{
  let close=()=>{};
  try{
   const u=new URL(r.url),path=u.pathname,method=r.method,csrf=c.principal.csrf;
   if(u.origin!==origin||(r.headers.has('Origin')&&r.headers.get('Origin')!==origin)||(r.headers.has('Sec-Fetch-Site')&&!['same-origin','none'].includes(r.headers.get('Sec-Fetch-Site')!)))return fail('FORBIDDEN',id,403);
   if(u.search||u.hash)return fail('INVALID_INPUT',id,400);
   const reading=path==='/api/v1/launcher/directory'||path==='/api/v1/launcher/scope';
   if(reading&&method!=='GET')return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
   if(reading&&(r.body!==null||r.headers.has('Idempotency-Key')||r.headers.has('If-Match')))return fail('INVALID_INPUT',id,400);
   if(!reading&&(r.headers.get('Origin')!==origin||!opaque(csrf)||csrf.length<32||r.headers.get('X-CSRF-Token')!==csrf))return fail('FORBIDDEN',id,403);
   const started=clock(),initial=base(c),key=identity(c);
   if(!primaryArguments({...initial,viewKey:'pending'},started))return fail('FORBIDDEN',id,403);
   const deadline=Math.min(initial.scopeExpiresAtMs,started+15000),controller=new AbortController(),signal=AbortSignal.any([r.signal,controller.signal]);
   const timer=setTimeout(()=>controller.abort(),deadline-started);
   let stop=()=>{};const stopped=new Promise<never>((_,reject)=>{stop=()=>reject(Error('UNAVAILABLE'));signal.addEventListener('abort',stop,{once:true});});
   // Attach a handler even when the first check aborts before any race starts.
   void stopped.catch(()=>{});
   close=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);controller.abort();};
   const check=()=>{if(signal.aborted||clock()>=deadline)throw Error('UNAVAILABLE');};
   const wait=async<T>(work:()=>Promise<T>):Promise<T>=>{check();const x=await Promise.race([Promise.resolve().then(()=>{check();return work();}),stopped]);check();return x;};
   let last=started,pinned:string|null=null;
   const fresh=async()=>{const n=await wait(()=>resolve(r)),now=clock();if(!n||identity(n)!==key||now<last||n.requestNowMs<initial.requestNowMs||!primaryArguments({...base(n),viewKey:'pending'},now))return null;last=now;return n;};
   const current=async():Promise<GatewayPrimaryBinding|null>=>{
    const n=await fresh();if(!n)return null;
    const v=await wait(()=>read.viewKey(base(n)));if(!opaque(v)||(pinned!==null&&pinned!==v))return null;
    const after=await fresh();if(!after)return null;
    const b=Object.freeze({...base(after),viewKey:v});if(!primaryArguments(b,clock()))return null;
    pinned=v;return b;
   };
   const b=await current();if(!b)return fail('UNAVAILABLE',id);
   const same=async()=>{const n=await current();return !!n&&bindingIdentity(n)===bindingIdentity(b);};
   const guard=write.guard(b,current,signal,deadline),storage=createGatewayStorage(read.db,{current},guard,clock,read.retention);
   if(reading){const data=path.endsWith('/scope')?scope(b):await wait(()=>storage.read(scope(b),b));return data&&await same()?ok(data):fail('UNAVAILABLE',id);}
   const decoded=await wait(()=>decodeDirectoryRequest(r,signal));if(!decoded.ok)return fail(decoded.code,id,decoded.code==='UNAVAILABLE'?503:decoded.code==='PRECONDITION_REQUIRED'?428:400);
   const request=decoded.request,attemptKey=request.attemptKey;
   // Exact-key recovery intentionally bypasses the advisory write-admission check.
   if(request.kind==='reconcile'){const result=await wait(()=>storage.reconcile(attemptKey));return await same()?ok(result):fail('UNAVAILABLE',id);}
   if(await wait(()=>guard.admission(b))!=='clear'||!await same())return ok({attemptKey,outcome:'unresolved'});
   // Prepare is non-mutating; the existing guard alone may reserve/commit effects.
   const prepared=await wait(()=>write.prepare(b,attemptKey,request.command,signal));
   if(!prepared||!await same()||!/^[a-f0-9]{64}$/.test(prepared.commandDigest)||(request.command.kind.startsWith('create')?!opaque(prepared.allocatedId):prepared.allocatedId!==null))return ok({attemptKey,outcome:'unresolved'});
   const capture:GatewayCapture=Object.freeze({scope:scope(b),recipientScope:b.recipientScope,recoveryEpoch:b.recoveryEpoch,configRevision:b.configRevision,attemptKey,commandDigest:prepared.commandDigest,command:request.command,allocatedId:prepared.allocatedId});
   const result=await wait(()=>storage.submit(capture));return await same()?ok(result):fail('UNAVAILABLE',id);
  }catch{return fail('UNAVAILABLE',id);}finally{close();}
 };
}
