import React,{useEffect,useLayoutEffect,useRef,useSyncExternalStore} from 'react';
import {bannerWeather,type Weather} from '../../../../../packages/shared-core/weather';
import type {Reading,Store} from './resilient-read';
import {createSkyScene,type BannerScene} from './sky-scene';
export type SkyWeather=Store<Reading<Weather>>;
const unread:Reading<Weather>=Object.freeze({data:null,pending:false,failure:null}),idle=()=>()=>{};
// Decorative only: the greeting, clock, sun time and weather are ordinary text beside it. The scenery is
// drawn outside React by sky-scene.ts. The weather is the reading the card already holds in memory, so
// moving between pages opens with it, and it is never stored.
export function SkyScene({now,still,weather}:{now:number;still:boolean;weather?:SkyWeather|undefined}){
 const {data}=useSyncExternalStore(weather?.subscribe??idle,weather?.getSnapshot??(()=>unread)),name=bannerWeather(data,now);
 const host=useRef<HTMLDivElement>(null),scene=useRef<BannerScene|null>(null),known=useRef(data!==null);
 useLayoutEffect(()=>{
  const element=host.current,banner=element?.parentElement;if(!element||!banner)return;
  const made=createSkyScene({banner,host:element,now,weather:name,still});scene.current=made;
  return()=>{scene.current=null;made.destroy();};
 },[]);
 useEffect(()=>{scene.current?.time(now);},[now]);
 useEffect(()=>{scene.current?.still(still);},[still]);
 // The first reading changes the sky once, softly. Later ones wait until the banner is out of sight.
 useEffect(()=>{scene.current?.weather(name,!known.current);if(data)known.current=true;},[name,data]);
 return <div ref={host} className="sky-scene" aria-hidden="true"/>;
}
