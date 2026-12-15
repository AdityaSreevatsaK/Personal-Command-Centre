// Core supplies a verified, request-bound scope resolver; no raw CSRF or bearer in the storage binding.
export type RequestBinding=Readonly<{
  principal:Readonly<{kind:'owner';ownerId:string;sessionId:string;issuer:string;subject:string;expiresAtMs:number;revoked:false}>;
  recipientScope:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;scopeExpiresAtMs:number;
}>;
export interface VerifiedReadStore<State>{readVerified(ownerScope:string):Promise<State|null>}
export interface BoundReadStore<State> extends VerifiedReadStore<State>{recheckCurrent():Promise<boolean>;validAt(now:number,projectedAt:number):boolean}
export type IntelligenceReadService<State,View>=(store:VerifiedReadStore<State>,ownerScope:string,now:string,day:string)=>Promise<View>;
export type ReadResult<View>={ok:true;data:View}|{ok:false;code:'UNAUTHENTICATED'|'FORBIDDEN'|'UNAVAILABLE'};
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const identity=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(v);
const ms=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;
function capture(v:RequestBinding|null,now:number):RequestBinding|null{
 if(!v||!v.principal)return null;const p=v.principal;
 if(p.kind!=='owner'||p.revoked!==false||!opaque(p.ownerId)||!opaque(p.sessionId)||!identity(p.issuer)||!identity(p.subject)||
 !opaque(v.recipientScope)||!positive(v.authorityEpoch)||!positive(v.recoveryEpoch)||!positive(v.configRevision)||!ms(now)||!ms(v.requestNowMs)||v.requestNowMs>now||
 !ms(p.expiresAtMs)||!ms(v.scopeExpiresAtMs)||v.scopeExpiresAtMs>p.expiresAtMs||now>=v.scopeExpiresAtMs||now>=p.expiresAtMs)return null;
 return Object.freeze({principal:Object.freeze({kind:'owner',ownerId:p.ownerId,sessionId:p.sessionId,issuer:p.issuer,subject:p.subject,expiresAtMs:p.expiresAtMs,revoked:false}),recipientScope:v.recipientScope,authorityEpoch:v.authorityEpoch,recoveryEpoch:v.recoveryEpoch,configRevision:v.configRevision,requestNowMs:v.requestNowMs,scopeExpiresAtMs:v.scopeExpiresAtMs});
}
function same(a:RequestBinding,b:RequestBinding):boolean{
 const p=a.principal,q=b.principal;
 return p.ownerId===q.ownerId&&p.sessionId===q.sessionId&&p.issuer===q.issuer&&p.subject===q.subject&&p.expiresAtMs===q.expiresAtMs&&
 a.recipientScope===b.recipientScope&&a.authorityEpoch===b.authorityEpoch&&a.recoveryEpoch===b.recoveryEpoch&&a.configRevision===b.configRevision&&a.scopeExpiresAtMs===b.scopeExpiresAtMs;
}
/** The resolver must obtain fresh authenticated and independently scoped authority on every invocation.
 * Factory creates one request-bound store. Missing admitted snapshot is unavailable, never a successful empty projection.
 */
export async function readAuthenticatedIntelligence<State,View>(resolveCurrentBinding:()=>Promise<RequestBinding|null>,
 createStore:(binding:RequestBinding)=>BoundReadStore<State>,service:IntelligenceReadService<State,View>,clock:()=>number=Date.now):Promise<ReadResult<View>>{
 try{
  const input=await resolveCurrentBinding(),initial=clock(),bound=capture(input,initial);if(!bound)return {ok:false,code:'UNAUTHENTICATED'};
  const store=createStore(bound),state=await store.readVerified(bound.principal.ownerId);if(state===null)return {ok:false,code:'UNAVAILABLE'};
  const next=await resolveCurrentBinding(),projectedAt=clock(),current=capture(next,projectedAt);
  if(!current||!same(bound,current))return {ok:false,code:'UNAUTHENTICATED'};
  if(projectedAt<initial||!store.validAt(projectedAt,projectedAt))return {ok:false,code:'UNAVAILABLE'};
  const instant=new Date(projectedAt).toISOString(),day=new Date(projectedAt+330*60000).toISOString().slice(0,10);
  const result=await service({readVerified:async scope=>scope===bound.principal.ownerId?state:null},bound.principal.ownerId,instant,day);
  // Both binding and independent admitted-state authority must still hold after projection.
  const last=await resolveCurrentBinding(),checkTime=clock(),lastBinding=capture(last,checkTime);
  if(!lastBinding||!same(bound,lastBinding))return {ok:false,code:'UNAUTHENTICATED'};
  if(checkTime<projectedAt||!await store.recheckCurrent())return {ok:false,code:'UNAVAILABLE'};
  const end=clock();if(end<checkTime||end>=bound.scopeExpiresAtMs||end>=bound.principal.expiresAtMs||!store.validAt(end,projectedAt)||new Date(end+330*60000).toISOString().slice(0,10)!==day)return {ok:false,code:'UNAVAILABLE'};
  return {ok:true,data:result};
 }catch{return {ok:false,code:'UNAVAILABLE'};}
}
