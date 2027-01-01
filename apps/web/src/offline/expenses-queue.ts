import type {ExpensesPort} from './expenses-copy';
import {sameExpense} from '../modules/expenses/expenses-model';
import type {CopiedItem,Queue,QueueStep} from './expenses-waiting';
const AGAIN_MS=10000;
// The list of changes that wait, in memory and on the device. A step is made in memory at once and then on the device,
// on the list that is there by then, which takes its place. So two tabs never write over each other. Steps that the
// device could not take stay in memory and are made there with the next one. Without a port there is only the memory.
// news: the list may be another one. gone: changes that another tab has sent or dropped. One that it only changed again
// is there under a new key and starts from the same expense. A change that starts from what was sent is another one.
export function createQueue(port:ExpensesPort|undefined,news:(gone:Queue)=>void){
 const made=(steps:readonly QueueStep[],from:Queue)=>steps.reduce((now,step)=>step(now),from);
 let base:Queue=[],steps:readonly QueueStep[]=[],list:Queue=[],copy:readonly CopiedItem[]|null=null,failed=false,known=!port,line:Promise<void>=Promise.resolve(),timer:ReturnType<typeof setTimeout>|undefined,over=false;
 async function sync():Promise<void>{
  const mine=steps,kept=copy;copy=null;clearTimeout(timer);
  const step:QueueStep=from=>made(mine,from),now=await port!.change(step,kept)
   // No room for the copy must not hold up the changes.
   .catch(error=>{if(!kept)throw error;return port!.change(step,null);}).catch(()=>null);
  if(!now){failed=true;if(steps.length&&!over)timer=setTimeout(()=>void next(),AGAIN_MS);if(!over)news([]);return;}
  const gone=made(mine,base).filter(c=>!now.some(x=>x.key===c.key||x.id===c.id&&sameExpense(x.was,c.was)));
  base=now;steps=steps.slice(mine.length);list=made(steps,base);failed=false;known=true;if(!over)news(gone);
 }
 const next=()=>port?line=line.then(sync):line;
 const unwatch=port?.watch(()=>void next());
 return Object.freeze({
  list:()=>list,
  // known: the device has said what waits. safe: all of it is on the device. failing: the last try to put it there failed.
  known:()=>known,safe:()=>port!==undefined&&!steps.length,failing:()=>failed&&steps.length>0,
  make(step:QueueStep,items:readonly CopiedItem[]|null=null):Promise<void>{list=step(list);if(port)steps=[...steps,step];copy=items??copy;return next();},
  look:next,keep(items:readonly CopiedItem[]):void{copy=items;void next();},
  // What was begun still gets to the device.
  dispose():void{over=true;clearTimeout(timer);unwatch?.();}
 });
}
