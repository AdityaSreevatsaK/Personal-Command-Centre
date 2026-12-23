import {useEffect} from 'react';
import type {PublicNews} from './public-news';
// Keeps an open news view current: once its saved stories have loaded, and when
// the tab is shown again. The controller decides whether anything is really due.
export function useNewsRefresh(news:PublicNews|undefined,ready:boolean,pending:boolean){
 useEffect(()=>{if(news&&ready&&!pending)news.refreshIfDue();},[news,ready,pending]);
 useEffect(()=>{
  if(!news||!ready)return;
  // Not while offline: a read whose session check cannot be made closes the workspace.
  const shown=()=>{if(document.visibilityState==='visible'&&navigator.onLine)news.resume();};
  document.addEventListener('visibilitychange',shown);return()=>document.removeEventListener('visibilitychange',shown);
 },[news,ready]);
}
