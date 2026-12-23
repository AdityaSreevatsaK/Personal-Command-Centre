import {createScopedReadTransport,ReadError} from '../../core/scoped-read';
import {decodeWeather,WEATHER_PATH,WEATHER_TIMES_HEADER,type Weather} from '../../../../../packages/shared-core/weather';
import {readData} from '../workspace/feature-read';
import {createResilientRead,type Reading,type Store} from '../workspace/resilient-read';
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
  close(){started=null;reading.cancel();}
 });
}
