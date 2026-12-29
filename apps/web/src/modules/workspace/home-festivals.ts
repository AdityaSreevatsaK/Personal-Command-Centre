import {useEffect,useMemo,useSyncExternalStore} from 'react';
import {useWorthSaying} from '../../core/use-worth-saying';
import {nothingHidden} from '../intelligence/hidden-festivals';
import {homepageFestivals} from '../intelligence/festival-year-model';
import type {Festival,View} from '../intelligence/public-intelligence-model';
import {upcomingFestivals,type UpcomingFestival} from './home-briefing';
import {QUIET_MS} from './home-loading';
import type {PublicNews} from './public-news';
const idle=()=>()=>{},none=()=>nothingHidden;
export type HomeFestivals=Readonly<{waiting:boolean;rows:readonly Festival[];upcoming:readonly UpcomingFestival[];allHidden:boolean}>;
// The festivals the homepage may name. None is named before it is known which are hidden, so a
// hidden one never flashes up. A slow or failed answer holds nothing back for longer than this.
export function useHomeFestivals(briefing:PublicNews|undefined,view:View|null,today:string):HomeFestivals{
 const port=briefing?.hiddenFestivals,{state,hidden}=useSyncExternalStore(port?.subscribe??idle,port?.getSnapshot??none);
 useEffect(()=>port?.load(),[port]);
 const answered=state!=='loading'&&state!=='retrying',slow=useWorthSaying(answered,false,QUIET_MS),waiting=!answered&&!slow;
 return useMemo(()=>{
  if(!view||waiting)return {waiting,rows:[],upcoming:[],allHidden:false};
  // The card shows the first three.
  const noon=Date.parse(today+'T12:00:00+05:30'),upcoming=upcomingFestivals(view,noon,3,hidden);
  return {waiting,rows:homepageFestivals(view.calendar.data??[],hidden),upcoming,allHidden:upcoming.length===0&&upcomingFestivals(view,noon,1).length>0};
 },[view,waiting,hidden,today]);
}
