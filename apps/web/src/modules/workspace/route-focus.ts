import {createContext,useContext} from 'react';
import type {RouteFocus} from './workspace-navigation';
// The item or day the address asks a page to show. Set by the workspace layout.
export const RouteFocusContext=createContext<Readonly<{focus:RouteFocus|null;active:boolean}>>({focus:null,active:false});
export const useRouteFocus=()=>useContext(RouteFocusContext);
// Returns to the whole page in place, so Back still leads where the visitor came from.
export function clearRouteFocus(href:string):void{window.history.replaceState(window.history.state,'',href);window.dispatchEvent(new Event('hashchange'));}
