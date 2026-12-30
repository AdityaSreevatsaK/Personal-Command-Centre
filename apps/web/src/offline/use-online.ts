import {useSyncExternalStore} from 'react';
const watch=(change:()=>void)=>{window.addEventListener('online',change);window.addEventListener('offline',change);return()=>{window.removeEventListener('online',change);window.removeEventListener('offline',change);};};
// False only when the device itself says that it has no connection.
export const useOnline=()=>useSyncExternalStore(watch,()=>navigator.onLine);
