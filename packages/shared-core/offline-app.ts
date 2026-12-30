// Opening Taiyou Home without a connection: what the server, the page and the service worker agree on.
// The switch. 'off' in a release removes the service worker and its files from every browser:
// see docs/operations/DEVELOPMENT.md, "Opening without a connection".
export const OFFLINE_APP:'on'|'off'='on';
// The browser asks for this address by itself, so it must never change.
export const OFFLINE_WORKER_PATH='/offline-worker.js';
// Where the build puts the worker, among the other scripts.
export const OFFLINE_WORKER_FILE='/assets/offline-worker.js';
// On every app page of a release that has the worker. A page without it makes the worker ask whether it is still wanted.
export const OFFLINE_HEADER='X-PCC-Offline';
export const OFFLINE_CACHE='taiyou-offline-';
// What the worker's address answers when the switch is off. Fixed text, so it needs no sign-in.
export const OFFLINE_REMOVAL=`self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith('${OFFLINE_CACHE}'))await caches.delete(name);
 await self.registration.unregister();
})()));
`;
