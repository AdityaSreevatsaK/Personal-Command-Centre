// Callers queued before the same dispatch share one fresh answer. A later caller
// never joins a dispatched read, so a check is always newer than the request for it.
// The answer is not kept, and the read is aborted once every caller has left.
export function shareQueued<T>(run:(signal:AbortSignal)=>Promise<T>):(signal:AbortSignal)=>Promise<T>{
 type Batch={abort:AbortController;waiting:number;result:Promise<T>};
 let queued:Batch|null=null;
 function open():Batch{
  const abort=new AbortController();
  let settle!:(value:Promise<T>)=>void;
  const batch:Batch={abort,waiting:0,result:new Promise<T>(resolve=>{settle=resolve;})};
  // Run inside this microtask, so the run's own session check can join one queued after it.
  queueMicrotask(()=>{
   if(queued===batch)queued=null;
   settle(abort.signal.aborted?Promise.reject(Error('UNAVAILABLE')):run(abort.signal));
  });
  return batch;
 }
 return signal=>{
  if(signal.aborted)return Promise.reject(Error('UNAVAILABLE'));
  const batch=queued??=open();batch.waiting++;
  return new Promise<T>((resolve,reject)=>{
   let left=false;
   const leave=()=>{
    if(left)return false;left=true;signal.removeEventListener('abort',onAbort);
    if(--batch.waiting===0){batch.abort.abort();if(queued===batch)queued=null;}
    return true;
   };
   const onAbort=()=>{if(leave())reject(Error('UNAVAILABLE'));};
   signal.addEventListener('abort',onAbort,{once:true});
   batch.result.then(value=>{if(leave())resolve(value);},error=>{if(leave())reject(error);});
  });
 };
}
