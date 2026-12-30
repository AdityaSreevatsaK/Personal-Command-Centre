import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useWakes} from '../modules/workspace/ConnectionNotice';
import {startingPalette} from '../modules/workspace/WorkspaceLayout';
import {useOnline} from './use-online';
import './offline.css';
const ASK_AGAIN_MS=10000;
// Shown when the app was opened without a connection. It knows nothing about the person or their session.
// Once the server answers, the page is loaded again from there: the current release, or the sign-in page.
export function OfflineStart(){
 const online=useOnline(),asking=useRef(false),[tried,setTried]=useState(false);
 const ask=useCallback(async()=>{
  if(asking.current||!navigator.onLine)return;asking.current=true;
  try{const answer=await fetch('/api/v1/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});if(answer.status<500)window.location.reload();}
  catch{/* still no connection */}finally{asking.current=false;}
 },[]);
 useWakes(ask);useEffect(()=>{const timer=setInterval(()=>void ask(),ASK_AGAIN_MS);return()=>clearInterval(timer);},[ask]);
 return <main className={'ws-bootstrap offline-start theme-'+(startingPalette()??'midnight')} aria-label="Taiyou Home without a connection">
  <img src="/assets/taiyou-sun-dark.webp" alt="" width="72" height="72"/><strong>Taiyou Home</strong><span className="offline-mark">Offline</span>
  <p role="status">{online?'Taiyou Home can’t be reached right now.':'This device has no connection.'}</p>
  <p>Your pages need one, so they can’t be shown yet. They open by themselves when the connection is back.</p>
  <button type="button" onClick={()=>{setTried(true);void ask();}}>Try again</button>
  <p className="offline-tried" role="status">{tried&&!online?'Still no connection.':'\u00a0'}</p>
 </main>;
}
