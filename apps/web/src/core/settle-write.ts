// Finds out what became of a save whose answer was lost. It only asks. It never sends the save again.
// The server does not begin a save whose first check took over 10 seconds, and stores nothing later than 15 seconds
// after that check. By the time the answer counts as lost the page no longer sends. So after this long, "no record
// of it" means it was not saved. One case is left: a request that Cloudflare itself holds back for longer than this
// before the server sees it. Bills and the Library wait as long.
export const SETTLED_MS=30000;
// The least time between two checks when the page is looked at again and again.
const WAKE_GAP_MS=3000;
const EARLY=[500,1500,4000,10000] as const,LATE=[4000,10000] as const,LEAST_MS=1000;
// Runs on through a changed wall clock. If it stands still while the device sleeps, the wait is only longer.
export const steadyNow=()=>performance.now();
export const settledLater=(lostAt:number)=>Math.ceil(SETTLED_MS-(steadyNow()-lostAt));
export const isSettled=(lostAt:number)=>settledLater(lostAt)<=0;
// The page is looked at again, or the connection is back. `asked` is when the last check was made:
// a wake soon after it is not lost, but waits until the gap has passed.
export function onWake(listener:()=>void,asked=-Infinity):()=>void{
 if(typeof window==='undefined'||typeof document==='undefined')return ()=>{};
 let later:ReturnType<typeof setTimeout>|undefined;
 const woken=()=>{if(later!==undefined)return;const rest=asked+WAKE_GAP_MS-steadyNow();if(rest>0)later=setTimeout(()=>{later=undefined;listener();},rest);else listener();};
 const seen=()=>{if(document.visibilityState==='visible')woken();};
 window.addEventListener('online',woken);document.addEventListener('visibilitychange',seen);
 return ()=>{clearTimeout(later);window.removeEventListener('online',woken);document.removeEventListener('visibilitychange',seen);};
}
// True when a wake ended the pause early.
export function pause(ms:number,signal:AbortSignal,asked?:number):Promise<boolean>{
 return new Promise(done=>{
  let stop=()=>{};
  const end=(woken:boolean)=>{clearTimeout(timer);stop();signal.removeEventListener('abort',aborted);done(woken);},aborted=()=>end(false),timer=setTimeout(aborted,ms);
  stop=onWake(()=>end(true),asked);signal.addEventListener('abort',aborted,{once:true});if(signal.aborted)aborted();
 });
}
// `ask` gives the outcome, or null while it is not known. `settled` tells it that a missing record is final.
// The result is null when the caller left, or when the last checks brought no answer either.
export async function settleWrite<T>(ask:(settled:boolean)=>Promise<T|null>,lostAt:number,signal:AbortSignal):Promise<T|null>{
 const pauses=[...EARLY,null,...LATE];let asked:number|undefined;
 for(let turn=0;turn<pauses.length;){
  const woken=await pause(pauses[turn]??Math.max(LEAST_MS,settledLater(lostAt)),signal,asked);if(signal.aborted)return null;
  asked=steadyNow();
  const found=await ask(isSettled(lostAt)).catch(()=>null);
  if(signal.aborted)return null;if(found!==null)return found;
  // Coming back to the page is an extra check, so it does not use up one of the planned ones.
  if(!woken)turn++;
 }
 return null;
}
