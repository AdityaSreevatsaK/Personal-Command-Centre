import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useWakes} from '../modules/workspace/ConnectionNotice';
import {startingPalette} from '../modules/workspace/WorkspaceLayout';
import {LOCATION_EVENT,navigate} from '../modules/workspace/route-focus';
import {plainWorkspaceClick,workspaceHref} from '../modules/workspace/workspace-navigation';
import {savedText} from '../modules/outings/outings-model';
import {SavedOutings,useKept,WaitingNote} from './SavedOutings';
import {SavedExpenses} from './SavedExpenses';
import {holdsUnsavedText} from '../core/unsaved-work';
import {useOnline} from './use-online';
import './offline.css';
const ASK_AGAIN_MS=10000,OUTINGS=workspaceHref('outings')!,EXPENSES=workspaceHref('expenses')!;
function usePath():string{
 const [path,setPath]=useState(()=>window.location.pathname);
 useEffect(()=>{const sync=()=>setPath(window.location.pathname),events=['popstate',LOCATION_EVENT];for(const name of events)window.addEventListener(name,sync);return()=>{for(const name of events)window.removeEventListener(name,sync);};},[]);
 return path;
}
// Shown when the app was opened without a connection. It knows nothing about the session. All it can show of the
// person's own is the copy of the outings and the expenses on this device.
// Once the server answers, the page is loaded again from there: the current release, or the sign-in page. It waits
// while something is typed, and says first that changes wait for a sign-in.
export function OfflineStart(){
 const online=useOnline(),path=usePath(),kept=useKept(),asking=useRef(false),[tried,setTried]=useState(false),[back,setBack]=useState<'typing'|'sign-in'|null>(null);
 const savedAt=kept?.savedAtMs,spentAt=kept?.spentAtMs,waiting=(kept?.waiting??0)+(kept?.spending??0),now=useRef({typing:false,waiting});now.current.waiting=waiting;
 const onTyping=useCallback((typing:boolean)=>{now.current.typing=typing;},[]);
 const ask=useCallback(async(pressed=false)=>{
  if(asking.current||!navigator.onLine)return;asking.current=true;
  try{const answer=await fetch('/api/v1/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});if(answer.status>=500)return;
   if(now.current.typing||holdsUnsavedText())setBack('typing');else if(!pressed&&answer.status===401&&now.current.waiting>0)setBack('sign-in');else window.location.reload();}
  catch{setBack(null);/* still no connection */}finally{asking.current=false;}
 },[]);
 const wake=useCallback(()=>void ask(),[ask]);useWakes(wake);useEffect(()=>{const timer=setInterval(()=>void ask(),ASK_AGAIN_MS);return()=>clearInterval(timer);},[ask]);
 const palette=startingPalette()??'midnight',state=back?'The connection is back.':online?'Taiyou Home can’t be reached right now.':'This device has no connection.';
 const again=<button type="button" onClick={()=>{setTried(true);void ask(true);}}>{back==='sign-in'?'Sign in':'Try again'}</button>,said=<p className="offline-tried" data-back={back??undefined} role="status">{back==='typing'?'The connection is back. Save or cancel what you are typing, and your pages open.':back==='sign-in'?'The connection is back. Sign in to send the changes that wait on this device.':tried&&!online?'Still no connection.':'\u00a0'}</p>;
 if(path===OUTINGS||path===EXPENSES)return <div className="pcc-workspace offline-outings" data-theme={palette} data-density="comfortable">
  <div className="ws-body"><header className="ws-toolbar"><div className="ws-header-start"><a href="/" className="ws-brand" aria-label="Taiyou Home, back to the start" onClick={event=>{if(plainWorkspaceClick(event)){event.preventDefault();navigate('/');}}}><img className="ws-mark" src="/assets/taiyou-sun-dark.webp" alt="" width="32" height="32"/><strong>Taiyou Home</strong></a></div><div className="ws-controls"><span className="offline-mark" title={state}>Offline</span>{again}</div></header>
   <main className="ws-main">{said}{path===OUTINGS?<section aria-label="Outings"><SavedOutings onTyping={onTyping}/></section>:<section aria-label="Expenses"><SavedExpenses/></section>}</main></div></div>;
 return <main className={'ws-bootstrap offline-start theme-'+palette} aria-label="Taiyou Home without a connection">
  <img src="/assets/taiyou-sun-dark.webp" alt="" width="72" height="72"/><strong>Taiyou Home</strong><span className="offline-mark">Offline</span>
  <p role="status">{state}</p>
  {savedAt||spentAt?<>{spentAt&&<button type="button" className="offline-open" onClick={()=>navigate(EXPENSES)}>Open your expenses</button>}{savedAt&&<button type="button" className="offline-open" onClick={()=>navigate(OUTINGS)}>Open your outings</button>}<p>{spentAt?'Expenses saved '+savedText(spentAt)+'. ':''}{savedAt?'Outings saved '+savedText(savedAt)+'. ':''}{waiting>0&&(waiting===1?'1 change waits to be sent. ':waiting+' changes wait to be sent. ')}The other pages need a connection. They open by themselves when it is back.</p></>
   :<><p>Your pages need one, so they can’t be shown yet. They open by themselves when the connection is back.</p><WaitingNote waiting={kept?.waiting??0} spending={kept?.spending??0}/></>}
  {again}{said}
 </main>;
}
