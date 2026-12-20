// Optional guarded task/goal mutation mount for synthetic local acceptance. No default grant, allocator or production binding. The legacy session mirror is synthetic only.
import type {ApplicationContext,ModuleHandler} from './application';
import {executeD1Productivity} from './productivity-d1';
import {readAdmission,resolveAdmission,type AdmissionDatabase} from './productivity-admission';
import type {Policy} from '../jobs/transitions';
import {HTTP_STATUS,revisionHeader,type ErrorCode} from '../../../../packages/shared-core/contracts';
type Target=Readonly<{kind:'task'|'goal';id:string|null;method:'POST'|'PATCH'|'DELETE'}>;
type Grant=Readonly<{owner:string;recipient:string;sessionId:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;kind:Target['kind'];method:Target['method'];id:string;proofId:string;deadlineMs:number}>;
type ReceiptIdentity=Readonly<{operation:string;key:string;kind:Target['kind'];id:string|null}>;
type ReceiptProof=Readonly<{owner:string;recipient:string;sessionId:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;operation:string;key:string;targetId:string;revision:number;digest:string;proofId:string;deadlineMs:number}>;
export interface ProductivityWritePort {
 db:AdmissionDatabase;policy:Policy;
 // Explicit reviewed hosted mode. Synthetic fixtures retain legacy mirror mode.
 canonicalOnly?:true;
 // Independently verify current scope, target retention and allocation (for POST).
 // A grant for a new item must provision its exact retained target in the trusted
 // fixture/authority store before returning; never infer it from request JSON.
 authorize(binding:ApplicationContext,target:Target,nowMs:number):Promise<Grant|null>;
 available(binding:ApplicationContext,nowMs:number):Promise<boolean>;
 // Independent current retained receipt proof, including original immutable command digest.
 // Not a new-write grant, allocator, or inference from primary SQL/browser claims.
 receiptAuthority?(binding:ApplicationContext,identity:ReceiptIdentity,nowMs:number):Promise<ReceiptProof|null>;
}
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const fail=(code:ErrorCode,id:string)=>Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]});
const bindingKey=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
export function createProductivityWriteRoute(port:ProductivityWritePort,resolve:(r:Request)=>Promise<ApplicationContext|null>,clock:()=>number=Date.now):Readonly<{status:ModuleHandler;mutate:ModuleHandler;reconcile:ModuleHandler}>{
 async function fresh(r:Request,c:ApplicationContext){
  if(r.signal.aborted)return false;const n=await resolve(r),now=clock();
  return !!n&&!r.signal.aborted&&integer(now)&&now>=c.requestNowMs&&now<c.scopeExpiresAtMs&&bindingKey(n)===bindingKey(c);
 }
 const status:ModuleHandler=async(r,c,id)=>{try{
  if(r.method!=='GET'||new URL(r.url).pathname!=='/api/v1/productivity/write-status'||new URL(r.url).search)return fail('INVALID_INPUT',id);
  if(!await fresh(r,c))return fail('UNAVAILABLE',id);
  const allowed=await port.available(c,clock())===true&&await readAdmission(port.db,c,clock,c.scopeExpiresAtMs,port.canonicalOnly===true?'canonical-only':true)==='clear';
  if(!await fresh(r,c))return fail('UNAVAILABLE',id);
  return Response.json({ok:true,data:{writable:allowed}});
 }catch{return fail('UNAVAILABLE',id)}};
 const mutate:ModuleHandler=async(r,c,id)=>{try{
  const url=new URL(r.url),m=/^\/api\/v1\/(tasks|goals)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(url.pathname);
  if(!m||url.search||!(m[2]?['PATCH','DELETE']:['POST']).includes(r.method))return fail('INVALID_INPUT',id);
  if(r.headers.get('Origin')!==url.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf||!opaque(r.headers.get('Idempotency-Key')))return fail('FORBIDDEN',id);
  if(!await fresh(r,c))return fail('UNAVAILABLE',id);
  const target:Target={kind:m[1]==='tasks'?'task':'goal',id:m[2]??null,method:r.method as Target['method']};
  const start=clock();if(!integer(start)||start>=c.scopeExpiresAtMs||!await port.available(c,start))return fail('UNAVAILABLE',id);
  const raw=await port.authorize(c,Object.freeze(target),start),g=raw?structuredClone(raw):null;
  if(!g||Object.keys(g).length!==11||g.owner!==c.principal.ownerId||g.recipient!==c.recipientScope||g.sessionId!==c.principal.sessionId||g.authorityEpoch!==c.authorityEpoch||g.recoveryEpoch!==c.recoveryEpoch||g.configRevision!==c.configRevision||g.kind!==target.kind||g.method!==target.method||!opaque(g.id)||(target.id!==null&&g.id!==target.id)||!opaque(g.proofId)||!integer(g.deadlineMs)||g.deadlineMs>c.scopeExpiresAtMs||g.deadlineMs<=start||!await fresh(r,c)||clock()>=g.deadlineMs)return fail('UNAVAILABLE',id);
  const result=await executeD1Productivity(port.db,c,r,g.id,clock,port.policy,g.deadlineMs,port.canonicalOnly===true?'canonical-only':true);
  if(!result.ok||result.data.id!==g.id||result.data.kind!==target.kind||!await fresh(r,c)||clock()>=g.deadlineMs)return fail('UNAVAILABLE',id);
  return Response.json({ok:true,data:result.data},{status:r.method==='POST'?201:200,headers:{ETag:revisionHeader(result.data.revision)}});
 }catch{return fail('UNAVAILABLE',id)}};
 // Resolve only the original captured receipt; never decode or replay a mutation.
 const reconcile:ModuleHandler=async(r,c,id)=>{try{
  const url=new URL(r.url),operation=r.headers.get('X-PCC-Productivity-Operation'),key=r.headers.get('Idempotency-Key');
  const match=operation===null?null:/^(POST|PATCH|DELETE):(task|goal):([A-Za-z0-9_-]{1,128})$/.exec(operation);
  if(r.method!=='POST'||url.pathname!=='/api/v1/productivity/reconcile'||url.search||r.body!==null||!match||operation!==match[0]||!opaque(key)||(match[1]==='POST'&&match[3]!=='collection'))return fail('INVALID_INPUT',id);
  if(r.headers.get('Origin')!==url.origin||r.headers.get('X-CSRF-Token')!==c.principal.csrf)return fail('FORBIDDEN',id);
  if(port.canonicalOnly!==true||!port.receiptAuthority||!await fresh(r,c))return fail('UNAVAILABLE',id);
  const identity:ReceiptIdentity=Object.freeze({operation:match[0],key,kind:match[2] as Target['kind'],id:match[1]==='POST'?null:match[3]!});
  const prove=async():Promise<ReceiptProof|null>=>{
   const start=clock();if(r.signal.aborted||!integer(start)||start<c.requestNowMs||start>=c.scopeExpiresAtMs)return null;
   const raw=await port.receiptAuthority!(c,identity,start),p=raw?structuredClone(raw):null,end=clock();
   if(!p||Object.keys(p).length!==13||p.owner!==c.principal.ownerId||p.recipient!==c.recipientScope||p.sessionId!==c.principal.sessionId||p.authorityEpoch!==c.authorityEpoch||p.recoveryEpoch!==c.recoveryEpoch||p.configRevision!==c.configRevision||p.operation!==identity.operation||p.key!==identity.key||!opaque(p.targetId)||(identity.id!==null&&p.targetId!==identity.id)||!integer(p.revision)||(identity.id===null&&p.revision!==1)||typeof p.digest!=='string'||!(/^[a-f0-9]{64}$/.test(p.digest))||!opaque(p.proofId)||!integer(p.deadlineMs)||p.deadlineMs>c.scopeExpiresAtMs||!integer(end)||end<start||end>=p.deadlineMs||r.signal.aborted)return null;
   return p;
  };
  const p=await prove();if(!p||!await fresh(r,c)||clock()>=p.deadlineMs)return fail('UNAVAILABLE',id);
  const receiptKey=JSON.stringify([c.principal.ownerId,c.recipientScope,identity.operation,identity.key]);
  const result=await resolveAdmission(port.db,c,receiptKey,clock,p.deadlineMs,'canonical-only',{targetId:p.targetId,revision:p.revision,digest:p.digest});
  if(result.status!=='committed'||result.receipt.kind!==identity.kind||!await fresh(r,c))return fail('UNAVAILABLE',id);
  const next=await prove();
  // Compare every independent proof field after the exact persisted resolution.
  if(!next||!Object.keys(p).every(k=>next[k as keyof ReceiptProof]===p[k as keyof ReceiptProof])||clock()>=p.deadlineMs||r.signal.aborted)return fail('UNAVAILABLE',id);
  return Response.json({ok:true,data:result.receipt},{headers:{ETag:revisionHeader(result.receipt.revision)}});
 }catch{return fail('UNAVAILABLE',id)}};
 return Object.freeze({status,mutate,reconcile});
}
