import React,{useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {Directory} from '../../../../api/src/modules/gateway/domain';
import {IMPORT_UNDONE,PORTABLE_LIMIT,importMessage,portableSelection,previewMigration,prepareMissingDestinations,type Portable} from './migration';
import type {GatewayMutation} from './directory-controller';
// While `saving` names a save, the panel stays as it is and its save buttons are locked.
export function GatewayMigration({directory,commit,saving='',rollbackKey}:{directory:Directory;saving?:string;commit?:((command:GatewayMutation,done:string)=>void)|undefined;rollbackKey?:string|null|undefined}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<ReadonlySet<string>>(new Set()),[preview,setPreview]=useState<ReturnType<typeof previewMigration>|null>(null),[message,setMessage]=useState(''),[portable,setPortable]=useState<Portable|null>(null),[confirmed,setConfirmed]=useState(false);
 const [missingOnly,setMissingOnly]=useState(false);
 const revision=useRef(0);
 // A chosen file and its preview hold only for these exact applications. A list that was read again
 // without a change, as after an import that was not saved, keeps them.
 const applications=useMemo(()=>JSON.stringify(directory),[directory]);
 useLayoutEffect(()=>{revision.current++;setSelected(new Set());setPreview(null);setPortable(null);setConfirmed(false);setMessage(preview?'Your applications have changed. Choose the file again.':'');return()=>{revision.current++;};},[applications]);
 const clear=()=>{revision.current++;setSelected(new Set());setPreview(null);setPortable(null);setConfirmed(false);setMessage('');setOpen(false);};
 async function inspect(file:File){
  const ticket=++revision.current;setPreview(null);setPortable(null);setConfirmed(false);setMessage('');
  if(file.size>PORTABLE_LIMIT){setMessage('File exceeds the import limit.');return;}
  try{const bytes=await file.arrayBuffer();if(ticket!==revision.current)return;if(bytes.byteLength>PORTABLE_LIMIT)throw Error('invalid');const data:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));const prepared=missingOnly?prepareMissingDestinations(directory,data):null;
   if(missingOnly&&!prepared){setMessage('Invalid or conflicting seed file. No records changed.');return;}
   const result=prepared?.preview??previewMigration(directory,data);setPreview(result);if(result.ok&&bytes.byteLength<=65536)setPortable(prepared?.portable??data as Portable);}
  catch{if(ticket===revision.current)setMessage('Invalid migration file. No records changed.');}
 }
 function download(){
  setMessage('');
  try{const payload=portableSelection(directory,selected);if(!payload){setMessage('Select valid, non-sensitive links.');return;}
   const text=JSON.stringify(payload,null,2);const blob=new Blob([text],{type:'application/json'});if(blob.size>PORTABLE_LIMIT)throw Error('invalid');
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='pcc-gateway-links.json';try{a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),0);}
  }catch{setMessage('Export unavailable.');}
 }
 if(!open)return <button type="button" onClick={()=>setOpen(true)}>Import / export links</button>;
 return <section aria-label="Gateway migration">
 <h3>Import / export links</h3><p>Select only non-sensitive public HTTPS links. Preview stays on this device; an explicitly confirmed import sends the file to your authenticated workspace. {commit?'A single import adds at most 20 records, without overwriting existing links.':'Import is not currently available. Preview/export remain local; no records can be changed here.'}</p>
 <label><input type="checkbox" aria-label="Skip existing destinations" checked={missingOnly} onChange={e=>{revision.current++;setMissingOnly(e.currentTarget.checked);setPreview(null);setPortable(null);setConfirmed(false);setMessage('Select the file again to preview with this option.');}}/>Skip existing destinations across all categories (seed mode)</label>
 <label>Preview a PCC JSON file <input type="file" accept=".json,application/json" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void inspect(file);}}/></label>
 {preview&&<p role="status">{preview.ok?'New categories: '+preview.categoriesToAdd+'; new links: '+preview.linksToAdd+'; duplicates: '+preview.duplicates+'; conflicts: '+preview.conflicts+'. No records changed.':'Invalid or over-limit migration. No records changed.'}</p>}
 {preview?.ok&&preview.conflicts>0&&<p role="alert">Resolve conflicts before importing. Existing entries will not be changed.</p>}
 {preview?.ok&&preview.conflicts===0&&preview.categoriesToAdd+preview.linksToAdd===0&&<p role="status">All destinations already present. Nothing to import.</p>}
 {missingOnly&&preview?.ok&&portable&&portable.categories.length>0&&<details><summary>Review proposed links ({preview.linksToAdd})</summary>{portable.categories.map(c=><div key={c.label}><h4>{c.label}</h4><ul>{c.links.map(l=><li key={l.url}>{l.label} <small style={{overflowWrap:'anywhere'}}>{l.url}</small></li>)}</ul></div>)}</details>}
 {commit&&preview?.ok&&preview.categoriesToAdd+preview.linksToAdd>0&&<div><label><input type="checkbox" aria-label="Confirm non-sensitive import" checked={confirmed} onChange={e=>setConfirmed(e.currentTarget.checked)}/>I confirm all selected records and URLs are non-sensitive.</label><button type="button" aria-busy={saving==='importPortable'||undefined} disabled={!!saving||!confirmed||portable===null||preview.conflicts!==0||preview.categoriesToAdd+preview.linksToAdd<1||preview.categoriesToAdd+preview.linksToAdd>20} onClick={()=>{if(!confirmed||portable===null)return;commit({kind:'importPortable',portable,expected:[...directory.categories,...directory.links].map(x=>({id:x.id,revision:x.revision}))},importMessage(preview));setConfirmed(false);}}>{saving==='importPortable'?'Saving…':'Import new records'}</button></div>}
 {commit&&rollbackKey&&<button type="button" aria-busy={saving==='rollbackImport'||undefined} disabled={!!saving} onClick={()=>commit({kind:'rollbackImport',originalKey:rollbackKey},IMPORT_UNDONE)}>{saving==='rollbackImport'?'Saving…':'Undo latest unchanged import'}</button>}
 <fieldset><legend>Export selected non-sensitive links</legend>{directory.categories.map(c=><div key={c.id}><h4>{c.label}</h4>{directory.links.filter(l=>l.categoryId===c.id).map(l=>{const key=JSON.stringify([l.id,l.revision]);return <label key={key}><input type="checkbox" checked={selected.has(key)} onChange={e=>{const checked=e.currentTarget.checked;setSelected(old=>{const next=new Set(old);if(checked)next.add(key);else next.delete(key);return next;});}}/>{l.label} ({l.url})</label>;})}</div>)}</fieldset>
 <button type="button" disabled={!selected.size} onClick={download}>Export selected links</button> <button type="button" onClick={clear}>Close and clear</button>
 {message&&<p role="status">{message}</p>}
 </section>;
}
