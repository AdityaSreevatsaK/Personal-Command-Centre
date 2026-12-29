import {noAnswer} from '../../core/scoped-read';
import {notSent,turnedAway,WriteRefused} from '../../core/scoped-write';
import {isSettled,onWake,settleWrite,steadyNow} from '../../core/settle-write';
import {showToast} from '../../core/toast-store';
import {CHECKING,UNKNOWN} from './directory-controller';
// Scoped shortcut client. Enable only when the reviewed shared persistence route is mounted.
export type Ref=Readonly<{id:string;revision:number}>;
export type Preferences=Readonly<{revision:number;favourites:readonly Ref[];recent:readonly Ref[]}>;
export type Command=Readonly<{kind:'toggle-favourite'|'launch';link:Ref}>|Readonly<{kind:'clear-recent'}>;
export type Snapshot=Readonly<{preferences:Preferences|null;blocked:boolean;busy:boolean;saving:boolean;canReconcile:boolean;notice:string}>;
export interface Scope {
 current():boolean;
 verify(signal:AbortSignal):Promise<boolean>;
 csrf():string|null;
 subscribe(listener:()=>void):()=>void;
 invalidate():void;
}
type Done=Readonly<{outcome:'committed'|'not-applied';preferences:Preferences}>;
type Change=Exclude<Command,{kind:'launch'}>;
const NOT_SAVED='Your change was not saved. Try again.',UNREACHED='The server could not be reached, so nothing was changed. Try again.';
const NOW_STARRED='This application was already a favourite.',NOW_PLAIN='This application was already removed from your favourites.',NOW_EMPTY='Your recent launches were already cleared.';
// What became of the last change. These stay when the favourites are read again.
const RESULTS:readonly string[]=[NOT_SAVED,NOW_STARRED,NOW_PLAIN,NOW_EMPTY];
const path='/api/v1/launcher/shortcuts',reconcilePath=path+'/reconcile';
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const revision=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
function ref(x:unknown):Ref|null{return obj(x)&&Object.keys(x).length===2&&opaque(x.id)&&revision(x.revision)?Object.freeze({id:x.id,revision:x.revision}):null;}
function refs(x:unknown,max:number):readonly Ref[]|null{
 if(!Array.isArray(x)||x.length>max)return null;const out:Ref[]=[],seen=new Set<string>();
 for(const v of x){const r=ref(v);if(!r||seen.has(r.id))return null;seen.add(r.id);out.push(r);}return Object.freeze(out);
}
function read(x:unknown){
 if(!obj(x)||Object.keys(x).length!==2||(x.admission!=='clear'&&x.admission!=='blocked')||!obj(x.preferences)||Object.keys(x.preferences).length!==3||!revision(x.preferences.revision))throw Error('UNAVAILABLE');
 const favourites=refs(x.preferences.favourites,300),recent=refs(x.preferences.recent,20);if(!favourites||!recent)throw Error('UNAVAILABLE');
 return {preferences:Object.freeze({revision:x.preferences.revision,favourites,recent}),admission:x.admission};
}
function command(x:unknown):Command|null{
 if(!obj(x))return null;if(x.kind==='clear-recent'&&Object.keys(x).length===1)return Object.freeze({kind:x.kind});
 if((x.kind==='launch'||x.kind==='toggle-favourite')&&Object.keys(x).length===2){const l=ref(x.link);if(l)return Object.freeze({kind:x.kind,link:l});}return null;
}
async function body(r:Response,signal:AbortSignal):Promise<unknown>{
 if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw Error('UNAVAILABLE');
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(signal.aborted||size>131072){await reader.cancel();throw Error('UNAVAILABLE');}chunks.push(part.value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 const x:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!obj(x)||Object.keys(x).length!==2||x.ok!==true||!Object.hasOwn(x,'data'))throw Error('UNAVAILABLE');return x.data;
}
const starred=(id:string,p:Preferences)=>p.favourites.some(f=>f.id===id);
// What the person saw when pressing is still so, and the newer version only adds to it.
const unchanged=(c:Change,was:Preferences,now:Preferences)=>c.kind==='clear-recent'?JSON.stringify(was.recent)===JSON.stringify(now.recent):starred(c.link.id,was)===starred(c.link.id,now);
// For a change that was not saved. Another tab may have made the same one, and trying again would then undo it.
const unsaved=(c:Change,was:Preferences,now:Preferences)=>c.kind==='clear-recent'?(now.recent.length?NOT_SAVED:NOW_EMPTY):unchanged(c,was,now)?NOT_SAVED:starred(c.link.id,now)?NOW_STARRED:NOW_PLAIN;
// `outdated` is told when a star was refused twice, so the applications on the page are older than the saved ones.
export function createPersistentShortcuts(scope:Scope,transport:typeof fetch=fetch,newKey=()=>crypto.randomUUID(),outdated:()=>void=()=>{}){
 let retired=false,active:AbortController|null=null,held:Readonly<{key:string;lostAt:number;change:Change;was:Preferences}>|null=null,stopWaiting=()=>{};
 let launch:Readonly<{abort:AbortController;done:Promise<void>}>|null=null;
 let state:Snapshot=Object.freeze({preferences:null,blocked:true,busy:false,saving:false,canReconcile:false,notice:''});
 const listeners=new Set<()=>void>();
 function publish(p:Partial<Snapshot>){state=Object.freeze({...state,...p});for(const fn of listeners)fn();}
 function retire(){if(retired)return;retired=true;stopWaiting();active?.abort();launch?.abort.abort();active=null;held=null;publish({preferences:null,blocked:true,busy:false,saving:false,canReconcile:false,notice:'Access ended.'});}
 const unsubscribe=scope.subscribe(()=>{if(!scope.current())retire();});
 function live(){if(retired)return false;if(!scope.current()){retire();return false;}return true;}
 async function call(p:string,method:'GET'|'PUT'|'POST',abort:AbortController,headers:Record<string,string>={},value?:unknown){
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(15000)]);
  if(!live()||signal.aborted||!await scope.verify(signal).catch(notSent)||signal.aborted||!live())throw Error('UNAVAILABLE');
  const csrf=method==='GET'?null:scope.csrf();
  if(method!=='GET'){if(typeof csrf!=='string'||csrf.length<32||!opaque(csrf))throw Error('UNAVAILABLE');headers={...headers,'X-CSRF-Token':csrf,'Content-Type':'application/json'};}
  const r=await transport(p,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers,signal,...(value===undefined?{}:{body:JSON.stringify(value)})});
  if(r.status===401||r.status===403){scope.invalidate();retire();throw Error('UNAVAILABLE');}if(method!=='GET'&&turnedAway(r))throw new WriteRefused('blocked');if(r.status!==200||signal.aborted||!live())throw Error('UNAVAILABLE');
  const data=await body(r,signal);
  if(signal.aborted||!live()||!await scope.verify(signal)||signal.aborted||!live())throw Error('UNAVAILABLE');
  // A rotated mutation credential cannot acknowledge the original attempt.
  if(method!=='GET'&&scope.csrf()!==csrf)throw Error('UNAVAILABLE');return data;
 }
 // `saving` covers writes and receipt checks. A plain re-read is only `busy`.
 function begin(saving:boolean){if(!live()||active)return null;active=new AbortController();publish({busy:true,blocked:true,saving,...(saving?{notice:''}:{})});return active;}
 function end(a:AbortController){if(active===a){active=null;publish({busy:false,saving:false});}}
 // A closed store shares its cause and its message with the directory, which reads both again.
 function setRead(x:unknown){const r=read(x),closed=r.admission!=='clear';publish({preferences:r.preferences,blocked:held!==null||closed,canReconcile:held!==null,notice:held?UNKNOWN:closed?'Favourites cannot be changed right now.':RESULTS.includes(state.notice)?state.notice:''});}
 // `verified` is an answer the host has already bracketed with session checks. It is still decoded here.
 async function refresh(verified?:unknown){const a=begin(false);if(!a)return;try{if(verified===undefined&&launch)await launch.done;const data=verified===undefined?await call(path,'GET',a):verified;if(active===a&&live())setRead(data);}catch(error){if(active===a&&live())publish({preferences:null,blocked:true,canReconcile:held!==null,notice:error instanceof WriteRefused||noAnswer(error)?'The server could not be reached, so your favourites are not shown.':'Your favourites could not be loaded.'});}finally{end(a);}}
 // Shortcuts that came with a confirmed directory reply. They are newer than a re-read still on its way,
 // which they replace, but never interrupt a shortcut write. Every write raises the revision, so a lower one
 // is a late answer from before the star now shown. False means they still have to be read.
 function adopt(x:unknown){
  if(!live()||state.saving)return false;
  let next:Preferences;try{next=read(x).preferences;}catch{return false;}
  if(state.preferences&&next.revision<state.preferences.revision)return false;
  if(active){active.abort();active=null;publish({busy:false});}
  setRead(x);return true;
 }
 function terminal(x:unknown,key:string):Done{
  if(!obj(x)||x.attemptKey!==key||(x.outcome!=='committed'&&x.outcome!=='not-applied')||Object.keys(x).length!==3)throw Error('UNAVAILABLE');
  const r=read(x.snapshot); // Only the trusted server route may issue a durable terminal outcome.
  if(r.admission!=='clear')throw Error('UNAVAILABLE');return {outcome:x.outcome,preferences:r.preferences};
 }
 const put=async(c:Command,p:Preferences,key:string,a:AbortController)=>terminal(await call(path,'PUT',a,{'If-Match':'"'+p.revision+'"','Idempotency-Key':key},c),key);
 // Without a record the save did not happen, once it is too late for it and nothing else is being saved.
 async function ask(key:string,settled:boolean,a:AbortController):Promise<Done|null>{
  const x=await call(reconcilePath,'POST',a,{},{attemptKey:key});
  if(!obj(x)||x.attemptKey!==key||x.outcome!=='unresolved'||Object.keys(x).length!==2)return terminal(x,key);
  if(!settled)return null;
  const r=read(await call(path,'GET',a));return r.admission==='clear'?{outcome:'not-applied',preferences:r.preferences}:null;
 }
 // Said only after the checks have failed. Coming back to the page, or online, still asks once more.
 function giveUp(){publish({blocked:true,canReconcile:true,notice:UNKNOWN});stopWaiting();stopWaiting=onWake(()=>{void reconcile();},steadyNow());}
 function finished({outcome,preferences}:Done,c:Change,was:Preferences){held=null;stopWaiting();publish({preferences,blocked:false,canReconcile:false,notice:outcome==='committed'?'':unsaved(c,was,preferences)});if(outcome==='committed')showToast('Saved.');}
 // A launch is not worth a word on the page, nor holding anything up. Whatever goes wrong, it is dropped.
 async function record(c:Command,p:Preferences,a:AbortController){
  try{
   let x=await put(c,p,newKey(),a);
   if(x.outcome==='not-applied'&&x.preferences.revision!==p.revision)x=await put(c,x.preferences,newKey(),a);
   if(live()&&state.preferences&&x.preferences.revision>=state.preferences.revision)publish({preferences:x.preferences});
  }catch{/* the links work without it */}
 }
 async function change(c:Change,a:AbortController){
  if(launch)await launch.done;
  for(let first=true;;first=false){
   const p=state.preferences,key=newKey();if(active!==a||!live()||!p)return;
   if(!opaque(key)){publish({blocked:false,notice:NOT_SAVED});return;}
   let x:Done|null,refused=true;
   try{x=await put(c,p,key,a);}
   catch(error){
    if(active!==a||!live())return;
    if(error instanceof WriteRefused){publish({blocked:false,notice:error.reason==='unreached'?UNREACHED:NOT_SAVED});return;}
    const lostAt=steadyNow();held={key,lostAt,change:c,was:p};refused=false;publish({notice:CHECKING});
    x=await settleWrite(settled=>ask(key,settled,a),lostAt,a.signal);
   }
   if(active!==a||!live())return;
   if(!x){giveUp();return;}
   // Another save, such as a launch in another tab, came first. The server refused this one for certain,
   // so it may be sent as a new save, if what the person chose to change still looks the same.
   if(first&&refused&&x.outcome==='not-applied'&&x.preferences.revision!==p.revision&&unchanged(c,p,x.preferences)){publish({preferences:x.preferences});continue;}
   finished(x,c,p);if(refused&&x.outcome==='not-applied')outdated();return;
  }
 }
 async function submit(raw:unknown){
  const c=command(raw),p=state.preferences;if(!c||!p||state.blocked||held||!live()||active)return;
  if(c.kind==='launch'){
   if(launch)return;const abort=new AbortController(),mine={abort,done:record(c,p,abort)};launch=mine;await mine.done;if(launch===mine)launch=null;return;
  }
  const a=begin(true);if(!a)return;try{await change(c,a);}finally{end(a);}
 }
 // One more look at a save that could not be settled, by hand or on coming back.
 async function reconcile(){
  if(!held)return;const {key,lostAt,change,was}=held,a=begin(true);if(!a)return;publish({notice:CHECKING});
  try{const x=await ask(key,isSettled(lostAt),a).catch(()=>null);if(active!==a||!live())return;if(x)finished(x,change,was);else giveUp();}finally{end(a);}
 }
 return Object.freeze({getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},refresh,adopt,submit,reconcile,recording:()=>launch?.done??null,dispose:()=>{unsubscribe();retire();listeners.clear();}});
}
export type PersistentShortcuts=ReturnType<typeof createPersistentShortcuts>;
