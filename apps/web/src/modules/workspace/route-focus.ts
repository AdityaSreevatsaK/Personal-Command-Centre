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
type Question=Readonly<{ask:(to:string)=>boolean;depth:unknown}>;
let question:Question|null=null;
const depth=():unknown=>(window.history.state as {pccDepth?:unknown}|null)?.pccDepth;
// Lets a view ask before it is left for another address, also by Back and Forward.
export function askBeforeLeaving(ask:Question['ask']):()=>void{
 const asked={ask,depth:depth()};question=asked;
 return()=>{if(question===asked)question=null;};
}
// The browser has already moved when it says so. No then goes back to where the view was, before
// anything else sees the move. Listeners run in the order they were added, so this one is added on loading.
if(typeof window!=='undefined')window.addEventListener('popstate',event=>{
 const there=depth();if(!question||typeof question.depth!=='number'||typeof there!=='number'||question.depth===there||question.ask(window.location.pathname))return;
 event.stopImmediatePropagation();window.history.go(question.depth-there);
});
// Each selection is a history entry, so Back and Forward move between them.
// Choosing the current one again, or a correction, replaces the entry.
export function navigate(href:string,replace=false):void{
 if(!replace&&question&&!question.ask(href))return;
 const keep=replace||href===window.location.pathname&&!window.location.hash;
 window.history[keep?'replaceState':'pushState'](keep?window.history.state:null,'',href);
 window.dispatchEvent(new Event(LOCATION_EVENT));
}
