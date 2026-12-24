import React from 'react';
import {HomeIcon} from './HomeIcon';
import {plainWorkspaceClick,workspaceHref} from './workspace-navigation';
import './phone-bar.css';
// The bar along the bottom of a phone, in place of the header's search and menu buttons.
// More opens the same menu, so it always lists the same pages.
export function PhoneBar({here,planner,menuOpen,find,add,more}:{here:string;planner:boolean;menuOpen:boolean;find:()=>void;add:(()=>void)|undefined;more:()=>void}){
 return <nav className="ws-phone-bar" aria-label="Main">
  <a href={workspaceHref('')!} aria-current={here===''?'page':undefined} onClick={event=>{if(here===''&&plainWorkspaceClick(event))window.scrollTo(0,0);}}><HomeIcon name="home"/>Home</a>
  {planner&&<a href={workspaceHref('productivity')!} aria-current={here==='productivity'?'page':undefined}><HomeIcon name="list"/>Planner</a>}
  <button type="button" aria-haspopup="dialog" onClick={find}><HomeIcon name="search"/>Search</button>
  {add&&<button type="button" className="ws-phone-add" aria-haspopup="dialog" onClick={add}><HomeIcon name="plus"/>Add</button>}
  <button type="button" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={more}><HomeIcon name="menu"/>More</button>
 </nav>;
}
