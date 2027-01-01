import {isSettled,pause,settledLater,steadyNow} from '../../core/settle-write';
import {NotRecorded,type ProductivityClient,type ReceiptLookup} from './client';
// Finds out what became of a planner save whose answer was lost. It only asks, and never sends the save again.
// "Not saved" is final only when the server is asked after the time in which the save could still be stored.
// Asked earlier, it waits for that time and asks once more; `waiting` is called first.
export type SaveOutcome=Readonly<{state:'saved';id:string}>|Readonly<{state:'unknown'}>|Readonly<{state:'not-saved';reserved:boolean}>;
export async function lookUpSave(client:ProductivityClient,original:ReceiptLookup,lostAt:number,signal:AbortSignal,waiting:()=>void=()=>{}):Promise<SaveOutcome>{
 if(!client.reconcile)return {state:'unknown'};
 for(;;){
  const final=isSettled(lostAt),asked=steadyNow();
  try{return {state:'saved',id:(await client.reconcile(original,signal)).id};}
  catch(error){
   if(!(error instanceof NotRecorded)||signal.aborted)return {state:'unknown'};
   if(final)return {state:'not-saved',reserved:error.reserved};
  }
  waiting();await pause(Math.max(1000,settledLater(lostAt)),signal,asked);
  if(signal.aborted)return {state:'unknown'};
 }
}
// An add names no version, so the server cannot tell a repeated one from a new one. If the first add never
// reached the server, the same add made again therefore keeps its key: should the first one arrive after
// all, only one of the two is stored. One that did reach it has used its key and can no longer be stored.
export function createAddKeys(newKey:()=>string=()=>crypto.randomUUID()){
 let kept:Readonly<{key:string;add:string}>|null=null;
 return Object.freeze({
  keyFor:(add:unknown)=>kept?.add===JSON.stringify(add)?kept.key:newKey(),
  notSaved(key:string,add:unknown,reserved:boolean){kept=reserved?null:{key,add:JSON.stringify(add)};},
  saved(){kept=null;}
 });
}
