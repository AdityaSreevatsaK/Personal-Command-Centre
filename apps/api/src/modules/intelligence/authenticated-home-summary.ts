import {readAuthenticatedIntelligence,type RequestBinding} from './persistent-read';
import {INTELLIGENCE_PRIMARY_SELECT} from './primary-query';
import {createPersistentIntelligenceStore,type BoundIntelligenceReadStore,type IndependentAuthority,type PrimaryDatabase} from './upstream/persistent-store';
import {readIntelligence} from './upstream/read-service';
import {projectBriefingHomeSummary,type BriefingHomeSummary} from './home-summary';

type AcceptedSummary=Readonly<{ownerScope:string;recipientScope:string;projection:BriefingHomeSummary}>;
export type PreparedBriefingHome=Readonly<{finalize():Promise<AcceptedSummary|null>}>;
export type BriefingHomePort=Readonly<{db:PrimaryDatabase;authority:IndependentAuthority}>;
const ms=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000-330*60000;
const day=(n:number)=>new Date(n+330*60000).toISOString().slice(0,10);
function capture(b:RequestBinding):RequestBinding{
 const p=b.principal;
 return Object.freeze({principal:Object.freeze({kind:p.kind,ownerId:p.ownerId,sessionId:p.sessionId,issuer:p.issuer,subject:p.subject,expiresAtMs:p.expiresAtMs,revoked:p.revoked}),recipientScope:b.recipientScope,authorityEpoch:b.authorityEpoch,recoveryEpoch:b.recoveryEpoch,configRevision:b.configRevision,requestNowMs:b.requestNowMs,scopeExpiresAtMs:b.scopeExpiresAtMs});
}
function same(a:RequestBinding,b:RequestBinding):boolean{
 const p=a.principal,q=b.principal;
 return p.kind===q.kind&&p.revoked===q.revoked&&p.ownerId===q.ownerId&&p.sessionId===q.sessionId&&p.issuer===q.issuer&&p.subject===q.subject&&p.expiresAtMs===q.expiresAtMs&&a.recipientScope===b.recipientScope&&a.authorityEpoch===b.authorityEpoch&&a.recoveryEpoch===b.recoveryEpoch&&a.configRevision===b.configRevision&&a.scopeExpiresAtMs===b.scopeExpiresAtMs;
}
/** Prepare one private, request-bound summary; no count is returned until final acceptance.
 * The host must keep its request/timeout signal live and call finalize once, after
 * other awaited home work, immediately before synchronous response serialization.
 * Both resolver and admission authority are independently current server ports.
 * A context-only home callback, cached principal or DB-derived digest is insufficient.
 */
export async function prepareAuthenticatedBriefingHome(initial:RequestBinding,resolveCurrentBinding:()=>Promise<RequestBinding|null>,port:BriefingHomePort,signal:AbortSignal,clock:()=>number=Date.now):Promise<PreparedBriefingHome|null>{
 try{
  const original=capture(initial),started=clock();
  if(signal.aborted||!ms(started)||!ms(original.requestNowMs)||original.requestNowMs>started)return null;
  async function fresh():Promise<RequestBinding|null>{
   if(signal.aborted)return null;
   const value=await resolveCurrentBinding(),now=clock();
   if(signal.aborted||!value||!ms(now)||now<started)return null;
   const current=capture(value);
   return current.principal.kind==='owner'&&current.principal.revoked===false&&same(original,current)&&ms(current.requestNowMs)&&current.requestNowMs>=original.requestNowMs&&current.requestNowMs<=now&&ms(current.scopeExpiresAtMs)&&ms(current.principal.expiresAtMs)&&current.scopeExpiresAtMs<=current.principal.expiresAtMs&&now<current.scopeExpiresAtMs?current:null;
  }
  const authority:IndependentAuthority={async readCurrent(b){if(signal.aborted)return null;const result=await port.authority.readCurrent(b);return signal.aborted?null:result;}};
  const state:{store?:BoundIntelligenceReadStore;projectedAt?:number}={};
  const result=await readAuthenticatedIntelligence(fresh,b=>{
   const store=createPersistentIntelligenceStore(port.db,INTELLIGENCE_PRIMARY_SELECT,authority,b,clock);state.store=store;return store;
  },async(store,scope,now,localDay)=>{
   state.projectedAt=Date.parse(now);
   return projectBriefingHomeSummary(await readIntelligence(store,scope,now,localDay));
  },clock);
  const store=state.store,projectedAt=state.projectedAt,preparedAt=clock();
  if(!result.ok||result.data.data===null||!store||projectedAt===undefined||signal.aborted||!ms(preparedAt)||!ms(projectedAt)||preparedAt<projectedAt||day(preparedAt)!==day(projectedAt)||!store.validAt(preparedAt,projectedAt))return null;
  const projection=Object.freeze({...result.data,freshness:Object.freeze({...result.data.freshness}),data:Object.freeze({...result.data.data})});
  let used=false;
  return Object.freeze({async finalize(){
   if(used)return null;used=true;
   try{
    const begin=clock();if(signal.aborted||!ms(begin)||begin<preparedAt||!store.validAt(begin,projectedAt)||day(begin)!==day(projectedAt))return null;
    if(!await fresh()||signal.aborted||!await store.recheckCurrent()||signal.aborted||!await fresh())return null;
    const end=clock();
    if(signal.aborted||!ms(end)||end<begin||day(end)!==day(projectedAt)||!store.validAt(end,projectedAt))return null;
    return Object.freeze({ownerScope:original.principal.ownerId,recipientScope:original.recipientScope,projection});
   }catch{return null;}
  }});
 }catch{return null;}
}
