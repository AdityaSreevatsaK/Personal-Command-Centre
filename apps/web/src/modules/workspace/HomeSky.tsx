import React,{useEffect,useLayoutEffect,useRef,useSyncExternalStore} from 'react';
import {bannerWeather,type Weather} from '../../../../../packages/shared-core/weather';
import {snowVisible,subscribeSnow} from '../snow/snow-choice';
import type {WeatherClient} from '../weather/weather-client';
import type {Reading,Store} from './resilient-read';
import {clockLabel,tithiAt,tithiUntil,type Sky} from './sky-model';
import {createSkyScene,type BannerScene} from './sky-scene';
const unread:Reading<Weather>=Object.freeze({data:null,pending:false,failure:null}),idle=()=>()=>{};
// Decorative only: the greeting, clock, sun time and weather are ordinary text beside it. The scenery is
// drawn outside React by sky-scene.ts. The weather is the reading the card already holds in memory, so
// moving between pages opens with it, and it is never stored.
export function SkyScene({now,still,weather,onPreview}:{now:number;still:boolean;weather?:WeatherClient|undefined;onPreview:(minute:number|null)=>void}){
 const {data}=useSyncExternalStore(weather?.subscribe??idle,weather?.getSnapshot??(()=>unread)),name=bannerWeather(data,now),snow=useSyncExternalStore(subscribeSnow,snowVisible);
 const host=useRef<HTMLDivElement>(null),handle=useRef<HTMLDivElement>(null),scene=useRef<BannerScene|null>(null),known=useRef(data!==null);
 useLayoutEffect(()=>{
  const element=host.current,banner=element?.parentElement;if(!element||!banner||!handle.current)return;
  const made=createSkyScene({banner,host:element,handle:handle.current,now,weather:name,still,onPreview});scene.current=made;
  return()=>{scene.current=null;made.destroy();};
 },[]);
 useEffect(()=>{scene.current?.time(now);},[now]);
 useEffect(()=>{scene.current?.still(still);},[still]);
 useEffect(()=>{scene.current?.snow(snow);},[snow]);
 // The first reading changes the sky once, softly. Later ones wait until the banner is out of sight.
 useEffect(()=>{scene.current?.weather(name,!known.current);if(data)known.current=true;},[name,data]);
 return <><div ref={host} className="sky-scene" aria-hidden="true"/>
  <div ref={handle} className="sky-handle" role="slider" tabIndex={0} aria-label="Preview the time of day" aria-valuemin={0} aria-valuemax={1439} aria-valuenow={0} aria-describedby="sky-handle-help"/>
  <span id="sky-handle-help" className="home-hidden">Drag, or use the arrow keys, to see the view at another time. Escape returns to now.</span></>;
}
// The clock says plainly when it is not telling the real time. Both second lines share one place, and the
// box is as wide as the longest time, so neither the hour nor a preview moves the note beside it. It
// listens on its own, so a drag does not redraw the whole page.
export function HomeClock({sky,preview}:{sky:Sky;preview:Store<number|null>}){
 const minute=useSyncExternalStore(preview.subscribe,preview.getSnapshot),line=<>{sky.next.kind} in Bengaluru at {clockLabel(sky.next.minute)}</>;
 return <div className="home-clock" data-preview={minute!==null}><strong>{clockLabel(minute??sky.minute)}</strong><span>{minute===null?line:<><i>{line}</i><b>Preview, not the time now</b></>}</span></div>;
}
// The lunar day now, also while another time is previewed: the drawn moon keeps today's shape too.
export function HomeTithi({now}:{now:number}){
 const tithi=tithiAt(now),english=tithi.english+', '+tithiUntil(tithi,now);
 return <p className="home-tithi" title={english}><span lang="kn">{tithi.name}</span><span className="home-hidden">, {english}</span></p>;
}
