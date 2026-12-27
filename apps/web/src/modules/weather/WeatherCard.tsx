import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {airQualityBand,daysAhead,hourLabel,hoursAhead,istDate,umbrellaAdvice,uvBand,weatherCondition,weatherOutlook,type Umbrella,type Weather,type WeatherDay} from '../../../../../packages/shared-core/weather';
import {formatPlannerTime} from '../productivity/planner-presentation';
import type {Reading} from '../workspace/resilient-read';
import {useWorthSaying} from '../../core/use-worth-saying';
import {weatherStatus,type WeatherClient} from './weather-client';
import {workspaceHref} from '../workspace/workspace-navigation';
import './weather.css';
const OLD=45*60000;
// How long a first load, or a retry after a failure, may stay unmentioned.
const QUIET_LOAD_MS=5000,QUIET_RETRY_MS=3000;
const degrees=(value:number)=>Math.round(value)+'°';
const percent=(value:number|null)=>value===null?'–':Math.round(value)+'%';
const CLOUD='M15 38a8 8 0 0 1 1-15.9a11 11 0 0 1 21-1.6a8.8 8.8 0 0 1-1 17.5Z';
const DROPS={drizzle:'M20 42v2M27 42v2M34 42v2',rain:'M19 41l-2 5M27 41l-2 5M35 41l-2 5',thunder:'M28 36l-5 6h6l-4 6',snow:'M19 43h.01M27 45h.01M35 43h.01',fog:'M14 42h24M18 46h16'} as const;
// Decorative: the condition is always written beside the icon or for readers.
function WeatherIcon({code,day}:{code:number;day:boolean}){
 const {sky}=weatherCondition(code),open=sky==='clear',peek=open||sky==='partly';
 return <svg className="weather-icon" aria-hidden="true" viewBox="0 0 48 50">
  {peek&&(day?<g className="weather-sun" transform={open?'translate(24 25)':'translate(33 17) scale(.72)'}><circle r="9"/><path d="M0-15v-4M0 15v4M-15 0h-4M15 0h4M-10.6-10.6l-2.8-2.8M10.6 10.6l2.8 2.8M-10.6 10.6l-2.8 2.8M10.6-10.6l2.8-2.8"/></g>:<path className="weather-moon" transform={open?'translate(24 25)':'translate(34 16) scale(.7)'} d="M4-15a15 15 0 1 0 11 19a12 12 0 0 1-11-19Z"/>)}
  {!open&&<path className="weather-cloud" d={CLOUD}/>}
  {sky!=='clear'&&sky!=='partly'&&sky!=='cloud'&&<path className="weather-fall" data-sky={sky} d={DROPS[sky]}/>}
 </svg>;
}
function Extreme({name,value,at}:{name:'High'|'Low';value:number;at:string|undefined}){
 return <span><span>{name}</span> <strong>{degrees(value)}</strong>{at&&<> <time dateTime={at}><span className="weather-hidden">at </span>{hourLabel(at)}</time></>}</span>;
}
// The day's own rain chance is left out when the sentence already says none is expected.
function Today({day,dry}:{day:WeatherDay;dry:boolean}){
 return <p className="weather-today"><span>Today<span className="weather-hidden">’s high/low</span></span> <Extreme name="High" value={day.high} at={day.highAt}/> <Extreme name="Low" value={day.low} at={day.lowAt}/>{!dry&&day.rain!==null&&<> <span>Rain {percent(day.rain)}</span></>}</p>;
}
function Forecast({weather,now,count=8}:{weather:Weather;now:number;count?:number}){
 const {current}=weather,hours=hoursAhead(weather,now,count),outlook=weatherOutlook(weather,now);
 // Matched by date, so an older reading never passes another day off as today.
 const today=weather.days.find(d=>d.date===istDate(now));
 return <div className="weather-body">
  <div className="weather-now"><WeatherIcon code={current.code} day={current.day}/><p className="weather-temperature">{degrees(current.temperature)}<span className="weather-hidden"> Celsius</span></p>
   {today&&<Today day={today} dry={outlook.startsWith('No rain expected')}/>}
   <div><p className="weather-condition">{weatherCondition(current.code).text}</p><p>Feels like {degrees(current.feelsLike)} · Humidity {percent(current.humidity)} · Wind {Math.round(current.wind)} km/h</p><p className="weather-outlook">{outlook}</p></div></div>
  {hours.length>0&&<ol className="weather-hours" aria-label="Next hours" style={{'--hours-half':Math.ceil(hours.length/2)} as React.CSSProperties}>{hours.map((h,i)=><li key={h.at}><span>{i===0?'Now':hourLabel(h.at)}</span><WeatherIcon code={h.code} day={h.day}/><span className="weather-hidden">{weatherCondition(h.code).text}, </span><strong>{degrees(h.temperature)}</strong><small><span className="weather-hidden">rain </span>{percent(h.rain)}</small></li>)}</ol>}
 </div>;
}
const UMBRELLA:Readonly<Record<Umbrella,string>>={take:'Carry an umbrella',maybe:'An umbrella may help',no:'No umbrella needed',unknown:'Rain chances not available'};
const OLD_AIR=3*3600000;
// Shown on the weather page. The credit travels with the readings it covers.
export function AirSummary({weather,now}:{weather:Weather;now:number}){
 const air=weather.air&&now-Date.parse(weather.air.observedAt)<OLD_AIR?weather.air:null,{uv}=weather.current;
 const today=daysAhead(weather,now)[0],peak=today?.date===new Date(now+330*60000).toISOString().slice(0,10)?today.uv:null;
 return <div className="weather-air">
  <p>{air?'Air quality (US AQI) '+Math.round(air.usAqi)+', '+airQualityBand(air.usAqi).toLowerCase():'Air quality not available'}</p>
  <p>{uv===null?'UV not available':'UV '+Math.round(uv)+', '+uvBand(uv).toLowerCase()}{peak===null?'':' · today’s peak '+Math.round(peak)}</p>
  <p>{UMBRELLA[umbrellaAdvice(weather,now)]}</p>
  <small><a href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noopener noreferrer">Air quality and UV by Open-Meteo.com, using Copernicus (CAMS) air data</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></small>
 </div>;
}
const weekday=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'});
// Every forecast day with its high and low, and the hour each is expected.
function Days({weather,now}:{weather:Weather;now:number}){
 const today=istDate(now);
 return <ul className="weather-days" aria-label="Forecast by day">{daysAhead(weather,now).map(day=><li key={day.date}><strong>{day.date===today?'Today':weekday.format(new Date(day.date+'T00:00:00Z'))}</strong><span><WeatherIcon code={day.code} day/>{weatherCondition(day.code).text}</span><Extreme name="High" value={day.high} at={day.highAt}/><Extreme name="Low" value={day.low} at={day.lowAt}/><span>Rain {percent(day.rain)}</span></li>)}</ul>;
}
// Stateless view, so previews can show every state without a request. `detail` is the weather page.
// `troubled` puts a problem into words; `lost` means loading gave up with nothing to show.
export function WeatherPanel({reading,now,retry,troubled,lost,detail=false}:{reading:Reading<Weather>;now:number;retry:()=>void;troubled:boolean;lost:boolean;detail?:boolean}){
 const {data,pending,failure}=reading,asOf=data?formatPlannerTime(data.observedAt):'';
 const old=data!==null&&now-Date.parse(data.observedAt)>=OLD;
 const again=!pending&&failure&&<button type="button" onClick={retry}>Try again</button>;
 // Blank on screen until the place is known, but the link always has a name.
 const title=data?data.label:troubled?'Weather':<><span className="weather-hidden">Weather</span>{'\u00a0'}</>;
 return <section className={'weather-card '+(detail?'weather-page':'home-hit-panel')} aria-label="Weather" data-weather={!data?(lost?'unavailable':'loading'):troubled||old?'stale':'ready'}>
  <header><h3>{detail?title:<a className="home-stretch" href={workspaceHref('weather')!}>{title}</a>}</h3><small role="status">{weatherStatus(reading,{troubled,old,asOf})}</small></header>
  {data?<Forecast weather={data} now={now} count={detail?24:8}/>:<div className="weather-waiting">{again}</div>}
  {detail&&data&&<><Days weather={data} now={now}/><AirSummary weather={data} now={now}/></>}
  {data&&again}
  {/* Open-Meteo asks for a link beside its data wherever it is shown, so the homepage keeps the short one. */}
  <footer>{detail?<><a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo.com</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>, rounded</>:<a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" aria-label="Weather data by Open-Meteo.com">Open-Meteo.com</a>}</footer>
 </section>;
}
// Loads after the page has drawn. The workspace owns the client, so the last good
// reading survives page changes and is dropped with the session. It is never stored.
function LiveWeather({client,detail}:{client:WeatherClient;detail:boolean}){
 const [now,setNow]=useState(Date.now),reading=useSyncExternalStore(client.subscribe,client.getSnapshot);
 useEffect(()=>{
  const tick=()=>{setNow(Date.now());if(document.visibilityState==='visible')client.open();};
  client.open();const timer=setInterval(tick,60000);document.addEventListener('visibilitychange',tick);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);client.close();};
 },[client]);
 const {data,pending,failure}=reading,failed=!pending&&failure!==null;
 const troubled=useWorthSaying(!pending&&!failure,failed,failure===null?(data?null:QUIET_LOAD_MS):failure==='timeout'?0:QUIET_RETRY_MS);
 const lost=useWorthSaying(data!==null,failed,null);
 return <WeatherPanel reading={reading} now={now} retry={client.load} troubled={troubled} lost={lost} detail={detail}/>;
}
export const WeatherCard=({client}:{client:WeatherClient})=><LiveWeather client={client} detail={false}/>;
export const WeatherPage=({client}:{client:WeatherClient})=><LiveWeather client={client} detail/>;
