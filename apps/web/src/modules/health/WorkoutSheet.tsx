// A sheet that comes up from the bottom over a running workout. Escape, the phone's Back, its cross and a tap
// beside it close it, and the focus returns to where it was.
import React,{useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {createPress} from './workout-press';
// One that comes up by itself can ask something that matters, so it is held a little longer.
const UNASKED_MS=500;
export function Sheet({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}){
 const box=useRef<HTMLDialogElement>(null),head=useRef<HTMLHeadingElement>(null),id=useId(),[press]=useState(()=>createPress(undefined,UNASKED_MS));
 useLayoutEffect(()=>{const dialog=box.current!;press.drawn();dialog.showModal();head.current?.focus({preventScroll:true});return()=>dialog.close();},[press]);
 return <dialog ref={box} className="wk-sheet" aria-labelledby={id} onCancel={event=>{if(event.target!==event.currentTarget)return;event.preventDefault();onClose();}}
  onClickCapture={event=>{if(press.early(event)){event.preventDefault();event.stopPropagation();}}} onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
  <div className="wk-sheet-in"><header><h2 ref={head} id={id} tabIndex={-1}>{title}</h2><button type="button" className="wk-x" aria-label="Close" onClick={onClose}><Icon name="close"/></button></header>{children}</div></dialog>;
}
const ICONS={
 close:'M6.5 6.5l11 11m0-11l-11 11',more:'M5.5 12h.01M12 12h.01M18.5 12h.01',list:'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01',swap:'M5 9h13l-3.5-3.5M19 15H6l3.5 3.5',
 skip:'M6 6l8 6-8 6zM18 6v12',forward:'M5 12h13m-5-5 5 5-5 5',add:'M12 5.5v13M5.5 12h13',note:'M5 19l1-4L16.5 4.5l3 3L9 18zM14.5 6.5l3 3',hurt:'M12 4.5 20.5 19h-17zM12 10v4M12 16.5h.01',timer:'M12 6a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15M12 13.5V9.5M9.5 2.5h5M12 2.5V6',
 finish:'M5.5 21V4h12l-2.5 4 2.5 4h-12',back:'M8.5 8H15a4.5 4.5 0 0 1 0 9H8M11.5 4.5 8 8l3.5 3.5',unsaved:'M7 18.5a4 4 0 0 1-.7-7.9A6 6 0 0 1 17.7 9.5a4.5 4.5 0 0 1 .8 8.9M12 11v4.5M12 18.5h.01',tick:'M6 12.5l4 4L18 8',info:'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 11.5v4.5M12 8.2h.01',stop:'M7 7h10v10H7z'
} as const;
export type IconName=keyof typeof ICONS;
export function Icon({name,size=22}:{name:IconName;size?:number}){return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={name==='more'?2.8:1.8} strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name]}/></svg>;}
