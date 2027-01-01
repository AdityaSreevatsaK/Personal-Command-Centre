import type {OutingsCopy} from './outings-copy';
import type {NewName} from '../modules/expenses/expenses-model';
import {copiedAt,itemsOf,joinedCopy,namesOn,queueOn,type CopiedItem,type Queue,type QueueStep} from './expenses-waiting';
// The expenses on this device: the changes that wait, and the copy of this month, the one before and the categories.
// Whose they are and when they are cleared is the business of outings-copy.ts. Both lie in the same database.
export type ExpensesPort=Readonly<{
 // Makes the step on the list as it is on the device now and gives the list after it. `copy` is saved along with it.
 // Null: nothing may be kept for this person any more, and nothing was changed.
 change(step:QueueStep,copy:readonly CopiedItem[]|null):Promise<Queue|null>;
 // The names that wait to get into the lists, after these were added and those taken off. Null: as above.
 names(add:readonly NewName[],drop:readonly NewName[]):Promise<readonly NewName[]|null>;
 copy():Promise<Readonly<{atMs:number;items:readonly CopiedItem[]}>|null>;
 watch(news:()=>void):()=>void;
}>;
// endsAtMs: the session that the copy is saved for, so that a tab of an earlier one can't write into it.
export function expensesPort({beside}:Pick<OutingsCopy,'beside'>,profile:string,endsAtMs?:number):Omit<ExpensesPort,'watch'>{
 return Object.freeze({
  change:(step:QueueStep,copy:readonly CopiedItem[]|null)=>beside<Queue|null>(profile,(kept,raw,expenses)=>{
   const {queue,to}=queueOn(raw,profile),next=step(queue),{put,drop,more}=to(next);
   // What waits already may still be sent and taken off.
   if(more&&!kept)return {result:null};
   return {result:next,put,drop,...(copy&&kept?.endsAtMs===endsAtMs?{expenses:joinedCopy(expenses,copy)}:{})};
  }),
  names:(add:readonly NewName[],drop:readonly NewName[])=>beside<readonly NewName[]|null>(profile,(kept,raw)=>{const {names,put,drop:gone}=namesOn(raw,profile,add,drop);return put.length&&!kept?{result:null}:{result:names,put,drop:gone};}),
  copy:()=>beside(profile,(kept,_raw,expenses)=>{const atMs=kept&&copiedAt(expenses);return {result:atMs===null?null:{atMs,items:itemsOf(expenses)}};})
 });
}
