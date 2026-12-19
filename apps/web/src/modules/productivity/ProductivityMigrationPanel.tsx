import React,{useEffect,useRef,useState} from 'react';
import type {ProductivityClient} from './client';
import {parseMigration,prepareImport,exportMigration,executeImport,rollbackImport,type ImportPlan,type ImportResult} from './migration';
type Props={client:ProductivityClient;readOnly:boolean;busy:boolean;runMutation:(action:()=>Promise<void>)=>Promise<boolean>};
function download(json:string,name:string){
 const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;
 try{document.body.appendChild(a);a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
}
export function ProductivityMigrationPanel({client,readOnly,busy,runMutation}:Props){
 const [plan,setPlan]=useState<ImportPlan|null>(null),[exported,setExported]=useState<Awaited<ReturnType<typeof exportMigration>>|null>(null),[saved,setSaved]=useState(false),[ack,setAck]=useState(false),[result,setResult]=useState<ImportResult|null>(null),[rollback,setRollback]=useState<Awaited<ReturnType<typeof rollbackImport>>|null>(null),[rollbackUsed,setRollbackUsed]=useState(false),[pending,setPending]=useState(false),[message,setMessage]=useState('');
 const active=useRef<AbortController|null>(null);
 useEffect(()=>{setPlan(null);setExported(null);setSaved(false);setAck(false);setResult(null);setRollback(null);setRollbackUsed(false);setPending(false);setMessage('');return()=>{active.current?.abort();active.current=null}},[client]);
 async function perform(action:(signal:AbortSignal)=>Promise<void>){
  if(busy||active.current)return;const c=new AbortController();active.current=c;setPending(true);setMessage('');
  try{await action(c.signal)}catch{if(!c.signal.aborted)setMessage('Migration unavailable. Review the current records before trying again.')}
  finally{if(active.current===c){active.current=null;setPending(false)}}
 }
 function preview(file:File){void perform(async signal=>{setPlan(null);setSaved(false);setAck(false);if(file.size>65536)throw Error('MIGRATION_UNAVAILABLE');const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());if(signal.aborted)return;const p=await prepareImport(client,parseMigration(raw),signal);if(!signal.aborted)setPlan(p)})}
 function prepareExport(){void perform(async signal=>{setExported(null);const x=await exportMigration(client,signal);if(!signal.aborted)setExported(x)})}
 function importNow(){if(!plan||!saved||!ack||readOnly||result||!plan.adds.length)return;const selected=plan;void perform(async signal=>{
  const started=await runMutation(async()=>{const x=await executeImport(client,selected,signal);if(!signal.aborted){setResult(x);setPlan(null);setSaved(false);setAck(false)}});
  if(!started&&!signal.aborted)setMessage('Write admission unavailable. No import started.');
 })}
 function rollbackNow(){if(!result||!result.confirmed.length||rollbackUsed||readOnly||!window.confirm('Roll back only unchanged, confirmed new records from this session?'))return;const selected=result;void perform(async signal=>{
  setRollbackUsed(true);const started=await runMutation(async()=>{const x=await rollbackImport(client,selected.confirmed,signal);if(!signal.aborted)setRollback(x)});
  if(!started&&!signal.aborted)setMessage('Write admission unavailable. No rollback started.');
 })}
 function finish(){if(!result||result.status!=='complete'||(rollbackUsed&&rollback?.status!=='complete')||!window.confirm('Discard this session’s rollback information?'))return;setResult(null);setRollback(null);setRollbackUsed(false);setMessage('')}
 const disabled=busy||pending;
 return <details><summary>Import and export non-sensitive tasks and goals</summary><p>Only basic open tasks and goals, with title, UTC deadline, priority and category. No completed records, milestones, notes, health or finance data. Maximum 50 records per file, 64 KiB, and 200 retained records per kind. Keep downloads private. Imports are sequential, not atomic; do not import from another tab or device at the same time. Rollback is limited to confirmed unchanged records in this browser session. After interruption, inspect persisted records before another import.</p>
 <button type="button" disabled={disabled} onClick={prepareExport}>Prepare export</button>{exported&&<p>{exported.included} supported records, {exported.excluded} excluded. <button type="button" disabled={disabled} onClick={()=>download(exported.json,'pcc-productivity.json')}>Download export</button></p>}
 <p>Choose a PCC productivity JSON export. Format: <code>{'{"format":"pcc-productivity-v1","records":[{"kind":"task","title":"Example","due":null,"priority":"normal","category":null}]}'}</code></p>
 <label>Import file <input type="file" accept=".json,application/json" disabled={disabled||result!==null} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)preview(f)}}/></label>
 {plan&&<section aria-label="Import preview"><h4>Read-only preview</h4><p>{plan.rows.length} input records, {plan.adds.length} new, {plan.duplicates} exact duplicates skipped. Existing records will not be edited or removed.</p><p>Pre-import export: {plan.backup.included} supported, {plan.backup.excluded} excluded.</p><button type="button" disabled={disabled} onClick={()=>{download(plan.backup.json,'pcc-productivity-before-import.json');setSaved(true)}}>Download pre-import export</button><label><input type="checkbox" checked={ack} disabled={disabled||!saved} onChange={e=>setAck(e.target.checked)}/> I have retained the original file and pre-import export, and this import contains only non-sensitive records.</label><button type="button" disabled={disabled||readOnly||!saved||!ack||!plan.adds.length} onClick={importNow}>Import {plan.adds.length} new records</button></section>}
 {result&&<section aria-label="Import result"><p role="status">{result.confirmed.length} confirmed by fresh readback; {result.attempted} attempted. {result.status==='complete'?'Import verified.':'Import stopped with an unverified outcome. Do not retry; inspect the current records.'}</p><button type="button" disabled={disabled} onClick={()=>download(JSON.stringify({format:'pcc-productivity-import-report-v1',status:result.status,attempted:result.attempted,confirmed:result.confirmed.map(d=>({kind:d.kind,id:d.id,revision:d.revision})),rollback:rollback?{status:rollback.status,remaining:rollback.remaining.map(d=>({kind:d.kind,id:d.id,revision:d.revision}))}:null},null,2),'pcc-productivity-import-report.json')}>Download recovery report</button><button type="button" disabled={disabled||readOnly||rollbackUsed||!result.confirmed.length} onClick={rollbackNow}>Roll back confirmed records</button>{rollback&&<p role="status">{rollback.status==='complete'?'Confirmed records rolled back.':'Rollback unverified or records changed. No retry.'} {rollback.remaining.length} confirmed records not verified removed. {result.status==='unverified'?'Earlier unverified import remains unresolved.':''}</p>}<button type="button" disabled={disabled||result.status!=='complete'||(rollbackUsed&&rollback?.status!=='complete')} onClick={finish}>Finish and discard session rollback</button></section>}
 {pending&&<p role="status">Working…</p>}{message&&<p role="alert">{message}</p>}{readOnly&&<p>Import and rollback are unavailable until write admission is verified.</p>}</details>
}
