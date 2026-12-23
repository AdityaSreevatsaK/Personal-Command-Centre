import React,{useEffect,useRef,useState} from 'react';
import {planImport,type WellnessDays} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {importBatches,normalisePacer,parseCsv,MAX_CSV_BYTES,MAX_CSV_ROWS,type CsvTable,type DateFormat,type PacerIssue,type WeightUnit} from './pacer-import';
import {formatDay,formatValue} from './wellness-series';
import {blocked} from './WellnessForms';
type Mapping=Readonly<{date:string;steps:string;weight:string;format:DateFormat|'';unit:WeightUnit|''}>;
type Preview=Readonly<{plan:ReturnType<typeof planImport>;issues:readonly PacerIssue[]}>;
type Totals=Readonly<{added:number;duplicates:number;conflicts:number}>;
const unmapped:Mapping={date:'',steps:'',weight:'',format:'',unit:''},SHOWN=8,LISTED=50;
const ISSUES:Readonly<Record<PacerIssue['code'],string>>={INVALID_DATE:'the date does not match the chosen format',FUTURE_DATE:'the date is in the future',INVALID_STEPS:'the steps are not a whole number',INVALID_WEIGHT:'the weight is not a valid number',EMPTY:'no steps or weight',REPEATED:'the same value appears twice in the file, so it is used once',CONFLICT:'the file has different values for this day, so none is used'};
const count=(n:number,one:string,many=one+'s')=>n.toLocaleString('en-GB')+' '+(n===1?one:many);
const metricName=(metric:'weightG'|'steps')=>metric==='steps'?'Steps':'Weight';
// The file is read here and forgotten. Only the confirmed day, metric and value
// rows are sent: never the file, its name or any other column.
export function PacerImportPanel({client,write,data,today,onClose}:{client:WellnessClient;write:WellnessWrite;data:WellnessDays;today:string;onClose:()=>void}){
 const [table,setTable]=useState<CsvTable|null>(null),[mapping,setMapping]=useState<Mapping>(unmapped),[preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[progress,setProgress]=useState<Readonly<{done:number;of:number}>|null>(null),[finished,setFinished]=useState<Totals|null>(null);
 const heading=useRef<HTMLHeadingElement>(null),mounted=useRef(true),reading=useRef(0);
 useEffect(()=>{mounted.current=true;heading.current?.focus();return()=>{mounted.current=false;};},[]);
 const restart=()=>{reading.current++;setTable(null);setMapping(unmapped);setPreview(null);setError('');setFinished(null);};
 async function choose(input:HTMLInputElement){
  const file=input.files?.[0];restart();const turn=reading.current;if(!file)return;
  if(file.size<1||file.size>MAX_CSV_BYTES){input.value='';setError('Choose a CSV file of up to 1 MB.');return;}
  try{const bytes=new Uint8Array(await file.arrayBuffer()),parsed=parseCsv(bytes);bytes.fill(0);if(mounted.current&&turn===reading.current)setTable(parsed);}
  catch{if(mounted.current&&turn===reading.current)setError('This file could not be read as a comma-separated CSV with a heading row and up to '+MAX_CSV_ROWS.toLocaleString('en-GB')+' rows. Nothing was sent.');}
  finally{input.value='';}
 }
 const column=(value:string)=>value===''?null:Number(value),dateColumn=column(mapping.date),stepsColumn=column(mapping.steps),weightColumn=column(mapping.weight),chosen=[dateColumn,stepsColumn,weightColumn].filter(x=>x!==null);
 const ready=dateColumn!==null&&chosen.length>1&&new Set(chosen).size===chosen.length&&mapping.format!==''&&(weightColumn===null||mapping.unit!=='');
 function prepare(){
  if(!table||!ready||dateColumn===null||mapping.format==='')return;
  try{const {rows,issues}=normalisePacer(table,{dateColumn,stepsColumn,weightColumn,dateFormat:mapping.format,weightUnit:mapping.unit||'kg',today});setPreview({plan:planImport(data.days,rows),issues});setError('');}catch{setError('These columns could not be read. Check the choices above.');}
 }
 async function send(rows:Preview['plan']){
  const batches=importBatches(rows.add);let totals:Totals={added:0,duplicates:rows.duplicates,conflicts:rows.conflicts.length};
  for(const [index,batch] of batches.entries()){
   if(!mounted.current)return;setProgress({done:index,of:batches.length});
   const receipt=await client.write({command:'import-days',profileId:data.profileId,rows:batch});if(!mounted.current)return;
   // Stop at the first group without a clear answer. Choosing the file again is
   // safe: rows that were saved are then shown as duplicates and skipped.
   if(!receipt?.imported){setProgress(null);restart();setError(totals.added?count(totals.added,'value')+' had already been saved before the import stopped. After any check above, choose the file again to continue.':'The import stopped. After any check above, choose the file again.');return;}
   totals={added:totals.added+receipt.imported.added,duplicates:totals.duplicates+receipt.imported.duplicates,conflicts:totals.conflicts+receipt.imported.conflicts};
  }
  restart();setProgress(null);setFinished(totals);
 }
 const header=table?.[0]??[],pick=(change:Partial<Mapping>)=>{setMapping(m=>({...m,...change}));setPreview(null);setError('');};
 const selectColumn=(label:string,field:'date'|'steps'|'weight',none:string)=><label>{label}<select value={mapping[field]} onChange={event=>pick({[field]:event.target.value})}><option value="">{none}</option>{header.map((name,i)=><option key={i} value={String(i)}>{name.trim()}</option>)}</select></label>;
 const plan=preview?.plan;
 return <div className="wellness-panel wellness-import"><div className="wellness-heading"><h3 ref={heading} tabIndex={-1}>Import from Pacer</h3><button type="button" disabled={!!progress} onClick={onClose}>{finished?'Done':'Back to graphs'}</button></div>
  <p>The file is read on this device only. It is never uploaded or kept. After you confirm, only the day, steps and weight values are sent.</p>
  <ol className="wellness-steps"><li><h4>Choose the CSV file</h4><label className="wellness-file"><span>CSV file, up to 1 MB</span><input type="file" accept=".csv,text/csv" disabled={!!progress||blocked(write)} onChange={event=>void choose(event.target)}/></label></li>
  {table&&<li><h4>Say what each column means</h4><p className="wellness-hint">Pacer’s export layout has not been confirmed, so nothing is chosen for you. Compare your choices with the first rows of the file. Steps must be totals for the whole day.</p>
   <div className="wellness-scroll" tabIndex={0} role="region" aria-label="First rows of the file"><table><thead><tr>{header.map((name,i)=><th key={i} scope="col">{name}</th>)}</tr></thead><tbody>{table.slice(1,4).map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>
   <div className="wellness-fields">{selectColumn('Day column','date','Choose a column')}<label>Date format<select value={mapping.format} onChange={event=>pick({format:event.target.value as Mapping['format']})}><option value="">Choose a format</option><option value="ISO">Year-month-day, 2026-12-31</option><option value="DMY">Day/month/year, 31/12/2026</option><option value="MDY">Month/day/year, 12/31/2026</option></select></label>{selectColumn('Daily steps column','steps','Do not import steps')}{selectColumn('Weight column','weight','Do not import weight')}{weightColumn!==null&&<label>Weight unit<select value={mapping.unit} onChange={event=>pick({unit:event.target.value as Mapping['unit']})}><option value="">Choose a unit</option><option value="kg">Kilograms</option><option value="lb">Pounds</option><option value="g">Grams</option></select></label>}</div>
   {!preview&&<div className="wellness-actions"><button type="button" className="wellness-primary" disabled={!ready} onClick={prepare}>Preview import</button></div>}</li>}
  {preview&&plan&&<li><h4>Check and confirm</h4><dl className="wellness-counts"><div><dt>New values</dt><dd>{plan.add.length.toLocaleString('en-GB')}</dd></div><div><dt>Already saved, skipped</dt><dd>{plan.duplicates.toLocaleString('en-GB')}</dd></div><div data-attention={plan.conflicts.length>0}><dt>Conflicts, left unchanged</dt><dd>{plan.conflicts.length.toLocaleString('en-GB')}</dd></div><div data-attention={preview.issues.length>0}><dt>File notes</dt><dd>{preview.issues.length.toLocaleString('en-GB')}</dd></div></dl>
   {plan.add.length>0&&<><h5>First and last new values</h5><div className="wellness-scroll" tabIndex={0} role="region" aria-label="New values"><table><thead><tr><th scope="col">Day</th><th scope="col">Type</th><th scope="col">Value</th></tr></thead><tbody>{(plan.add.length>SHOWN?[...plan.add.slice(0,SHOWN/2),...plan.add.slice(-SHOWN/2)]:plan.add).map(row=><tr key={row.date+row.metric}><th scope="row">{formatDay(row.date)}</th><td>{metricName(row.metric)}</td><td>{formatValue(row.value,row.metric)}</td></tr>)}</tbody></table></div></>}
   {plan.conflicts.length>0&&<><h5>Conflicts</h5><p>These days already have a different value. The saved value is kept. To change one, edit that day.</p><div className="wellness-scroll" tabIndex={0} role="region" aria-label="Conflicts"><table><thead><tr><th scope="col">Day</th><th scope="col">Type</th><th scope="col">Saved</th><th scope="col">In the file</th></tr></thead><tbody>{plan.conflicts.slice(0,LISTED).map(row=><tr key={row.date+row.metric}><th scope="row">{formatDay(row.date)}</th><td>{metricName(row.metric)}</td><td>{formatValue(row.saved,row.metric)}</td><td>{formatValue(row.value,row.metric)}</td></tr>)}</tbody></table></div>{plan.conflicts.length>LISTED&&<p>And {plan.conflicts.length-LISTED} more.</p>}</>}
   {preview.issues.length>0&&<details><summary>File notes ({preview.issues.length.toLocaleString('en-GB')})</summary><ul>{preview.issues.slice(0,LISTED).map((issue,i)=><li key={i}>Row {issue.row}: {ISSUES[issue.code]}.</li>)}</ul>{preview.issues.length>LISTED&&<p>And {preview.issues.length-LISTED} more.</p>}</details>}
   <div className="wellness-actions"><button type="button" className="wellness-primary" disabled={plan.add.length===0||!!progress||blocked(write)} onClick={()=>void send(plan)}>{plan.add.length===0?'Nothing new to import':'Import '+count(plan.add.length,'value')}</button><button type="button" disabled={!!progress} onClick={restart}>Clear</button></div></li>}</ol>
  <p className="wellness-error" role="alert">{error}</p><p role="status">{progress?'Importing group '+(progress.done+1)+' of '+progress.of+'…':finished?'Import finished: '+count(finished.added,'value')+' added, '+count(finished.duplicates,'duplicate')+' skipped, '+count(finished.conflicts,'conflict')+' left unchanged.':''}</p></div>;
}
