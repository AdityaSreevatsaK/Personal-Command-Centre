import {OFFLINE_APP} from '../../../../packages/shared-core/offline-app';
import type {SessionClient} from '../modules/workspace/session-client';
import type {ExpensesClient,ExpensesDevice} from '../modules/expenses/expenses-client';
import {setWaitingToSend} from '../core/unsaved-work';
import {COPY_NEWS} from './copy-store';
import {expensesPort,type ExpensesPort} from './expenses-copy';
import {askToStay,outingsCopy,ownerOf} from './outings-keeper';
// The expenses of one person on this device. Without a session they can be read and changed, and nothing is copied.
export function expensesOn(profile:string,endsAtMs?:number):ExpensesPort{
 const {change,copy,names}=expensesPort(outingsCopy,profile,endsAtMs);let asked=false;
 return Object.freeze({copy,names,
  async change(step,items){const now=await change(step,items);if(now?.length&&!asked){asked=true;askToStay();}return now;},
  watch(news){const channel=new BroadcastChannel(COPY_NEWS);channel.onmessage=news;return()=>channel.close();}
 } satisfies ExpensesPort);
}
type Watched=Pick<SessionClient,'getSnapshot'|'subscribe'>;
// Undefined where nothing is kept: changes then need a connection, as before.
export function expensesDeviceOf(session:Watched):ExpensesDevice|undefined{
 const owner=OFFLINE_APP==='off'?null:ownerOf(session);return owner?{port:expensesOn(owner.profile,owner.endsAtMs),away:()=>!navigator.onLine}:undefined;
}
const WHAT='expenses',left=(count:number,names:number)=>[count?(count===1?'1 change to your expenses has':count+' changes to your expenses have')+' not been sent yet.':'',names?(names===1?'1 new name for the lists of your expenses has':names+' new names for the lists of your expenses have')+' not been saved yet.':''].filter(Boolean).join(' ');
// Signing out asks first while something waits, and until this device has said whether anything does.
export function keepExpenses(session:Watched,instanceKey:string,{state,dispose}:ExpensesClient):void{
 const say=()=>{const {device,newNames}=state.getSnapshot();setWaitingToSend(device&&!device.known?'Changes to your expenses may still wait on this device.':left(device?.changes??0,newNames.length),WHAT);};
 say();const count=state.subscribe(say),end=session.subscribe(()=>{if(session.getSnapshot().instanceKey===instanceKey)return;end();count();dispose();setWaitingToSend('',WHAT);});
}
