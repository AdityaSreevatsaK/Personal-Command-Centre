import {createContext,useContext} from 'react';
import type {RouteFocus} from './workspace-navigation';
// The view or selection the address asks a page to show. Set by the workspace layout.
export const RouteFocusContext=createContext<Readonly<{focus:RouteFocus|null;active:boolean}>>({focus:null,active:false});
export const useRouteFocus=()=>useContext(RouteFocusContext);
// Raised after the address changes in place; the browser raises nothing for that.
export const LOCATION_EVENT='pcc:location';
// Each selection is a history entry, so Back and Forward move between them.
// Choosing the current one again, or a correction, replaces the entry.
export function navigate(href:string,replace=false):void{
 const keep=replace||href===window.location.pathname&&!window.location.hash;
 window.history[keep?'replaceState':'pushState'](keep?window.history.state:null,'',href);
 window.dispatchEvent(new Event(LOCATION_EVENT));
}
