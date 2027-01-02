import React,{useId,useLayoutEffect,useRef,useState,type InputHTMLAttributes,type KeyboardEvent} from 'react';
import {suggested} from './expenses-model';
// A field for any text with a list of names below it. The list opens with a click, an arrow key or typing, and typing
// narrows it. The focus stays in the field. The native list of a browser shows nothing at all when it has no entry.
// none: what is said when there is nothing to offer yet, or '' to say nothing. keep: takes what is typed into the owner's list; null when it is
// there already or can't be added. floats: in a table that scrolls, where the list would be cut off.
type Props=Omit<InputHTMLAttributes<HTMLInputElement>,'value'|'onChange'|'list'>&Readonly<{value:string;names:readonly string[];none:string;label:string;onText:(value:string)=>void;keep?:(()=>void)|null;floats?:boolean}>;
export function ExpenseSuggest({value,names,none,label,onText,keep=null,floats=false,onKeyDown,onBlur,...input}:Props){
 const id=useId(),field=useRef<HTMLInputElement>(null),panel=useRef<HTMLDivElement>(null),[open,setOpen]=useState(false),[typed,setTyped]=useState(false),[at,setAt]=useState(-1);
 // An entry that is typed in full needs no list. Everything is shown until something is typed, so that a field that is filled in still offers the others.
 const matching=suggested(names,typed?value:''),same=typed&&matching.length===1&&matching[0]===value,found=same?[]:matching,count=found.length+(keep?1:0),on=at<count?at:-1,word=value.trim();
 const line=found.length||same||!none?'':!names.length?none:'Nothing in your list matches.',shows=open&&(count>0||line!=='');
 const start=(typing:boolean,first=-1)=>{setOpen(true);setTyped(typing);setAt(first);},close=()=>{setOpen(false);setAt(-1);};
 const take=(i:number)=>{close();if(i<found.length)onText(found[i]!);else keep?.();};
 useLayoutEffect(()=>{
  const box=panel.current;if(!shows||!box||!floats)return;
  const place=()=>{const a=field.current!.getBoundingClientRect(),below=a.bottom+4;box.style.minWidth=a.width+'px';box.style.left=Math.max(8,Math.min(a.left,document.documentElement.clientWidth-box.offsetWidth-8))+'px';box.style.top=(below+box.offsetHeight>(window.visualViewport?.height??innerHeight)-8?Math.max(8,a.top-4-box.offsetHeight):below)+'px';};
  place();addEventListener('scroll',place,true);addEventListener('resize',place);return()=>{removeEventListener('scroll',place,true);removeEventListener('resize',place);};
 });
 useLayoutEffect(()=>{if(shows&&!floats)panel.current?.scrollIntoView({block:'nearest'});},[shows]);
 useLayoutEffect(()=>{if(on>=0)panel.current?.querySelectorAll('[role=option]')[on]?.scrollIntoView({block:'nearest'});},[on]);
 function key(event:KeyboardEvent<HTMLInputElement>){
  if(!event.nativeEvent.isComposing&&!event.altKey&&!event.ctrlKey&&!event.metaKey){
   const down=event.key==='ArrowDown';
   if(down||event.key==='ArrowUp'){event.preventDefault();if(!shows)start(false,down?0:names.length-1);else if(count)setAt(down?(on+1)%count:on<=0?count-1:on-1);return;}
   // The first Esc only closes the list. Enter takes the marked entry, and without one does what it does in the field.
   if(event.key==='Escape'&&shows){event.preventDefault();event.stopPropagation();close();return;}
   if(event.key==='Enter'){if(shows&&on>=0){event.preventDefault();take(on);return;}close();}
  }
  onKeyDown?.(event);
 }
 const option=(i:number,text:string,more?:string)=><li key={i} id={id+i} role="option" aria-selected={i===on} className={more} onClick={()=>take(i)}>{text}</li>;
 return <div className={floats?'ex-suggest ex-in':'ex-suggest'}><input {...input} ref={field} type="text" role="combobox" aria-autocomplete="list" aria-expanded={shows} aria-controls={shows&&count?id+'list':undefined} aria-activedescendant={shows&&on>=0?id+on:undefined} autoComplete="off" value={value}
   onClick={()=>{if(!shows)start(false);}} onChange={event=>{onText(event.target.value);start(true);}} onKeyDown={key} onBlur={event=>{close();onBlur?.(event);}}/>
  <span className="ex-sr" role="status">{shows?line:''}</span>
  {shows&&<div ref={panel} className="ex-suggest-list" onMouseDown={event=>event.preventDefault()}>{line&&<p aria-hidden="true">{line}</p>}
   {count>0&&<ul role="listbox" id={id+'list'} aria-label={label}>{found.map((name,i)=>option(i,name))}{keep&&option(found.length,'Keep “'+word+'” in my list','ex-suggest-keep')}</ul>}</div>}</div>;
}
