import React from 'react';
import {plainWorkspaceClick} from './workspace-navigation';
// A tab or pill that shows another view. It is a real link, so the browser handles a new
// tab or window; the workspace turns a plain click on it into an in-app change.
type Props=Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>,'href'|'onClick'|'onKeyDown'|'aria-current'|'aria-disabled'>&{href:string;selected:boolean;disabled?:boolean;onSelect?:()=>void};
export function ViewLink({href,selected,disabled=false,onSelect,className,...rest}:Props){
 return <a {...rest} className={className?'ws-view '+className:'ws-view'} href={href} aria-current={selected?'true':undefined} aria-disabled={disabled||undefined}
  onClick={event=>{if(!plainWorkspaceClick(event))return;if(disabled)event.preventDefault();else onSelect?.();}}
  // These were buttons, so Space still activates them.
  onKeyDown={event=>{if(event.key===' '){event.preventDefault();event.currentTarget.click();}}}/>;
}
