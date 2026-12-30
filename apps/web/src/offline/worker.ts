import {createOutingsCopy} from './outings-copy';
import {browserStore} from './copy-store';
import {startOfflineWorker,type OfflineRelease,type WorkerScope} from './worker-core';
// Written in by the build: see apps/web/vite.config.mjs.
declare const __OFFLINE_RELEASE__:OfflineRelease;
startOfflineWorker(self as unknown as WorkerScope,__OFFLINE_RELEASE__,createOutingsCopy(browserStore()));
