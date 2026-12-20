import {boundedJson,type SessionClient} from './session-client';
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
// The existing persistent GET/PATCH route uses strong ETags and expected revision.
// Core supplies a current write capability only after its real authority/admission review.
export function createPreferencesClient(session:SessionClient,instanceKey:string,_canWrite:()=>boolean=()=>false,transport:typeof fetch=fetch){
 let prefs:WorkspacePreferences|null=null,busy=false,closed=false,notice='',active:AbortController|null=null;
 const listeners=new Set<()=>void>();
 function permitted(){return false;}
 const derive=():PreferenceState=>Object.freeze({preferences:prefs,pending:busy,writeBlocked:busy||!prefs||!permitted(),notice});let snapshot=derive();
 function publish(){snapshot=derive();for(const fn of listeners)fn();}
 function retire(){if(closed)return;closed=true;active?.abort();active=null;busy=false;prefs=null;notice='Workspace access ended.';publish();}
 const unsubscribe=session.subscribe(()=>{if(session.getSnapshot().instanceKey!==instanceKey)retire();});
 if(!session.current(instanceKey))retire();
 function current(a:AbortController){return !closed&&active===a&&!a.signal.aborted&&session.current(instanceKey);}
 function start(){const a=new AbortController();active=a;busy=true;notice='';publish();return a;}
 function finish(a:AbortController){if(active!==a)return;active=null;busy=false;publish();}
 const call=(init:RequestInit)=>transport('/api/v1/preferences',{...init,credentials:'same-origin',cache:'no-store',redirect:'error'});
 async function refresh(){
  if(closed||busy||!session.current(instanceKey))return;const a=start();prefs=null;publish();
  try{if(!await session.verifyCurrent(instanceKey,a.signal)||!current(a))return;
   const r=await call({method:'GET',signal:a.signal});if(!current(a))return;
   if(r.status===401||r.status===403){session.invalidate(instanceKey);return;}
   if(r.status!==200)throw Error('UNAVAILABLE');const result=decode(await boundedJson(r),r.headers.get('ETag'));
   if(!result||!await session.verifyCurrent(instanceKey,a.signal)||!current(a))throw Error('UNAVAILABLE');prefs=result;notice='Preferences are read-only.';
  }catch{if(current(a)){prefs=null;notice='Preferences unavailable.';}}finally{finish(a);}
 }
 // APP-03: server read-only; no client PATCH even if an old policy returns true.
 async function change(_next:Readonly<Omit<WorkspacePreferences,'revision'>>,_expectedRevision:number):Promise<void>{return;}
 return Object.freeze({getSnapshot:()=>snapshot,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},refresh,change,dispose:()=>{retire();unsubscribe();listeners.clear();}});
}
export type PreferencesClient=ReturnType<typeof createPreferencesClient>;
