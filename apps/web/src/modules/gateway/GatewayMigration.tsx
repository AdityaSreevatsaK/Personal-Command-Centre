import React,{useLayoutEffect,useRef,useState} from 'react';
import type {Directory} from '../../../../api/src/modules/gateway/domain';
import {PORTABLE_LIMIT,portableSelection,previewMigration} from './migration';
export function GatewayMigration({directory}:{directory:Directory}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<ReadonlySet<string>>(new Set()),[preview,setPreview]=useState<ReturnType<typeof previewMigration>|null>(null),[message,setMessage]=useState('');
 const revision=useRef(0);
 useLayoutEffect(()=>{revision.current++;setSelected(new Set());setPreview(null);setMessage('');return()=>{revision.current++;};},[directory]);
 const clear=()=>{revision.current++;setSelected(new Set());setPreview(null);setMessage('');setOpen(false);};
 async function inspect(file:File){
  const ticket=++revision.current;setPreview(null);setMessage('');
  if(file.size>PORTABLE_LIMIT){setMessage('File exceeds the import limit.');return;}
  try{const bytes=await file.arrayBuffer();if(ticket!==revision.current)return;if(bytes.byteLength>PORTABLE_LIMIT)throw Error('invalid');const data:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));setPreview(previewMigration(directory,data));}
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
 <h3>Import / export links</h3><p>Select only non-sensitive links. Files remain on this device. Import preview does not save anything; import commit requires verified directory admission and rollback.</p>
 <label>Preview a PCC JSON file <input type="file" accept=".json,application/json" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void inspect(file);}}/></label>
 {preview&&<p role="status">{preview.ok?'New categories: '+preview.categoriesToAdd+'; new links: '+preview.linksToAdd+'; duplicates: '+preview.duplicates+'; conflicts: '+preview.conflicts+'. No records changed.':'Invalid or over-limit migration. No records changed.'}</p>}
 <fieldset><legend>Export selected non-sensitive links</legend>{directory.categories.map(c=><div key={c.id}><h4>{c.label}</h4>{directory.links.filter(l=>l.categoryId===c.id).map(l=>{const key=JSON.stringify([l.id,l.revision]);return <label key={key}><input type="checkbox" checked={selected.has(key)} onChange={e=>{const checked=e.currentTarget.checked;setSelected(old=>{const next=new Set(old);if(checked)next.add(key);else next.delete(key);return next;});}}/>{l.label} ({l.url})</label>;})}</div>)}</fieldset>
 <button type="button" disabled={!selected.size} onClick={download}>Export selected links</button> <button type="button" onClick={clear}>Close and clear</button>
 {message&&<p role="status">{message}</p>}
 </section>;
}
