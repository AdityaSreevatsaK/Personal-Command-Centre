import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import {PROFILE_HEADER} from '../../../../../packages/shared-core/offline-app';
import {noAnswer,ReadError,timedOut} from '../../core/scoped-read';
import {decodeScope,sameCapabilities,type FeatureId,type ScopeStatus} from './application-scope';
// Browser transport for the reviewed auth HTTP contract. No identity or authority claims.
export type SessionState=Readonly<{status:'checking'|'anonymous'|'ready'|'unavailable'|'signing-out';instanceKey:string|null;expiresAtMs:number|null;capabilities:readonly FeatureId[];notice:string;displayName?:string;
 // The server says that this is another person's computer, not the owner's own sign-in.
 remembered?:true;
 // Whose records these are, as a digest. Only compared with the owner of a copy on this device.
 profile?:string;
 // Set while session checks get no answer: when this workspace closes if none succeeds before.
 closesAtMs:number|null;
 // The view that closed without a word about its session, at the limit.
 // While not ready: no answer has said yet whether its session holds. Once ready: the server confirmed that
 // same session, and this view follows it. Null as soon as any answer says otherwise.
 lapsedKey:string|null}>;
// endsAt: the same expiry on the steady clock, taken when the server confirmed the session. The earlier of the two counts.
type Credential=Readonly<ScopeStatus&{instanceKey:string;endsAt:number;profile?:string}>;
// A connection may drop for this long, counted from the first check that got no answer.
export const UNANSWERED_LIMIT_MS=180000;
const CLOSED='The server could not be reached for 3 minutes, so this workspace was closed.';
const EXPIRED='Session expired. Sign in again.';
// On a remembered computer a session that is over cannot sign out, and opening a page signs it in again.
const LEFT_OPEN='Your session had already ended, so this sign-out is not confirmed. Open Taiyou Home again: if it still opens, sign out there.';
const LEAVING='This workspace is closed. Your sign-out is not confirmed yet: leave this page open, and it is sent until the server confirms it.';
// Any difference means another session.
const sameSession=(a:ScopeStatus,b:ScopeStatus)=>a.csrf===b.csrf&&a.expiresAtMs===b.expiresAtMs&&a.preferencesWritable===b.preferencesWritable&&a.displayName===b.displayName&&a.remembered===b.remembered&&sameCapabilities(a.capabilities,b.capabilities);
// A wall clock set back by more than this no longer shows how much time has passed.
const CLOCK_SLACK_MS=5000;
// The session is asked for again by itself, so a page that only waits does not run into the limit.
const RECHECK_MS=[1000,4000] as const,RECHECK_LATER_MS=10000;
export async function boundedJson(response:Response,limit=4096):Promise<unknown>{
 if(response.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json')throw Error('UNAVAILABLE');
 const reader=response.body?.getReader();if(!reader)throw Error('UNAVAILABLE');
 const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read().catch(():never=>{throw new ReadError('unreached');});if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('UNAVAILABLE');}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function decode(x:unknown,now:number):Readonly<{csrf:string;expiresAtMs:number}>|null{
 if(!x||typeof x!=='object'||Array.isArray(x))return null;const r=x as Record<string,unknown>;
 if(Object.keys(r).length!==3||r.authenticated!==true||typeof r.csrf!=='string'||r.csrf.length<32||r.csrf.length>128||/[^A-Za-z0-9_-]/.test(r.csrf)||typeof r.expiresAtMs!=='number'||!Number.isSafeInteger(r.expiresAtMs)||r.expiresAtMs<=now)return null;
 return {csrf:r.csrf,expiresAtMs:r.expiresAtMs};
}
export function createSessionClient(transport:typeof fetch=fetch,clock=Date.now,newKey=()=>crypto.randomUUID(),verifyTimeoutMs=15000,steady=()=>performance.now(),online=()=>navigator.onLine!==false){
 let credential:Credential|null=null,closed=false,operation:AbortController|null=null,timer:ReturnType<typeof setTimeout>|null=null,verifying:Promise<void>|null=null;
 // Both clocks are kept: the wall clock runs on while the device sleeps, and the steady one cannot be set.
 type Sent=Readonly<{order:number;wall:number;steady:number}>;
 // Every check without an answer that was sent after the newest successful one, oldest first. The limit runs
 // from the first. The list is dropped when the workspace closes, so it never holds more than the limit's worth.
 let silence:readonly Sent[]=[],rechecks=0,sent=0,answered=0,watch:ReturnType<typeof setTimeout>|null=null;
 // The device itself has no connection. The limit does not run meanwhile: only the session's own expiry closes the view.
 let away=false;
 // The session of the view that closed without a word about it. It opens nothing: the next session is only compared with it.
 let lapsed:Credential|null=null,lapsedKey:string|null=null,lapsedNotice='',expiry:ReturnType<typeof setTimeout>|null=null;
 // A session that the person signed out of after the limit had closed it. Until the server has answered, its
 // sign-out is the only thing that is asked, so nothing opens it again.
 let leaving:Credential|null=null;
 const left=(session:Credential)=>Math.min(session.expiresAtMs-clock(),session.endsAt-steady()),until=(session:Credential)=>Math.min(2147483647,Math.max(1,left(session)));
 function silentFor(since:Sent){const wall=clock()-since.wall,run=steady()-since.steady;return wall<run-CLOCK_SLACK_MS?Infinity:Math.max(wall,run);}
 // Only callers queued before the same network dispatch share a fresh scope check.
 // A later pre/post check must never join an already-dispatched request.
 type Waiter={signal:AbortSignal;finish:(ok:boolean|'unanswered')=>void};
 type ScopeBatch={key:string;dispatched:boolean;prior:Credential;abort:AbortController;waiters:Set<Waiter>};
 let queued:ScopeBatch|null=null;const scopeBatches=new Set<ScopeBatch>();
 function cancelScopeBatches(){queued=null;for(const b of scopeBatches){b.abort.abort();for(const w of [...b.waiters])w.finish(false);}scopeBatches.clear();}
 let snapshot:SessionState=Object.freeze({status:'checking',instanceKey:null,expiresAtMs:null,capabilities:Object.freeze([]),notice:'',closesAtMs:null,lapsedKey:null});
 const listeners=new Set<()=>void>();
 function emit(status:SessionState['status'],notice=''){snapshot=Object.freeze({...(credential?.displayName===undefined?{}:{displayName:credential.displayName}),...(credential?.remembered?{remembered:true as const}:{}),...(credential?.profile===undefined?{}:{profile:credential.profile}),status,instanceKey:credential?.instanceKey??null,expiresAtMs:credential?.expiresAtMs??null,capabilities:credential?.capabilities??Object.freeze([]),notice,closesAtMs:silence[0]&&!away?silence[0].wall+UNANSWERED_LIMIT_MS:null,lapsedKey});for(const fn of listeners)fn();}
 function clear(){credential=null;cancelScopeBatches();if(timer!==null)clearTimeout(timer);timer=null;endSilence();}
 function endSilence(){silence=[];rechecks=0;if(watch!==null)clearTimeout(watch);watch=null;}
 function lapse(prior:Credential|null){
  if(expiry!==null)clearTimeout(expiry);expiry=null;lapsed=prior;lapsedKey=prior?.instanceKey??null;
  if(prior)expiry=setTimeout(()=>{if(left(prior)<=0)retire('anonymous',EXPIRED);else lapse(prior);},until(prior));
 }
 // Without `prior` the session is over, or not known to be the same one.
 function retire(status:'anonymous'|'unavailable',notice:string,prior:Credential|null=null){operation?.abort();operation=null;clear();lapse(prior);lapsedNotice=prior?notice:'';emit(status,notice);}
 // Seen again, the limit runs from now, so the first check after a long time without a connection is not too late.
 function lookAround(){
  if(!online()){away=true;return;}
  if(!away)return;away=false;const last=silence.at(-1),key=credential?.instanceKey;if(!last||!key)return;
  silence=[{...last,wall:clock(),steady:steady()}];rechecks=0;pace(key);
  // This can be asked while a page is being drawn, so the news waits until that is done.
  queueMicrotask(()=>{if(credential?.instanceKey===key)emit('ready');});
 }
 function current(key:string){lookAround();if(closed||credential?.instanceKey!==key)return false;if(left(credential)<=0){retire('anonymous',EXPIRED);return false;}
  if(!away&&silence[0]&&silentFor(silence[0])>=UNANSWERED_LIMIT_MS){retire('unavailable',CLOSED,credential);return false;}return true;}
 function schedule(key:string){if(!current(key))return;timer=setTimeout(()=>{if(current(key))schedule(key);},until(credential!));}
 // A failure can only move the start of the silence back, never forward, so it cannot extend the limit.
 function unanswered(check:Sent,key:string){
  if(check.order<answered)return;
  const first=!silence[0];silence=[...silence,check].sort((a,b)=>a.order-b.order);if(silence[0]!==check)return;
  emit('ready');if(first&&silence[0]===check)pace(key);
 }
 function pace(key:string){
  if(!silence[0])return;
  if(watch!==null)clearTimeout(watch);
  const remaining=away?Infinity:UNANSWERED_LIMIT_MS-silentFor(silence[0]);
  watch=setTimeout(()=>{if(!current(key)||!silence[0])return;recheck();pace(key);},Math.max(1,Math.min(remaining,RECHECK_MS[rechecks++]??RECHECK_LATER_MS)));
 }
 // A success settles only the checks sent before it. A newer one without an answer keeps the limit, from its own time.
 function succeeded(check:Sent){
  answered=Math.max(answered,check.order);if(!silence[0]||check.order<silence[0].order)return;
  silence=silence.filter(lost=>lost.order>check.order);if(!silence[0])endSilence();emit('ready');
 }
 function recheck(){const key=credential?.instanceKey;if(silence[0]&&key&&current(key)&&!away)void verifyCurrent(key,new AbortController().signal).catch(()=>{});}
 const call=(path:string,init:RequestInit)=>transport(path,{redirect:'error',...init,credentials:'same-origin',cache:'no-store'});
 function verify():Promise<void>{
  if(closed||snapshot.status==='signing-out'&&!leaving)return Promise.resolve();
  if(verifying)return verifying;
  const pending=leaving?leave(leaving):verifyOnce();verifying=pending;void pending.finally(()=>{if(verifying===pending)verifying=null;});return pending;
 }
 async function verifyOnce(){
  if(closed||snapshot.status==='signing-out')return;
  operation?.abort();clear();const abort=new AbortController();operation=abort;emit('checking',lapsedNotice);
  // A stalled check ends as unavailable (retryable); it can never admit a session.
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(verifyTimeoutMs)]);
  // Either answer can refuse by itself, whatever becomes of the other.
  const ask=async(path:string)=>{const got=await call(path,{method:'GET',signal});if((got.status===401||got.status===403)&&lapsed&&operation===abort)drop();return got;};
  try{const [r,me]=await Promise.all([ask('/api/v1/auth/session'),ask(controllerPath('getSessionScope'))]);if(closed||operation!==abort)return;
   if(r.status===401){retire('anonymous','Sign in to continue.');return;}
   if(r.status!==200)throw Error('UNAVAILABLE');const data=decode(await boundedJson(r),clock());if(closed||operation!==abort)return;
   if(lapsed&&data&&(data.csrf!==lapsed.csrf||data.expiresAtMs!==lapsed.expiresAtMs))drop();
   if(!data)throw Error('UNAVAILABLE');if(me.status!==200)throw Error('UNAVAILABLE');const scope=decodeScope(await boundedJson(me),data,clock());if(closed||operation!==abort)return;if(!scope)throw Error('UNAVAILABLE');const instanceKey=newKey();if(!/^[A-Za-z0-9_-]{1,128}$/.test(instanceKey))throw Error('UNAVAILABLE');
   const same=lapsed&&sameSession(scope,lapsed)?lapsed:null;lapse(null);lapsedNotice='';lapsedKey=same?.instanceKey??null;
   // A wall clock set back meanwhile gives the same session no more time than it had.
   const profile=me.headers.get(PROFILE_HEADER);
   credential=Object.freeze({...scope,...(profile&&/^[0-9a-f]{64}$/.test(profile)?{profile}:{}),instanceKey,endsAt:Math.min(steady()+scope.expiresAtMs-clock(),same?.endsAt??Infinity)});operation=null;emit('ready');schedule(instanceKey);
  }catch{if(!closed&&operation===abort)retire('unavailable',lapsedNotice||'Session could not be verified.',lapsed);}
 }
 // What is held goes at once, while the rest of the check is still under way.
 function drop(){lapse(null);lapsedNotice='';emit('checking');}
 // Recheck the exact status credential; never rebind an existing protected view.
 // True: the server confirmed it. False: the session is over or the caller left. Rejects with a ReadError
 // when no answer came, so that a caller cannot take it for either.
 function verifyCurrent(key:string,signal:AbortSignal):Promise<boolean>{
  if(signal.aborted||!current(key))return Promise.resolve(false);
  const prior=credential!;
  let batch=queued;
  if(!batch||batch.prior!==prior||batch.key!==key||batch.abort.signal.aborted){
   batch={key,dispatched:false,prior,abort:new AbortController(),waiters:new Set()};queued=batch;scopeBatches.add(batch);
   const captured=batch;queueMicrotask(()=>{void dispatchScope(captured);});
  }
  const shared=batch;
  return new Promise<boolean>((resolve,reject)=>{
   const waiter:Waiter={signal,finish(ok){signal.removeEventListener('abort',onAbort);shared.waiters.delete(waiter);if(ok==='unanswered')reject(new ReadError('unreached'));else resolve(ok);
    // A check already sent runs to its end, so leaving a page cannot hide that it got no answer, or a refusal.
    if(shared.waiters.size===0&&!shared.dispatched){shared.abort.abort();scopeBatches.delete(shared);if(queued===shared)queued=null;}}};
   const onAbort=()=>waiter.finish(timedOut(signal)?'unanswered':false);
   shared.waiters.add(waiter);signal.addEventListener('abort',onAbort,{once:true});
   if(signal.aborted)onAbort();
  });
 }
 async function askScope(prior:Credential,signal:AbortSignal):Promise<'match'|'unanswered'|'other'>{
  let me:Response;
  // A redirect is an answer too. The browser does not follow it and shows it as status 0.
  try{me=await call(controllerPath('getSessionScope'),{method:'GET',redirect:'manual',signal});}catch{return 'unanswered';}
  // The server failed before it could say whether the session holds. A refusal is 401 or 403.
  if(me.status>=500)return 'unanswered';
  if(me.status!==200)return 'other';
  try{
   const scope=decodeScope(await boundedJson(me),prior,clock());
   return scope&&sameSession(scope,prior)?'match':'other';
  }catch(error){return noAnswer(error)?'unanswered':'other';}
 }
 async function dispatchScope(batch:ScopeBatch){
  if(queued===batch)queued=null;
  const {key,prior,abort}=batch,held=()=>!abort.signal.aborted&&current(key)&&credential===prior;
  let answer:Awaited<ReturnType<typeof askScope>>='other';
  if(batch.waiters.size>0&&held()){
   batch.dispatched=true;const check:Sent={order:++sent,wall:clock(),steady:steady()};
   answer=await askScope(prior,AbortSignal.any([abort.signal,AbortSignal.timeout(verifyTimeoutMs)]));
   if(held()){if(answer==='match')succeeded(check);else if(answer==='unanswered')unanswered(check,key);else retire('unavailable','Session changed or could not be verified.');}
  }
  const open=held();
  for(const waiter of [...batch.waiters])waiter.finish(open&&!waiter.signal.aborted&&(answer==='unanswered'?answer:answer==='match'));
  scopeBatches.delete(batch);
 }
 const signOut=(csrf:string,signal:AbortSignal)=>call('/api/v1/auth/logout',{method:'POST',headers:{'X-CSRF-Token':csrf},signal});
 // True only when the server confirmed it.
 async function logout():Promise<boolean>{
  const key=credential?.instanceKey,remembered=credential?.remembered===true;
  if(!key||!current(key)){
   // The limit passed before the person had answered whether to sign out. The answer counts all the same.
   if(!lapsed){if(!closed&&remembered)emit('anonymous',LEFT_OPEN);return false;}
   operation?.abort();operation=null;verifying=null;leaving=lapsed;lapse(null);lapsedNotice='';await verify();return false;
  }
  const csrf=credential!.csrf;operation?.abort();clear();lapse(null);const abort=new AbortController();operation=abort;emit('signing-out');
  try{const r=await signOut(csrf,abort.signal);if(closed||operation!==abort)return r.status===204;
   if(r.status!==204)throw Error('UNAVAILABLE');retire('anonymous','Signed out.');return true;
  }catch{if(!closed&&operation===abort)retire('unavailable','Sign-out could not be confirmed. Verify session again.');return false;}
 }
 // One attempt; verify() makes the next. A 401 or 403 means that the session is over already, as after a lost reply.
 // For a remembered computer that is not yet a sign-out.
 async function leave(prior:Credential){
  if(left(prior)<=0){leaving=null;retire('anonymous',prior.remembered?LEFT_OPEN:EXPIRED);return;}
  const abort=new AbortController();operation=abort;emit('signing-out',LEAVING);
  const status=await signOut(prior.csrf,AbortSignal.any([abort.signal,AbortSignal.timeout(verifyTimeoutMs)])).then(r=>r.status,()=>0);
  if(closed||operation!==abort)return;operation=null;
  if([204,401,403].includes(status)){leaving=null;retire('anonymous',prior.remembered&&status!==204?LEFT_OPEN:'Signed out.');}
 }
 return Object.freeze({getSnapshot:()=>snapshot,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},verify,verifyCurrent,recheck,logout,current,canAccess:(key:string,id:FeatureId)=>current(key)&&credential!.capabilities.includes(id),verifyFeature:async(key:string,id:FeatureId,signal:AbortSignal)=>current(key)&&credential!.capabilities.includes(id)&&await verifyCurrent(key,signal)&&current(key),canWritePreferences:(key:string)=>current(key)&&credential!.preferencesWritable,csrfFor:(key:string)=>current(key)?credential!.csrf:null,
  // To be called for a refusal, which also ends the session of a view that closed, or that this one follows.
  invalidate:(key:string)=>{if(current(key)||lapsedKey===key)retire('unavailable','Access ended or could not be verified.');},dispose:()=>{if(!closed){closed=true;leaving=null;retire('unavailable','Session closed.');listeners.clear();}}});
}
export type SessionClient=ReturnType<typeof createSessionClient>;
