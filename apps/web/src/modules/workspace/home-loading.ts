import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {useWorthSaying} from '../../core/use-worth-saying';
import type {Reading} from './resilient-read';
// The first automatic retry starts after two seconds, so one failed read usually recovers unseen.
export const QUIET_MS=3000;
// True once a failed read is worth mentioning. One that timed out has already kept the page
// waiting long enough, so it is mentioned at once.
export function useTroubled({pending,failure}:Reading<unknown>):boolean{
 return useWorthSaying(!pending&&!failure,!pending&&failure!==null,failure===null?null:failure==='timeout'?0:QUIET_MS);
}
// Card heights only, kept for this browser tab and used only at the same window width.
const heightKey=(card:string)=>'pcc.home.height.'+card;
function keptHeight(card:string):number|null{
 try{const [width,height]=(sessionStorage.getItem(heightKey(card))??'').split('x').map(Number);return width===innerWidth&&height&&height>0&&height<5000?height:null;}catch{return null;}
}
function keepHeight(card:string,height:number){try{sessionStorage.setItem(heightKey(card),innerWidth+'x'+height);}catch{/* layout only */}}
// Without its content, a card holds the height it had when last finished, so the content
// arrives without moving the page. A first visit falls back to home-loading.css.
export function useSteadyHeight<T extends HTMLElement=HTMLElement>(card:string,holding:boolean,finished:boolean){
 const ref=useRef<T>(null),[kept]=useState(()=>keptHeight(card));
 useEffect(()=>{const height=ref.current?.offsetHeight;if(finished&&height)keepHeight(card,height);});
 const style:CSSProperties|undefined=holding&&kept?{minHeight:kept}:undefined;
 return {ref,hold:{'data-hold':!holding?undefined:kept?'kept':'default',style}};
}
