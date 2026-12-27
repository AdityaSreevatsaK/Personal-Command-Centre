import {noAnswer} from '../../core/scoped-read';
// Bind one shortcut controller to the existing verified gateway view. No new authority.
export type BoundView=Readonly<{ownerId:string;viewKey:string;authorityEpoch:number;visibility:'approved'}>;
export interface ShortcutHostBinding {
 currentScope():BoundView|null;
 subscribeScope(listener:()=>void):()=>void;
 verifyCurrent(scope:BoundView,signal:AbortSignal):Promise<boolean>;
 csrfFor(scope:BoundView):string|null;
 invalidate(scope:BoundView):void;
}
export interface ShortcutScope {
 current():boolean;
 verify(signal:AbortSignal):Promise<boolean>;
 csrf():string|null;
 subscribe(listener:()=>void):()=>void;
 invalidate():void;
}
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
function valid(x:BoundView|null):x is BoundView{
 return !!x&&Object.keys(x).length===4&&opaque(x.ownerId)&&opaque(x.viewKey)&&Number.isSafeInteger(x.authorityEpoch)&&x.authorityEpoch>0&&x.visibility==='approved';
}
const same=(a:BoundView,b:BoundView|null)=>valid(b)&&a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch;
export function bindShortcutScope(binding:ShortcutHostBinding,expected:BoundView):ShortcutScope {
 if(!valid(expected))throw Error('UNAVAILABLE');
 const bound=Object.freeze({...expected});
 let retired=false;
 const listeners=new Set<()=>void>();
 function retire(){if(retired)return;retired=true;for(const notify of [...listeners])notify();}
 function current(){if(retired)return false;try{if(same(bound,binding.currentScope()))return true;}catch{}retire();return false;}
 async function verify(signal:AbortSignal){
  if(signal.aborted||!current())return false;
  try{const ok=await binding.verifyCurrent(bound,signal);if(!current()||signal.aborted)return false;if(ok===true)return true;}
  // No answer fails this check only. The session client closes everything if it lasts.
  catch(error){if(noAnswer(error))throw error;if(signal.aborted)return false;}
  retire();return false;
 }
 function csrf(){if(!current())return null;try{const token=binding.csrfFor(bound);return current()&&typeof token==='string'&&token.length>=32&&opaque(token)?token:null;}catch{retire();return null;}}
 function subscribe(listener:()=>void){
  if(retired){listener();return ()=>{};}
  listeners.add(listener);const stop=binding.subscribeScope(()=>{current();});current();
  return ()=>{listeners.delete(listener);stop();};
 }
 function invalidate(){if(retired)return;retire();binding.invalidate(bound);}
 return Object.freeze({current,verify,csrf,subscribe,invalidate});
}
