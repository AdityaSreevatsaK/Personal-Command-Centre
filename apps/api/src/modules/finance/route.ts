// Finance-only protected feature composition. No default proof, no review or production mount.
// The outer application owns authenticated routing; this adapter binds the actual shared finance port.
import type {ApplicationContext,ModuleHandler} from '../../core/application';
import type {AdmissionDatabase} from '../../core/productivity-admission';
import {createFinanceSharedPort,financeBinding,type FinanceSharedProofPort} from '../../core/finance-shared-admission';
import {bindingIdentity,validBinding} from './authority.js';
import {createFinanceHttp,type FinanceHttpOperations} from './http.js';
export type FinanceRoutePort=Readonly<{db:AdmissionDatabase;proof:FinanceSharedProofPort}>;
type Resolve=(request:Request)=>Promise<ApplicationContext|null>;
const REQUEST_LIMIT_MS=15000;
const identity=(c:ApplicationContext)=>JSON.stringify([c.principal,c.recipientScope,c.authorityEpoch,c.recoveryEpoch,c.configRevision,c.scopeExpiresAtMs]);
const unavailable=(id:string)=>Response.json({ok:false,error:{code:'UNAVAILABLE',correlationId:id}},{status:503,headers:{'Cache-Control':'private, no-store'}});
const missing=(id:string)=>Response.json({ok:false,error:{code:'NOT_FOUND',correlationId:id}},{status:404,headers:{'Cache-Control':'private, no-store'}});
export function createFinanceRoute(port:FinanceRoutePort,resolve:Resolve,origin:string,clock:()=>number=Date.now):Readonly<{read:ModuleHandler;mutate:ModuleHandler;reconcile:ModuleHandler}>{
 if(new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('canonical HTTPS origin required');
 const handler=(paths:readonly string[],method:string):ModuleHandler=>async(r,input,id)=>{
  try{
   const u=new URL(r.url);if(u.origin!==origin||!paths.includes(u.pathname)||r.method!==method)return missing(id);
   const ctx=Object.freeze(structuredClone(input)),key=identity(ctx),start=clock();
   if(!Number.isSafeInteger(start)||start<ctx.requestNowMs||start>=ctx.scopeExpiresAtMs||ctx.principal.revoked!==false||r.signal.aborted)return unavailable(id);
   const deadline=Math.min(ctx.scopeExpiresAtMs,ctx.requestNowMs+REQUEST_LIMIT_MS);
   if(start>=deadline)return unavailable(id);
   // Keep the original verified identity and scope; independently narrow only proof expiry.
   const bound=ctx,binding=financeBinding(bound);
   if(!validBinding(binding))return unavailable(id);
   const signal=AbortSignal.any([r.signal,AbortSignal.timeout(deadline-start)]),request=new Request(r,{signal});
   let last=start;
   const live=()=>{const n=clock();if(signal.aborted||!Number.isSafeInteger(n)||n<last||n>=deadline)return false;last=n;return true;};
   const current=async():Promise<ApplicationContext|null>=>{
    if(!live())return null;
    const c=await resolve(request);
    if(!c||!live()||identity(c)!==key||c.requestNowMs<ctx.requestNowMs||c.requestNowMs>last)return null;
    return Object.freeze(structuredClone(c));
   };
   const proof:FinanceSharedProofPort={async prove(c,q,s){
    const raw=await port.proof.prove(c,q,s);
    // Do not make an invalid provider expiry valid by clipping it. Core verifies
    // the remaining exact witness fields and the non-extending deadline.
    if(!raw||!Number.isSafeInteger(raw.expiresAtMs)||raw.expiresAtMs>bound.scopeExpiresAtMs||s.aborted||!live())return null;
    return Object.freeze({...raw,expiresAtMs:Math.min(raw.expiresAtMs,deadline)});
   }};
   const opened:{op:FinanceHttpOperations|null}={op:null};
   const handle=createFinanceHttp({origin,clock,
    resolve:async()=>await current()?{binding,csrf:bound.principal.csrf}:null,
    open(b,s){if(opened.op||bindingIdentity(b)!==bindingIdentity(binding)||s!==request.signal||!live())throw Error('UNAVAILABLE');
      const op=createFinanceSharedPort(port.db,bound,proof,current,clock,s);opened.op=op;return op;}
   });
   let stop:()=>void=()=>{};
   const stopped=new Promise<null>(done=>{stop=()=>done(null);if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});});
   try{
    const response=await Promise.race([handle(request,id),stopped]);
    if(!response||!live()||(response.ok&&(!opened.op||!opened.op.acknowledgementCurrent())))return unavailable(id);
    return response;
   }finally{signal.removeEventListener('abort',stop);}
  }catch{return unavailable(id);}
 };
 return Object.freeze({
  read:handler(['/api/v1/finance/ledger','/api/v1/finance/write-status'],'GET'),
  mutate:handler(['/api/v1/finance/commands'],'POST'),
  reconcile:handler(['/api/v1/finance/reconcile'],'POST')
 });
}
