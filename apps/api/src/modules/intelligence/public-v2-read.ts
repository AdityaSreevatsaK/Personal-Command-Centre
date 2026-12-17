import {readAuthenticatedIntelligence,type RequestBinding,type ReadResult} from './persistent-read';
import {createPublicV2ReadStore,readPublicV2,type PublicV2Port,type V2View} from './upstream/v2-projection';
// Host supplies a genuine request-bound resolver, not the initial context alone.
const same=(a:RequestBinding,b:RequestBinding)=>a.principal.kind===b.principal.kind&&a.principal.revoked===b.principal.revoked&&a.principal.ownerId===b.principal.ownerId&&a.principal.sessionId===b.principal.sessionId&&a.principal.issuer===b.principal.issuer&&a.principal.subject===b.principal.subject&&a.principal.expiresAtMs===b.principal.expiresAtMs&&a.recipientScope===b.recipientScope&&a.authorityEpoch===b.authorityEpoch&&a.recoveryEpoch===b.recoveryEpoch&&a.configRevision===b.configRevision&&a.scopeExpiresAtMs===b.scopeExpiresAtMs;
export async function readAuthenticatedPublicV2(initial:RequestBinding,resolve:()=>Promise<RequestBinding|null>,port:PublicV2Port,signal:AbortSignal,clock:()=>number=Date.now):Promise<ReadResult<V2View>>{
 try{
  const p=initial.principal;const captured:RequestBinding=Object.freeze({principal:Object.freeze({kind:p.kind,ownerId:p.ownerId,sessionId:p.sessionId,issuer:p.issuer,subject:p.subject,expiresAtMs:p.expiresAtMs,revoked:p.revoked}),recipientScope:initial.recipientScope,authorityEpoch:initial.authorityEpoch,recoveryEpoch:initial.recoveryEpoch,configRevision:initial.configRevision,requestNowMs:initial.requestNowMs,scopeExpiresAtMs:initial.scopeExpiresAtMs});
  const fresh=async()=>{if(signal.aborted)return null;const b=await resolve();return !signal.aborted&&b&&same(captured,b)&&b.requestNowMs>=captured.requestNowMs?b:null;};
  const result=await readAuthenticatedIntelligence(fresh,b=>{
   const store=createPublicV2ReadStore(port,b,signal,clock);
   // Resolve the current session again after the final independent authority I/O.
   // The shared reader then checks its final clock, day and all captured deadlines.
   return {...store,recheckCurrent:async()=>await store.recheckCurrent()&&await fresh()!==null};
  },readPublicV2,clock);
  return signal.aborted?{ok:false,code:'UNAVAILABLE'}:result;
 }catch{return {ok:false,code:'UNAVAILABLE'};}
}
