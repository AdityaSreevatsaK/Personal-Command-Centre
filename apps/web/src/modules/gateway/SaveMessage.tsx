import React,{useEffect,useRef,useState} from 'react';
// A pressed button is locked while its save runs, and so drops the focus. The message about the save
// takes it then, unless the person has moved on meanwhile.
export function takeFocus(message:HTMLElement|null){
 const at=document.activeElement;if(!at||at===document.body||at.matches(':disabled'))message?.focus();
}
// Says what became of a save, above the applications. It stays in sight while the page is scrolled,
// so a message that neither ends by itself nor offers a button can be closed.
// It is always on the page, empty while there is nothing to say: a screen reader announces only what
// changes inside a live region that was already there. `missing` stands in for the applications.
export function SaveMessage({text,busy,action,missing=false,said}:{text:string;busy:boolean;action:React.ReactNode;missing?:boolean;said?:React.RefObject<HTMLParagraphElement|null>}){
 const [closed,setClosed]=useState(false),own=useRef<HTMLParagraphElement>(null),message=said??own;
 useEffect(()=>setClosed(false),[text]);
 const shown=text!==''&&!closed;
 // The pressed button goes away, so the focus moves to the message instead of to the top of the page.
 return <div className={!shown?'gw-sr-only':missing?'gw-empty':'gw-said'} onClick={e=>{if((e.target as Element).closest('button'))message.current?.focus();}}>
  <p ref={message} tabIndex={-1} role="status">{shown?text:''}</p>{shown&&(action??(!busy&&<button type="button" onClick={()=>setClosed(true)}>Close</button>))}
 </div>;
}
