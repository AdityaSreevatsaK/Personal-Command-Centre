import React,{useEffect,useRef} from 'react';
import {HomeIcon} from './HomeIcon';
import {historyDepth,plainWorkspaceClick,workspaceHref,type HistoryMark} from './workspace-navigation';
import {LOCATION_EVENT} from './route-focus';

// Numbers each history entry by how far it is from where the visitor arrived, so Back never leaves the site.
export function useHistoryDepth():void{
 const seen=useRef<HistoryMark|null>(null);
 useEffect(()=>{
  const mark=()=>{const address=window.location.pathname+window.location.hash,depth=historyDepth(window.history.state,seen.current,address);seen.current={depth,address};window.history.replaceState({pccDepth:depth},'');};
  mark();
  const events=['popstate','hashchange',LOCATION_EVENT];
  for(const name of events)window.addEventListener(name,mark);
  return()=>{for(const name of events)window.removeEventListener(name,mark);};
 },[]);
}

export function PageBar({id,title}:{id:string;title:string}){
 const back=(event:React.MouseEvent<HTMLAnchorElement>)=>{if(plainWorkspaceClick(event)&&historyDepth(window.history.state,null,'')>0){event.preventDefault();window.history.back();}};
 return <div className="ws-page-bar" data-page={id}><a href={workspaceHref('')!} className="ws-back" aria-label="Back" onClick={back}><HomeIcon name="arrow"/></a><h1 className="ws-page-title">{title}</h1></div>;
}
