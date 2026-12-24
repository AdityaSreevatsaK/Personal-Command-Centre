import React,{useLayoutEffect,useRef,useState} from 'react';
import {createNotesClient,type ClientScope,type NotesClient,type NoteKeys,type NoteText,type OpenNote} from './notes-client';
import {createNotesTransport} from './notes-transport';
import type {SessionClient} from '../workspace/session-client';
import {opaque,MAX_NOTE_BYTES} from '../../../../api/src/modules/productivity/note-envelope';
import {showToast} from '../../core/toast-store';

// An explicit independent custody provider must be installed by the trusted host.
// No random/localStorage key, no server-delivered decryption key or owner ID guess.
export interface NotesDeviceHost {
 open(instanceKey:string,signal:AbortSignal):Promise<Readonly<{scope:ClientScope;keys:NoteKeys}>|null>;
 current(scope:ClientScope):boolean;
 verify(scope:ClientScope,signal:AbortSignal):Promise<boolean>;
 subscribe(listener:()=>void):()=>void;
}
type Bound=Readonly<{scope:ClientScope;client:NotesClient;current:()=>boolean}>;
const blank=():NoteText=>({kind:'note',title:'',body:''});
function NotesPanel({bound}:{bound:Bound}){
 const {client}=bound,live=useRef(false),busy=useRef(false);
 const [items,setItems]=useState<readonly OpenNote[]>([]),[next,setNext]=useState<string|null>(null),[edit,setEdit]=useState<OpenNote|null>(null),[draft,setDraft]=useState<NoteText>(blank),[writable,setWritable]=useState(false),[working,setWorking]=useState(false),[notice,setNotice]=useState('Verifying encrypted notes…');
 const current=()=>live.current&&bound.current();
 const reset=()=>{setEdit(null);setDraft(blank());};
 function clear(){setItems([]);setNext(null);reset();setWritable(false);}
 async function refresh(cursor:string|null=null){
  const canWrite=await client.syncAdmission();if(!current())return;
  setWritable(false);const page=await client.list(cursor);if(!current())return;
  setItems(page.items);setNext(page.nextCursor);reset();setWritable(canWrite);
  setNotice(canWrite?'Encrypted records read back.':'Writes blocked. Check any previous operation.');
 }
 async function run(action:()=>Promise<void>){
  if(busy.current||!current())return;busy.current=true;setWorking(true);setWritable(false);
  try{await action();}
  catch{if(current()){clear();setNotice('Notes unavailable or operation unresolved. Check the previous operation; never retry a held write.');}}
  finally{busy.current=false;if(current())setWorking(false);}
 }
 useLayoutEffect(()=>{live.current=true;void run(()=>refresh());return()=>{live.current=false;};},[bound]);
 const canWrite=bound.current()&&writable&&!working&&!client.blocked();
 function change(text:NoteText){if(!canWrite)return;const target=edit;
  void run(async()=>{if(target)await client.replace(target.id,target.revision,text);else await client.create(text);if(!current())return;await refresh();if(current())showToast('Committed and read back.');});
 }
 function remove(item:OpenNote){if(!canWrite||!window.confirm('Delete this note?'))return;
  void run(async()=>{await client.remove(item.id,item.revision);if(!current())return;await refresh();if(current())showToast('Deletion committed and read back.');});
 }
 return <section aria-label="Encrypted notes and journal">
  <h2>Notes and journal</h2><p role="status" aria-live="polite">{notice}</p>
  <div role="group" aria-label="Note record controls">
   <button type="button" disabled={working||!bound.current()} onClick={()=>void run(()=>refresh())}>Refresh notes</button>
   <button type="button" disabled={working||!bound.current()} onClick={()=>void run(async()=>{await client.reconcile();if(!current())return;await refresh();if(current())showToast('Previous receipt confirmed and read back.');})}>Check previous note operation</button>
   {next!==null&&<button type="button" disabled={working||!bound.current()} onClick={()=>void run(()=>refresh(next))}>Next page</button>}
  </div>
  <form onSubmit={event=>{event.preventDefault();if(canWrite)change(draft);}}>
   <fieldset disabled={!canWrite}><legend>{edit?'Edit note':'New note'}</legend>
    <label>Type<select value={draft.kind} onChange={e=>setDraft(x=>({...x,kind:e.target.value==='journal'?'journal':'note'}))}><option value="note">Note</option><option value="journal">Journal</option></select></label>
    <label>Title<input value={draft.title} maxLength={200} required onChange={e=>setDraft(x=>({...x,title:e.target.value}))}/></label>
    <label>Body<textarea value={draft.body} maxLength={MAX_NOTE_BYTES} onChange={e=>setDraft(x=>({...x,body:e.target.value}))}/></label>
    <button type="submit">Save encrypted note</button><button type="button" onClick={reset}>Cancel edit</button>
   </fieldset>
  </form>
  <div aria-label="Authorised notes">{items.map(item=><article key={item.id}>
   <h3>{item.text.title}</h3><p>{item.text.kind} · Revision {item.revision}</p><p>{item.text.body}</p>
   <button type="button" disabled={!canWrite} onClick={()=>{setEdit(item);setDraft({...item.text});}}>Edit note</button>
   <button type="button" disabled={!canWrite} onClick={()=>remove(item)}>Delete note</button>
  </article>)}</div>
 </section>;
}
// The session and independent device gate retire together; removal drops all
// decrypted DOM/state. No notes client lives across a changed session instance.
export function NotesHost({session,instanceKey,authority}:{session:SessionClient;instanceKey:string;authority:NotesDeviceHost}){
 const [bound,setBound]=useState<Bound|null>(null),[failed,setFailed]=useState(false);
 useLayoutEffect(()=>{
  setBound(null);setFailed(false);
  const abort=new AbortController(),signal=abort.signal;let admitted:Bound|null=null,stopped=false;
  const stop=(show:boolean)=>{if(stopped)return;stopped=true;abort.abort();admitted?.client.retire();admitted=null;if(show){setBound(null);setFailed(true);}};
  const check=()=>{if(!session.canAccess(instanceKey,'productivity')||(admitted&&!admitted.current()))stop(true);};
  const unsubSession=session.subscribe(check),unsubDevice=authority.subscribe(check);
  void (async()=>{
   try{
    if(!await session.verifyFeature(instanceKey,'productivity',signal)||stopped)return stop(true);
    const result=await authority.open(instanceKey,signal);if(stopped)return;
    if(!result||!opaque(result.scope.ownerScope)||result.scope.instanceKey!==instanceKey)return stop(true);
    const scope=Object.freeze({...result.scope});
    const current=()=>!stopped&&!signal.aborted&&session.canAccess(instanceKey,'productivity')&&authority.current(scope);
    const verify=async(s:ClientScope,requestSignal:AbortSignal)=>{
     if(s.ownerScope!==scope.ownerScope||s.instanceKey!==scope.instanceKey||requestSignal.aborted||!current())return false;
     const both=AbortSignal.any([signal,requestSignal]);
     const ok=await session.verifyFeature(instanceKey,'productivity',both)&&await authority.verify(scope,both);
     if(!ok||both.aborted||!current()){if(!requestSignal.aborted)stop(true);return false;}return true;
    };
    if(!await verify(scope,signal)||stopped)return stop(true);
    const transport=createNotesTransport(scope,{verify,csrf:s=>s.instanceKey===instanceKey&&s.ownerScope===scope.ownerScope&&current()?session.csrfFor(instanceKey):null});
    admitted=Object.freeze({scope,current,client:createNotesClient(scope,result.keys,transport)});
    if(!current())return stop(true);setBound(admitted);
   }catch{if(!stopped)stop(true);}
  })();
  return()=>{unsubSession();unsubDevice();stop(false);};
 },[session,instanceKey,authority]);
 return bound&&bound.scope.instanceKey===instanceKey&&bound.current()?<NotesPanel key={instanceKey} bound={bound}/>:<p role="status">{failed?'Encrypted notes unavailable.':'Verifying approved notes device…'}</p>;
}
