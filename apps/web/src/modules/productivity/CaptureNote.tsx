import React,{useEffect,useRef} from 'react';
import {FormatHint} from '../../core/FormattedText';
import {NoteTooLong,notesNotSetUp} from './TaskNoteEditor';
import {noteContent} from './task-note-client';
// The optional note of a new task. It is sent only after the task is saved, under the task's id.
export function CaptureNote({id,value,opener,available,change,checkAgain}:{id:string;value:string;opener:Readonly<{current:HTMLButtonElement|null}>;available:boolean|null;change:(body:string)=>void;checkAgain:()=>void}){
 const field=useRef<HTMLTextAreaElement>(null),off=available===false;
 // Opened by its button, and not because the planner is shown again.
 useEffect(()=>{if(document.activeElement===opener.current)field.current?.focus();},[]);
 return <div className="pd-note" id={id}>
  {off&&<><p className="pd-notice" role="status">{notesNotSetUp}</p><div className="pd-actions"><button type="button" onClick={checkAgain}>Check again</button></div></>}
  {(!off||value!=='')&&<><label>Note<textarea ref={field} value={value} placeholder="Add details or links" aria-describedby={id+'-format '+id+'-keys'} onChange={event=>change(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.nativeEvent.isComposing){event.preventDefault();event.currentTarget.form?.requestSubmit();}}}/></label>
   <FormatHint id={id+'-format'}/><small id={id+'-keys'} className="ft-hint">Enter makes a new line. Ctrl+Enter captures.</small>
   {!noteContent(value)&&<NoteTooLong body={value}/>}</>}
 </div>;
}
