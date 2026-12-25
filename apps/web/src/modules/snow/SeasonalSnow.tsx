import {useEffect,useRef,useSyncExternalStore} from 'react';
import {isSnowSeason} from '../../../../../packages/shared-core/snow-season';
import {chooseSnow,snowChosen,snowVisible,subscribeSnow} from './snow-choice';
const quiet='(prefers-reduced-motion: reduce)';
function subscribeMotion(listener:()=>void){const query=window.matchMedia(quiet);query.addEventListener('change',listener);return()=>query.removeEventListener('change',listener);}
const prefersStill=()=>window.matchMedia(quiet).matches;
// Snow resting on the edges of cards and buttons. It lives in its own layer above the page,
// so it never changes the elements it rests on. The drawing code is fetched only when it will show.
export function SeasonalSnow(){
 const layer=useRef<HTMLDivElement>(null),visible=useSyncExternalStore(subscribeSnow,snowVisible),still=useSyncExternalStore(subscribeMotion,prefersStill);
 useEffect(()=>{
  const target=layer.current;if(!visible||!target)return;
  let gone=false,stop:(()=>void)|null=null;
  // Decoration only: if the file cannot be fetched there is simply no snow.
  import('./snow-layer').then(({startSnow})=>{if(!gone)stop=startSnow(target,still);}).catch(()=>{});
  return()=>{gone=true;stop?.();};
 },[visible,still]);
 return visible?<div ref={layer} className="pcc-snow" aria-hidden="true"/>:null;
}
export function SeasonalSnowChoice(){
 const on=useSyncExternalStore(subscribeSnow,snowChosen);
 if(!isSnowSeason(Date.now()))return null;
 return <fieldset><legend>Seasonal snow</legend><div className="ws-density-options">{[true,false].map(option=><button key={String(option)} type="button" aria-pressed={on===option} onClick={()=>chooseSnow(option)}>{option?'Snow on':'Snow off'}</button>)}</div></fieldset>;
}
