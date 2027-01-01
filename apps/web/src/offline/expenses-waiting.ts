import {expenseContent,fitsId,isExpensesId,type ExpensesItem} from '../../../../packages/shared-core/expenses';
import {isWriteKey} from '../../../../packages/shared-core/private-library';
import {isMove,monthContent,monthOf,sameExpense,type Change,type Expense} from '../modules/expenses/expenses-model';
// The changes to expenses that wait until the server has them, and what each event makes of that list. A month is one
// record for the server, but what waits is each change to one expense, so that it can be put into the month as it is
// when it is sent, whatever another device has done to the others.
// key: names this change. tried: it was sent and may have arrived. base: the revision of the month that this try would
// have replaced, 0 for none. The server takes only one change over each revision, so what it shows later tells more:
// at `base` the try has not arrived, and sending again over the same revision cannot enter it twice; at base+1 it is
// there, or can't arrive any more; beyond that, something missing may have arrived and been taken out again elsewhere.
export type Tried=Readonly<{key:string;base:number}>;
export type Queued=Change&Readonly<{key:string;tried:Tried|null}>;
export type Queue=readonly Queued[];
// Works on the list in memory and on the one on the device, which another tab may have changed.
export type QueueStep=(queue:Queue)=>Queue;
// asked: the changes that a question is open about. Nothing is joined to those.
export const added=(changes:readonly Queued[],asked:ReadonlySet<string>=new Set()):QueueStep=>queue=>changes.reduce<Queue>((now,change)=>{
 const last=now.filter(c=>c.id===change.id&&!asked.has(c.key)).at(-1);
 if(last&&!last.tried&&sameExpense(last.now,change.was))return now.flatMap(c=>c!==last?[c]:sameExpense(last.was,change.now)?[]:[{...change,was:last.was}]);
 return sameExpense(change.was,change.now)?now:[...now,change];
},queue);
// Noted before it goes out. An earlier try over the same revision can still arrive, so that one stays noted.
export const marked=(keys:ReadonlySet<string>,tried:Tried):QueueStep=>queue=>queue.map(c=>keys.has(c.key)&&!(c.tried&&c.tried.base>=tried.base)?{...c,tried}:c);
// This try has certainly not arrived.
export const refused=(key:string):QueueStep=>queue=>queue.map(c=>c.tried?.key===key?{...c,tried:null}:c);
export const without=(keys:ReadonlySet<string>):QueueStep=>queue=>queue.filter(c=>!keys.has(c.key));
// What these changes did is saved. A move still has to leave its old month.
export const finished=(done:Queue):QueueStep=>queue=>queue.flatMap(c=>!done.some(d=>d.key===c.key&&sameExpense(d.now,c.now))?[c]:isMove(c)?[{...c,now:null,tried:null}]:[]);

const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const whole=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
// As it lies on the device, among the changes to outings. n: its place in the order in which they were made.
type Spending=Readonly<{v:1;kind:'expense';id:string;profile:string;n:number;change:Readonly<{id:string;was:Expense|null;now:Expense|null}>;tried:Tried|null}>;
const openExpense=(x:unknown,id:unknown)=>{
 if(x===null)return true;if(!record(x)||x.id!==id||typeof x.date!=='string')return false;
 try{return expenseContent(monthContent(monthOf(x.date),[x as Expense]))!==null;}catch{return false;}
};
// Anything else, such as one that a later release has saved, is not counted or sent. It is left where it is.
export const isSpending=(x:unknown,profile?:string):x is Spending=>record(x)&&x.v===1&&x.kind==='expense'&&isWriteKey(x.id)&&typeof x.profile==='string'&&(profile===undefined||x.profile===profile)&&whole(x.n)
 &&record(x.change)&&typeof x.change.id==='string'&&(x.change.was!==null||x.change.now!==null)&&openExpense(x.change.was,x.change.id)&&openExpense(x.change.now,x.change.id)
 &&(x.tried===null||record(x.tried)&&isWriteKey(x.tried.key)&&whole(x.tried.base));
// The list of one person as it lies there, and what has to be written for the next one.
export function queueOn(raw:readonly unknown[],profile:string){
 const there=raw.filter(x=>isSpending(x,profile)).sort((a,b)=>a.n-b.n),queue:Queue=there.map(({id:key,change,tried})=>({...change,key,tried})),places=new Map(there.map(({id,n})=>[id,n]));
 return {queue,to(next:Queue):Readonly<{put:readonly (readonly ['waiting',Spending])[];drop:readonly (readonly ['waiting',string])[];more:boolean}>{
  const put:(readonly ['waiting',Spending])[]=[];let last=-1;
  for(const c of next){
   const {key,id,was,now,tried}=c,old=places.get(key),n=old!==undefined&&old>last?old:last+1;last=n;
   if(n!==old||!queue.includes(c))put.push(['waiting',{v:1,kind:'expense',id:key,profile,n,change:{id,was,now},tried}]);
  }
  return {put,drop:queue.filter(c=>!next.some(x=>x.key===c.key)).map(c=>['waiting',c.key] as const),more:next.some(c=>!places.has(c.key))};
 }};
}

// The copy: the months that are kept and the categories, each as the server sent it. atMs: when the server last had
// it so. Null content: it can't be opened here, so it is not kept. Revision 0: nothing is saved for that month yet.
export type CopiedItem=ExpensesItem&Readonly<{atMs:number}>;
type Copied=Readonly<{v:1;items:readonly CopiedItem[]}>;
export function itemsOf(raw:unknown):readonly CopiedItem[]{
 return !record(raw)||raw.v!==1||!Array.isArray(raw.items)?[]:(raw.items as unknown[]).flatMap(x=>{
  const content=record(x)?expenseContent(x.content):null;
  return record(x)&&typeof x.id==='string'&&isExpensesId(x.id)&&content&&fitsId(x.id,content)&&whole(x.revision)&&whole(x.atMs)?[{id:x.id,revision:x.revision,atMs:x.atMs,content}]:[];
 });
}
// When the server last had the latest month of the copy so, or null without one.
export const copiedAt=(raw:unknown):number|null=>itemsOf(raw).filter(({content})=>content&&'month' in content).reduce<CopiedItem|null>((top,x)=>top&&top.id>x.id?top:x,null)?.atMs??null;
// What may be kept is what `mine` names. Of each, the newer one stays, so a slower tab takes nothing back.
export function joinedCopy(raw:unknown,mine:readonly CopiedItem[]):Copied{
 const there=itemsOf(raw);
 return {v:1,items:mine.flatMap(x=>{const old=there.find(({id})=>id===x.id),next=old&&(old.revision>x.revision||old.revision===x.revision&&old.atMs>x.atMs)?old:x;return next.content?[next]:[];})};
}
