import {readFailure,type ReadFailure} from '../../core/scoped-read';
// Bounded automatic retries that keep the last good value. The value lives only
// in this object, so it ends with the session instance that created it.
export const RETRY_DELAYS=[2000,6000] as const;
export type Store<T>=Readonly<{getSnapshot:()=>T;subscribe:(listener:()=>void)=>()=>void}>;
export function createStore<T>(initial:T):Store<T>&Readonly<{set:(next:T,silent?:boolean)=>void}>{
 let value=initial;const listeners=new Set<()=>void>();
 return Object.freeze({getSnapshot:()=>value,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},set:(next:T,silent=false)=>{value=next;if(!silent)for(const listener of [...listeners])listener();}});
}
// Pending with a failure means an earlier attempt failed and another will follow.
export type Reading<T>=Readonly<{data:T|null;pending:boolean;failure:ReadFailure|null}>;
export type ResilientRead<T>=Store<Reading<T>>&Readonly<{load:()=>void;cancel:()=>void;accept:(data:T)=>void}>;
const wait=(ms:number,signal:AbortSignal)=>new Promise<void>(done=>{const finish=():void=>{clearTimeout(timer);signal.removeEventListener('abort',finish);done();},timer=setTimeout(finish,ms);signal.addEventListener('abort',finish,{once:true});});
export function createResilientRead<T>(read:(signal:AbortSignal)=>Promise<T>,current:()=>boolean,delays:readonly number[]=RETRY_DELAYS):ResilientRead<T>{
 const store=createStore<Reading<T>>({data:null,pending:true,failure:null});let running:AbortController|null=null;
 const settle=(change:Partial<Reading<T>>)=>store.set({...store.getSnapshot(),...change});
 async function run(signal:AbortSignal){
  for(let attempt=0;;attempt++){
   let failure:ReadFailure;
   try{const data=await read(signal);if(!signal.aborted)settle({data,pending:false,failure:null});return;}catch(error){failure=readFailure(error);}
   if(signal.aborted)return;
   const delay=delays[attempt],again=delay!==undefined&&failure!=='ended'&&current();
   settle({pending:again,failure});if(!again)return;
   await wait(delay,signal);if(signal.aborted)return;
   if(!current()){settle({pending:false,failure:'ended'});return;}
  }
 }
 // A cancelled read stays pending, because the next view always loads again.
 const stop=()=>{running?.abort();running=null;};
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,
  load(){stop();const next=new AbortController();running=next;settle({pending:true,failure:null});void run(next.signal);},
  cancel(){stop();store.set({...store.getSnapshot(),pending:true,failure:null},true);},
  accept(data:T){stop();settle({data,pending:false,failure:null});}
 });
}
const REASONS:Readonly<Record<ReadFailure,string>>={timeout:'the server took too long to answer',unreached:'the server could not be reached',declined:'the server declined the request',ended:'this session has ended',failed:'no usable answer arrived'};
export const failureReason=(failure:ReadFailure)=>REASONS[failure];
// Label for a value on screen that is not confirmed as current.
export function staleNotice(reading:Reading<unknown>,asOf:string):string|null{
 const {data,pending,failure}=reading;if(data===null||!pending&&!failure)return null;
 const state=!failure?'Updating…':pending?'Still trying to update…':'Couldn’t update: '+failureReason(failure)+'.';
 return 'Showing '+asOf+' data. '+state;
}
