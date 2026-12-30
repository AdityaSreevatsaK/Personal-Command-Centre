import {outingItem,savedOuting,type OutingItem} from '../../../../packages/shared-core/outings';
import {isLibraryId} from '../../../../packages/shared-core/private-library';
import type {CopyStore,Raw} from './copy-store';
// The copy of the outings on this device: whose it is, how long it may stay and when it is cleared. The page and the
// service worker both use it. No failure of the browser's storage gets out of here: then there is no copy.
const DAY_MS=86400000;
export const KEEP_MS=30*DAY_MS;
// A clock can be put right by some hours, also by a person who changes the time instead of the time zone.
const CLOCK_SLACK_MS=DAY_MS;
// Of the outings as text. Two thousand ordinary ones take about a tenth of it.
export const MOST_TEXT=20*1024*1024;
export type Owner=Readonly<{profile:string;endsAtMs:number}>;
// endsAtMs: when the session ends that last opened it, by the server's clock. It also tells sessions apart: every
// sign-in lasts equally long, so a later one ends later. seenAtMs: the latest time this device has shown since.
type Kept=Readonly<Owner&{v:1;signedInAtMs:number;seenAtMs:number;savedAtMs:number|null}>;
// What is left after a sign-out or a refusal: a slower tab of that session cannot write the copy again.
type Ended=Readonly<{v:1;ended:number}>;
export type SavedCopy=Readonly<{savedAtMs:number;items:readonly OutingItem[]}>;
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
 // What the same page does next waits for this: a damaged database is made anew at the start of a session.
 let started:Promise<void>=Promise.resolve();
 // `only`: the session that is over. The copy of a newer one stays.
 const clear=(mine=-1,only?:number)=>started.then(()=>store.change(state=>{
  const kept=keptOf(state);if(only!==undefined&&kept?.endsAtMs!==only)return {result:undefined};
  const ended:Ended={v:1,ended:Math.max(mine,kept?.endsAtMs??-1,endedOf(state))};return {result:undefined,wipe:true,state:ended};
 })).catch(destroy);
 // The server has confirmed this session. Whatever belongs to anybody else goes before anything else happens.
 function begin(owner:Owner):Promise<void>{
  const start=()=>store.change(state=>{
   const now=clock(),kept=keptOf(state);if(owner.endsAtMs<=endedOf(state))return {result:undefined};
   const fresh:Kept={v:1,...owner,signedInAtMs:now,seenAtMs:now,savedAtMs:null};
   if(kept?.profile!==owner.profile||overdue(kept,now))return {result:undefined,wipe:true,state:fresh};
   // The 30 days run from the sign-in, so opening the app again in the same session does not extend them.
   return {result:undefined,state:{...fresh,savedAtMs:kept.savedAtMs,...(kept.endsAtMs===owner.endsAtMs?{signedInAtMs:Math.min(kept.signedInAtMs,now)}:{})}};
  });
  return started=started.then(start).catch(()=>destroy().then(start)).catch(()=>{});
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
  return found&&savedAtMs!==null?{savedAtMs,items:found.outings.map(openRaw)}:null;
 }
 // When the copy was saved, if it may still be shown. `now` can come from a clock that nobody can set.
 const savedAt=(now=clock()):Promise<number|null>=>store.change(look(now)).then(kept=>kept?.savedAtMs??null,()=>null);
 // Asks the server about the session after something looked like its end. It cannot say why there is none, but one that
 // is gone before its time was ended or revoked. `refused`: somebody has just been turned away.
 async function judge(refused=false):Promise<void>{
  const kept=await store.change(look(clock())).catch(()=>null);if(!kept)return;
  const answer=await ask().catch(()=>null);if(answer?.status!==401&&answer?.status!==403)return;
  // By the server's own clock, which counts whole seconds here.
  const at=Date.parse(answer.headers.get('Date')??'')||clock();
  if(refused||answer.status===403||at<kept.endsAtMs-2000)await clear(-1,kept.endsAtMs);
 }
 return Object.freeze({begin,save,read,savedAt,judge,clear:(mine?:number)=>clear(mine),destroy});
}
export type OutingsCopy=ReturnType<typeof createOutingsCopy>;
