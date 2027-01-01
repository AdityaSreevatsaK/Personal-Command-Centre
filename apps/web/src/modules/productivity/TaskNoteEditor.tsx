import React,{useEffect,useRef,useState} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {FormattedText,FormatHint} from '../../core/FormattedText';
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
export const notesNotSetUp='Notes aren’t set up on this site yet, so nothing can be written here. Your tasks and goals work as usual.';
export const NoteTooLong=({body}:{body:string})=><p className="pd-notice pd-error" role="alert">This note is too long to save: {Math.ceil(bodyBytes(body)/1024*10)/10} KB of {TASK_NOTE_LIMITS.bodyBytes/1024} KB. Shorten it first.</p>;
export const noteToggleId=(id:string)=>'pd-note-toggle-'+id;
// Asks before typed text is dropped, then returns the keyboard to the Notes button.
export function closeNote(notes:TaskNotes,id:string){
 const note=notes.getSnapshot().open.get(id);
 if(!note||note.save==='saving'||unsaved(note)&&!window.confirm('Discard the unsaved note text?'))return;
 notes.close(id);document.getElementById(noteToggleId(id))?.focus();
}
// A saved note is shown with its formatting. An empty or unsaved one is always in the editor.
export function TaskNoteEditor({notes,id,note}:{notes:TaskNotes;id:string;note:OpenNote}){
 const {read,revision,body,newer}=note,saving=note.save==='saving',tooLong=!noteContent(body),message=problem(note),label='Note for '+plainTitle(note.title);
 // Typing holds the editor open, so deleting back to the saved text does not close it.
 const [editing,setEditing]=useState(false),dirty=unsaved(note),editor=editing||dirty||!body.trim();
 const section=useRef<HTMLElement>(null),field=useRef<HTMLTextAreaElement>(null),edit=useRef<HTMLButtonElement>(null),before=useRef({read,revision,editor});
 useEffect(()=>{
  const was=before.current,active=document.activeElement;before.current={read,revision,editor};
  if(read!=='ready')return;
  // Moves on to an empty note's field once it has loaded, unless the keyboard is already elsewhere.
  if(was.read!=='ready'){if(field.current?.closest('li')?.contains(active))field.current.focus();return;}
  // Saved, or replaced by the newer version: back to reading.
  if(was.revision!==revision&&!dirty)setEditing(false);
  // The control that was pressed is gone, so the keyboard goes to what took its place.
  if(editor&&!was.editor)field.current?.focus();
  else if(!editor&&was.editor&&(active===document.body||section.current?.contains(active)))edit.current?.focus({preventScroll:true});
 },[read,revision,dirty,editor]);
 const close=<button type="button" disabled={saving} onClick={()=>closeNote(notes,id)}>{unsaved(note)?'Discard':'Close note'}</button>;
 if(read!=='ready')return <section className="pd-note" id={'pd-note-'+id} aria-label={label}>
  <p className="pd-notice" role="status">{read==='loading'?'Loading note…':read==='failed'?'The note could not be loaded.':read==='unreadable'?'This note can’t be opened with the current encryption key. Nothing has been deleted.':notesNotSetUp}</p>
  <div className="pd-actions">{(read==='failed'||read==='unavailable')&&<button type="button" onClick={()=>notes.reload(id)}>{read==='failed'?'Try again':'Check again'}</button>}{close}</div>
 </section>;
 if(!editor)return <section ref={section} className="pd-note" id={'pd-note-'+id} aria-label={label}>
  <div className="pd-note-text"><FormattedText text={body}/></div>
  <div className="pd-actions"><button ref={edit} type="button" onClick={()=>setEditing(true)}>Edit note</button>{close}</div>
 </section>;
 return <section ref={section} className="pd-note" id={'pd-note-'+id} aria-label={label}>
  <label>Note<textarea ref={field} value={body} readOnly={saving} placeholder="Add details, links or steps" aria-describedby={'pd-format-'+id} onChange={event=>{setEditing(true);notes.change(id,event.target.value);}}/></label>
  <FormatHint id={'pd-format-'+id}/>
  {tooLong&&<NoteTooLong body={body}/>}
  {message&&<p className="pd-notice pd-error" role="alert">{message}</p>}
  {newer?<><div className="pd-note-newer"><strong>Newer version</strong><p>{newer.body||'(The note was cleared.)'}</p></div>
   <div className="pd-actions"><button type="button" className="pd-primary" disabled={saving||tooLong} onClick={()=>notes.keepMine(id)}>Replace it with mine</button><button type="button" onClick={()=>notes.takeNewer(id)}>Use the newer version</button></div></>
   :<div className="pd-actions"><button type="button" className="pd-primary" disabled={saving||tooLong||!unsaved(note)} onClick={()=>notes.save(id)}>{saving?'Saving…':'Save note'}</button>{editing&&!dirty&&body.trim()!==''&&<button type="button" onClick={()=>setEditing(false)}>Stop editing</button>}{close}</div>}
 </section>;
}
