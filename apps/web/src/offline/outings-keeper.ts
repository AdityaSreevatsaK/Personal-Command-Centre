import {OFFLINE_APP} from '../../../../packages/shared-core/offline-app';
import type {SessionClient} from '../modules/workspace/session-client';
import type {OutingsView} from '../modules/outings/outings-client';
import type {ResilientRead} from '../modules/workspace/resilient-read';
import {createOutingsCopy,type OutingsCopy,type Owner} from './outings-copy';
import {browserStore} from './copy-store';
export const outingsCopy=createOutingsCopy(browserStore());
type Watched=Pick<SessionClient,'getSnapshot'|'subscribe'>;
// Null also for another person's computer that is only remembered: nothing is kept there.
function ownerOf(session:Watched):Owner|null{
 const {status,profile,expiresAtMs,remembered,capabilities}=session.getSnapshot();
 return status==='ready'&&profile!==undefined&&expiresAtMs!==null&&!remembered&&capabilities.includes('notes')?{profile,endsAtMs:expiresAtMs}:null;
}
// Follows the session, so that the copy is there only for the person who is signed in, or was last.
export function followSession(session:Watched,copy:Pick<OutingsCopy,'begin'|'clear'|'judge'>=outingsCopy):void{
 let endsAtMs:number|undefined,seen='';
 session.subscribe(()=>{
  const now=session.getSnapshot(),news=now.status+(now.instanceKey??'');if(news===seen)return;seen=news;
  if(now.status==='ready'){const owner=ownerOf(session);endsAtMs=now.expiresAtMs??undefined;void(owner?copy.begin(owner):copy.clear());}
  // At the press, whether or not the server can be reached.
  else if(now.status==='signing-out')void copy.clear(endsAtMs);
  // The view also closes when the server cannot be reached or the sign-in has run out. The server knows which it was.
  else if(now.status!=='checking')void copy.judge();
 });
}
// Every answer of the server replaces the copy, and so does every change that it has confirmed.
export function keepOutings(session:Watched,instanceKey:string,reading:ResilientRead<OutingsView>):void{
 if(OFFLINE_APP==='off')return;
 let kept:OutingsView|null=null;
 reading.subscribe(()=>{
  const {data,pending,failure}=reading.getSnapshot();if(!data||pending||failure||data===kept)return;
  const owner=session.getSnapshot().instanceKey===instanceKey?ownerOf(session):null;if(!owner)return;
  kept=data;void outingsCopy.save(owner,data.available?data.items:null);
 });
}
