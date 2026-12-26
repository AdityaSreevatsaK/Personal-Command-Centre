import React,{useEffect,useRef} from 'react';
import {HomeIcon} from './HomeIcon';
import {historyMark,plainWorkspaceClick,stepsToPreviousScreen,workspaceHref,type HistoryMark} from './workspace-navigation';
import {LOCATION_EVENT} from './route-focus';

// Numbers each history entry by how far it is from where the visitor arrived, and notes where the stay on
// its screen began, so Back leaves the screen in one step and never leaves the site.
export function useHistoryDepth(currentScreen:()=>string):void{
 const seen=useRef<HistoryMark|null>(null),screen=useRef(currentScreen);
 screen.current=currentScreen;
 useEffect(()=>{
  const mark=()=>{const next=historyMark(window.history.state,seen.current,window.location.pathname+window.location.hash,screen.current());seen.current=next;window.history.replaceState({pccDepth:next.depth,pccStart:next.start},'');};
  mark();
  const events=['popstate','hashchange',LOCATION_EVENT];
  for(const name of events)window.addEventListener(name,mark);
  return()=>{for(const name of events)window.removeEventListener(name,mark);};
 },[]);
}

// Browsers drop the oldest entries of a long history, and a jump past the first one does nothing.
function entriesBehind():number{
 const {navigation}=window as unknown as {navigation?:{currentEntry?:{index:number}|null}};
 return navigation?.currentEntry?.index??window.history.length-1;
}

export function PageBar({id,title}:{id:string;title:string}){
 const leaving=useRef<unknown>(null);
 const back=(event:React.MouseEvent<HTMLAnchorElement>)=>{
  const state:unknown=window.history.state,steps=stepsToPreviousScreen(state);
  // Otherwise the link itself is followed, to the homepage.
  if(!plainWorkspaceClick(event)||steps===0||steps>entriesBehind())return;
  event.preventDefault();
  // The jump finishes later, so a quick second press must not add another one to it.
  if(leaving.current===state)return;
  leaving.current=state;window.history.go(-steps);
 };
 return <div className="ws-page-bar" data-page={id}><a href={workspaceHref('')!} className="ws-back" aria-label="Back" onClick={back}><HomeIcon name="arrow"/></a><h1 className="ws-page-title">{title}</h1></div>;
}
