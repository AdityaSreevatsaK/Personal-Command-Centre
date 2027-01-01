import React,{useEffect,useRef} from 'react';
import {FormatHint} from '../../core/FormattedText';
import {NoteTooLong,notesNotSetUp} from './TaskNoteEditor';
import {noteContent} from './task-note-client';
// The optional note of a new task or goal. It is sent only after the item is saved, under the item's id.
export function CaptureNote({value,open,available,change,toggle,checkAgain}:{value:string;open:boolean;available:boolean|null;change:(body:string)=>void;toggle:()=>void;checkAgain:()=>void}){
 const field=useRef<HTMLTextAreaElement>(null),button=useRef<HTMLButtonElement>(null),off=available===false;
 // Opened by its button, and not because the planner is shown again.
 useEffect(()=>{if(open&&document.activeElement===button.current)field.current?.focus();},[open]);
 return <>
  <div className="pd-hint"><p className="pd-muted">Titles can hold **bold**, `code` and [links](https://…).</p><button ref={button} type="button" aria-expanded={open} aria-controls="pd-capture-note" onClick={toggle}>{open?'Remove note':'Add a note'}</button></div>
  {open&&<div className="pd-note" id="pd-capture-note">
   {off&&<><p className="pd-notice" role="status">{notesNotSetUp}</p><div className="pd-actions"><button type="button" onClick={checkAgain}>Check again</button></div></>}
   {(!off||value!=='')&&<><label>Note<textarea ref={field} value={value} placeholder="Add details, links or steps" aria-describedby="pd-capture-format pd-capture-keys" onChange={event=>change(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.nativeEvent.isComposing){event.preventDefault();event.currentTarget.form?.requestSubmit();}}}/></label>
    <FormatHint id="pd-capture-format"/><small id="pd-capture-keys" className="ft-hint">Enter makes a new line. Ctrl+Enter captures.</small>
    {!noteContent(value)&&<NoteTooLong body={value}/>}</>}
  </div>}
 </>;
}
