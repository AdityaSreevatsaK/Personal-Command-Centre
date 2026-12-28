import {createContext,useContext,useEffect,useRef} from 'react';
import type {RouteFocus} from './workspace-navigation';
// The view or selection the address asks a page to show. Set by the workspace layout.
export const RouteFocusContext=createContext<Readonly<{focus:RouteFocus|null;active:boolean}>>({focus:null,active:false});
export const useRouteFocus=()=>useContext(RouteFocusContext);
// A page that was visited stays mounted while another one is shown. It keeps the value it had, so that
// it reads changed records once when it is opened again, and not after every save made elsewhere.
export function useWhileShown<T>(newest:T):T{
 const {active}=useRouteFocus(),known=useRef(newest),value=active?newest:known.current;
 useEffect(()=>{known.current=value;},[value]);
 return value;
}
// Raised after the address changes in place; the browser raises nothing for that.
export const LOCATION_EVENT='pcc:location';
// Each selection is a history entry, so Back and Forward move between them.
// Choosing the current one again, or a correction, replaces the entry.
export function navigate(href:string,replace=false):void{
 const keep=replace||href===window.location.pathname&&!window.location.hash;
 window.history[keep?'replaceState':'pushState'](keep?window.history.state:null,'',href);
 window.dispatchEvent(new Event(LOCATION_EVENT));
}
