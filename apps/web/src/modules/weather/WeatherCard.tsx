import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {airQualityBand,daysAhead,hourLabel,hoursAhead,umbrellaAdvice,uvBand,weatherCondition,weatherOutlook,type Umbrella,type Weather,type WeatherDay} from '../../../../../packages/shared-core/weather';
import {formatPlannerTime} from '../productivity/planner-presentation';
import {failureReason,staleNotice,type Reading} from '../workspace/resilient-read';
import {createWeatherClient} from './weather-client';
import './weather.css';
const OLD=45*60000;
const degrees=(value:number)=>Math.round(value)+'°';
const percent=(value:number|null)=>value===null?'–':Math.round(value)+'%';
const weekday=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long'});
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
function Day({day,index}:{day:WeatherDay;index:number}){
 return <li><WeatherIcon code={day.code} day/><div><strong>{index===0?'Today':index===1?'Tomorrow':weekday.format(new Date(day.date+'T00:00:00Z'))}</strong><span className="weather-hidden">{weatherCondition(day.code).text}, </span><small>Rain {percent(day.rain)}</small></div>
  <p className="weather-range"><Extreme name="High" value={day.high} at={day.highAt}/> <Extreme name="Low" value={day.low} at={day.lowAt}/></p></li>;
}
function Forecast({weather,now}:{weather:Weather;now:number}){
 const {current}=weather,hours=hoursAhead(weather,now,8),days=daysAhead(weather,now);
 return <div className="weather-body">
  <div className="weather-now"><WeatherIcon code={current.code} day={current.day}/><p className="weather-temperature">{degrees(current.temperature)}<span className="weather-hidden"> Celsius</span></p>
   <div><p className="weather-condition">{weatherCondition(current.code).text}</p><p>Feels like {degrees(current.feelsLike)} · Humidity {percent(current.humidity)} · Wind {Math.round(current.wind)} km/h</p><p className="weather-outlook">{weatherOutlook(weather,now)}</p></div></div>
  {hours.length>0&&<ol className="weather-hours" aria-label="Next hours">{hours.map((h,i)=><li key={h.at}><span>{i===0?'Now':hourLabel(h.at)}</span><WeatherIcon code={h.code} day={h.day}/><span className="weather-hidden">{weatherCondition(h.code).text}, </span><strong>{degrees(h.temperature)}</strong><small><span className="weather-hidden">rain </span>{percent(h.rain)}</small></li>)}</ol>}
  {days.length>0&&<ul className="weather-days" aria-label="Three-day outlook">{days.map((d,i)=><Day key={d.date} day={d} index={i}/>)}</ul>}
  {days.some(d=>d.highAt)&&<small className="weather-times">High and low are for the whole day, with their expected hours in IST.</small>}
 </div>;
}
const UMBRELLA:Readonly<Record<Umbrella,string>>={take:'Carry an umbrella',maybe:'An umbrella may help',no:'No umbrella needed',unknown:'Rain chances not available'};
const OLD_AIR=3*3600000;
// Not yet on the homepage. The credit travels with the readings it covers.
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
// Stateless view, so previews can show every state without a request.
export function WeatherPanel({reading,now,retry}:{reading:Reading<Weather>;now:number;retry:()=>void}){
 const {data,pending,failure}=reading,asOf=data?formatPlannerTime(data.observedAt):'';
 const old=data!==null&&now-Date.parse(data.observedAt)>=OLD;
 const status=!data?(pending?(failure?'Still trying to reach the weather service…':'Checking the weather…'):'The weather couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.'):failure?staleNotice(reading,asOf):(old?'Older reading · ':'Updated ')+asOf;
 return <section className="weather-card" aria-label="Weather" data-weather={!data?(pending?'loading':'unavailable'):failure||old?'stale':'ready'}>
  <header><h3>{data?data.label:'Weather'}</h3><small role="status">{status}</small></header>
  {data?<Forecast weather={data} now={now}/>:pending&&<div className="weather-waiting" aria-hidden="true"/>}
  {!pending&&failure&&<button type="button" onClick={retry}>Try again</button>}
  <footer><a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo.com</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>, rounded</footer>
 </section>;
}
// Self-contained: loads after the page has drawn and keeps its data only while mounted.
export function WeatherCard(){
 const [client]=useState(()=>createWeatherClient()),[now,setNow]=useState(Date.now),reading=useSyncExternalStore(client.subscribe,client.getSnapshot);
 useEffect(()=>{
  const tick=()=>{setNow(Date.now());if(document.visibilityState==='visible')client.open();};
  client.open();const timer=setInterval(tick,60000);document.addEventListener('visibilitychange',tick);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);client.close();};
 },[client]);
 return <WeatherPanel reading={reading} now={now} retry={client.load}/>;
}
