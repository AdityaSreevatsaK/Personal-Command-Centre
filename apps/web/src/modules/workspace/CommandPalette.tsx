import React,{useEffect,useRef,useState} from 'react';
import {paletteResults,type PaletteCommand} from './home-board';
export type PaletteMode='search'|'add';
// Commands are built from what is already on the page; opening it requests nothing.
export function CommandPalette({mode,commands,add,close}:{mode:PaletteMode|null;commands:()=>readonly PaletteCommand[];add:((title:string)=>PaletteCommand|null)|null;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),field=useRef<HTMLInputElement>(null);
 const [query,setQuery]=useState(''),[selected,setSelected]=useState(0);
 useEffect(()=>{const node=dialog.current;if(!node)return;if(mode===null){if(node.open)node.close();return;}setQuery('');setSelected(0);if(!node.open)node.showModal();field.current?.focus();},[mode]);
 const results=mode===null?[]:paletteResults(query,commands(),add?.(query)??null,mode==='add');
 const current=Math.min(selected,Math.max(0,results.length-1));
 const choose=(command:PaletteCommand|undefined)=>{if(!command)return;dialog.current?.close();command.run();};
 const key=(event:React.KeyboardEvent)=>{
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();if(results.length)setSelected((current+(event.key==='ArrowDown'?1:-1)+results.length)%results.length);}
  else if(event.key==='Enter'){event.preventDefault();choose(results[current]);}
 };
 return <dialog ref={dialog} className="ws-palette" aria-label="Search or add" onClose={close} onClick={event=>{if(event.target===event.currentTarget)event.currentTarget.close();}}>
  <input ref={field} role="combobox" aria-expanded="true" aria-controls="ws-palette-results" aria-autocomplete="list" aria-activedescendant={results.length?'ws-result-'+current:undefined} aria-label="Search or add" placeholder={mode==='add'?'Type a new task for today':'Search, jump, or type a new task'} autoComplete="off" maxLength={200} value={query} onChange={event=>{setQuery(event.target.value);setSelected(0);}} onKeyDown={key}/>
  <ul id="ws-palette-results" role="listbox" aria-label="Results">{results.map((command,index)=><li key={command.key} id={'ws-result-'+index} role="option" aria-selected={index===current} onClick={()=>choose(command)} onPointerMove={()=>setSelected(index)}><span>{command.label}</span><small>{command.kind}</small></li>)}</ul>
  <small className="ws-palette-hint">Arrows to move · Enter to choose · Esc to close</small>
 </dialog>;
}
