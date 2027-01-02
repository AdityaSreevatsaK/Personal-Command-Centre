import {OFFLINE_CACHE,OFFLINE_HEADER,OFFLINE_WITH_COPY,OFFLINE_WORKER_PATH} from '../../../../packages/shared-core/offline-app';
import {APP_HEADERS} from '../../../../packages/shared-core/page-headers';
import type {OutingsCopy} from './outings-copy';
// The service worker: opens the app without a connection, and changes nothing while there is one.
// It keeps only the files that the build lists below, each checked against its digest, and an app page
// that the build wrote into this script. No answer of the server is ever stored as it came.
// The copy of the outings is not its own: it only has it cleared, because a refusal can come as a page without scripts.
// `files`: address and SHA-256 of each file. `page`: the app page, marked as opened offline.
export type OfflineRelease=Readonly<{version:string;page:string;files:Readonly<Record<string,string>>}>;
type Pressed=Extended&Readonly<{notification:Readonly<{close():void}>}>;
type Extended=Readonly<{waitUntil(work:Promise<unknown>):void}>;
export type Visit=Extended&Readonly<{request:Request;preloadResponse?:Promise<Response|undefined>;respondWith(answer:Promise<Response>):void}>;
// The part of the browser's worker scope that is used here.
export type WorkerScope=Readonly<{
 caches:CacheStorage;fetch:typeof fetch;location:Readonly<{origin:string}>;navigator:Readonly<{onLine:boolean}>;
 registration:Readonly<{unregister():Promise<boolean>;navigationPreload?:Readonly<{enable():Promise<void>}>}>;
 clients?:Readonly<{matchAll(options:Readonly<{type:'window';includeUncontrolled:boolean}>):Promise<readonly Readonly<{focus():Promise<unknown>}>[]>;openWindow(path:string):Promise<unknown>}>;
 skipWaiting():Promise<void>;addEventListener(type:string,listener:(event:never)=>void):void;
}>;
const TYPES:Readonly<Record<string,string>>={js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',webp:'image/webp',webmanifest:'application/manifest+json'};
const FILE=/^\/assets\/[A-Za-z0-9_-]+\.(js|css|svg|webp|webmanifest)$/;
// The addresses that the server answers with the app: see the redirect of unknown pages in application-entry.ts.
const isPage=(path:string)=>!/^\/(?:api|assets|\.well-known)(?:\/|$)/.test(path)&&!path.includes('.');
const digest=async(bytes:ArrayBuffer)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
export function startOfflineWorker(scope:WorkerScope,release:OfflineRelease,copy:Pick<OutingsCopy,'judge'|'destroy'>):void{
 const name=OFFLINE_CACHE+release.version;
 const ours=async()=>(await scope.caches.keys()).filter(key=>key.startsWith(OFFLINE_CACHE));
 async function keep(cache:Cache,path:string,expected:string){
  const type=TYPES[FILE.exec(path)?.[1]??''];if(!type)throw Error('OFFLINE_FILE_REFUSED');
  const answer=await scope.fetch(path,{credentials:'same-origin',redirect:'error',cache:'no-cache'});
  const bytes=await answer.arrayBuffer();
  // A sign-in page, an error or a file of another release has other bytes, whatever its status says.
  if(answer.status!==200||await digest(bytes)!==expected)throw Error('OFFLINE_FILE_REFUSED');
  await cache.put(path,new Response(bytes,{headers:{...APP_HEADERS,'Content-Type':type}}));
 }
 // All or nothing: without every file the browser keeps the worker before this one and tries again later.
 async function install(){
  try{const cache=await scope.caches.open(name);await Promise.all(Object.entries(release.files).map(([path,expected])=>keep(cache,path,expected)));}
  catch(error){await scope.caches.delete(name);throw error;}
  // Open pages have their scripts already, and script names change with their content, so nothing mixes.
  await scope.skipWaiting();
 }
 async function activate(){
  for(const key of await ours())if(key!==name)await scope.caches.delete(key);
  await scope.registration.navigationPreload?.enable();
 }
 async function remove(){for(const key of await ours())await scope.caches.delete(key);await copy.destroy();await scope.registration.unregister();}
 // A release from before this worker answers 404 here to a signed-in browser. A refusal or no answer says nothing.
 async function leaveIfUnknown():Promise<boolean>{
  const answer=await scope.fetch(OFFLINE_WORKER_PATH,{credentials:'same-origin',redirect:'error',cache:'no-store'}).catch(()=>null);
  void answer?.body?.cancel().catch(()=>{});const unknown=answer?.status===404;if(unknown)await remove();return unknown;
 }
 // Every page of this release says that it knows the copy. Any other page is the sign-in page, a failure or another release.
 async function look(answer:Response){
  const says=answer.headers.get(OFFLINE_HEADER);if(says===OFFLINE_WITH_COPY)return;
  if(says!==null)return copy.destroy();
  if(answer.status===200&&await leaveIfUnknown())return;
  await copy.judge();
 }
 // The browser sends the visit itself (navigation preload). Sent from here it would carry `Sec-Fetch-Dest: empty`,
 // and the server would take a return from the sign-in provider for something else.
 async function visit(event:Visit,path:string):Promise<Response>{
  let answer:Response;
  try{answer=await event.preloadResponse??await scope.fetch(event.request);}
  catch{return isPage(path)?new Response(release.page,{headers:{...APP_HEADERS,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}):Response.error();}
  // A redirect has status 0 here and says nothing yet.
  if(isPage(path)&&answer.status!==0)event.waitUntil(look(answer));
  // The provider vouched for somebody, and the server did not let them in. A cancelled sign-in has no code.
  else if(path==='/api/v1/auth/callback'&&answer.status===403&&new URL(event.request.url).searchParams.has('code'))event.waitUntil(copy.judge(true));
  return answer;
 }
 async function file(request:Request,path:string):Promise<Response>{
  try{return await scope.fetch(request);}
  catch(error){const kept=await (await scope.caches.open(name)).match(path);if(kept)return kept;throw error;}
 }
 scope.addEventListener('install',(event:Extended)=>event.waitUntil(install()));
 scope.addEventListener('activate',(event:Extended)=>event.waitUntil(activate()));
 // A notification about a due to-do brings the app to the front: the tab used last, or a new one if all are closed.
 async function openApp(){const open=await scope.clients?.matchAll({type:'window',includeUncontrolled:true})??[];await (open[0]?open[0].focus():scope.clients?.openWindow('/'));}
 scope.addEventListener('notificationclick',(event:Pressed)=>{event.notification.close();event.waitUntil(openApp());});
 scope.addEventListener('fetch',(event:Visit)=>{
  const {request}=event,url=new URL(request.url);if(request.method!=='GET'||url.origin!==scope.location.origin)return;
  // Every visit is answered here, also a sign-in callback: left alone, the browser would send it a second time.
  // A browser without that keeps its own visits while it has a connection.
  if(request.mode==='navigate'&&!scope.registration.navigationPreload&&scope.navigator.onLine)return;
  if(request.mode==='navigate')event.respondWith(visit(event,url.pathname));
  else if(!url.search&&Object.hasOwn(release.files,url.pathname))event.respondWith(file(request,url.pathname));
 });
}
