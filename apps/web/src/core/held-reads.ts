// One read for all the pages that need the same record. Those that ask while it is on its way get the
// same answer, and so do those that ask within `maxAgeMs` of its start. Whoever saves calls `clear`:
// nothing asked for after that can get an answer from before it.
type Held={readonly abort:AbortController;readonly since:readonly number[];waiting:number;done:boolean;result:Promise<unknown>};
export type HeldReads=Readonly<{read:<T>(key:string,run:(signal:AbortSignal)=>Promise<T>,signal:AbortSignal,keep?:(value:T)=>boolean)=>Promise<T>;holds:(key:string)=>boolean;clear:()=>void}>;
// The steady clock may stand still while the device sleeps, and the wall clock can be set back, so the larger age counts.
export function createHeldReads(maxAgeMs:number,now:()=>readonly number[]=()=>[Date.now(),performance.now()]):HeldReads{
 const held=new Map<string,Held>();
 const young=({since}:Held)=>{const at=now();return Math.max(...since.map((start,i)=>at[i]!-start))<maxAgeMs;};
 // A newer read of the same record may have taken its place.
 const drop=(key:string,entry:Held)=>{if(held.get(key)===entry)held.delete(key);};
 function start<T>(key:string,run:(signal:AbortSignal)=>Promise<T>,keep:(value:T)=>boolean):Held{
  const abort=new AbortController(),entry:Held={abort,since:now(),waiting:0,done:false,result:run(abort.signal).then(value=>{entry.done=true;if(!keep(value))drop(key,entry);return value;},error=>{drop(key,entry);throw error;})};
  held.set(key,entry);return entry;
 }
 return Object.freeze({clear:()=>held.clear(),
  // A finished answer is there, so a read now would ask the server nothing.
  holds(key:string){const last=held.get(key);return last!==undefined&&last.done&&young(last);},
  read<T>(key:string,run:(signal:AbortSignal)=>Promise<T>,signal:AbortSignal,keep:(value:T)=>boolean=()=>true):Promise<T>{
   if(signal.aborted)return Promise.reject(Error('UNAVAILABLE'));
   const last=held.get(key),entry=last&&young(last)?last:start(key,run,keep);entry.waiting++;
   return new Promise<T>((resolve,reject)=>{
    const leave=()=>{signal.removeEventListener('abort',left);entry.waiting--;};
    // The read itself stops once nobody waits for it any more.
    const left=()=>{leave();if(entry.waiting===0&&!entry.done){drop(key,entry);entry.abort.abort();}reject(Error('UNAVAILABLE'));};
    signal.addEventListener('abort',left,{once:true});
    entry.result.then(value=>{if(!signal.aborted){leave();resolve(value as T);}},error=>{if(!signal.aborted){leave();reject(error);}});
   });
  }
 });
}
