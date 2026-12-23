import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {airQualityBand,daysAhead,hourLabel,hoursAhead,umbrellaAdvice,uvBand,weatherCondition,weatherOutlook,type Umbrella,type Weather,type WeatherDay} from '../../../../../packages/shared-core/weather';
import {formatPlannerTime} from '../productivity/planner-presentation';
import {failureReason,staleNotice,type Reading} from '../workspace/resilient-read';
import type {WeatherClient} from './weather-client';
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
function Day({day,index}:{day:WeatherDay;index:number}){
 return <li><WeatherIcon code={day.code} day/><div><strong>{index===0?'Today':index===1?'Tomorrow':weekday.format(new Date(day.date+'T00:00:00Z'))}</strong><span className="weather-hidden">{weatherCondition(day.code).text}, </span>
  <p><span className="weather-hidden">high </span>{degrees(day.high)} <span className="weather-low"><span className="weather-hidden">low </span>{degrees(day.low)}</span></p><small>Rain {percent(day.rain)}</small></div></li>;
}
function Forecast({weather,now}:{weather:Weather;now:number}){
 const {current}=weather,hours=hoursAhead(weather,now,8),days=daysAhead(weather,now);
 return <div className="weather-body">
  <div className="weather-now"><WeatherIcon code={current.code} day={current.day}/><p className="weather-temperature">{degrees(current.temperature)}<span className="weather-hidden"> Celsius</span></p>
   <div><p className="weather-condition">{weatherCondition(current.code).text}</p><p>Feels like {degrees(current.feelsLike)} · Humidity {percent(current.humidity)} · Wind {Math.round(current.wind)} km/h</p><p className="weather-outlook">{weatherOutlook(weather,now)}</p></div></div>
  {hours.length>0&&<ol className="weather-hours" aria-label="Next hours">{hours.map((h,i)=><li key={h.at}><span>{i===0?'Now':hourLabel(h.at)}</span><WeatherIcon code={h.code} day={h.day}/><span className="weather-hidden">{weatherCondition(h.code).text}, </span><strong>{degrees(h.temperature)}</strong><small><span className="weather-hidden">rain </span>{percent(h.rain)}</small></li>)}</ol>}
  {days.length>0&&<ul className="weather-days" aria-label="Three-day outlook">{days.map((d,i)=><Day key={d.date} day={d} index={i}/>)}</ul>}
 </div>;
}
const UMBRELLA:Readonly<Record<Umbrella,string>>={take:'Carry an umbrella',maybe:'Umbrella may help',no:'No umbrella',unknown:'Not available'};
const OLD_AIR=3*3600000;
function Meter({name,value,note,level}:{name:string;value:string;note:string;level:number|null}){
 return <div className="weather-meter"><small>{name}</small><strong>{value}</strong><b>{note}</b>{level!==null&&<div className="weather-scale" aria-hidden="true"><span style={{left:Math.min(100,Math.max(0,level))+'%'}}/></div>}</div>;
}
// Air, UV and rain before stepping out. The credit travels with the readings it covers.
export function AirTile({reading,now}:{reading:Reading<Weather>;now:number}){
 const weather=reading.data&&now-Date.parse(reading.data.observedAt)<OLD_AIR?reading.data:null;
 const air=weather?.air&&now-Date.parse(weather.air.observedAt)<OLD_AIR?weather.air:null,uv=weather?.current.uv??null;
 const today=weather?daysAhead(weather,now)[0]:undefined,peak=today?.date===new Date(now+330*60000).toISOString().slice(0,10)?today.uv:null;
 const chances=weather?hoursAhead(weather,now,12).flatMap(h=>h.rain===null?[]:[h.rain]):[],rain=chances.length?Math.max(...chances):null;
 return <section className="home-panel home-air" aria-label="Air quality, UV and rain"><div className="home-card-heading"><h3>Before you step out</h3>{weather&&<small>{weather.label} · {formatPlannerTime(weather.observedAt)}</small>}</div>
  {!weather?<p role="status">{reading.pending?'Checking air quality, UV and rain…':'No recent readings for air quality, UV or rain.'}</p>:<>
   <div className="weather-meters">
    <Meter name="Air quality (US AQI)" value={air?String(Math.round(air.usAqi)):'–'} note={air?airQualityBand(air.usAqi):'Not available'} level={air?air.usAqi/3:null}/>
    <Meter name="UV index" value={uv===null?'–':String(Math.round(uv))} note={uv===null?'Not available':uvBand(uv)+(peak===null?'':' · peak '+Math.round(peak))} level={uv===null?null:uv/11*100}/>
    <Meter name="Rain, next 12 h" value={percent(rain)} note={UMBRELLA[umbrellaAdvice(weather,now)]} level={rain}/>
   </div>
   <p><small><a href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noopener noreferrer">Air quality and UV by Open-Meteo.com, using Copernicus (CAMS) air data</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></small></p>
  </>}
 </section>;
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
const noWeather:Reading<Weather>=Object.freeze({data:null,pending:false,failure:null}),idle=()=>()=>{};
// One client for the card, the air tile and the banner, so the forecast is read
// once. It loads after the page has drawn and keeps its data only while mounted.
export function useWeather(create:(()=>WeatherClient)|undefined,clock:()=>number=Date.now){
 const [client]=useState(()=>create?.()??null),[now,setNow]=useState(clock),reading=useSyncExternalStore(client?.subscribe??idle,client?.getSnapshot??(()=>noWeather));
 useEffect(()=>{
  if(!client)return;
  const tick=()=>{setNow(clock());if(document.visibilityState==='visible')client.open();};
  client.open();const timer=setInterval(tick,60000);document.addEventListener('visibilitychange',tick);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);client.close();};
 },[client]);
 return client?{reading,now,retry:client.load}:null;
}
