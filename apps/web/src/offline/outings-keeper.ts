import {OFFLINE_APP} from '../../../../packages/shared-core/offline-app';
import type {SessionClient} from '../modules/workspace/session-client';
import type {Device,Outings,OutingsView} from '../modules/outings/outings-client';
import {setWaitingToSend} from '../core/unsaved-work';
import {createOutingsCopy,type OutingsCopy,type Owner} from './outings-copy';
import {browserStore,COPY_NEWS} from './copy-store';
import type {WaitingPort} from './outings-sender';
export const outingsCopy=createOutingsCopy(browserStore());
// Asks the browser not to clear this by itself when the device runs out of room. It may refuse.
export const askToStay=()=>void navigator.storage?.persist?.().catch(()=>false);
// The changes of one person that wait on this device.
export const waitingPort=(profile:string):WaitingPort=>Object.freeze({
 list:()=>outingsCopy.waiting(profile),alter:(id,step)=>outingsCopy.alter(profile,id,step),arrived:(id,key,revision)=>outingsCopy.arrived(profile,id,key,revision),
 async hold(change){
  const {state,first}=await outingsCopy.hold(profile,change);
  if(first)askToStay();
  return state;
 },
 watch(news){const channel=new BroadcastChannel(COPY_NEWS);channel.onmessage=news;return()=>channel.close();}
});
type Watched=Pick<SessionClient,'getSnapshot'|'subscribe'>;
// Null also for another person's computer that is only remembered: nothing is kept there.
export function ownerOf(session:Watched):Owner|null{
 const {status,profile,expiresAtMs,remembered,capabilities}=session.getSnapshot();
 return status==='ready'&&profile!==undefined&&expiresAtMs!==null&&!remembered&&capabilities.includes('notes')?{profile,endsAtMs:expiresAtMs}:null;
}
// Undefined where nothing is kept: changes then need a connection, as before.
export function deviceOf(session:Watched):Device|undefined{
 const owner=OFFLINE_APP==='off'?null:ownerOf(session);return owner?{port:waitingPort(owner.profile),away:()=>!navigator.onLine}:undefined;
}
const left=(count:number)=>count?(count===1?'1 change to your outings has':count+' changes to your outings have')+' not been sent yet.':'';
// Follows the session, so that the copy is there only for the person who is signed in, or was last.
export function followSession(session:Watched,copy:Pick<OutingsCopy,'begin'|'clear'|'judge'>=outingsCopy):void{
 let endsAtMs:number|undefined,profile:string|undefined,seen='';
 session.subscribe(()=>{
  const now=session.getSnapshot(),news=now.status+(now.instanceKey??'');if(news===seen)return;seen=news;
  if(now.status==='ready'){const owner=ownerOf(session);endsAtMs=now.expiresAtMs??undefined;profile=owner?.profile;void(owner?copy.begin(owner):copy.clear());}
  // At the press, whether or not the server can be reached.
  else if(now.status==='signing-out')void copy.clear(endsAtMs,profile);
  // The view also closes when the server cannot be reached or the sign-in has run out. The server knows which it was.
  else if(now.status!=='checking')void copy.judge();
 });
}
// Every answer of the server replaces the copy, and so does every change that it has confirmed.
export function keepOutings(session:Watched,instanceKey:string,{reading,waiting,keeps,dispose}:Outings):void{
 if(OFFLINE_APP==='off')return;
 // Signing out asks first while something waits, and until this device has said whether anything does.
 if(keeps)setWaitingToSend('Changes to your outings may still wait on this device.');
 const count=waiting.subscribe(()=>setWaitingToSend(left(waiting.getSnapshot().length)));
 const end=session.subscribe(()=>{if(session.getSnapshot().instanceKey===instanceKey)return;end();count();dispose();setWaitingToSend('');});
 let kept:OutingsView|null=null;
 reading.subscribe(()=>{
  const {data,pending,failure}=reading.getSnapshot();if(!data||pending||failure||data===kept)return;
  const owner=session.getSnapshot().instanceKey===instanceKey?ownerOf(session):null;if(!owner)return;
  kept=data;void outingsCopy.save(owner,data.available?data.items:null);
 });
}
