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
// What the header says in a release that keeps outings on the device. The worker removes the copy when a release says
// anything else, because that release would not clear it at sign-out.
export const OFFLINE_WITH_COPY='copy';
// The browser database that holds the copy. The name never changes, so that every later release can remove it.
export const DEVICE_COPY='taiyou-device';
// Sent with the session scope: whose copy it is, as a digest that names nobody.
export const PROFILE_HEADER='X-PCC-Profile';
// What the worker's address answers when the switch is off. Fixed text, so it needs no sign-in.
export const OFFLINE_REMOVAL=`self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith('${OFFLINE_CACHE}'))await caches.delete(name);
 await new Promise(done=>{const gone=indexedDB.deleteDatabase('${DEVICE_COPY}');gone.onsuccess=gone.onerror=gone.onblocked=done;}).catch(()=>{});
 await self.registration.unregister();
})()));
`;
