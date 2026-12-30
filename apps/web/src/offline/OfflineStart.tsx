import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useWakes} from '../modules/workspace/ConnectionNotice';
import {startingPalette} from '../modules/workspace/WorkspaceLayout';
import {LOCATION_EVENT,navigate} from '../modules/workspace/route-focus';
import {plainWorkspaceClick,workspaceHref} from '../modules/workspace/workspace-navigation';
import {savedText} from '../modules/outings/outings-model';
import {SavedOutings,useSavedAt} from './SavedOutings';
import {useOnline} from './use-online';
import './offline.css';
const ASK_AGAIN_MS=10000,OUTINGS=workspaceHref('outings')!;
function usePath():string{
 const [path,setPath]=useState(()=>window.location.pathname);
 useEffect(()=>{const sync=()=>setPath(window.location.pathname),events=['popstate',LOCATION_EVENT];for(const name of events)window.addEventListener(name,sync);return()=>{for(const name of events)window.removeEventListener(name,sync);};},[]);
 return path;
}
// Shown when the app was opened without a connection. It knows nothing about the session. All it can show of the
// person's own is the copy of the outings on this device.
// Once the server answers, the page is loaded again from there: the current release, or the sign-in page.
export function OfflineStart(){
 const online=useOnline(),path=usePath(),savedAt=useSavedAt(),asking=useRef(false),[tried,setTried]=useState(false);
 const ask=useCallback(async()=>{
  if(asking.current||!navigator.onLine)return;asking.current=true;
  try{const answer=await fetch('/api/v1/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});if(answer.status<500)window.location.reload();}
  catch{/* still no connection */}finally{asking.current=false;}
 },[]);
 useWakes(ask);useEffect(()=>{const timer=setInterval(()=>void ask(),ASK_AGAIN_MS);return()=>clearInterval(timer);},[ask]);
 const palette=startingPalette()??'midnight',state=online?'Taiyou Home can’t be reached right now.':'This device has no connection.';
 const again=<button type="button" onClick={()=>{setTried(true);void ask();}}>Try again</button>,said=<p className="offline-tried" role="status">{tried&&!online?'Still no connection.':'\u00a0'}</p>;
 if(path===OUTINGS)return <div className="pcc-workspace offline-outings" data-theme={palette} data-density="comfortable">
  <div className="ws-body"><header className="ws-toolbar"><div className="ws-header-start"><a href="/" className="ws-brand" aria-label="Taiyou Home, back to the start" onClick={event=>{if(plainWorkspaceClick(event)){event.preventDefault();navigate('/');}}}><img className="ws-mark" src="/assets/taiyou-sun-dark.webp" alt="" width="32" height="32"/><strong>Taiyou Home</strong></a></div><div className="ws-controls"><span className="offline-mark" title={state}>Offline</span>{again}</div></header>
   <main className="ws-main">{said}<section aria-label="Outings"><SavedOutings/></section></main></div></div>;
 return <main className={'ws-bootstrap offline-start theme-'+palette} aria-label="Taiyou Home without a connection">
  <img src="/assets/taiyou-sun-dark.webp" alt="" width="72" height="72"/><strong>Taiyou Home</strong><span className="offline-mark">Offline</span>
  <p role="status">{state}</p>
  {savedAt?<><button type="button" className="offline-open" onClick={()=>navigate(OUTINGS)}>Open your outings</button><p>Saved copy from {savedText(savedAt)}, to read only. The other pages need a connection. They open by themselves when it is back.</p></>
   :<p>Your pages need one, so they can’t be shown yet. They open by themselves when the connection is back.</p>}
  {again}{said}
 </main>;
}
