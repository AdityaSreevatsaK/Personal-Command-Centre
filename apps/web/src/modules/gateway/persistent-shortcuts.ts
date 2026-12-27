import {noAnswer} from '../../core/scoped-read';
import {notSent,WriteRefused} from '../../core/scoped-write';
import {showToast} from '../../core/toast-store';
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
export function createPersistentShortcuts(scope:Scope,transport:typeof fetch=fetch,newKey=()=>crypto.randomUUID()){
 let retired=false,active:AbortController|null=null,held:string|null=null;
 let state:Snapshot=Object.freeze({preferences:null,blocked:true,busy:false,saving:false,canReconcile:false,notice:''});
 const listeners=new Set<()=>void>();
 function publish(p:Partial<Snapshot>){state=Object.freeze({...state,...p});for(const fn of listeners)fn();}
 function retire(){if(retired)return;retired=true;active?.abort();active=null;held=null;publish({preferences:null,blocked:true,busy:false,saving:false,canReconcile:false,notice:'Access ended.'});}
 const unsubscribe=scope.subscribe(()=>{if(!scope.current())retire();});
 function live(){if(retired)return false;if(!scope.current()){retire();return false;}return true;}
 async function call(p:string,method:'GET'|'PUT'|'POST',abort:AbortController,headers:Record<string,string>={},value?:unknown){
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(15000)]);
  if(!live()||signal.aborted||!await scope.verify(signal).catch(notSent)||signal.aborted||!live())throw Error('UNAVAILABLE');
  const csrf=method==='GET'?null:scope.csrf();
  if(method!=='GET'){if(typeof csrf!=='string'||csrf.length<32||!opaque(csrf))throw Error('UNAVAILABLE');headers={...headers,'X-CSRF-Token':csrf,'Content-Type':'application/json'};}
  const r=await transport(p,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers,signal,...(value===undefined?{}:{body:JSON.stringify(value)})});
  if(r.status===401||r.status===403){scope.invalidate();retire();throw Error('UNAVAILABLE');}if(r.status!==200||signal.aborted||!live())throw Error('UNAVAILABLE');
  const data=await body(r,signal);
  if(signal.aborted||!live()||!await scope.verify(signal)||signal.aborted||!live())throw Error('UNAVAILABLE');
  // A rotated mutation credential cannot acknowledge the original attempt.
  if(method!=='GET'&&scope.csrf()!==csrf)throw Error('UNAVAILABLE');return {data,csrf};
 }
 // `saving` covers writes and receipt checks. A plain re-read is only `busy`.
 function begin(saving:boolean){if(!live()||active)return null;active=new AbortController();publish({busy:true,blocked:true,saving});return active;}
 function end(a:AbortController){if(active===a){active=null;publish({busy:false,saving:false});}}
 function setRead(x:unknown){const r=read(x);publish({preferences:r.preferences,blocked:held!==null||r.admission!=='clear',canReconcile:held!==null||r.admission==='blocked',notice:held?'Previous save is unconfirmed. Check its receipt.':r.admission==='blocked'?'Writes remain blocked. You can check for a pending shortcut save.':''});}
 // `verified` is an answer the host has already bracketed with session checks. It is still decoded here.
 async function refresh(verified?:unknown){const a=begin(false);if(!a)return;try{const data=verified===undefined?(await call(path,'GET',a)).data:verified;if(active===a&&live())setRead(data);}catch(error){if(active===a&&live())publish({preferences:null,blocked:true,canReconcile:held!==null,notice:error instanceof WriteRefused||noAnswer(error)?'The server could not be reached, so saved shortcuts are not shown.':'Saved shortcuts unavailable.'});}finally{end(a);}}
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
 function terminal(x:unknown,key:string,announce:boolean){
  if(!obj(x)||x.attemptKey!==key||(x.outcome!=='committed'&&x.outcome!=='not-applied')||Object.keys(x).length!==3)throw Error('UNAVAILABLE');
  const r=read(x.snapshot); // Only the trusted server route may issue a durable terminal outcome.
  if(r.admission!=='clear')throw Error('UNAVAILABLE');held=null;publish({preferences:r.preferences,blocked:false,canReconcile:false,notice:x.outcome==='committed'?'':'Change not applied.'});
  if(announce&&x.outcome==='committed')showToast('Saved.');
 }
 function uncertain(){publish({blocked:true,canReconcile:held!==null||(state.canReconcile&&state.preferences!==null),notice:held?'Save not confirmed. Check the original receipt; do not retry.':'Pending shortcut save not confirmed. Do not retry the change.'});}
 async function submit(raw:unknown){const c=command(raw),p=state.preferences;if(!c||!p||state.blocked||held||!live()||active)return;const key=newKey();if(!opaque(key))return;const a=begin(true);if(!a)return;held=key;publish({canReconcile:true});try{const x=await call(path,'PUT',a,{'If-Match':'"'+p.revision+'"','Idempotency-Key':key},c);if(active===a&&live()){if(x.csrf===null||scope.csrf()!==x.csrf)throw Error('UNAVAILABLE');if(active===a&&live())terminal(x.data,key,c.kind!=='launch');}}catch(error){if(active!==a||!live())return;if(error instanceof WriteRefused){held=null;publish({blocked:false,canReconcile:false,notice:'The server could not be reached, so nothing was changed. Try again.'});}else uncertain();}finally{end(a);}}
 async function reconcile(){const key=held;if(key===null&&(!state.canReconcile||!state.blocked||!state.preferences))return;const a=begin(true);if(!a)return;try{const x=await call(reconcilePath,'POST',a,{}, {attemptKey:key});if(active===a&&live()){if(x.csrf===null||scope.csrf()!==x.csrf)throw Error('UNAVAILABLE');if(active===a&&live()){
   if(key!==null)terminal(x.data,key,true);
   else {const r=read(x.data);if(r.admission!=='clear')throw Error('UNAVAILABLE');publish({preferences:r.preferences,blocked:false,canReconcile:false,notice:''});showToast('Pending shortcut save confirmed.');}
  }}}catch{if(active===a&&live())uncertain();}finally{end(a);}}
 return Object.freeze({getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},refresh,adopt,submit,reconcile,dispose:()=>{unsubscribe();retire();listeners.clear();}});
}
export type PersistentShortcuts=ReturnType<typeof createPersistentShortcuts>;
