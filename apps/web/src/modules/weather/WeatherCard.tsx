import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {daysAhead,hourLabel,hoursAhead,weatherCondition,weatherOutlook,type Weather,type WeatherDay} from '../../../../../packages/shared-core/weather';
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
function DayRow({day,index,low,high}:{day:WeatherDay;index:number;low:number;high:number}){
 const span=Math.max(1,high-low),name=index===0?'Today':index===1?'Tomorrow':weekday.format(new Date(day.date+'T00:00:00Z'));
 return <li><strong>{name}</strong><WeatherIcon code={day.code} day/><span className="weather-day-text">{weatherCondition(day.code).text}<small>Rain {percent(day.rain)}</small></span>
  <span className="weather-range"><span><span className="weather-hidden">Low </span>{degrees(day.low)}</span><svg aria-hidden="true" viewBox="0 0 100 6" preserveAspectRatio="none"><rect width="100" height="6" rx="3"/><rect x={(day.low-low)/span*100} width={Math.max(4,(day.high-day.low)/span*100)} height="6" rx="3"/></svg><span><span className="weather-hidden">High </span>{degrees(day.high)}</span></span></li>;
}
function Forecast({weather,now}:{weather:Weather;now:number}){
 const {current}=weather,hours=hoursAhead(weather,now,8),days=daysAhead(weather,now),today=days[0];
 return <div className="weather-body">
  <div className="weather-now"><WeatherIcon code={current.code} day={current.day}/><p className="weather-temperature">{degrees(current.temperature)}<span className="weather-hidden"> Celsius</span></p>
   <div><p className="weather-condition">{weatherCondition(current.code).text}</p><p>Feels like {degrees(current.feelsLike)}{today&&<> · High {degrees(today.high)}, low {degrees(today.low)}</>}</p></div></div>
  <p className="weather-outlook">{weatherOutlook(weather,now)}</p>
  <dl className="weather-facts"><div><dt>Rain this hour</dt><dd>{percent(hours[0]?.rain??null)}</dd></div><div><dt>Humidity</dt><dd>{percent(current.humidity)}</dd></div><div><dt>Wind</dt><dd>{Math.round(current.wind)} km/h</dd></div></dl>
  {hours.length>0&&<ol className="weather-hours" aria-label="Next hours">{hours.map((h,i)=><li key={h.at}><span>{i===0?'Now':hourLabel(h.at)}</span><WeatherIcon code={h.code} day={h.day}/><span className="weather-hidden">{weatherCondition(h.code).text}, </span><strong>{degrees(h.temperature)}</strong><small><span className="weather-hidden">rain </span>{percent(h.rain)}</small></li>)}</ol>}
  {days.length>0&&<ul className="weather-days" aria-label="Three-day outlook">{days.map((d,i)=><DayRow key={d.date} day={d} index={i} low={Math.min(...days.map(x=>x.low))} high={Math.max(...days.map(x=>x.high))}/>)}</ul>}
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
