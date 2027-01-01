import {outingItem,savedOuting,type OutingItem} from '../../../../packages/shared-core/outings';
import {isLibraryId} from '../../../../packages/shared-core/private-library';
import type {CopyStore,Raw,Step} from './copy-store';
import {copiedAt,isNameWaiting,isOf,isSpending} from './expenses-waiting';
import {arrived as arrivedAt,held,waitingOf,type Change,type Waiting} from './outings-waiting';
// The copy of the outings on this device, and the changes that wait to be sent: whose they are, how long they may be
// seen and when they are cleared. The same holds for the expenses, whose own rules are in expenses-copy.ts. Whatever clears the copy only hides the changes, because they exist nowhere else.
// They are gone when the server has them, or when the person who made them signs out. No failure removes them.
// The page and the service worker both use this. No failure of the browser's storage gets out of here: then there is no copy.
const DAY_MS=86400000;
export const KEEP_MS=30*DAY_MS;
// A clock can be put right by some hours, also by a person who changes the time instead of the time zone.
const CLOCK_SLACK_MS=DAY_MS;
// Of the outings as text. Two thousand ordinary ones take about a tenth of it.
export const MOST_TEXT=20*1024*1024;
export type Owner=Readonly<{profile:string;endsAtMs:number}>;
// endsAtMs: when the session ends that last opened it, by the server's clock. It also tells sessions apart: every
// sign-in lasts equally long, so a later one ends later. seenAtMs: the latest time this device has shown since.
export type Kept=Readonly<Owner&{v:1;signedInAtMs:number;seenAtMs:number;savedAtMs:number|null}>;
// What is left after a sign-out or a refusal: a slower tab of that session cannot write the copy again.
type Ended=Readonly<{v:1;ended:number}>;
export type SavedCopy=Readonly<{profile:string;savedAtMs:number;items:readonly OutingItem[]}>;
// waiting: how many changes wait. Without a copy that is everybody's, and with one only those of its owner. spentAtMs
// and spending: the same for the expenses.
export type Glance=Readonly<{savedAtMs:number|null;waiting:number;spentAtMs:number|null;spending:number}>;
// first: nothing waited for this person before.
type HoldResult=Readonly<{state:'held'|'changed'|'closed';first:boolean}>;
const of=(profile:string,raw:readonly unknown[])=>raw.map(waitingOf).filter((w):w is Waiting=>w?.profile===profile).sort((a,b)=>a.atMs-b.atMs);
// What a sign-out removes: the changes of this profile, and any that do not say whose they are.
const signedOut=(profile:string,raw:readonly unknown[])=>raw.flatMap(x=>record(x)&&typeof x.id==='string'&&(typeof x.profile!=='string'||isOf(x,profile))?[['waiting',x.id] as const]:[]);
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const keptOf=(x:unknown):Kept|null=>record(x)&&x.v===1&&typeof x.profile==='string'&&time(x.endsAtMs)&&time(x.signedInAtMs)&&time(x.seenAtMs)&&(x.savedAtMs===null||time(x.savedAtMs))?x as Kept:null;
const endedOf=(x:unknown):number=>record(x)&&x.v===1&&time(x.ended)?x.ended:-1;
const overdue=({signedInAtMs,seenAtMs}:Kept,now:number)=>now-signedInAtMs>KEEP_MS||now<seenAtMs-CLOCK_SLACK_MS;
// A record that is damaged, or of a shape that this release does not know, is listed as one that cannot be opened.
export function openRaw(x:unknown,at:number):OutingItem{
 const raw=record(x)?x:{},id=isLibraryId(raw.id)?raw.id:'unreadable-'+at,revision=time(raw.revision)&&raw.revision>0?raw.revision:null;
 const saved=revision===null||!isLibraryId(raw.id)?null:savedOuting(raw.content);
 return saved?outingItem(id,revision!,saved):{id,revision:revision??1,content:null};
}
const rawOf=({id,revision,content,was}:OutingItem):Raw=>({id,revision,content:was??content});
const askServer=()=>fetch('/api/v1/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
export function createOutingsCopy(store:CopyStore,clock:()=>number=Date.now,ask:()=>Promise<Response>=askServer){
 const destroy=()=>store.destroy().catch(()=>{});
 // What the same page does next waits for this.
 let started:Promise<void>=Promise.resolve();
 // `only`: the session that is over. The copy of a newer one stays. `profile`: who has signed out.
 const clear=(mine=-1,only?:number,profile?:string)=>started.then(()=>{const wipe=()=>store.must((state,waiting)=>{
  const kept=keptOf(state);if(only!==undefined&&kept?.endsAtMs!==only)return {result:undefined};
  const ended:Ended={v:1,ended:Math.max(mine,kept?.endsAtMs??-1,endedOf(state))};return {result:undefined,wipe:true,state:ended,drop:profile===undefined?[]:signedOut(profile,waiting)};
 });return wipe().catch(wipe).catch(()=>store.bare().then(wipe));}).catch(()=>{});
 // The server has confirmed this session. Whatever belongs to anybody else goes before anything else happens.
 function begin(owner:Owner):Promise<void>{
  // own: what is there may stay, so a failure is no reason to clear it.
  let own=false;
  const start=()=>store.must(state=>{
   const now=clock(),kept=keptOf(state);if(owner.endsAtMs<=endedOf(state))return {result:undefined};
   const fresh:Kept={v:1,...owner,signedInAtMs:now,seenAtMs:now,savedAtMs:null};
   const mine=kept?.profile===owner.profile&&!overdue(kept,now)?kept:null;own=mine!==null;if(!mine)return {result:undefined,wipe:true,state:fresh};
   // The 30 days run from the sign-in, so opening the app again in the same session does not extend them.
   return {result:undefined,state:{...fresh,savedAtMs:mine.savedAtMs,...(mine.endsAtMs===owner.endsAtMs?{signedInAtMs:Math.min(mine.signedInAtMs,now)}:{})}};
  });
  // The copy of anybody else goes also when nothing can be written. What waits stays: it exists nowhere else.
  return started=started.then(start).catch(start).catch(()=>own?undefined:store.bare().then(start)).catch(()=>{});
 }
 // Null: the server has none to give, so the copy has none either. Too much, or no room: the copy before it stays, with its date.
 async function save(owner:Owner,items:readonly OutingItem[]|null):Promise<void>{
  const outings=(items??[]).map(rawOf);if(JSON.stringify(outings).length>MOST_TEXT)return;
  await started;await store.change(state=>{
   const kept=keptOf(state),now=clock();if(kept?.profile!==owner.profile||kept.endsAtMs!==owner.endsAtMs)return {result:undefined};
   return {result:undefined,outings,state:{...kept,signedInAtMs:Math.min(kept.signedInAtMs,now),seenAtMs:now,savedAtMs:items&&now} satisfies Kept};
  }).catch(()=>{});
 }
 // Every look moves the latest time seen forward, so a clock that is set back later is noticed.
 const look=(now:number)=>(state:unknown)=>{
  const kept=keptOf(state);if(!kept)return {result:null};
  return overdue(kept,now)?{result:null,wipe:true as const}:{result:kept,state:{...kept,seenAtMs:Math.max(kept.seenAtMs,now)}};
 };
 async function read():Promise<SavedCopy|null>{
  const found=await store.read(look(clock())).catch(()=>null),savedAtMs=found?.result?.savedAtMs??null;
  return found?.result&&savedAtMs!==null?{profile:found.result.profile,savedAtMs,items:found.outings.map(openRaw)}:null;
 }
 // When the copy was saved, if it may still be shown. `now` can come from a clock that nobody can set.
 const glance=(now=clock()):Promise<Glance>=>store.change((state,raw,expenses)=>{
  const step=look(now)(state),kept=step.result,spending=raw.filter(x=>isSpending(x,kept?.profile));
  return {...step,result:{savedAtMs:kept?.savedAtMs??null,waiting:kept?of(kept.profile,raw).length:raw.length-spending.length-raw.filter(isNameWaiting).length,spentAtMs:kept&&copiedAt(expenses),spending:new Set(spending.map(x=>x.change.id)).size}};
 }).catch(()=>({savedAtMs:null,waiting:0,spentAtMs:null,spending:0}));
 // Whose copy may be shown now.
 const owner=():Promise<string|null>=>store.change(state=>{const step=look(clock())(state);return {...step,result:step.result?.profile??null};}).catch(()=>null);
 // For the expenses, which live by the same rules. kept: null when nothing may be kept for this person or shown to them.
 const beside=<T>(profile:string,decide:(kept:Kept|null,waiting:readonly unknown[],expenses:unknown,now:number)=>Step<T>):Promise<T>=>started.then(()=>store.change((state,raw,expenses)=>{
  const kept=keptOf(state),now=clock();return decide(kept?.profile===profile&&!overdue(kept,now)?kept:null,raw,expenses,now);
 }));
 // Nothing can wait for somebody who has signed out, or whose copy may not be shown.
 async function hold(profile:string,change:Change):Promise<HoldResult>{
  await started;return store.change<HoldResult>((state,raw)=>{
   const kept=keptOf(state),now=clock(),there=raw.find(x=>record(x)&&x.id===change.id),was=waitingOf(there);
   if(kept?.profile!==profile||overdue(kept,now))return {result:{state:'closed',first:false}};
   const next=there!==undefined&&was?.profile!==profile?undefined:held(was,change,profile,now);
   return next===undefined?{result:{state:'changed',first:false}}:{result:{state:'held',first:!of(profile,raw).length},...written(change.id,next)};
  });
 }
 const written=(id:string,next:Waiting|null):Pick<Step<unknown>,'put'|'drop'>=>({...(next?.id===id?{}:{drop:[['waiting',id]]}),...(next?{put:[['waiting',next]]}:{})});
 // What waits for this person, in the order in which it was entered.
 const waiting=(profile:string):Promise<readonly Waiting[]>=>started.then(()=>store.change((_state,raw)=>({result:of(profile,raw)})));
 // `step` gets the change as it is now and gives what becomes of it: null removes it, undefined leaves it.
 // The result is undefined when nothing was done.
 const alter=(profile:string,id:string,step:(w:Waiting)=>Waiting|null|undefined):Promise<Waiting|null|undefined>=>store.change((_state,raw)=>{
  const was=of(profile,raw).find(w=>w.id===id),next=was&&step(was);return {result:next,...(next===undefined?{}:written(id,next))};
 });
 // The server has it. The copy gets it in the same step, so the outing is never missing here.
 const arrived=(profile:string,id:string,key:string,revision:number):Promise<void>=>store.change((state,raw)=>{
  const was=of(profile,raw).find(w=>w.id===id),next=was&&arrivedAt(was,key,revision);if(!was||next===undefined)return {result:undefined};
  const {put=[],drop=[]}=written(id,next),kept=keptOf(state),{content}=was;if(was.key!==key||kept?.profile!==profile||kept.savedAtMs===null)return {result:undefined,put,drop};
  return {result:undefined,put:content?[...put,['outings',{id,revision,content}]]:put,drop:content?drop:[...drop,['outings',id]]};
 });
 // Asks the server about the session after something looked like its end. It cannot say why there is none, but one that
 // is gone before its time was ended or revoked. `refused`: somebody has just been turned away.
 async function judge(refused=false):Promise<void>{
  const kept=await store.change(look(clock())).catch(()=>null);if(!kept)return;
  const answer=await ask().catch(()=>null);if(answer?.status!==401&&answer?.status!==403)return;
  // By the server's own clock, which counts whole seconds here.
  const at=Date.parse(answer.headers.get('Date')??'')||clock();
  if(refused||answer.status===403||at<kept.endsAtMs-2000)await clear(-1,kept.endsAtMs);
 }
 return Object.freeze({begin,save,read,glance,judge,hold,waiting,alter,arrived,owner,beside,clear:(mine?:number,profile?:string)=>clear(mine,undefined,profile),destroy});
}
export type OutingsCopy=ReturnType<typeof createOutingsCopy>;
