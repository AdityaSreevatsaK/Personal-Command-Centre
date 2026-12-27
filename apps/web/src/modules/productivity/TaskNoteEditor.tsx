import React,{useEffect,useRef} from 'react';
import {TASK_NOTE_LIMITS,bodyBytes} from '../../../../../packages/shared-core/private-library';
import {noteContent,unsaved,type OpenNote,type TaskNotes} from './task-note-client';
const kept=' Your text is still here.';
function problem({save,newer}:OpenNote):string|null{
 if(save==='refused')return 'The note was not saved.'+kept+' Try again.';
 if(save==='unreached')return 'The server could not be reached, so the note was not saved.'+kept+' Try again.';
 if(save==='unconfirmed')return 'We couldn’t confirm that the note was saved.'+kept+' Save again to be sure; a newer note is never overwritten.';
 if(save!=='changed')return null;
 return 'This note was changed somewhere else, so nothing was overwritten.'+kept+(newer?' Choose which one to keep.':' The newer version could not be loaded. Save again to retry.');
}
export const noteToggleId=(id:string)=>'pd-note-toggle-'+id;
// Asks before typed text is dropped, then returns the keyboard to the Notes button.
export function closeNote(notes:TaskNotes,id:string){
 const note=notes.getSnapshot().open.get(id);
 if(!note||note.save==='saving'||unsaved(note)&&!window.confirm('Discard the unsaved note text?'))return;
 notes.close(id);document.getElementById(noteToggleId(id))?.focus();
}
// Stored text is only ever shown as text, never as markup.
export function TaskNoteEditor({notes,id,note}:{notes:TaskNotes;id:string;note:OpenNote}){
 const {read,body,newer}=note,saving=note.save==='saving',tooLong=!noteContent(body),message=problem(note);
 const field=useRef<HTMLTextAreaElement>(null),before=useRef(read);
 // Moves on to the text once it has loaded, unless the keyboard is already elsewhere.
 useEffect(()=>{const loaded=before.current==='loading'&&read==='ready';before.current=read;if(loaded&&field.current?.closest('li')?.contains(document.activeElement))field.current.focus();},[read]);
 const close=<button type="button" disabled={saving} onClick={()=>closeNote(notes,id)}>{unsaved(note)?'Discard':'Close note'}</button>;
 if(read!=='ready')return <section className="pd-note" id={'pd-note-'+id} aria-label={'Note for '+note.title}>
  <p className="pd-notice" role="status">{read==='loading'?'Loading note…':read==='failed'?'The note could not be loaded.':read==='unreadable'?'This note can’t be opened with the current encryption key. Nothing has been deleted.':'Notes aren’t set up on this site yet, so nothing can be written here. Your tasks and goals work as usual.'}</p>
  <div className="pd-actions">{(read==='failed'||read==='unavailable')&&<button type="button" onClick={()=>notes.reload(id)}>{read==='failed'?'Try again':'Check again'}</button>}{close}</div>
 </section>;
 return <section className="pd-note" id={'pd-note-'+id} aria-label={'Note for '+note.title}>
  <label>Note<textarea ref={field} value={body} readOnly={saving} placeholder="Add details, links or steps" onChange={event=>notes.change(id,event.target.value)}/></label>
  {tooLong&&<p className="pd-notice pd-error" role="alert">This note is too long to save: {Math.ceil(bodyBytes(body)/1024*10)/10} KB of {TASK_NOTE_LIMITS.bodyBytes/1024} KB. Shorten it first.</p>}
  {message&&<p className="pd-notice pd-error" role="alert">{message}</p>}
  {newer?<><div className="pd-note-newer"><strong>Newer version</strong><p>{newer.body||'(The note was cleared.)'}</p></div>
   <div className="pd-actions"><button type="button" className="pd-primary" disabled={saving||tooLong} onClick={()=>notes.keepMine(id)}>Replace it with mine</button><button type="button" onClick={()=>notes.takeNewer(id)}>Use the newer version</button></div></>
   :<div className="pd-actions"><button type="button" className="pd-primary" disabled={saving||tooLong||!unsaved(note)} onClick={()=>notes.save(id)}>{saving?'Saving…':'Save note'}</button>{close}</div>}
 </section>;
}
