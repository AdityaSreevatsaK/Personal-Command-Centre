// Explicit protected health write route; no default write authority or production mount.
import type {ApplicationContext,ModuleHandler} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import {executeCapturedHealth,healthOwnerBarrier,reconcileHealth,type HealthProofPort,type HealthAttempt} from './health-shared-admission';
import {captureManualHealth,type Grant} from '../modules/health/service';
import {opaque,date,metric} from '../modules/health/domain';
import {HTTP_STATUS,type ErrorCode} from '../../../../packages/shared-core/contracts';
export type HealthWritePort=Readonly<{db:AdmissionDatabase;proof:HealthProofPort}>;
type ScopePort=Readonly<{profile(binding:ApplicationContext):Promise<string|null>;grant(p:ApplicationContext['principal'],profile:string,now:number):Promise<Grant|null>}>;
const fail=(code:ErrorCode,id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]});
const ok=(data:unknown,status=200)=>Response.json({ok:true,data},{status,headers:{'Cache-Control':'private, no-store'}});
const identity=(b:ApplicationContext)=>JSON.stringify([b.principal,b.recipientScope,b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs]);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<Number.MAX_SAFE_INTEGER;
const attempt=(v:unknown):v is HealthAttempt=>{
 if(!v||typeof v!=='object'||Array.isArray(v))return false;
 const r=v as Record<string,unknown>;
 return Object.keys(r).length===6&&['profileId','day','metric','expected','key','digest'].every(k=>Object.hasOwn(r,k))&&opaque(r.profileId)&&date(r.day)&&metric(r.metric)&&(r.expected===null||integer(r.expected))&&opaque(r.key)&&typeof r.digest==='string'&&/^[a-f0-9]{64}$/.test(r.digest);
};
async function reconcileBody(req:Request,signal:AbortSignal):Promise<HealthAttempt|null>{
 if(req.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!req.body||signal.aborted)throw Error('body');
 const reader=req.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',cancel,{once:true});
 try{
 for(;;){const r=await reader.read();if(signal.aborted)throw Error('abort');if(r.done)break;total+=r.value.byteLength;if(total>1024){cancel();throw Error('limit');}chunks.push(r.value);}
 const bytes=new Uint8Array(total);let at=0;for(const x of chunks){bytes.set(x,at);at+=x.length;}
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),body:unknown=JSON.parse(text);
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!Object.hasOwn(body,'attempt'))throw Error('shape');
 // No second interpretation. Reconciliation is read-only. Require the exact
 // canonical JSON wire body (including key order) so duplicate keys cannot pass.
 const value=(body as {attempt:unknown}).attempt;
 if(value===null){if(text!=='{"attempt":null}')throw Error('canonical');return null;}
 if(!attempt(value))throw Error('attempt');
 const canonical=Object.freeze({profileId:value.profileId,day:value.day,metric:value.metric,expected:value.expected,key:value.key,digest:value.digest});
 if(text!==JSON.stringify({attempt:canonical}))throw Error('canonical');
 return canonical;
 }finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
}
export function createHealthWriteRoute(port:HealthWritePort,scope:ScopePort,resolve:(request:Request)=>Promise<ApplicationContext|null>,origin:string,clock:()=>number=Date.now):Readonly<{status:ModuleHandler;mutate:ModuleHandler;reconcile:ModuleHandler}>{
 if(new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('origin');
 function scoped(r:Request,b:ApplicationContext,signal:AbortSignal,profile:string){
 const matches=(c:ApplicationContext|null)=>!!c&&!signal.aborted&&identity(c)===identity(b)&&clock()>=b.requestNowMs&&clock()<b.scopeExpiresAtMs;
 const current=async()=>{
 if(signal.aborted)return null;
 const c=await resolve(r);if(!c||!matches(c)||await scope.profile(c)!==profile)return null;
 const final=await resolve(r);return final&&matches(final)?final:null;
 };
 const grant=async(id:string):Promise<Grant|null>=>{
 if(id!==profile||!opaque(id)||!await current())return null;
 const raw=await scope.grant(b.principal,id,clock()),n=clock();
 if(!raw||raw.ownerId!==b.principal.ownerId||raw.sessionId!==b.principal.sessionId||raw.profileId!==id||raw.readAllowed!==true||raw.writeAllowed!==true||!integer(raw.authorityVersion)||!date(raw.today)||!Number.isSafeInteger(raw.expiresAtMs)||raw.expiresAtMs<=n||raw.expiresAtMs>b.scopeExpiresAtMs||!await current()||clock()>=raw.expiresAtMs)return null;
 return Object.freeze({...raw});
 };
 return {current,grant};
 }
 const validWrite=(r:Request,b:ApplicationContext)=>r.headers.get('Origin')===origin&&r.headers.get('X-CSRF-Token')===b.principal.csrf&&b.principal.csrf.length>=32;
 function route(r:Request,suffix:string){const u=new URL(r.url);if(u.origin!==origin||u.search)return null;const m=new RegExp('^/api/v1/health/([A-Za-z0-9_-]{1,128})/'+suffix+'$').exec(u.pathname);return m?.[1]??null;}
 const status:ModuleHandler=async(r,b,id)=>{
 try{const profile=route(r,'write-status');if(!profile||r.method!=='GET')return fail('NOT_FOUND',id);
 const signal=AbortSignal.any([r.signal,AbortSignal.timeout(15000)]),s=scoped(r,b,signal,profile),g=await s.grant(profile);
 if(!g)return ok({state:'unavailable'});
 const state=await healthOwnerBarrier(port.db,b,s.current,clock,signal,g.expiresAtMs);
 const latest=await s.grant(profile);return latest&&JSON.stringify(latest)===JSON.stringify(g)?ok({state:state==='clear'?'ready':'held'}):ok({state:'unavailable'});
 }catch{return fail('UNAVAILABLE',id);}
 };
 const mutate:ModuleHandler=async(r,b,id)=>{
 try{const profile=route(r,'manual/[0-9-]{10}/[A-Za-z]+');if(!profile||r.method!=='PUT')return fail('NOT_FOUND',id);
 if(!validWrite(r,b))return fail('FORBIDDEN',id);
 const signal=AbortSignal.any([r.signal,AbortSignal.timeout(15000)]),s=scoped(r,b,signal,profile);
 const g=await s.grant(profile);if(!g)return fail('FORBIDDEN',id);
 const req=new Request(r,{signal});
 // The domain decoder consumes one request and produces the immutable planner.
 // A stalled input never reaches reservation: race the read-only capture with
 // the deadline, and the shared core also independently checks DB-clock expiry.
 const stopped=new Promise<null>(resolve=>{if(signal.aborted)resolve(null);else signal.addEventListener('abort',()=>resolve(null),{once:true});});
 const captured=await Promise.race([captureManualHealth(req,b.principal,clock(),{grant:async(p,pid)=>p.sessionId===b.principal.sessionId&&pid===profile?g:null}),stopped]);
 if(!captured||signal.aborted)return fail('UNAVAILABLE',id);if(!captured.ok)return fail(captured.code,id);
 const receipt=await executeCapturedHealth(port.db,b,captured.data,port.proof,s.current,clock,signal);
 if(!receipt)return fail('UNAVAILABLE',id);
 const latest=await s.grant(profile);return latest&&JSON.stringify(latest)===JSON.stringify(g)&&!signal.aborted&&clock()<receipt.deadlineMs?ok(receipt.receipt,captured.data.input.expected===null?201:200):fail('UNAVAILABLE',id);
 }catch{return fail('UNAVAILABLE',id);}
 };
 const reconcile:ModuleHandler=async(r,b,id)=>{
 try{const profile=route(r,'reconcile');if(!profile||r.method!=='POST')return fail('NOT_FOUND',id);
 if(!validWrite(r,b))return fail('FORBIDDEN',id);
 const signal=AbortSignal.any([r.signal,AbortSignal.timeout(15000)]),s=scoped(r,b,signal,profile),g=await s.grant(profile);
 if(!g)return fail('FORBIDDEN',id);
 let a:HealthAttempt|null;try{a=await reconcileBody(r,signal);}catch{return fail('INVALID_INPUT',id);}
 if(a!==null&&a.profileId!==profile)return fail('FORBIDDEN',id);
 const proof=await reconcileHealth(port.db,b,g,a,port.proof,s.current,clock,signal);
 const latest=await s.grant(profile);return latest&&JSON.stringify(latest)===JSON.stringify(g)&&!signal.aborted&&clock()<proof.deadlineMs?ok(proof.resolution):fail('UNAVAILABLE',id);
 }catch{return fail('UNAVAILABLE',id);}
 };
 return Object.freeze({status,mutate,reconcile});
}
