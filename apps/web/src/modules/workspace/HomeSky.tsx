import React,{useEffect,useLayoutEffect,useRef,useSyncExternalStore} from 'react';
import {bannerWeather,type Weather} from '../../../../../packages/shared-core/weather';
import type {Reading,Store} from './resilient-read';
import {clockLabel,type Sky} from './sky-model';
import {createSkyScene,type BannerScene} from './sky-scene';
export type SkyWeather=Store<Reading<Weather>>;
const unread:Reading<Weather>=Object.freeze({data:null,pending:false,failure:null}),idle=()=>()=>{};
// Decorative only: the greeting, clock, sun time and weather are ordinary text beside it. The scenery is
// drawn outside React by sky-scene.ts. The weather is the reading the card already holds in memory, so
// moving between pages opens with it, and it is never stored.
export function SkyScene({now,still,weather,onPreview}:{now:number;still:boolean;weather?:SkyWeather|undefined;onPreview:(minute:number|null)=>void}){
 const {data}=useSyncExternalStore(weather?.subscribe??idle,weather?.getSnapshot??(()=>unread)),name=bannerWeather(data,now);
 const host=useRef<HTMLDivElement>(null),handle=useRef<HTMLDivElement>(null),scene=useRef<BannerScene|null>(null),known=useRef(data!==null);
 useLayoutEffect(()=>{
  const element=host.current,banner=element?.parentElement;if(!element||!banner||!handle.current)return;
  const made=createSkyScene({banner,host:element,handle:handle.current,now,weather:name,still,onPreview});scene.current=made;
  return()=>{scene.current=null;made.destroy();};
 },[]);
 useEffect(()=>{scene.current?.time(now);},[now]);
 useEffect(()=>{scene.current?.still(still);},[still]);
 // The first reading changes the sky once, softly. Later ones wait until the banner is out of sight.
 useEffect(()=>{scene.current?.weather(name,!known.current);if(data)known.current=true;},[name,data]);
 return <><div ref={host} className="sky-scene" aria-hidden="true"/>
  <div ref={handle} className="sky-handle" role="slider" tabIndex={0} aria-label="Preview the time of day" aria-valuemin={0} aria-valuemax={1439} aria-valuenow={0} aria-describedby="sky-handle-help"/>
  <span id="sky-handle-help" className="home-hidden">Drag, or use the arrow keys, to see the view at another time. Escape returns to now.</span></>;
}
// The clock says plainly when it is not telling the real time, and its box keeps its width meanwhile, so
// the note beside it does not move. It listens on its own, so a drag does not redraw the whole page.
export function HomeClock({sky,preview}:{sky:Sky;preview:Store<number|null>}){
 const minute=useSyncExternalStore(preview.subscribe,preview.getSnapshot),box=useRef<HTMLDivElement>(null),width=useRef<number|null>(null);
 useLayoutEffect(()=>{if(minute===null)width.current=box.current?.getBoundingClientRect().width??null;});
 return <div ref={box} className="home-clock" data-preview={minute!==null} style={minute!==null&&width.current!==null?{width:width.current}:undefined}><strong>{clockLabel(minute??sky.minute)}</strong><span>{minute!==null?'Preview, not the time now':<>{sky.next.kind} in Bengaluru at {clockLabel(sky.next.minute)}</>}</span></div>;
}
