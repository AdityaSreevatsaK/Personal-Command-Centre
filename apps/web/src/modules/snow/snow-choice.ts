import {snowShown} from '../../../../../packages/shared-core/snow-season';
// A device choice, like the theme palette and the homepage banner.
const snowKey='pcc.appearance.snow.v1',listeners=new Set<()=>void>();
function stored():string|null{try{return localStorage.getItem(snowKey);}catch{return null;}}
// Kept here as well, so the choice still works for this visit when storage is unavailable.
let choice=stored();
export const snowChosen=()=>choice!=='off';
export const snowVisible=()=>snowShown(Date.now(),choice);
export function chooseSnow(on:boolean){
 choice=on?'on':'off';
 try{localStorage.setItem(snowKey,choice);}catch{/* appearance only */}
 for(const listener of [...listeners])listener();
}
// A page left open past the end of the season notices when it is next looked at.
export function subscribeSnow(listener:()=>void){
 listeners.add(listener);document.addEventListener('visibilitychange',listener);
 return()=>{listeners.delete(listener);document.removeEventListener('visibilitychange',listener);};
}
