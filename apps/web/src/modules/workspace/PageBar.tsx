import React,{useEffect,useRef} from 'react';
import {HomeIcon} from './HomeIcon';
import {historyDepth,plainWorkspaceClick,workspaceHref,type HistoryMark} from './workspace-navigation';

// Numbers each history entry by how far it is from where the visitor arrived, so Back never leaves the site.
export function useHistoryDepth():void{
 const seen=useRef<HistoryMark|null>(null);
 useEffect(()=>{
  const mark=()=>{const hash=window.location.hash,depth=historyDepth(window.history.state,seen.current,hash);seen.current={depth,hash};window.history.replaceState({pccDepth:depth},'');};
  mark();
  // popstate also covers a link to the page already shown, which raises no hashchange.
  window.addEventListener('popstate',mark);window.addEventListener('hashchange',mark);
  return()=>{window.removeEventListener('popstate',mark);window.removeEventListener('hashchange',mark);};
 },[]);
}

export function PageBar({id,title}:{id:string;title:string}){
 const back=(event:React.MouseEvent<HTMLAnchorElement>)=>{if(plainWorkspaceClick(event)&&historyDepth(window.history.state,null,'')>0){event.preventDefault();window.history.back();}};
 return <div className="ws-page-bar" data-page={id}><a href={workspaceHref('')!} className="ws-back" aria-label="Back" onClick={back}><HomeIcon name="arrow"/></a><h1 className="ws-page-title">{title}</h1></div>;
}
