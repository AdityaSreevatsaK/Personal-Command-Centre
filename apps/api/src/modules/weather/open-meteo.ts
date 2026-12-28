import {decodeAirQuality,decodeWeather,degrees,istDate,type AirQuality,type Weather} from '../../../../../packages/shared-core/weather';
import type {WeatherLocation} from './weather-location';
// Open-Meteo free API: non-commercial use, no key, CC BY 4.0 with a visible link.
// The air quality feed is modelled by CAMS and needs its own visible credit.
const ENDPOINT='https://api.open-meteo.com/v1/forecast',AIR_ENDPOINT='https://air-quality-api.open-meteo.com/v1/air-quality',TIMEOUT=4000,MAX_BYTES=16384;
// Air is an extra, so it gets less time than the forecast it travels with.
const AIR_TIMEOUT=1500,REJECTED=Symbol('rejected');
const HOUR=3600,DAY=86400,IST=19800,DAYS=3;
// Every hour of every forecast day, for high and low times; the strip shows the next 24.
const HOURS=DAYS*24,AHEAD=24;
const CURRENT=['temperature_2m','apparent_temperature','relative_humidity_2m','wind_speed_10m','weather_code','is_day'] as const;
const HOURLY=['temperature_2m','precipitation_probability','weather_code','is_day'] as const;
const DAILY=['temperature_2m_max','temperature_2m_min','precipitation_probability_max','weather_code'] as const;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
// `uv: false` is the request as it was before UV, kept in case the provider rejects the newer one.
export function forecastUrl({latitude,longitude}:WeatherLocation,uv=true):string{
 return ENDPOINT+'?'+new URLSearchParams({latitude:String(latitude),longitude:String(longitude),current:[...CURRENT,...(uv?['uv_index']:[])].join(','),hourly:HOURLY.join(','),daily:[...DAILY,...(uv?['uv_index_max']:[])].join(','),timezone:'Asia/Kolkata',timeformat:'unixtime',temperature_unit:'celsius',wind_speed_unit:'kmh',forecast_days:String(DAYS)});
}
export function airQualityUrl({latitude,longitude}:WeatherLocation):string{
 return AIR_ENDPOINT+'?'+new URLSearchParams({latitude:String(latitude),longitude:String(longitude),current:'us_aqi,pm2_5,pm10',timezone:'Asia/Kolkata',timeformat:'unixtime'});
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
// UV and air are extras: a missing or odd value is left out, never fails the forecast.
const optional=(v:unknown,max:number)=>typeof v==='number'&&v>=0&&v<=max?v:null;
export function readAirQuality(x:unknown,now:number):AirQuality|null{
 if(!object(x)||x.utc_offset_seconds!==IST||!object(x.current))return null;
 const c=x.current;
 if(!Number.isSafeInteger(c.time)||Math.abs(now/1000-Number(c.time))>2*HOUR)return null;
 return decodeAirQuality({observedAt:iso(c.time),usAqi:c.us_aqi,pm25:optional(c.pm2_5,5000),pm10:optional(c.pm10,5000)});
}
// The warmest and coolest hour of one IST day, so each temperature and its time
// come from the same reading. Equal readings keep the earliest hour. A day with a
// missing or odd hour gives nothing, and the daily figures are shown without times.
function range(hourly:readonly Record<string,unknown>[],date:string){
 const day=hourly.flatMap(h=>{const at=Number(h.time)*1000,t=h.temperature_2m;return istDate(at)===date&&degrees(t)?[{at,t}]:[];});
 if(day.length!==24)return null;
 const high=day.reduce((best,h)=>h.t>best.t?h:best),low=day.reduce((best,h)=>h.t<best.t?h:best);
 return {high:high.t,low:low.t,highAt:new Date(high.at).toISOString(),lowAt:new Date(low.at).toISOString()};
}
export function readForecast(x:unknown,label:string,now:number):Weather|null{
 try{
  if(!object(x)||x.utc_offset_seconds!==IST||!object(x.current)||!object(x.current_units)||x.current_units.temperature_2m!=='°C'||x.current_units.wind_speed_10m!=='km/h')return null;
  const c=x.current,hourly=rows(x.hourly,HOURLY,HOURS,HOUR),daily=rows(x.daily,DAILY,DAYS,DAY);
  if(!hourly||!daily||!Number.isSafeInteger(c.time)||Math.abs(now/1000-Number(c.time))>2*HOUR)return null;
  const since=Number(c.time)-Number(hourly[0]?.time);
  if(since<-2*HOUR||since>=HOURS*HOUR)return null;
  const first=Math.max(0,Math.floor(since/HOUR)),ahead=hourly.slice(first,first+AHEAD+1);
  // The feed gives each hour the chance for the hour before it. Take the next
  // row's value so that "4 pm" describes 4 to 5 pm; one more row is read for the last.
  const hours=ahead.slice(0,-1).map((h,i)=>({at:iso(h.time),temperature:h.temperature_2m,rain:ahead[i+1]?.precipitation_probability,code:h.weather_code,day:daylight(h.is_day)}));
  const peaks:unknown=object(x.daily)?x.daily.uv_index_max:null;
  const days=daily.map((d,i)=>{
   const date=istDate(Number(d.time)*1000);
   return {date,...(range(hourly,date)??{high:d.temperature_2m_max,low:d.temperature_2m_min}),rain:d.precipitation_probability_max,code:d.weather_code,uv:optional(Array.isArray(peaks)&&peaks.length===DAYS?peaks[i]:null,25)};
  });
  return decodeWeather({label,observedAt:iso(c.time),current:{temperature:c.temperature_2m,feelsLike:c.apparent_temperature,humidity:c.relative_humidity_2m,wind:c.wind_speed_10m,code:c.weather_code,day:daylight(c.is_day),uv:optional(c.uv_index,25)},hours,days,air:null});
 }catch{return null;}
}
// Fixed request: nothing from the browser is forwarded, so no address, cookie,
// identity or referrer. Same options as the reviewed news feed request.
async function fetchJson(url:string,transport:typeof fetch,signal:AbortSignal):Promise<unknown>{
 try{
  const response=await transport(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'application/json'},signal});
  if(response.status!==200||response.redirected||response.url!==url||!response.body||response.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'){void response.body?.cancel().catch(()=>{});return response.status===400?REJECTED:null;}
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES||signal.aborted)return null;text+=decoder.decode(value,{stream:true});}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return JSON.parse(text+decoder.decode());
 }catch{return null;}
}
export async function fetchForecast(location:WeatherLocation,transport:typeof fetch,clock:()=>number,requested:AbortSignal):Promise<Weather|null>{
 const signal=AbortSignal.any([requested,AbortSignal.timeout(TIMEOUT)]);
 const air=fetchJson(airQualityUrl(location),transport,AbortSignal.any([requested,AbortSignal.timeout(AIR_TIMEOUT)]));
 let forecast=await fetchJson(forecastUrl(location),transport,signal);
 if(forecast===REJECTED)forecast=await fetchJson(forecastUrl(location,false),transport,signal);
 const weather=readForecast(forecast,location.label,clock()),quality=readAirQuality(await air,clock());
 return weather&&{...weather,air:quality};
}
