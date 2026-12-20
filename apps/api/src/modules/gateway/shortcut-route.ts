// Request-scoped gateway shortcut route boundary. No route registration or new ledger.
// The injected domain service must use the reviewed independent retention/directory
// proof and the existing owner-wide atomic admission, receipt, event and epoch guard.
import type {ApplicationContext} from '../../core/application';
import type {AdmissionDatabase} from '../../core/productivity-admission';
import {createShortcutsSharedPort,type ShortcutSharedProofPort} from '../../core/shortcuts-shared-admission';
type Ref=Readonly<{id:string;revision:number}>;
type Command=Readonly<{kind:'toggle-favourite'|'launch';link:Ref}>|Readonly<{kind:'clear-recent'}>;
type Read=Readonly<{preferences:Readonly<{revision:number;favourites:readonly Ref[];recent:readonly Ref[]}>;admission:'clear'|'blocked'}>;
type Result=Readonly<{attemptKey:string;outcome:'unresolved'}>|Readonly<{attemptKey:string;outcome:'committed'|'not-applied';snapshot:Read}>;
export type ShortcutContext=ApplicationContext;
export type ShortcutBinding=Readonly<{ownerId:string;sessionId:string;issuer:string;subject:string;sessionExpiresAtMs:number;recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;expiresAtMs:number}>;
export interface ShortcutRouteService {
 read():Promise<Read|null>;
 submit(attemptKey:string,revision:number,command:Command):Promise<Result>;
 reconcile(attemptKey:string):Promise<Result>;
 recoverPending?():Promise<Read|null>;
}
export interface ShortcutRoutePort {
 resolve(request:Request):Promise<ShortcutContext|null>;
 // Trusted current directory view, not a header or client-provided identifier.
 view(context:ShortcutContext,signal:AbortSignal):Promise<string|null>;
 available(binding:ShortcutBinding,viewKey:string,signal:AbortSignal):Promise<boolean>;
 // Bind the existing domain service to this immutable request and verified view.
 // Guard must independently refresh authority/retention/directory at commit AND ack.
 service(binding:ShortcutBinding,viewKey:string,fresh:()=>Promise<boolean>,signal:AbortSignal,current:()=>Promise<ShortcutContext|null>):ShortcutRouteService;
}
export const SHORTCUT_PATH='/api/v1/launcher/shortcuts';
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const identity=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(x);
const int=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const ref=(x:unknown):Ref|null=>exact(x,['id','revision'])&&opaque(x.id)&&int(x.revision)?Object.freeze({id:x.id,revision:x.revision}):null;
function refs(x:unknown,max:number):readonly Ref[]|null{if(!Array.isArray(x)||x.length>max)return null;const seen=new Set<string>(),out:Ref[]=[];for(const v of x){const r=ref(v);if(!r||seen.has(r.id))return null;seen.add(r.id);out.push(r);}return Object.freeze(out);}
// Use ONLY on independently authorised, complete retained directory link references.
export function canonicalDirectoryRefs(x:unknown):readonly Ref[]|null{const r=refs(x,300);return r?Object.freeze([...r].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)):null;}
function command(x:unknown):Command|null{if(exact(x,['kind'])&&x.kind==='clear-recent')return Object.freeze({kind:x.kind});if(exact(x,['kind','link'])&&(x.kind==='launch'||x.kind==='toggle-favourite')){const l=ref(x.link);if(l)return Object.freeze({kind:x.kind,link:l});}return null;}
function snapshot(x:unknown):Read|null{if(!exact(x,['preferences','admission'])||(x.admission!=='clear'&&x.admission!=='blocked')||!exact(x.preferences,['revision','favourites','recent'])||!int(x.preferences.revision))return null;const f=refs(x.preferences.favourites,300),r=refs(x.preferences.recent,20);return f&&r?Object.freeze({preferences:Object.freeze({revision:x.preferences.revision,favourites:f,recent:r}),admission:x.admission}):null;}
function terminal(x:unknown,key:string):Result{const held=Object.freeze({attemptKey:key,outcome:'unresolved' as const});if(!exact(x,['attemptKey','outcome','snapshot'])||x.attemptKey!==key||(x.outcome!=='committed'&&x.outcome!=='not-applied'))return held;const s=snapshot(x.snapshot);return s&&s.admission==='clear'?Object.freeze({attemptKey:key,outcome:x.outcome,snapshot:s}):held;}
function capture(c:ShortcutContext|null,now:number):ShortcutBinding|null{const p=c?.principal;if(!c||!p||p.kind!=='owner'||p.revoked!==false||!opaque(p.ownerId)||!opaque(p.sessionId)||!identity(p.issuer)||!identity(p.subject)||!opaque(p.csrf)||p.csrf.length<32||!opaque(c.recipientScope)||!int(c.authorityEpoch)||!int(c.recoveryEpoch)||!int(c.configRevision)||!int(c.requestNowMs,0)||!int(now,0)||c.requestNowMs>now||!int(c.scopeExpiresAtMs)||!int(p.expiresAtMs)||c.scopeExpiresAtMs>p.expiresAtMs||now>=c.scopeExpiresAtMs)return null;return Object.freeze({ownerId:p.ownerId,sessionId:p.sessionId,issuer:p.issuer,subject:p.subject,sessionExpiresAtMs:p.expiresAtMs,recipientScope:c.recipientScope,authorityEpoch:c.authorityEpoch,recoveryEpoch:c.recoveryEpoch,configRevision:c.configRevision,requestNowMs:c.requestNowMs,expiresAtMs:c.scopeExpiresAtMs});}
const key=(b:ShortcutBinding)=>JSON.stringify([b.ownerId,b.sessionId,b.issuer,b.subject,b.sessionExpiresAtMs,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.expiresAtMs]);
async function json(r:Request,signal:AbortSignal,canonicalNull=false):Promise<unknown>{if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw Error('INVALID');const reader=r.body.getReader(),chunks:Uint8Array[]=[];let length=0;const stop=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',stop,{once:true});try{for(;;){if(signal.aborted)throw Error('INVALID');const p=await reader.read();if(p.done)break;length+=p.value.byteLength;if(length>4096||signal.aborted){await reader.cancel();throw Error('INVALID');}chunks.push(p.value);}}finally{signal.removeEventListener('abort',stop);reader.releaseLock();}if(signal.aborted)throw Error('INVALID');const bytes=new Uint8Array(length);let at=0;for(const p of chunks){bytes.set(p,at);at+=p.byteLength;}const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes),parsed:unknown=JSON.parse(raw);if(canonicalNull&&exact(parsed,['attemptKey'])&&parsed.attemptKey===null&&(raw!=='{"attemptKey":null}'||bytes.length!==19))throw Error('INVALID');return parsed;}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail=(status:number,code:string,id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status,headers});
const ok=(data:unknown)=>Response.json({ok:true,data},{headers});
export function createShortcutRoute(port:ShortcutRoutePort,origin:string,clock:()=>number=Date.now){
 const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin)throw Error('canonical HTTPS origin required');
 return async function handle(r:Request,context:ShortcutContext,id:string):Promise<Response>{
  let close=()=>{};
  try{
   const url=new URL(r.url),path=url.pathname,method=r.method;
   if(url.origin!==origin||(r.headers.has('Origin')&&r.headers.get('Origin')!==origin)||(r.headers.has('Sec-Fetch-Site')&&!['same-origin','none'].includes(r.headers.get('Sec-Fetch-Site')!)))return fail(403,'FORBIDDEN',id);
   if(![SHORTCUT_PATH,SHORTCUT_PATH+'/write-status',SHORTCUT_PATH+'/reconcile'].includes(path))return fail(404,'NOT_FOUND',id);
   if(url.search)return fail(400,'INVALID_INPUT',id);
   const allowed=path===SHORTCUT_PATH?['GET','PUT']:path.endsWith('/write-status')?['GET']:['POST'];
   if(!allowed.includes(method))return new Response(null,{status:405,headers:{...headers,Allow:allowed.join(', ')}});
   const started=clock(),b=capture(context,started),csrf=context?.principal?.csrf;if(!b)return fail(403,'FORBIDDEN',id);
   const deadline=Math.min(b.expiresAtMs,started+15000),abort=new AbortController(),signal=AbortSignal.any([r.signal,abort.signal]);
   const timer=setTimeout(()=>abort.abort(),deadline-started);
   let stop=()=>{};const stopped=new Promise<void>(resolve=>{stop=()=>resolve();if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});});
   close=()=>{clearTimeout(timer);abort.abort();signal.removeEventListener('abort',stop);};
   const check=()=>{if(signal.aborted||clock()>=deadline){abort.abort();throw Error('UNAVAILABLE');}};
   // Race every awaited boundary, even if an independent provider ignores abort.
   // The same signal is also passed into the real ledger guard to stop later work.
   const wait=async<T>(work:()=>Promise<T>):Promise<T>=>{check();const result=await Promise.race([Promise.resolve().then(()=>{check();return work();}),stopped.then(()=>{throw Error('UNAVAILABLE');})]);check();return result;};
   const scopedRequest=new Request(r,{signal});
   if(method!=='GET'&&(r.headers.get('Origin')!==origin||r.headers.get('X-CSRF-Token')!==csrf))return fail(403,'FORBIDDEN',id);
   let attempt:string|null=null,revision:number|null=null,cmd:Command|null=null;
   if(method==='GET'){if(r.body!==null||r.headers.has('Idempotency-Key')||r.headers.has('If-Match'))return fail(400,'INVALID_INPUT',id);}
   else if(method==='PUT'){
    const k=r.headers.get('Idempotency-Key'),h=r.headers.get('If-Match'),n=h&&/^"[1-9][0-9]*"$/.test(h)?Number(h.slice(1,-1)):null;
    if(!opaque(k)||!int(n))return fail(400,'INVALID_INPUT',id);attempt=k;revision=n;
    try{cmd=command(await wait(()=>json(scopedRequest,signal)));}catch{return signal.aborted?fail(503,'UNAVAILABLE',id):fail(400,'INVALID_INPUT',id);}if(!cmd)return fail(400,'INVALID_INPUT',id);
   }else{
    if(r.headers.has('Idempotency-Key')||r.headers.has('If-Match'))return fail(400,'INVALID_INPUT',id);
    let x:unknown;try{x=await wait(()=>json(scopedRequest,signal,true));}catch{return signal.aborted?fail(503,'UNAVAILABLE',id):fail(400,'INVALID_INPUT',id);}if(!exact(x,['attemptKey'])||(x.attemptKey!==null&&!opaque(x.attemptKey)))return fail(400,'INVALID_INPUT',id);attempt=x.attemptKey;
   }
   let last=started;
   const authority=async()=>{if(signal.aborted)return null;const c=await wait(()=>port.resolve(scopedRequest)),now=clock(),n=capture(c,now);if(!n||!c||signal.aborted||now<last||n.requestNowMs<b.requestNowMs||key(n)!==key(b)||c.principal.csrf!==csrf)return null;last=now;return c;};
   const initial=await authority();if(!initial)return fail(503,'UNAVAILABLE',id);
   const view=await wait(()=>port.view(initial,signal));if(!opaque(view))return fail(503,'UNAVAILABLE',id);
   const fresh=async()=>{const c=await authority();if(!c)return false;const v=await wait(()=>port.view(c,signal));return v===view&&!!await authority();};
   if(!await fresh())return fail(503,'UNAVAILABLE',id);
   const service=port.service(b,view,fresh,signal,authority);
   if(method==='GET'){
    const s=snapshot(await wait(()=>service.read()));if(!s)return fail(503,'UNAVAILABLE',id);
    const writable=s.admission==='clear'&&await wait(()=>port.available(b,view,signal))===true;
    const data=path.endsWith('/write-status')?{writable}:Object.freeze({...s,admission:writable?'clear':'blocked'});
    if(!await fresh())return fail(503,'UNAVAILABLE',id);return ok(data);
   }
   if(method==='PUT'){
    if(!attempt||!revision||!cmd||await wait(()=>port.available(b,view,signal))!==true||!await fresh())return fail(503,'UNAVAILABLE',id);
    const result=terminal(await wait(()=>service.submit(attempt!,revision!,cmd!)),attempt);if(!await fresh())return fail(503,'UNAVAILABLE',id);return ok(result);
   }
   // Explicit reload recovery never discloses the server-selected key or replays an effect.
   if(attempt===null){
    const recover=service.recoverPending;if(!recover)return fail(503,'UNAVAILABLE',id);
    const s=snapshot(await wait(()=>recover.call(service)));
    if(!s||s.admission!=='clear'||!await fresh())return fail(503,'UNAVAILABLE',id);return ok(s);
   }
   // Exact-key reconciliation must work while owner-wide writes are blocked.
   const result=terminal(await wait(()=>service.reconcile(attempt!)),attempt);if(!await fresh())return fail(503,'UNAVAILABLE',id);return ok(result);
  }catch{return fail(503,'UNAVAILABLE',id);}finally{close();}
 };
}

/** Actual gateway route composition. S01 registers the four fixed method/path
 * pairs only after independent proof, schema and shared integrity review.
 * A separate service is constructed for each request, pinned to its exact view.
 * No default provider, generic write fallback, or effect replay. */
export function createMountedShortcutRoute(db:AdmissionDatabase,proofs:ShortcutSharedProofPort,resolve:(request:Request)=>Promise<ApplicationContext|null>,origin:string,clock:()=>number=Date.now){
 const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin)throw Error('canonical HTTPS origin required');
 return async (request:Request,context:ApplicationContext,id:string):Promise<Response>=>{
  const captured=structuredClone(context);
  let shared:ReturnType<typeof createShortcutsSharedPort>|null=null;
  let verify:()=>Promise<boolean>=async()=>false;
  const handle=createShortcutRoute({
   resolve,
   view:(c,signal)=>proofs.currentView(c,signal),
   available:async(_binding,_view,signal)=>{
    if(!shared||signal.aborted||!await verify())return false;
    // Advisory only. The same service performs atomic owner admission at commit.
    const s=await shared.read();return s?.admission==='clear'&&!signal.aborted&&await verify();
   },
   service:(_binding,view,fresh,signal,current)=>{
    verify=fresh;
    const pinned:ShortcutSharedProofPort={
     currentView:async(c,s)=>{const v=await proofs.currentView(c,s);return v===view&&!s.aborted?v:null;},
     prove:async(c,q,s)=>q.viewKey===view&&!s.aborted?proofs.prove(c,q,s):null
    };
    const bound=createShortcutsSharedPort(db,captured,pinned,current,clock,signal);
    shared=bound;
    return {read:bound.read,submit:async(k,rev,cmd)=>terminal(await bound.submit(k,rev,cmd),k),reconcile:async(k)=>terminal(await bound.reconcile(k),k),recoverPending:bound.recoverPending};
   }
  },origin,clock);
  return handle(request,captured,id);
 };
}
