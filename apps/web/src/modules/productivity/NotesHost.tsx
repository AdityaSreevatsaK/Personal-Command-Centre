import React,{useLayoutEffect,useRef,useState} from 'react';
import {createNotesClient,type ClientScope,type NotesClient,type NoteKeys,type NoteText,type OpenNote} from './notes-client';
import {createNotesTransport} from './notes-transport';
import type {TaskNoteBinding} from './task-note-client';
import {copyPrompt,inLibrary,libraryMatches,validNoteText,type LibraryPage} from './note-content';
import './private-library.css';
import type {SessionClient} from '../workspace/session-client';
import {opaque,MAX_NOTE_BYTES} from '../../../../api/src/modules/productivity/note-envelope';

// An explicit independent custody provider must be installed by the trusted host.
// No random/localStorage key, no server-delivered decryption key or owner ID guess.
export interface NotesDeviceHost {
 // Implement only with the reviewed shared document provider; never reuse a general library list.
 openTaskNote?(instanceKey:string,taskId:string,signal:AbortSignal):Promise<TaskNoteBinding|null>;
 open(instanceKey:string,signal:AbortSignal):Promise<Readonly<{scope:ClientScope;keys:NoteKeys}>|null>;
 current(scope:ClientScope):boolean;
 verify(scope:ClientScope,signal:AbortSignal):Promise<boolean>;
 subscribe(listener:()=>void):()=>void;
 send?(url:string,init:RequestInit):Promise<Response>;
 retire?():void;
}
type Bound=Readonly<{scope:ClientScope;client:NotesClient;current:()=>boolean}>;
const blank=(page:LibraryPage):Extract<NoteText,{kind:'note'|'journal'|'prompt'}>=>({kind:page==='prompts'?'prompt':'note',title:'',body:'',folder:null});
const MAX_VISIBLE=100;
function NotesPanel({bound,page}:{bound:Bound;page:LibraryPage}){
 const {client}=bound,live=useRef(false),busy=useRef(false),copyGeneration=useRef(0);
 const [items,setItems]=useState<readonly OpenNote[]>([]),[next,setNext]=useState<string|null>(null),[edit,setEdit]=useState<OpenNote|null>(null),[draft,setDraft]=useState<Extract<NoteText,{kind:'note'|'journal'|'prompt'}>>(()=>blank(page)),[writable,setWritable]=useState(false),[working,setWorking]=useState(false),[notice,setNotice]=useState('Verifying encrypted records…');
 const [search,setSearch]=useState(''),[folder,setFolder]=useState<string|null>(null),[copyStatus,setCopyStatus]=useState(''),[loaded,setLoaded]=useState(false);
 const prompt=page==='prompts',name=prompt?'prompt':'note';
 const current=()=>live.current&&bound.current();
 const reset=()=>{setEdit(null);setDraft(blank(page));};
 function clear(){copyGeneration.current++;setItems([]);setNext(null);reset();setSearch('');setFolder(null);setCopyStatus('');setWritable(false);setLoaded(false);}
 async function refresh(){
  const canWrite=await client.syncAdmission();if(!current())return;
  setWritable(false);const result=await client.list();if(!current())return;
  if(result.items.some(item=>item.text.kind==='task-note'))throw Error('NOTE_UNAVAILABLE');setItems(result.items);setNext(result.nextCursor);reset();setWritable(canWrite);setLoaded(true);
  setNotice(canWrite?'Encrypted records read back.':'Writes blocked. Check any previous operation.');
 }
 async function run(action:()=>Promise<void>){
  if(busy.current||!current())return;busy.current=true;setWorking(true);
  try{await action();}
  catch{if(current()){clear();setNotice('Notes unavailable or operation unresolved. Check the previous operation; never retry a held write.');}}
  finally{busy.current=false;if(current())setWorking(false);}
 }
 useLayoutEffect(()=>{live.current=true;void run(refresh);return()=>{live.current=false;copyGeneration.current++;};},[bound,page]);
 const canWrite=bound.current()&&writable&&!working&&!client.blocked();
 const valid=validNoteText(draft),dirty=edit!==null?JSON.stringify(edit.text)!==JSON.stringify(draft):draft.title!==''||draft.body!==''||!!draft.folder;
 function confirmDiscard(){return !dirty||window.confirm('Discard unsaved changes?');}
 function change(text:NoteText){if(!canWrite||!validNoteText(text)||!inLibrary(text,page))return;const target=edit;
  void run(async()=>{setWritable(false);if(target)await client.replace(target.id,target.revision,text);else await client.create(text);if(!current())return;await refresh();if(current())setNotice('Committed and read back.');});
 }
 function remove(item:OpenNote){if(!canWrite||!inLibrary(item.text,page)||!confirmDiscard()||!window.confirm('Delete this '+name+'?'))return;
  void run(async()=>{setWritable(false);await client.remove(item.id,item.revision);if(!current())return;await refresh();if(current())setNotice('Deletion committed and read back.');});
 }
 function loadMore(){if(next===null||items.length>=MAX_VISIBLE||!confirmDiscard())return;const cursor=next;
  void run(async()=>{const result=await client.list(cursor);if(!current())return;
   const seen=new Set(items.map(x=>x.id));if(result.items.some(x=>seen.has(x.id)||x.text.kind==='task-note')||result.nextCursor===cursor||items.length+result.items.length>MAX_VISIBLE)throw Error('NOTE_UNAVAILABLE');
   setItems([...items,...result.items]);setNext(result.nextCursor);reset();setNotice('Additional encrypted records read back.');});
 }
 async function copy(item:OpenNote){if(!current()||!prompt||working)return;const generation=++copyGeneration.current;setCopyStatus('');
  const ok=await copyPrompt(item.text,value=>navigator.clipboard.writeText(value));if(current()&&generation===copyGeneration.current)setCopyStatus(ok?'Prompt copied verbatim.':'Clipboard unavailable. No copy confirmed.');
 }
 const library=items.filter((item):item is OpenNote&{text:Extract<NoteText,{kind:'note'|'journal'|'prompt'}>}=>item.text.kind!=='task-note'&&inLibrary(item.text,page)),folders=[...new Set(library.map(x=>x.text.folder??''))].sort((a,b)=>a.localeCompare(b));
 const visible=library.filter(item=>libraryMatches(item.text,page,search,folder));
 const groups=[...new Set(visible.map(x=>x.text.folder??''))].sort((a,b)=>a.localeCompare(b));
 return <section className="pcc-private-library" aria-label={prompt?'Encrypted prompt library':'Encrypted notes and journal'}>
  <header className="pl-heading"><div><small>PRIVATE LIBRARY</small><h2>{prompt?'Prompt Library':'Notes'}</h2><p>{prompt?'Save reusable prompts. Copy the exact stored text, never execute it here.':'Keep your thoughts organised in encrypted folders.'}</p></div>{!canWrite&&<span className="pl-chip">{working?'Checking…':'Read-only'}</span>}</header>
  <p role="status" aria-live="polite">{notice}</p>
  <div className="pl-actions" role="group" aria-label="Library controls">
   <button type="button" disabled={working||!bound.current()} onClick={()=>{if(confirmDiscard())void run(refresh);}}>Refresh {prompt?'prompts':'notes'}</button>
   <button type="button" disabled={working||!bound.current()} onClick={()=>{if(!confirmDiscard())return;void run(async()=>{await client.reconcile();if(!current())return;await refresh();if(current())setNotice('Previous receipt confirmed and read back.');});}}>Check previous note operation</button>
  </div>
  <form className="pl-card" onSubmit={event=>{event.preventDefault();if(canWrite&&valid)change(draft);}}>
   <fieldset disabled={!canWrite}><legend>{edit?'Edit '+name:'New '+name}</legend>
    {!prompt&&<label>Type<select value={draft.kind} onChange={e=>setDraft(x=>({...x,kind:e.target.value==='journal'?'journal':'note'}))}><option value="note">Note</option><option value="journal">Journal</option></select></label>}
    <label>Title<input value={draft.title} maxLength={200} required onChange={e=>setDraft(x=>({...x,title:e.target.value}))}/></label>
    <label>{prompt?'Group':'Folder'} (optional)<input value={draft.folder??''} maxLength={80} placeholder={prompt?'e.g. Coding':'e.g. Personal'} onChange={e=>setDraft(x=>({...x,folder:e.target.value||null}))}/></label>
    <label>{prompt?'Prompt text':'Body'}<textarea className={prompt?'pl-code-input':undefined} rows={prompt?9:6} spellCheck={!prompt} value={draft.body} maxLength={MAX_NOTE_BYTES} onChange={e=>setDraft(x=>({...x,body:e.target.value}))}/></label>
    <p className="pl-muted">Title, folder and text together must fit within the 8 KiB encrypted record limit. Save explicitly; no autosave or implicit writes.</p>
    {!valid&&draft.title.trim()&&<p role="status">Check the title, folder and combined text size before saving.</p>}
    <div className="pl-actions"><button className="pl-primary" type="submit" disabled={!valid}>{prompt?'Save encrypted prompt':'Save encrypted note'}</button><button type="button" onClick={()=>{if(confirmDiscard())reset();}}>Cancel edit</button></div>
   </fieldset>
  </form>
  <div className="pl-heading"><div><h3>{prompt?'Saved prompts':'Saved notes'}</h3><small>Search loaded records only. {loaded?library.length+' loaded.':''}</small></div><div className="pl-filters"><label>Search<input type="search" maxLength={200} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Title, text or folder"/></label><label>{prompt?'Group':'Folder'}<select value={folder===null?'all':'folder:'+folder} onChange={e=>setFolder(e.target.value==='all'?null:e.target.value.slice(7))}><option value="all">All</option>{folders.map(x=><option value={'folder:'+x} key={x}>{x||'Ungrouped'}</option>)}</select></label></div></div>
  {copyStatus&&<p role="status" aria-live="polite">{copyStatus}</p>}
  {loaded&&visible.length===0&&<p className="pl-muted">{library.length?'No loaded records match.':next!==null?'No records of this type in the loaded pages. Load more to continue.':'No saved records of this type.'}</p>}
  <div aria-label={prompt?'Authorised prompts':'Authorised notes'}>{groups.map(group=><section className="pl-group" key={group}><h3>{group||'Ungrouped'}</h3>{visible.filter(x=>(x.text.folder??'')===group).map(item=><article className="pl-card" key={item.id}>
   <header className="pl-heading"><div><h4>{item.text.title}</h4><small>{prompt?'Prompt':item.text.kind==='journal'?'Journal':'Note'} · Revision {item.revision}</small></div>{prompt&&<button className="pl-primary" type="button" disabled={working||!bound.current()} onClick={()=>void copy(item)}>Copy prompt</button>}</header>
   {prompt?<pre className="pl-code"><code>{item.text.body}</code></pre>:<p className="pl-body">{item.text.body}</p>}
   <div className="pl-actions"><button type="button" disabled={!canWrite} onClick={()=>{if(confirmDiscard()){setEdit(item);setDraft({...item.text});}}}>Edit {name}</button><button type="button" disabled={!canWrite} onClick={()=>remove(item)}>Delete {name}</button></div>
  </article>)}</section>)}</div>
  {next!==null&&items.length<MAX_VISIBLE&&<button type="button" disabled={working||!bound.current()} onClick={loadMore}>Load more records</button>}
  {next!==null&&items.length>=MAX_VISIBLE&&<p className="pl-muted">This view is limited to 100 encrypted records. Search is not a complete library scan.</p>}
 </section>;
}
// The session and independent device gate retire together; removal drops all
// decrypted DOM/state. No notes client lives across a changed session instance.
export function NotesHost({session,instanceKey,authority,page='notes'}:{session:SessionClient;instanceKey:string;authority:NotesDeviceHost;page?:LibraryPage}){
 const [bound,setBound]=useState<Bound|null>(null),[failed,setFailed]=useState(false);
 useLayoutEffect(()=>{
  setBound(null);setFailed(false);
  const abort=new AbortController(),signal=abort.signal;let admitted:Bound|null=null,stopped=false;
  const stop=(show:boolean)=>{if(stopped)return;stopped=true;abort.abort();admitted?.client.retire();admitted=null;if(show){authority.retire?.();setBound(null);setFailed(true);}};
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
    const transport=createNotesTransport(scope,{verify,csrf:s=>s.instanceKey===instanceKey&&s.ownerScope===scope.ownerScope&&current()?session.csrfFor(instanceKey):null},authority.send);
    admitted=Object.freeze({scope,current,client:createNotesClient(scope,result.keys,transport)});
    if(!current())return stop(true);setBound(admitted);
   }catch{if(!stopped)stop(true);}
  })();
  return()=>{unsubSession();unsubDevice();stop(false);};
 },[session,instanceKey,authority]);
 return bound&&bound.scope.instanceKey===instanceKey&&bound.current()?<NotesPanel key={instanceKey+':'+page} bound={bound} page={page}/>:<p role="status">{failed?'Encrypted notes unavailable.':'Verifying approved notes device…'}</p>;
}
