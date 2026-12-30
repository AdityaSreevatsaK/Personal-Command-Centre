import {OFFLINE_APP,OFFLINE_CACHE,OFFLINE_WORKER_PATH} from '../../../../packages/shared-core/offline-app';
import {followSession,outingsCopy} from './outings-keeper';
import type {SessionClient} from '../modules/workspace/session-client';
// The first pages are read before the files are kept.
const AFTER_START_MS=4000;
// Set on the page that the service worker keeps, and never by the server.
export const openedOffline=()=>document.documentElement.hasAttribute('data-offline');
// Only a signed-in browser may fetch the worker and the files it keeps.
export function keepOfflineApp(session:SessionClient):void{
 if(OFFLINE_APP==='off')void outingsCopy.destroy();else followSession(session);
 if(!('serviceWorker' in navigator))return;
 if(OFFLINE_APP==='off'){void removeOfflineApp().catch(()=>{});return;}
 const stop=session.subscribe(()=>{
  if(session.getSnapshot().status!=='ready')return;
  stop();setTimeout(()=>{navigator.serviceWorker.register(OFFLINE_WORKER_PATH,{updateViaCache:'none'}).catch(()=>{});},AFTER_START_MS);
 });
}
async function removeOfflineApp(){
 for(const worker of await navigator.serviceWorker.getRegistrations())await worker.unregister();
 for(const name of await caches.keys())if(name.startsWith(OFFLINE_CACHE))await caches.delete(name);
}
