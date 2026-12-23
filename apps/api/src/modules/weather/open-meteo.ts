import {decodeWeather,type Weather} from '../../../../../packages/shared-core/weather';
import type {WeatherLocation} from './weather-location';
// Open-Meteo free API: non-commercial use, no key, CC BY 4.0 with a visible link.
const ENDPOINT='https://api.open-meteo.com/v1/forecast',TIMEOUT=4000,MAX_BYTES=16384;
const HOUR=3600,DAY=86400,IST=19800,HOURS=24,DAYS=3;
const CURRENT=['temperature_2m','apparent_temperature','relative_humidity_2m','wind_speed_10m','weather_code','is_day'] as const;
const HOURLY=['temperature_2m','precipitation_probability','weather_code','is_day'] as const;
const DAILY=['temperature_2m_max','temperature_2m_min','precipitation_probability_max','weather_code'] as const;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function forecastUrl({latitude,longitude}:WeatherLocation):string{
 return ENDPOINT+'?'+new URLSearchParams({latitude:String(latitude),longitude:String(longitude),current:CURRENT.join(','),hourly:HOURLY.join(','),daily:DAILY.join(','),timezone:'Asia/Kolkata',timeformat:'unixtime',temperature_unit:'celsius',wind_speed_unit:'kmh',forecast_days:String(DAYS),forecast_hours:String(HOURS)});
}
// Parallel arrays become rows only when every column has the expected length.
function rows(v:unknown,fields:readonly string[],count:number,step:number):Record<string,unknown>[]|null{
 if(!object(v))return null;
 const columns=['time',...fields].map(name=>[name,v[name]] as const);
 if(!columns.every(([,values])=>Array.isArray(values)&&values.length===count))return null;
 const out=Array.from({length:count},(_,i)=>Object.fromEntries(columns.map(([name,values])=>[name,(values as unknown[])[i]])));
 return out.every((row,i)=>Number.isSafeInteger(row.time)&&row.time===Number(out[0]?.time)+i*step)?out:null;
}
const iso=(seconds:unknown)=>new Date(Number(seconds)*1000).toISOString();
const daylight=(v:unknown)=>v===1?true:v===0?false:null;
export function readForecast(x:unknown,label:string,now:number):Weather|null{
 try{
  if(!object(x)||x.utc_offset_seconds!==IST||!object(x.current)||!object(x.current_units)||x.current_units.temperature_2m!=='°C'||x.current_units.wind_speed_10m!=='km/h')return null;
  const c=x.current,hourly=rows(x.hourly,HOURLY,HOURS,HOUR),daily=rows(x.daily,DAILY,DAYS,DAY);
  if(!hourly||!daily||!Number.isSafeInteger(c.time)||Math.abs(now/1000-Number(c.time))>2*HOUR||Math.abs(Number(c.time)-Number(hourly[0]?.time))>2*HOUR)return null;
  // The feed gives each hour the chance for the hour before it. Take the next
  // row's value so that "4 pm" describes 4 to 5 pm; the last row has none.
  const hours=hourly.slice(0,-1).map((h,i)=>({at:iso(h.time),temperature:h.temperature_2m,rain:hourly[i+1]?.precipitation_probability,code:h.weather_code,day:daylight(h.is_day)}));
  const days=daily.map(d=>({date:iso(Number(d.time)+IST).slice(0,10),high:d.temperature_2m_max,low:d.temperature_2m_min,rain:d.precipitation_probability_max,code:d.weather_code}));
  return decodeWeather({label,observedAt:iso(c.time),current:{temperature:c.temperature_2m,feelsLike:c.apparent_temperature,humidity:c.relative_humidity_2m,wind:c.wind_speed_10m,code:c.weather_code,day:daylight(c.is_day)},hours,days});
 }catch{return null;}
}
export async function fetchForecast(location:WeatherLocation,transport:typeof fetch,clock:()=>number,requested:AbortSignal):Promise<Weather|null>{
 try{
  const url=forecastUrl(location),signal=AbortSignal.any([requested,AbortSignal.timeout(TIMEOUT)]);
  // Fixed request: nothing from the browser is forwarded, so no address, cookie,
  // identity or referrer. Same options as the reviewed news feed request.
  const response=await transport(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'application/json'},signal});
  if(response.status!==200||response.redirected||response.url!==url||!response.body||response.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'){void response.body?.cancel().catch(()=>{});return null;}
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES||signal.aborted)return null;text+=decoder.decode(value,{stream:true});}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return readForecast(JSON.parse(text+decoder.decode()),location.label,clock());
 }catch{return null;}
}
