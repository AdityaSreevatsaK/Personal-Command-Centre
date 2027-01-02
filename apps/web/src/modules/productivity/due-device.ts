import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {DUE_KEY,dueClock,entryOf,type DueDevice,type DueNews} from './due-notices';
// The browser's part of due notices: its notifications, its tabs and its storage.
const CHOICE_KEY='pcc.due.browser.v1',SAVED_KEY='pcc.due.saved.v1',TURN='taiyou.due.turn',IN_VIEW='taiyou.due.in-view';
// unsupported: this browser has none for this page. blocked: only the browser's own settings can allow it.
export type BrowserNotices='unsupported'|'blocked'|'off'|'on';
const chosen=()=>{try{return localStorage.getItem(CHOICE_KEY)==='on';}catch{return false;}};
const choose=(on:boolean)=>{try{if(on)localStorage.setItem(CHOICE_KEY,'on');else localStorage.removeItem(CHOICE_KEY);return true;}catch{return false;}};
export function browserNotices():BrowserNotices{
 if(!('Notification' in window))return 'unsupported';
 return Notification.permission==='denied'?'blocked':Notification.permission==='granted'&&chosen()?'on':'off';
}
// Only ever called from a press on the setting. Browsers refuse the question otherwise, and rightly.
export async function setBrowserNotices(on:boolean):Promise<BrowserNotices>{
 if(!on)choose(false);else if('Notification' in window&&await Notification.requestPermission()==='granted')choose(true);
 return browserNotices();
}
const registration=()=>'serviceWorker' in navigator?navigator.serviceWorker.getRegistration().catch(()=>undefined):Promise.resolve(undefined);
// Those shown without the worker, which cannot list them.
const shownHere=new Set<Notification>();
async function closeShown(match:(tag:string)=>boolean){
 for(const shown of [...shownHere,...await (await registration())?.getNotifications()??[]])if(match(shown.tag)){shown.close();shownHere.delete(shown);}
}
// They hold titles, so none stays on the screen or in the system's list after signing out.
export const closeDueNotifications=():void=>{void closeShown(tag=>tag.startsWith('due.')).catch(()=>{});};
// Phones only allow the service worker's. The worker brings the app to the front when it is pressed.
async function show(title:string,body:string,tag:string){
 const worker=await registration();
 if(worker?.active){await worker.showNotification(title,{body,tag});return;}
 const shown=new Notification(title,{body,tag});shownHere.add(shown);shown.onclick=()=>{window.focus();shown.close();};shown.onclose=()=>{shownHere.delete(shown);};
}
// Holds a lock for as long as this tab is in view, which the other tabs can see.
function holdInView():()=>void{
 let release:(()=>void)|null=null;
 const sync=()=>{
  if(document.visibilityState!=='visible'){release?.();release=null;return;}
  if(!release&&navigator.locks){const held=new Promise<void>(done=>{release=done;});void navigator.locks.request(IN_VIEW,{mode:'shared'},()=>held).catch(()=>{});}
 };
 document.addEventListener('visibilitychange',sync);sync();
 return()=>{document.removeEventListener('visibilitychange',sync);release?.();};
}
export const browserDevice:DueDevice=Object.freeze({
 storage:()=>localStorage,clock:Date.now,online:()=>navigator.onLine,visible:()=>document.visibilityState==='visible',
 elsewhere:async()=>navigator.locks?((await navigator.locks.query()).held??[]).some(lock=>lock.name===IN_VIEW):false,
 exclusive:async<T,>(run:()=>T):Promise<T>=>navigator.locks?await navigator.locks.request(TURN,async()=>run()) as T:run(),
 canRing:()=>browserNotices()==='on',
 ring(tasks,memory){
  const many=tasks.length>2;
  for(const task of many?[]:tasks)void show(plainTitle(task.title),'Due at '+dueClock(task.due),'due.'+task.id+'.'+(entryOf(task,memory)?.at??'')).catch(()=>{/* the message in the app remains */});
  if(many)void show(tasks.length+' to-dos are due','Open Taiyou Home to see them.','due.many').catch(()=>{});
 },
 hush(id){void closeShown(tag=>tag.startsWith('due.'+id+'.')||tag==='due.many').catch(()=>{});},
 // Other tabs are told of both steps, and nothing stays.
 tell(){try{localStorage.setItem(SAVED_KEY,String(Date.now()));localStorage.removeItem(SAVED_KEY);}catch{/* they find out when they next ask */}},
 watch(changed){
  const release=holdInView(),back=()=>changed(document.visibilityState==='visible'),other=(event:StorageEvent)=>{
   // Only signing out, or clearing this site's data, removes the notes.
   const news:DueNews|undefined=event.key===null||event.key===DUE_KEY&&event.newValue===null?'ended':event.key===SAVED_KEY&&event.newValue!==null?'saved':undefined;
   if(news||event.key===DUE_KEY)changed(false,news);
  };
  document.addEventListener('visibilitychange',back);for(const name of ['focus','pageshow','online'])window.addEventListener(name,back);window.addEventListener('storage',other);
  return()=>{release();document.removeEventListener('visibilitychange',back);for(const name of ['focus','pageshow','online'])window.removeEventListener(name,back);window.removeEventListener('storage',other);};
 }
});
