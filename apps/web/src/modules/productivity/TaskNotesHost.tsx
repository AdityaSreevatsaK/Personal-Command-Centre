import React,{useLayoutEffect,useRef,useState} from 'react';
import type {SessionClient} from '../workspace/session-client';
import type {NotesDeviceHost} from './NotesHost';
import {createTaskNotesClient,type TaskNotesClient,type TaskNoteView} from './task-note-client';
import {taskNoteText} from './task-note-content';
import {opaque,MAX_NOTE_BYTES} from '../../../../api/src/modules/productivity/note-envelope';
function TaskNotesEditor({client,taskId}:{client:TaskNotesClient;taskId:string}){
 const live=useRef(false),busy=useRef(false);
 const [view,setView]=useState<TaskNoteView|null>(null),[body,setBody]=useState(''),[working,setWorking]=useState(true),[notice,setNotice]=useState('Checking encrypted task notes…'),[unresolved,setUnresolved]=useState(false);
 const current=()=>live.current&&client.current();
 async function run(action:()=>Promise<TaskNoteView>,success:string,mutation=false){
  if(busy.current||!current())return;busy.current=true;setWorking(true);
  try{const result=await action();if(current()){setView(result);setBody(result.item?.text.body??'');setUnresolved(!result.writable);setNotice(result.writable?success:'Read-only. Check any previous note operation.');}}
  catch{if(current()){setView(null);setBody('');setUnresolved(true);setNotice(mutation?'Could not confirm the note change. Check its outcome before another change.':'Encrypted task notes unavailable.');}}
  finally{busy.current=false;if(current())setWorking(false);}
 }
 useLayoutEffect(()=>{live.current=true;void run(client.read,'');return()=>{live.current=false;};},[client]);
 const writable=!!view?.writable&&!working&&current(),valid=taskNoteText(taskId,body)!==null,changed=body!==(view?.item?.text.body??'');
 return <section aria-label="Private task notes" className="pd-card pd-task-notes"><h3>Private task notes</h3><p className="pd-muted">Encrypted, saved separately from task details. Save before leaving. Never included in task reminders or ordinary exports.</p>
 {notice&&<p role="status">{notice}</p>}
 {view&&<><label>Notes <textarea rows={5} maxLength={MAX_NOTE_BYTES} value={body} readOnly={!writable} onChange={e=>setBody(e.target.value)}/></label><p className="pd-muted">Up to 8 KiB including encrypted record metadata; line breaks and spaces are preserved in the saved text.</p>{!valid&&<p role="status">Notes exceed the permitted size or contain unsupported control characters.</p>}
 <div className="pd-actions"><button type="button" className="pd-primary" disabled={!writable||!valid||!changed} onClick={()=>void run(()=>client.save(body),'Note saved and verified.',true)}>Save notes</button>{view.item&&<button type="button" disabled={!writable} onClick={()=>{if(window.confirm('Delete this encrypted task note?'))void run(client.remove,'Note deleted and verified.',true);}}>Delete notes</button>}<button type="button" disabled={!writable||!changed} onClick={()=>setBody(view.item?.text.body??'')}>Discard edits</button></div></>}
 {unresolved&&<button type="button" disabled={working||!current()} onClick={()=>void run(client.reconcile,'Previous note outcome checked and records refreshed.')}>Check previous note operation</button>}
 {!unresolved&&!view&&!working&&<button type="button" disabled={!current()} onClick={()=>void run(client.read,'')}>Check access</button>}</section>;
}
// Mount only after an explicit task-editor action. The shared authority must
// verify the exact task, document step-up/consent, recovery and keyring.
export function TaskNotesHost({session,instanceKey,taskId,authority}:{session:SessionClient;instanceKey:string;taskId:string;authority?:NotesDeviceHost|undefined}){
 const [bound,setBound]=useState<{client:TaskNotesClient;taskId:string;instanceKey:string;authority:NotesDeviceHost}|null>(null),[failed,setFailed]=useState(false);
 useLayoutEffect(()=>{
  setBound(null);setFailed(false);if(!authority?.openTaskNote||!opaque(taskId)){setFailed(true);return;}
  const a=new AbortController(),signal=a.signal;let stopped=false,client:TaskNotesClient|null=null;
  const stop=(show:boolean)=>{if(stopped)return;stopped=true;a.abort();client?.retire();client=null;if(show){setBound(null);setFailed(true);}};
  const check=()=>{if(!session.canAccess(instanceKey,'productivity')||(client&&!client.current()))stop(true);};
  const unsubSession=session.subscribe(check),unsubDevice=authority.subscribe(check);
  void (async()=>{try{
   if(!await session.verifyFeature(instanceKey,'productivity',signal)||stopped)return stop(true);
   const binding=await authority.openTaskNote!(instanceKey,taskId,signal);if(stopped)return;
   if(!binding||binding.scope.instanceKey!==instanceKey||binding.port.taskId!==taskId||!binding.current()||!session.canAccess(instanceKey,'productivity'))return stop(true);
   client=createTaskNotesClient(taskId,{...binding,current:()=>!signal.aborted&&session.canAccess(instanceKey,'productivity')&&binding.current()});
   if(!client.current())return stop(true);setBound({client,taskId,instanceKey,authority});
  }catch{if(!stopped)stop(true);}})();
  return()=>{unsubSession();unsubDevice();stop(false);};
 },[session,instanceKey,taskId,authority]);
 return bound&&bound.taskId===taskId&&bound.instanceKey===instanceKey&&bound.authority===authority&&bound.client.current()?<TaskNotesEditor key={instanceKey+':'+taskId} client={bound.client} taskId={taskId}/>:<p role="status" className="pd-notice">{failed?'Private task notes are unavailable until secure document access is configured or unlocked. No note content is stored in ordinary tasks.':'Checking private document access…'}</p>;
}
