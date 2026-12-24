import {createScopedReadTransport,ReadError} from '../../core/scoped-read';
import {decodeWeather,WEATHER_PATH,WEATHER_TIMES_HEADER,type Weather} from '../../../../../packages/shared-core/weather';
import {readData} from '../workspace/feature-read';
import {createResilientRead,failureReason,staleNotice,type Reading,type Store} from '../workspace/resilient-read';
const REFRESH=20*60000,AFTER_FAILURE=5*60000;
export type WeatherClient=Store<Reading<Weather>>&Readonly<{open:()=>void;load:()=>void;close:()=>void}>;
// The server authorises every request. This card never rechecks or ends the
// session itself, so a network blip here cannot close the workspace.
export function createWeatherClient(transport:typeof fetch=fetch,clock:()=>number=Date.now):WeatherClient{
 const read=createScopedReadTransport({verify:async()=>true,invalidate:()=>{}},path=>path===WEATHER_PATH,(input,init)=>transport(input,{...init,headers:{[WEATHER_TIMES_HEADER]:'1'}}));
 const reading=createResilientRead(async signal=>{const weather=decodeWeather(await readData(read,WEATHER_PATH,signal));if(!weather)throw new ReadError('failed');return weather;},()=>true);
 let started:number|null=null;
 const load=()=>{started=clock();reading.load();};
 return Object.freeze({getSnapshot:reading.getSnapshot,subscribe:reading.subscribe,load,
  open(){if(started===null||clock()-started>=(reading.getSnapshot().failure?AFTER_FAILURE:REFRESH))load();},
  // The last good reading stays, so the next view shows it at once while it loads again.
  close(){started=null;reading.cancel();}
 });
}
// The card's one status line. A routine load is silent and a held reading keeps its
// own time. `troubled` means loading has failed or is slow, and must be said.
export function weatherStatus(reading:Reading<Weather>,{troubled,old,asOf}:Readonly<{troubled:boolean;old:boolean;asOf:string}>):string{
 const {data,pending,failure}=reading;
 if(data===null)return !troubled?'':pending?'Still trying to reach the weather service…':'The weather couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.';
 return (troubled?staleNotice(reading,asOf):null)??(old?'Older reading · ':'Updated ')+asOf;
}
