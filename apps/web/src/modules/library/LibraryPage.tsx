import React,{memo,useEffect,useState,useSyncExternalStore} from 'react';
import {bodyBytes,LIBRARY_LIMITS,type LibraryKind} from '../../../../../packages/shared-core/private-library';
import {plainText,plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {HomeIcon} from '../workspace/HomeIcon';
import {FormattedText,FormattedTitle,FormatHint} from '../../core/FormattedText';
import {formatPlannerInstant} from '../productivity/planner-presentation';
import {failureReason,staleNotice} from '../workspace/resilient-read';
import {allTags,draftContent,draftDirty,findItems,isOpen,untitled,type Draft,type Library,type LibraryWrite,type OpenItem} from './library-client';
import './library.css';
const words:Readonly<Record<LibraryKind,Readonly<{one:string;many:string;add:string;body:string}>>>={
 note:{one:'note',many:'notes',add:'New note',body:'Note'},
 prompt:{one:'prompt',many:'prompts',add:'New prompt',body:'Prompt'}
};
// Where the address says the visitor is, for a library whose records have addresses of their own.
// Without one, the page itself remembers which record is open.
export type LibraryPlace=Readonly<{
 id:string|null;       // the record to show, or null for the list
 editing:boolean;      // the draft belongs to this address, so its form is shown
 listHref:string;
 itemHref:(id:string)=>string;
 toList:(event:React.MouseEvent<HTMLAnchorElement>)=>void;
 create:()=>void;
 edit:(id:string)=>void;
 resume:()=>void;      // back to the form of an unfinished draft
 remove:(item:OpenItem)=>void;
}>;
function CopyButton({text,name}:{text:string;name:string}){
 const [result,setResult]=useState<'Copied'|'Copy failed'|null>(null);
 useEffect(()=>{if(!result)return;const timer=setTimeout(()=>setResult(null),2000);return()=>clearTimeout(timer);},[result]);
 const copy=()=>{void navigator.clipboard.writeText(text).then(()=>setResult('Copied'),()=>setResult('Copy failed'));};
 return <button type="button" aria-label={'Copy '+name} onClick={copy}><span aria-live="polite">{result??'Copy'}</span></button>;
}
// The start of the text, enough for a card's four lines, however long the whole is.
const Preview=memo(({body}:{body:string})=><span className="lib-preview">{plainText(body.slice(0,2000)).slice(0,280)}</span>);
function problem({fields}:Draft):string|null{
 if(draftContent(fields))return null;
 if(!fields.title.trim()&&!fields.body.trim())return 'Add a title or some text to save.';
 if(bodyBytes(fields.body)>LIBRARY_LIMITS.bodyBytes)return 'The text is too long to save. The limit is 32 KB.';
 return 'Use at most '+LIBRARY_LIMITS.tags+' tags of up to '+LIBRARY_LIMITS.tag+' characters each.';
}
function message(write:LibraryWrite,kind:LibraryKind,drafting:boolean):string{
 const name='“'+plainTitle(write.title)+'”';
 if(write.phase==='sending')return (write.operation==='delete'?'Deleting ':'Saving ')+name+'…';
 if(write.phase==='checking')return 'Checking what happened to '+name+'…';
 if(write.phase==='unconfirmed')return 'No answer came back, so '+name+' may or may not have changed.'+(write.checked?' It is still not confirmed. Try the check again shortly.':'');
 if(write.phase==='full')return 'You have reached the limit of '+LIBRARY_LIMITS.records+' '+words[kind].many+'. Delete one, then try again.';
 if(write.phase==='changed')return name+' was changed or deleted elsewhere, so nothing was overwritten.'+(drafting?' Your text is still here: save it as a new copy, or cancel to see the newer version.':' The newer version is shown.');
 if(write.phase==='unreached')return 'The server could not be reached, so '+name+' was not changed.'+(drafting?' Your text is still here.':'')+' Try again.';
 // A check only matches the latest write, so it cannot rule out one that was edited since.
 const outcome=write.checked?'Checked: your change to '+name+' was not found. Either it was not saved, or it was saved and then changed elsewhere.':name+' was not changed.';
 return outcome+(drafting?' Your text is still here.':'')+' Try again.';
}
function WriteStatus({library,write,drafting}:{library:Library;write:LibraryWrite|null;drafting:boolean}){
 return <div className="lib-status" role="status">
  {write&&<div className="lib-notice"><p>{message(write,library.kind,drafting)}</p>
   {write.phase==='unconfirmed'&&<button type="button" className="lib-primary" onClick={library.check}>Check now</button>}
   {write.phase==='changed'&&drafting&&<button type="button" className="lib-primary" onClick={library.saveAsNew}>Save as a new copy</button>}
  </div>}
 </div>;
}
function Editor({library,draft,busy,changed}:{library:Library;draft:Draft;busy:boolean;changed:boolean}){
 const [discarding,setDiscarding]=useState(false);
 const {fields}=draft,text=words[library.kind],dirty=draftDirty(draft),reason=problem(draft);
 // A conflicting revision can only be kept as a copy, which has its own button.
 const blocked=busy||changed||reason!==null||draft.revision!==null&&!dirty;
 return <form className="lib-panel lib-editor" aria-label={(draft.revision===null?'New ':'Edit ')+text.one} onSubmit={event=>{event.preventDefault();if(!blocked)library.save();}}>
  <h3 tabIndex={-1}>{(draft.revision===null?'New ':'Edit ')+text.one}</h3>
  <fieldset disabled={busy}>
   <label>Title<input value={fields.title} maxLength={LIBRARY_LIMITS.title} onChange={event=>library.change({title:event.target.value})}/></label>
   <label>{text.body}<textarea value={fields.body} rows={14} aria-describedby="lib-format" onChange={event=>library.change({body:event.target.value})}/></label>
   <p className="lib-muted"><FormatHint id="lib-format"/></p>
   <label>Tags, separated by commas<input value={fields.tags} autoCapitalize="none" onChange={event=>library.change({tags:event.target.value})}/></label>
   <label className="lib-check"><input type="checkbox" checked={fields.pinned} onChange={event=>library.change({pinned:event.target.checked})}/> Pin to the top</label>
  </fieldset>
  {dirty&&reason&&<p className="lib-muted" role="alert">{reason}</p>}
  {discarding?<div className="lib-actions"><span>Discard what you typed?</span><button type="button" className="lib-danger" disabled={busy} onClick={library.discard}>Discard</button><button type="button" onClick={()=>setDiscarding(false)}>Keep editing</button></div>
   :<div className="lib-actions"><button type="submit" className="lib-primary" disabled={blocked}>Save</button><button type="button" disabled={busy} onClick={()=>{if(dirty)setDiscarding(true);else library.discard();}}>Cancel</button></div>}
 </form>;
}
// Leaving the form keeps what was typed. Nothing else is changed until it is saved or dropped.
function Unfinished({library,draft,busy,resume}:{library:Library;draft:Draft;busy:boolean;resume:()=>void}){
 const [discarding,setDiscarding]=useState(false),{one}=words[library.kind];
 return <div className="lib-notice" role="group" aria-label={'Unsaved '+one}>
  {discarding?<><p>Discard what you typed?</p><div className="lib-actions"><button type="button" className="lib-danger" disabled={busy} onClick={library.discard}>Discard</button><button type="button" onClick={()=>setDiscarding(false)}>Keep it</button></div></>
   :<><p>{draft.revision===null?'You have a new '+one+' that is not saved.':'You have unsaved changes to “'+plainTitle(draft.base.title||untitled(library.kind))+'”.'} Save or discard it before you change another {one}.</p><div className="lib-actions"><button type="button" className="lib-primary" onClick={resume}>Continue editing</button><button type="button" disabled={busy} onClick={()=>setDiscarding(true)}>Discard</button></div></>}
 </div>;
}
function Missing({library,place,locked}:{library:Library;place:LibraryPlace;locked:boolean}){
 const {one,many}=words[library.kind];
 return <div className="lib-panel lib-detail"><h3 tabIndex={-1}>{locked?'This '+one+' cannot be opened':'This '+one+' was not found'}</h3>
  <p className="lib-muted">{locked?'It cannot be opened with the current encryption key. Nothing has been deleted.':'It may have been deleted, or the address may be incomplete.'}</p>
  <a className="ws-view lib-back" href={place.listHref} onClick={place.toList}>Back to all {many}</a></div>;
}
function Detail({library,item,busy,place,draft}:{library:Library;item:OpenItem;busy:boolean;place:LibraryPlace|undefined;draft:Draft|null}){
 const [deleting,setDeleting]=useState(false),[original,setOriginal]=useState(false);
 const held=busy||draft!==null;
 const {content}=item,title=content.title||untitled(library.kind),name=plainTitle(title);
 return <article className="lib-panel lib-detail" aria-label={name}>
  {place?<><a className="ws-view lib-back" href={place.listHref} onClick={place.toList}>Back to all {words[library.kind].many}</a>
   <div className="lib-heading"><h3 tabIndex={-1}><FormattedTitle text={title}/></h3><button type="button" className="lib-edit" aria-label={'Edit '+words[library.kind].one} title={'Edit '+words[library.kind].one} disabled={busy||draft!==null&&draft.id!==item.id} onClick={()=>place.edit(item.id)}><HomeIcon name="edit"/></button></div></>
   :<><button type="button" className="lib-back" onClick={()=>library.open(null)}>Back to all {words[library.kind].many}</button>
   <h3><FormattedTitle text={title}/></h3></>}
  <p className="lib-muted">{content.pinned?'Pinned · ':''}Updated {formatPlannerInstant(item.updatedAt)}</p>
  {content.tags.length>0&&<ul className="lib-tags" aria-label="Tags">{content.tags.map(tag=><li key={tag}>{tag}</li>)}</ul>}
  {content.body&&<label className="lib-original"><input type="checkbox" role="switch" checked={original} onChange={event=>setOriginal(event.target.checked)}/> Show original text</label>}
  {original?<div className="lib-body lib-raw">{content.body}</div>:<div className="lib-body"><FormattedText text={content.body}/></div>}
  {deleting?<div className="lib-actions"><span>Delete this {words[library.kind].one} for good?</span><button type="button" className="lib-danger" disabled={held} onClick={()=>{setDeleting(false);(place??library).remove(item);}}>Delete</button><button type="button" onClick={()=>setDeleting(false)}>Keep it</button></div>
   :<div className="lib-actions">{!place&&<button type="button" className="lib-primary" disabled={busy} onClick={()=>library.edit(item)}>Edit</button>}<CopyButton text={content.body} name={name}/><button type="button" disabled={held} onClick={()=>library.pin(item)}>{content.pinned?'Unpin':'Pin'}</button><button type="button" disabled={held} onClick={()=>setDeleting(true)}>Delete</button></div>}
 </article>;
}
export function LibraryPage({library,place}:{library:Library;place?:LibraryPlace}){
 const reading=useSyncExternalStore(library.reading.subscribe,library.reading.getSnapshot);
 const {openId:remembered,draft,write}=useSyncExternalStore(library.editing.subscribe,library.editing.getSnapshot);
 const [query,setQuery]=useState(''),[tag,setTag]=useState<string|null>(null);
 useEffect(()=>{library.reading.load();return library.reading.cancel;},[library]);
 const text=words[library.kind],{data,pending,failure}=reading;
 const busy=write!==null&&['sending','unconfirmed','checking'].includes(write.phase);
 const openId=place?place.id:remembered,drafting=draft!==null&&(place?.editing??true);
 const status=<><WriteStatus library={library} write={write} drafting={drafting}/>{place&&draft&&!drafting&&<Unfinished key={draft.id} library={library} draft={draft} busy={busy} resume={place.resume}/>}</>;
 // Typed text outranks the list: it stays on screen whatever the last read said.
 if(draft&&drafting)return <div className="lib">{status}<Editor key={draft.id} library={library} draft={draft} busy={busy} changed={write?.phase==='changed'}/></div>;
 if(!data)return <div className="lib">{status}<div className="lib-panel"><p role="status">{pending?(failure?'Still trying to load your '+text.many+'…':'Loading your '+text.many+'…'):'Your '+text.many+' couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.'}</p>{!pending&&<button type="button" onClick={library.reading.load}>Try again</button>}</div></div>;
 if(!data.available)return <div className="lib">{status}<div className="lib-panel"><h3>Not set up yet</h3><p className="lib-muted" role="status">Private {text.many} are not switched on for this site, so nothing is loaded or saved here. The rest of Taiyou Home works as usual.</p><button type="button" disabled={pending} onClick={library.reading.load}>Check again</button></div></div>;
 const stale=staleNotice(reading,'earlier'),readable=data.items.filter(isOpen),unreadable=data.items.length-readable.length;
 const open=readable.find(item=>item.id===openId),missing=place!==undefined&&openId!==null&&!open;
 if(missing&&pending)return <div className="lib">{status}<div className="lib-panel"><p role="status">Loading your {text.many}…</p></div></div>;
 const tags=allTags(data.items),activeTag=tag!==null&&tags.includes(tag)?tag:null,found=findItems(data.items,query,activeTag);
 return <div className="lib">{status}
  {stale&&<div className="lib-notice"><p>{stale}</p>{!pending&&<button type="button" onClick={library.reading.load}>Try again</button>}</div>}
  {open?<Detail key={open.id} library={library} item={open} busy={busy} place={place} draft={draft}/>:place&&missing?<Missing library={library} place={place} locked={data.items.some(item=>item.id===openId)}/>:<>
   <div className="lib-tools"><input type="search" aria-label={'Search '+text.many} placeholder={'Search '+text.many} value={query} onChange={event=>setQuery(event.target.value)}/><button type="button" className="lib-primary" disabled={busy||draft!==null} onClick={place?.create??library.create}>{text.add}</button></div>
   {tags.length>0&&<div className="lib-filter" role="group" aria-label="Filter by tag">{tags.map(name=><button key={name} type="button" aria-pressed={activeTag===name} onClick={()=>setTag(activeTag===name?null:name)}>{name}</button>)}</div>}
   {unreadable>0&&<p className="lib-notice" role="alert">{unreadable} saved {unreadable===1?text.one+' cannot':text.many+' cannot'} be opened with the current encryption key. Nothing has been deleted.</p>}
   {found.length===0?(readable.length>0||unreadable===0)&&<div className="lib-panel"><p className="lib-muted">{readable.length===0?'No '+text.many+' yet.':'Nothing matches your search.'}</p></div>
    :<ul className="lib-grid">{found.map(item=>{const title=item.content.title||untitled(library.kind),inside=<><strong><FormattedTitle text={title} links={false}/></strong><Preview body={item.content.body}/><span className="lib-muted">{item.content.pinned?'Pinned · ':''}{formatPlannerInstant(item.updatedAt)}{item.content.tags.length>0?' · '+item.content.tags.join(', '):''}</span></>;return <li key={item.id} className="lib-card" data-pinned={item.content.pinned}>
      {place?<a className="lib-open" href={place.itemHref(item.id)}>{inside}</a>:<button type="button" className="lib-open" onClick={()=>library.open(item.id)}>{inside}</button>}
      {library.kind==='prompt'&&<CopyButton text={item.content.body} name={plainTitle(title)}/>}
     </li>;})}</ul>}
  </>}
 </div>;
}
