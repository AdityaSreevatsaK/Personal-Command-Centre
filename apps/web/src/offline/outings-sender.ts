import {decodeOutingStamp} from '../../../../packages/shared-core/outings';
import {onWake,SETTLED_MS} from '../core/settle-write';
import {isTakenBack,neverCame,type Change,type Waiting} from './outings-waiting';
// Sends the changes that wait on this device, one after the other, once there is a connection and a session.
// Sending one again is safe: it keeps its id and key, and the server answers a second copy as the same change.
// So a lost reply, or two tabs at once, enters nothing twice, and an outing that was changed elsewhere is refused.
export type WaitingPort=Readonly<{
 list():Promise<readonly Waiting[]>;hold(change:Change):Promise<'held'|'changed'|'closed'>;
 alter(id:string,step:(w:Waiting)=>Waiting|null|undefined):Promise<Waiting|null|undefined>;
 arrived(id:string,key:string,revision:number):Promise<void>;watch(news:()=>void):()=>void;
}>;
export type SenderNeeds=Readonly<{port:WaitingPort;clock:()=>number;
 // The session is still the one this began with, and there is a connection.
 current():boolean;ready():boolean;
 // The server's answer to the change itself, and the answer to whether one with this key was saved. Both throw without one.
 write(w:Waiting):Promise<Response>;find(id:string,key:string):Promise<unknown>;data(answer:Response):Promise<unknown>;
 // Whether there is an outing with this id, whoever changed it last. Throws without an answer.
 exists(id:string):Promise<boolean>;
 sent(w:Waiting,revision:number):void;
 // After a round in which anything went out or was refused.
 after():void;
}>;
const AGAIN_MS=[5000,15000,60000] as const,PASSING=[401,408,425,429];
// By the wall clock, because the page may have been closed meanwhile. A clock that was changed only makes this wait
// longer or shorter: an attempt that arrives after all still names the revision it replaces.
const longAgo=(at:number,now:number)=>Math.abs(now-at)>=SETTLED_MS;
export function createSender({port,clock,current,ready,write,find,exists,data,sent,after}:SenderNeeds){
 // news: this round changed something. again: more was asked for while it ran.
 let running=false,again=false,news=false,misses=0,timer:ReturnType<typeof setTimeout>|undefined;
 // True: the next one can go. False: no usable answer, so the others wait as well.
 async function one(w:Waiting):Promise<boolean>{
  if(w.earlier){
   const {key,atMs}=w.earlier,found=await find(w.id,key),stamp=found===null?null:decodeOutingStamp(found);
   if(found!==null&&(stamp?.id!==w.id||stamp.revision!==(w.base??0)+1))return false;
   if(stamp)await port.arrived(w.id,key,stamp.revision);
   else if(!longAgo(atMs,clock()))return true;
   else{
    const there=isTakenBack(w)&&await exists(w.id);
    // What replaced it meanwhile was not looked into, so it waits for the next round.
    await port.alter(w.id,now=>now.key===w.key?neverCame(now,key,there):undefined);if(there)news=true;
   }
  }
  // Noted before it goes out. It may have been changed or sent by another tab since the list was read.
  const going=await port.alter(w.id,now=>now.key===w.key&&now.stop===null&&!now.earlier?{...now,sentAtMs:clock()}:undefined);if(!going)return true;
  const answer=await write(going),{status}=answer;
  if(status>=500||PASSING.includes(status))return false;
  if(status>=400){const stop=status===412?'changed':status===409?'full':'refused';await port.alter(w.id,now=>now.key===going.key?{...now,stop}:undefined);news=true;return true;}
  const stamp=answer.ok?decodeOutingStamp(await data(answer)):null;if(stamp?.id!==going.id||stamp.revision!==(going.base??0)+1)return false;
  await port.arrived(going.id,going.key,stamp.revision);sent(going,stamp.revision);news=true;return true;
 }
 // False when it broke off, so the next one waits for a while.
 async function round():Promise<boolean>{
  for(const w of await port.list())if(!ready()||w.stop===null&&!await one(w))return false;
  return true;
 }
 async function flush():Promise<void>{
  if(running){again=true;return;}
  if(!current()||!ready())return;
  running=true;news=false;clearTimeout(timer);
  try{do again=false;while(await round()&&again&&current()&&ready());}catch{/* no answer: they stay and go out later */}finally{running=false;}
  if(news){misses=0;after();}
  const rest=await port.list().catch(()=>[]);
  if(current()&&rest.some(w=>w.stop===null)){clearTimeout(timer);timer=setTimeout(()=>void flush(),AGAIN_MS[Math.min(misses++,AGAIN_MS.length-1)]);}
 }
 const asleep=onWake(()=>{misses=0;void flush();});
 return Object.freeze({flush,stop:()=>{clearTimeout(timer);asleep();}});
}
