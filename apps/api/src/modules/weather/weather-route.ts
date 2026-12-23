import type {ModuleHandler} from '../../core/application';
import {WEATHER_TIMES_HEADER,type Weather} from '../../../../../packages/shared-core/weather';
import {fetchForecast} from './open-meteo';
import {readWeatherLocation} from './weather-location';
const FRESH=20*60000,USABLE=3*3600000;
const untimed=(weather:Weather):Weather=>({...weather,days:weather.days.map(({highAt,lowAt,...day})=>day)});
// One forecast per Worker isolate, in memory only, so the private area is never
// written to D1 or a shared edge cache. Only settled values are kept: a Worker
// must not await a request that belongs to another visitor's call.
export function createWeatherRead(transport:typeof fetch,clock:()=>number):(setting:unknown)=>ModuleHandler{
 let saved:Readonly<{key:string;at:number;weather:Weather}>|null=null;
 return setting=>async(request,_context,id)=>{
  const location=readWeatherLocation(setting),key=JSON.stringify(location);
  const cached=(limit:number)=>{const age=saved?clock()-saved.at:-1;return saved&&saved.key===key&&age>=0&&age<limit?saved.weather:null;};
  let weather=cached(FRESH);
  if(!weather){
   weather=await fetchForecast(location,transport,clock,request.signal);
   if(weather)saved={key,at:clock(),weather};else weather=cached(USABLE);
  }
  return weather?Response.json({ok:true,data:request.headers.get(WEATHER_TIMES_HEADER)==='1'?weather:untimed(weather)}):Response.json({ok:false,error:{code:'UNAVAILABLE',correlationId:id}},{status:503});
 };
}
