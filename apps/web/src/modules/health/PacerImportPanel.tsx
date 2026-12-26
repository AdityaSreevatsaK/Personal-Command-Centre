import React,{useEffect,useMemo,useRef,useState} from 'react';
import {planImport,type WellnessDays,type WellnessMetric} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {csvTable,importBatches,normalisePacer,readCsv,repeatedStepDays,CsvError,MAX_CSV_BYTES,type CsvFile,type CsvTable,type DateFormat,type PacerIssue,type StepsRule,type WeightUnit} from './pacer-import';
import {formatDay,formatValue} from './wellness-series';
import {oddImport,type OddImport} from './wellness-outliers';
import {blocked} from './WellnessForms';
type Mapping=Readonly<{date:string;steps:string;weight:string;fbs:string;pp:string;rbs:string;systolic:string;diastolic:string;format:DateFormat|'';unit:WeightUnit|'';rule:StepsRule|''}>;
type Preview=Readonly<{plan:ReturnType<typeof planImport>;issues:readonly PacerIssue[];combinedDays:number;odd:OddImport}>;
type Totals=Readonly<{added:number;duplicates:number;conflicts:number}>;
const unmapped:Mapping={date:'',steps:'',weight:'',fbs:'',pp:'',rbs:'',systolic:'',diastolic:'',format:'',unit:'',rule:''},SHOWN=8,LISTED=50,HEADING_CHOICES=15;
const ISSUES:Readonly<Record<PacerIssue['code'],string>>={INVALID_DATE:'the date does not match the chosen format',FUTURE_DATE:'the date is in the future',INVALID_STEPS:'the steps are not a whole number',INVALID_WEIGHT:'the weight is not a valid number',INVALID_FBS:'the fasting sugar is not a whole number in mg/dL, so it is not read',INVALID_PP:'the after-meal sugar is not a whole number in mg/dL, so it is not read',INVALID_RBS:'the random sugar is not a whole number in mg/dL, so it is not read',INVALID_PRESSURE:'blood pressure needs both numbers, with the upper one higher, so neither is read',EMPTY:'no values to import',REPEATED:'the same value appears earlier in the file, so it is used once',CONFLICT:'the file has different values for this day, so none is used',UNEVEN:'more values than there are headings, so the row is not read',DAY_LEFT_OUT:'a row for this day could not be read, so no steps are imported for the day',TOTAL_TOO_HIGH:'the steps for this day add up to more than can be saved, so none are imported'};
const count=(n:number,one:string,many=one+'s')=>n.toLocaleString('en-GB')+' '+(n===1?one:many);
const NAMES:Readonly<Record<WellnessMetric,string>>={weightG:'Weight',steps:'Steps',fbs:'FBS',pp:'PP',rbs:'RBS',systolic:'BP systolic',diastolic:'BP diastolic'};
// The file is read here and forgotten. Only the confirmed day, metric and value
// rows are sent: never the file, its name or any other column.
export function PacerImportPanel({client,write,data,today,onClose}:{client:WellnessClient;write:WellnessWrite;data:WellnessDays;today:string;onClose:()=>void}){
 const [source,setSource]=useState<Readonly<{file:CsvFile;heading:number}>|null>(null),[table,setTable]=useState<CsvTable|null>(null),[mapping,setMapping]=useState<Mapping>(unmapped),[preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[progress,setProgress]=useState<Readonly<{done:number;of:number}>|null>(null),[finished,setFinished]=useState<Totals|null>(null);
 const heading=useRef<HTMLHeadingElement>(null),mounted=useRef(true),reading=useRef(0);
 useEffect(()=>{mounted.current=true;heading.current?.focus();return()=>{mounted.current=false;};},[]);
 const restart=()=>{reading.current++;setSource(null);setTable(null);setMapping(unmapped);setPreview(null);setError('');setFinished(null);};
 const reason=(failure:unknown)=>failure instanceof CsvError?failure.message:'This file could not be read.';
 // Changing the heading row changes what the columns are, so the choices start again.
 function show(file:CsvFile,line:number){
  setSource({file,heading:line});setMapping(unmapped);setPreview(null);setError('');
  try{setTable(csvTable(file,line));}catch(failure){setTable(null);setError(reason(failure)+' Nothing was sent.');}
 }
 async function choose(input:HTMLInputElement){
  const file=input.files?.[0];restart();const turn=reading.current;if(!file)return;
  if(file.size<1||file.size>MAX_CSV_BYTES){input.value='';setError('Choose a CSV file of up to 5 MB that is not empty. Nothing was sent.');return;}
  try{const bytes=new Uint8Array(await file.arrayBuffer()),parsed=readCsv(bytes);bytes.fill(0);if(mounted.current&&turn===reading.current)show(parsed,parsed.heading);}
  catch(failure){if(mounted.current&&turn===reading.current)setError(reason(failure)+' Nothing was sent.');}
  finally{input.value='';}
 }
 const column=(value:string)=>value===''?null:Number(value),dateColumn=column(mapping.date),stepsColumn=column(mapping.steps),weightColumn=column(mapping.weight),fbsColumn=column(mapping.fbs),ppColumn=column(mapping.pp),rbsColumn=column(mapping.rbs),systolicColumn=column(mapping.systolic),diastolicColumn=column(mapping.diastolic),chosen=[dateColumn,stepsColumn,weightColumn,fbsColumn,ppColumn,rbsColumn,systolicColumn,diastolicColumn].filter(x=>x!==null);
 const halfPressure=(systolicColumn===null)!==(diastolicColumn===null);
 // Reads every row, so it is not repeated while groups are being sent.
 const repeats=useMemo(()=>table&&dateColumn!==null&&stepsColumn!==null&&mapping.format!==''?repeatedStepDays(table,{dateColumn,stepsColumn,dateFormat:mapping.format}):0,[table,dateColumn,stepsColumn,mapping.format]);
 const ready=dateColumn!==null&&chosen.length>1&&new Set(chosen).size===chosen.length&&!halfPressure&&mapping.format!==''&&(weightColumn===null||mapping.unit!=='')&&(repeats===0||mapping.rule!=='');
 function prepare(){
  if(!table||!ready||dateColumn===null)return;
  try{const {rows,issues,combinedDays}=normalisePacer(table,{dateColumn,stepsColumn,weightColumn,fbsColumn,ppColumn,rbsColumn,systolicColumn,diastolicColumn,dateFormat:mapping.format,weightUnit:mapping.unit||'kg',today,stepsRule:repeats>0?mapping.rule||null:null}),plan=planImport(data.days,rows);setPreview({plan,issues,combinedDays,odd:oddImport(data.days,rows,plan,issues)});setError('');}catch(failure){setError(reason(failure));}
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
 const header=table?.header??[],pick=(change:Partial<Mapping>)=>{setMapping(m=>({...m,...change}));setPreview(null);setError('');};
 const selectColumn=(label:string,field:'date'|'steps'|'weight'|'fbs'|'pp'|'rbs'|'systolic'|'diastolic',none:string)=><label>{label}<select value={mapping[field]} onChange={event=>pick({[field]:event.target.value})}><option value="">{none}</option>{header.map((name,i)=><option key={i} value={String(i)}>{name.trim()}</option>)}</select></label>;
 const plan=preview?.plan;
 return <div className="wellness-panel wellness-import"><div className="wellness-heading"><h3 ref={heading} tabIndex={-1}>Import a CSV file</h3><button type="button" disabled={!!progress} onClick={onClose}>{finished?'Done':'Close'}</button></div>
  <p>The file is read on this device only. It is never uploaded or kept. After you confirm, only the day and the values you choose are sent.</p>
  <ol className="wellness-steps"><li><h4>Choose the CSV file</h4><label className="wellness-file"><span>CSV file, up to 5 MB</span><input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" disabled={!!progress||blocked(write)} onChange={event=>void choose(event.target)}/></label></li>
  {source&&<li><h4>Say what each column means</h4><p className="wellness-hint">Nothing is chosen for you, and every value column is optional. Sugar is read as mg/dL. Blood pressure needs its two numbers in separate columns. Compare your choices with the first rows of the file.</p>
   <div className="wellness-fields"><label>Heading row<select value={source.heading} disabled={!!progress} onChange={event=>show(source.file,Number(event.target.value))}>{source.file.records.slice(0,Math.max(HEADING_CHOICES,source.file.heading+1)).map((record,i)=><option key={record.line} value={i}>Line {record.line}: {record.cells.filter(Boolean).join(', ').slice(0,60)}</option>)}</select></label></div>
   {table&&<>
   <div className="wellness-scroll" tabIndex={0} role="region" aria-label="First rows of the file"><table><thead><tr>{header.map((name,i)=><th key={i} scope="col">{name}</th>)}</tr></thead><tbody>{table.rows.slice(0,3).map((row,i)=><tr key={i}>{row.cells.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>
   <div className="wellness-fields">{selectColumn('Day column','date','Choose a column')}<label>Date format<select value={mapping.format} onChange={event=>pick({format:event.target.value as Mapping['format']})}><option value="">Choose a format</option><option value="ISO">Year-month-day, 2026-12-31</option><option value="DMY">Day/month/year, 31/12/2026</option><option value="MDY">Month/day/year, 12/31/2026</option></select></label>{selectColumn('Daily steps column','steps','Do not import steps')}{selectColumn('Weight column','weight','Do not import weight')}{selectColumn('Fasting sugar (FBS) column','fbs','Do not import FBS')}{selectColumn('After-meal sugar (PP) column','pp','Do not import PP')}{selectColumn('Random sugar (RBS) column','rbs','Do not import RBS')}{selectColumn('BP systolic column','systolic','Do not import blood pressure')}{selectColumn('BP diastolic column','diastolic','Do not import blood pressure')}{weightColumn!==null&&<label>Weight unit<select value={mapping.unit} onChange={event=>pick({unit:event.target.value as Mapping['unit']})}><option value="">Choose a unit</option><option value="kg">Kilograms</option><option value="lb">Pounds</option><option value="g">Grams</option></select></label>}{repeats>0&&<label>Several step rows in one day<select value={mapping.rule} onChange={event=>pick({rule:event.target.value as Mapping['rule']})}><option value="">Choose how to combine them</option><option value="SUM">Add them up</option><option value="MAX">Use the highest</option></select></label>}</div>
   {halfPressure&&<p className="wellness-hint">Choose both blood pressure columns, or neither.</p>}
   {repeats>0&&<p className="wellness-hint">{count(repeats,'day has','days have')} more than one row with steps. Add them up only if each row is a separate part of the day. If the rows are running totals, or the file also holds a daily total, use the highest.</p>}
   {!preview&&<div className="wellness-actions"><button type="button" className="wellness-primary" disabled={!ready} onClick={prepare}>Preview import</button></div>}</>}</li>}
  {preview&&plan&&<li><h4>Check and confirm</h4><dl className="wellness-counts"><div><dt>New values</dt><dd>{plan.add.length.toLocaleString('en-GB')}</dd></div><div><dt>Already saved, skipped</dt><dd>{plan.duplicates.toLocaleString('en-GB')}</dd></div><div data-attention={plan.conflicts.length>0}><dt>Conflicts, left unchanged</dt><dd>{plan.conflicts.length.toLocaleString('en-GB')}</dd></div><div data-attention={preview.issues.length>0}><dt>File notes</dt><dd>{preview.issues.length.toLocaleString('en-GB')}</dd></div></dl>
   {preview.combinedDays>0&&<p>Steps for {count(preview.combinedDays,'day')} {mapping.rule==='SUM'?'were added up from':'are the highest of'} several rows. Check a few against the source before importing.</p>}
   {preview.odd.columns.map(({metric,odd,of,example})=><p key={metric} className="wellness-confirm" role="alert">{NAMES[metric]}: {odd.toLocaleString('en-GB')} of {of.toLocaleString('en-GB')} values look unusual or could not be read{example===null?'':', for example '+formatValue(example,metric)}. Check that this is the right column{metric==='steps'?'':' and unit'}.</p>)}
   {preview.odd.rows.length>0&&<><h5>Unusual values ({preview.odd.rows.length.toLocaleString('en-GB')})</h5><p>These differ a lot from the values around them. They are imported as they are, so check them first.</p><div className="wellness-scroll" tabIndex={0} role="region" aria-label="Unusual values"><table><thead><tr><th scope="col">Day</th><th scope="col">Type</th><th scope="col">Value</th></tr></thead><tbody>{preview.odd.rows.slice(0,LISTED).map(row=><tr key={row.date+row.metric}><th scope="row">{formatDay(row.date)}</th><td>{NAMES[row.metric]}</td><td>{formatValue(row.value,row.metric)}</td></tr>)}</tbody></table></div>{preview.odd.rows.length>LISTED&&<p>And {preview.odd.rows.length-LISTED} more.</p>}</>}
   {plan.add.length>0&&<><h5>First and last new values</h5><div className="wellness-scroll" tabIndex={0} role="region" aria-label="New values"><table><thead><tr><th scope="col">Day</th><th scope="col">Type</th><th scope="col">Value</th></tr></thead><tbody>{(plan.add.length>SHOWN?[...plan.add.slice(0,SHOWN/2),...plan.add.slice(-SHOWN/2)]:plan.add).map(row=><tr key={row.date+row.metric}><th scope="row">{formatDay(row.date)}</th><td>{NAMES[row.metric]}</td><td>{formatValue(row.value,row.metric)}</td></tr>)}</tbody></table></div></>}
   {plan.conflicts.length>0&&<><h5>Conflicts</h5><p>These days already have a different value. The saved value is kept. To change one, edit that day in All entries.</p><div className="wellness-scroll" tabIndex={0} role="region" aria-label="Conflicts"><table><thead><tr><th scope="col">Day</th><th scope="col">Type</th><th scope="col">Saved</th><th scope="col">In the file</th></tr></thead><tbody>{plan.conflicts.slice(0,LISTED).map(row=><tr key={row.date+row.metric}><th scope="row">{formatDay(row.date)}</th><td>{NAMES[row.metric]}</td><td>{formatValue(row.saved,row.metric)}</td><td>{formatValue(row.value,row.metric)}</td></tr>)}</tbody></table></div>{plan.conflicts.length>LISTED&&<p>And {plan.conflicts.length-LISTED} more.</p>}</>}
   {preview.issues.length>0&&<details><summary>File notes ({preview.issues.length.toLocaleString('en-GB')})</summary><ul>{preview.issues.slice(0,LISTED).map((issue,i)=><li key={i}>Line {issue.line}: {ISSUES[issue.code]}.</li>)}</ul>{preview.issues.length>LISTED&&<p>And {preview.issues.length-LISTED} more.</p>}</details>}
   <div className="wellness-actions"><button type="button" className="wellness-primary" disabled={plan.add.length===0||!!progress||blocked(write)} onClick={()=>void send(plan)}>{plan.add.length===0?'Nothing new to import':'Import '+count(plan.add.length,'value')}</button><button type="button" disabled={!!progress} onClick={restart}>Clear</button></div></li>}</ol>
  <p className="wellness-error" role="alert">{error}</p><p role="status">{progress?'Importing group '+(progress.done+1)+' of '+progress.of+'…':finished?'Import finished: '+count(finished.added,'value')+' added, '+count(finished.duplicates,'duplicate')+' skipped, '+count(finished.conflicts,'conflict')+' left unchanged.':''}</p></div>;
}
