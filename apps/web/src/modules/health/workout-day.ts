// Today in India, for what is dated today. A page can stay open past midnight, so the day it shows
// may be over. `still` is asked just before anything is saved: when the day has changed it says no,
// and the page is drawn again for the new day instead.
import {wellnessToday} from '../../../../api/src/modules/health/wellness';
import {createStore,type Store} from '../workspace/resilient-read';
export type Day=Store<string>&Readonly<{refresh():void;still(shown:string):boolean}>;
export function createDay(clock:()=>number=Date.now):Day{
 const {getSnapshot,subscribe,set}=createStore(wellnessToday(clock()));
 const refresh=()=>{const now=wellnessToday(clock());if(now!==getSnapshot())set(now);};
 return Object.freeze({getSnapshot,subscribe,refresh,still(shown:string){refresh();return getSnapshot()===shown;}});
}
