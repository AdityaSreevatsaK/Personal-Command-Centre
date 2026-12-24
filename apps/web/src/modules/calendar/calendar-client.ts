import {useEffect,useSyncExternalStore} from 'react';
import {createScopedReadTransport,ReadError} from '../../core/scoped-read';
import {CALENDAR_PATH,decodeCalendar,type CalendarData} from '../../../../../packages/shared-core/calendar';
import {readData} from '../workspace/feature-read';
import {createResilientRead,type Reading,type Store} from '../workspace/resilient-read';
import {useTroubled} from '../workspace/home-loading';
const REFRESH=2*60000;
export type CalendarClient=Store<Reading<CalendarData>>&Readonly<{open:()=>void;load:()=>void;close:()=>void}>;
// The server authorises every request. Events stay in this object only, never in
// browser storage, and this read never ends the session itself.
export function createCalendarClient(transport:typeof fetch=fetch,clock:()=>number=Date.now):CalendarClient{
 const read=createScopedReadTransport({verify:async()=>true,invalidate:()=>{}},path=>path===CALENDAR_PATH,transport);
 const reading=createResilientRead(async signal=>{const calendar=decodeCalendar(await readData(read,CALENDAR_PATH,signal));if(!calendar)throw new ReadError('failed');return calendar;},()=>true);
 let started:number|null=null;
 const load=()=>{started=clock();reading.load();};
 return Object.freeze({getSnapshot:reading.getSnapshot,subscribe:reading.subscribe,load,
  open(){if(started===null||clock()-started>=REFRESH)load();},
  // A finished read stays fresh, so reopening a page within the interval does not repeat it.
  close(){const {pending,failure}=reading.getSnapshot();if(pending||failure)started=null;if(pending)reading.cancel();}
 });
}
export type CalendarView=Readonly<{state:'none'|'loading'|'unavailable'|'stale'|'ready';data:Extract<CalendarData,{connected:true}>|null}>;
// A failed read is never shown as an empty calendar. An ended session drops the events.
// One that is about to be tried again counts as loading until it is `troubled`.
export function calendarView({data,pending,failure}:Reading<CalendarData>,troubled:boolean):CalendarView{
 if(data&&!data.connected)return {state:'none',data:null};
 const failed=failure!==null&&(!pending||troubled);
 if(!data||failure==='ended')return {state:pending&&!failed?'loading':'unavailable',data:null};
 return {state:failed?'stale':'ready',data};
}
const absent:Reading<CalendarData>=Object.freeze({data:Object.freeze({connected:false}),pending:false,failure:null}),idle=()=>()=>{};
// Reads when the view opens and again when the page is brought back.
export function useCalendar(client:CalendarClient|undefined):CalendarView{
 const reading=useSyncExternalStore(client?.subscribe??idle,client?.getSnapshot??(()=>absent));
 useEffect(()=>{
  if(!client)return;
  const tick=()=>{if(document.visibilityState==='visible')client.open();};
  client.open();const timer=setInterval(tick,60000);document.addEventListener('visibilitychange',tick);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);client.close();};
 },[client]);
 return calendarView(reading,useTroubled(reading));
}
