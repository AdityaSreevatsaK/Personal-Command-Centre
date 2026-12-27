import {noAnswer} from '../../core/scoped-read';
import {turnedAway} from '../../core/scoped-write';
import {settleWrite,steadyNow} from '../../core/settle-write';
import {boundedJson,type SessionClient} from './session-client';
import {workspaceOperations} from '../../../../../packages/shared-core/daily-overview';
import {showToast} from '../../core/toast-store';
export type WorkspacePreferences=Readonly<{theme:'light'|'dark';density:'comfortable'|'compact';revision:number}>;
export type PreferenceState=Readonly<{preferences:WorkspacePreferences|null;pending:boolean;writeBlocked:boolean;notice:string}>;
function decode(x:unknown,etag:string|null):WorkspacePreferences|null{
 if(!x||typeof x!=='object'||Array.isArray(x))return null;const envelope=x as Record<string,unknown>;
 if(Object.keys(envelope).length!==2||envelope.ok!==true||!envelope.data||typeof envelope.data!=='object'||Array.isArray(envelope.data))return null;
 const p=envelope.data as Record<string,unknown>;
 if(Object.keys(p).length!==3||(p.theme!=='light'&&p.theme!=='dark')||(p.density!=='comfortable'&&p.density!=='compact')||typeof p.revision!=='number'||!Number.isSafeInteger(p.revision)||p.revision<1)return null;
 // This endpoint is read-only and private/no-store. Cloudflare may weaken or
 // omit representation ETags. Keep the exact body revision and reject any
 // contradictory supplied tag; never treat it as a write precondition.
 const tag=`"${p.revision}"`;if(etag!==null&&etag!==tag&&etag!==`W/${tag}`)return null;
 return Object.freeze({theme:p.theme,density:p.density,revision:p.revision});
}
// Pauses before reading again, so one failed read does not lock the theme for the visit.
const RETRY_DELAYS=[500,1500] as const;
// A request ends after this long. A save may then still be stored, so it is looked up.
const CALL_TIMEOUT=15000;
const pause=(ms:number,signal:AbortSignal)=>new Promise<void>(done=>{const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);done();},timer=setTimeout(finish,ms);signal.addEventListener('abort',finish,{once:true});});
// The existing persistent GET/PATCH route uses strong ETags and expected revision.
// Core supplies a current write capability only after its real authority/admission review.
export function createPreferencesClient(session:SessionClient,instanceKey:string,canWrite:()=>boolean=()=>false,transport:typeof fetch=fetch){
 let prefs:WorkspacePreferences|null=null,busy=false,closed=false,notice='',active:AbortController|null=null;
 const listeners=new Set<()=>void>();
 function permitted(){return session.canWritePreferences(instanceKey)&&canWrite();}
 const derive=():PreferenceState=>Object.freeze({preferences:prefs,pending:busy,writeBlocked:busy||!prefs||!permitted(),notice});let snapshot=derive();
 function publish(){snapshot=derive();for(const fn of listeners)fn();}
 function retire(){if(closed)return;closed=true;active?.abort();active=null;busy=false;prefs=null;notice='Workspace access ended.';publish();}
 const unsubscribe=session.subscribe(()=>{if(session.getSnapshot().instanceKey!==instanceKey)retire();});
 if(!session.current(instanceKey))retire();
 function current(a:AbortController){return !closed&&active===a&&!a.signal.aborted&&session.current(instanceKey);}
 function start(){const a=new AbortController();active=a;busy=true;notice='';publish();return a;}
 function finish(a:AbortController){if(active!==a)return;active=null;busy=false;publish();}
 const call=(init:RequestInit&Readonly<{signal:AbortSignal}>)=>transport((init.method==='PATCH'?workspaceOperations.updatePreferences:workspaceOperations.getPreferences).path,{...init,signal:AbortSignal.any([init.signal,AbortSignal.timeout(CALL_TIMEOUT)]),credentials:'same-origin',cache:'no-store',redirect:'error'});
 // The saved values, checked before and after. Null when the session has ended or the caller left.
 async function read(a:AbortController):Promise<WorkspacePreferences|null>{
  if(!await session.verifyCurrent(instanceKey,a.signal)||!current(a))return null;
  const r=await call({method:'GET',signal:a.signal});if(!current(a))return null;
  if(r.status===401||r.status===403){session.invalidate(instanceKey);return null;}
  if(r.status!==200)throw Error('UNAVAILABLE');const result=decode(await boundedJson(r),r.headers.get('ETag'));
  if(!result||!await session.verifyCurrent(instanceKey,a.signal)||!current(a))throw Error('UNAVAILABLE');return result;
 }
 async function refresh(){
  if(closed||busy||!session.current(instanceKey))return;const a=start();prefs=null;publish();
  try{for(let attempt=0;;attempt++){
   try{const result=await read(a);if(!result)return;prefs=result;notice=permitted()?'Saved preferences loaded.':'Preferences are read-only.';return;
   }catch(error){
    const delay=RETRY_DELAYS[attempt];if(!current(a))return;
    if(delay===undefined){prefs=null;notice=noAnswer(error)?'The server could not be reached, so your saved preferences are not shown.':'Preferences unavailable.';return;}
    await pause(delay,a.signal);if(!current(a))return;
   }
  }}finally{finish(a);}
 }
 // Reads what is saved after a save that was refused or got no answer, and says which of the two values it is.
 // A refusal can be the second answer to one request that arrived twice, so it does not prove that nothing was saved.
 // The save names the revision it replaces, so it can never land on top of a later one.
 async function settle(next:Readonly<Omit<WorkspacePreferences,'revision'>>,expected:number,refused:boolean,a:AbortController){
  const found=await settleWrite(async settled=>{const now=await read(a);return now&&(refused||settled||now.revision!==expected)?now:null;},steadyNow(),a.signal);
  if(!current(a))return;
  prefs=found;
  if(!found)notice='We could not find out whether your settings were saved. Open settings and choose Reload saved settings.';
  else if(found.theme===next.theme&&found.density===next.density)showToast('Preferences saved.');
  else notice=found.revision===expected?'Your settings were not saved. Try again.':'Your settings were changed somewhere else. The latest ones are shown.';
 }
 // Never optimistically claim persistence or replay an uncertain PATCH.
 async function change(next:Readonly<Omit<WorkspacePreferences,'revision'>>,expectedRevision:number):Promise<void>{
  if(closed||busy||!prefs||prefs.revision!==expectedRevision||!permitted())return;
  if((next.theme!=='light'&&next.theme!=='dark')||(next.density!=='comfortable'&&next.density!=='compact'))return;
  const a=start();let sent=false;try{
   if(!await session.verifyCurrent(instanceKey,a.signal)||!current(a)||!permitted())return;
   const csrf=session.csrfFor(instanceKey);if(!csrf)throw Error('UNAVAILABLE');
   sent=true;
   const r=await call({method:'PATCH',headers:{'Content-Type':'application/json','If-Match':'"'+expectedRevision+'"','X-CSRF-Token':csrf},body:JSON.stringify(next),signal:a.signal});
   if(!current(a))return;
   if(r.status===401){session.invalidate(instanceKey);return;}
   if(r.status===412||turnedAway(r)){await settle(next,expectedRevision,true,a);return;}
   if(r.status!==200)throw Error('UNAVAILABLE');
   const saved=decode(await boundedJson(r),r.headers.get('ETag'));
   if(!saved||saved.theme!==next.theme||saved.density!==next.density||![expectedRevision,expectedRevision+1].includes(saved.revision)||!await session.verifyCurrent(instanceKey,a.signal)||!current(a))throw Error('UNAVAILABLE');
   prefs=saved;showToast('Preferences saved.');
  }catch(error){
   if(!current(a))return;
   if(sent)await settle(next,expectedRevision,false,a);
   else notice=noAnswer(error)?'The server could not be reached, so nothing was changed. Try again.':'Your settings were not saved. Try again.';
  }finally{finish(a);}
 }
 return Object.freeze({getSnapshot:()=>snapshot,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},refresh,change,dispose:()=>{retire();unsubscribe();listeners.clear();}});
}
export type PreferencesClient=ReturnType<typeof createPreferencesClient>;
