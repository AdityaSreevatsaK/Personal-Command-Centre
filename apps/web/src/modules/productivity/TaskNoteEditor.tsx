import React,{useEffect,useRef,useState} from 'react';
import {TASK_NOTE_LIMITS,bodyBytes} from '../../../../../packages/shared-core/private-library';
import type {OpenTaskNote,TaskNotes,TaskNoteSave} from './task-note-client';
const failures:Readonly<Record<Exclude<TaskNoteSave['state'],'saved'>,string>>={
 invalid:'The note is too long or has characters that cannot be saved.',
 changed:'This note was changed elsewhere. Copy your text, then reload the note.',
 refused:'The note was not saved.',
 unconfirmed:'We couldn’t confirm that the note was saved. Copy your text, then reload the note to check.'
};
// Loaded only when the owner opens it, one task at a time.
export function TaskNoteEditor({notes,taskId}:{notes:TaskNotes;taskId:string}){
 const [open,setOpen]=useState(false),[note,setNote]=useState<OpenTaskNote|null>(null),[body,setBody]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[attempt,setAttempt]=useState(0);
 const saved=useRef('');
 useEffect(()=>{
  if(!open)return;const c=new AbortController();setNote(null);setMessage('');
  void notes.load(taskId,c.signal).then(value=>{if(c.signal.aborted)return;saved.current=value.state==='ready'?value.body:'';setBody(saved.current);setNote(value);}).catch(()=>{if(!c.signal.aborted)setMessage('The note could not be loaded.');});
  return()=>c.abort();
 },[open,notes,taskId,attempt]);
 const dirty=note?.state==='ready'&&body!==saved.current;
 const discard=()=>!dirty||window.confirm('Discard the unsaved note text?');
 async function save(){
  if(note?.state!=='ready'||busy)return;setBusy(true);setMessage('');
  const result=await notes.save(taskId,note.revision,body);
  if(result.state==='saved'){saved.current=body;setNote({state:'ready',revision:result.revision,body});setMessage('Note saved.');}
  else setMessage(failures[result.state]);
  setBusy(false);
 }
 if(!open)return <button type="button" className="pd-quiet" onClick={()=>setOpen(true)}>Notes</button>;
 return <section aria-label="Task note" className="pd-task-note">
  {note===null?!message&&<p role="status">Loading note…</p>:note.state==='unavailable'?<p role="status">Task notes are not set up yet.</p>:note.state==='unreadable'?<p role="alert">This note cannot be read with the current key.</p>:<><label>Note <textarea rows={4} maxLength={TASK_NOTE_LIMITS.bodyBytes} value={body} disabled={busy} onChange={e=>{setBody(e.target.value);setMessage('');}}/></label>{bodyBytes(body)>TASK_NOTE_LIMITS.bodyBytes&&<p role="alert">{failures.invalid}</p>}</>}
  {message&&<p role="status">{message}</p>}
  <div className="pd-actions">{note?.state==='ready'&&<button type="button" className="pd-primary" disabled={busy||!dirty||bodyBytes(body)>TASK_NOTE_LIMITS.bodyBytes} onClick={()=>void save()}>{busy?'Saving…':'Save note'}</button>}<button type="button" disabled={busy} onClick={()=>{if(discard())setAttempt(n=>n+1);}}>Reload note</button><button type="button" disabled={busy} onClick={()=>{if(discard())setOpen(false);}}>Close note</button></div>
 </section>;
}
