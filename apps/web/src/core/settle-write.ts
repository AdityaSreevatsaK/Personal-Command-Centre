// Finds out what became of a save whose answer was lost. It only asks. It never sends the save again.
// The server stores nothing later than 15 seconds after it has checked who is asking, and by the time the answer
// counts as lost the page no longer sends. So after this long, "no record of it" means it was not saved.
// Bills and the Library wait as long.
export const SETTLED_MS=30000;
const EARLY=[500,1500,4000,10000] as const,LATE=[4000,10000] as const,LEAST_MS=1000;
// Runs on through a changed wall clock. If it stands still while the device sleeps, the wait is only longer.
export const steadyNow=()=>performance.now();
const settledLater=(lostAt:number)=>Math.ceil(SETTLED_MS-(steadyNow()-lostAt));
export const isSettled=(lostAt:number)=>settledLater(lostAt)<=0;
// The page is looked at again, or the connection is back.
export function onWake(listener:()=>void):()=>void{
 if(typeof window==='undefined'||typeof document==='undefined')return ()=>{};
 const seen=()=>{if(document.visibilityState==='visible')listener();};
 window.addEventListener('online',listener);document.addEventListener('visibilitychange',seen);
 return ()=>{window.removeEventListener('online',listener);document.removeEventListener('visibilitychange',seen);};
}
// True when a wake ended the pause early.
export function pause(ms:number,signal:AbortSignal):Promise<boolean>{
 return new Promise(done=>{
  let stop=()=>{};
  const end=(woken:boolean)=>{clearTimeout(timer);stop();signal.removeEventListener('abort',aborted);done(woken);},aborted=()=>end(false),timer=setTimeout(aborted,ms);
  stop=onWake(()=>end(true));signal.addEventListener('abort',aborted,{once:true});if(signal.aborted)aborted();
 });
}
// `ask` gives the outcome, or null while it is not known. `settled` tells it that a missing record is final.
// The result is null when the caller left, or when the last checks brought no answer either.
export async function settleWrite<T>(ask:(settled:boolean)=>Promise<T|null>,lostAt:number,signal:AbortSignal):Promise<T|null>{
 const pauses=[...EARLY,null,...LATE];
 for(let turn=0;turn<pauses.length;){
  const woken=await pause(pauses[turn]??Math.max(LEAST_MS,settledLater(lostAt)),signal);if(signal.aborted)return null;
  const found=await ask(isSettled(lostAt)).catch(()=>null);
  if(signal.aborted)return null;if(found!==null)return found;
  // Coming back to the page is an extra check, so it does not use up one of the planned ones.
  if(!woken)turn++;
 }
 return null;
}
