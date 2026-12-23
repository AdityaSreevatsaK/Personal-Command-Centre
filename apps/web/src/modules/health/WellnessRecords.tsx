import React,{useState,type FormEvent,type UIEvent} from 'react';
import {monthOf,type WellnessDay,type WellnessDays,type WellnessMetric} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {buildSeries,carriedIn,formatDay,formatValue,kilograms,parseSteps,parseWeight,planDaySave,rangeStart,sameDay,stepStretches,summarise,trendLine,type WellnessRange} from './wellness-series';
import {StretchPanel,WellnessChart} from './WellnessChart';
import {PacerImportPanel} from './PacerImportPanel';
import {blocked,ChangedNotice,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
type Props={client:WellnessClient;write:WellnessWrite;data:WellnessDays;today:string;fresh:boolean};
type Open=Readonly<{kind:'add'|'import'}>|Readonly<{kind:'edit'|'delete';day:WellnessDay}>|null;
const RANGES:readonly Readonly<{value:WellnessRange;label:string}>[]=[{value:7,label:'7 days'},{value:30,label:'30 days'},{value:90,label:'90 days'},{value:'all',label:'All time'}],BATCH=30;
const amount=(day:WellnessDay,metric:WellnessMetric)=>day[metric]===null?'Not recorded':formatValue(day[metric],metric);
function EntryForm({client,write,data,today,day,onDone}:Omit<Props,'fresh'>&{day:WellnessDay|null;onDone:()=>void}){
 const [date,setDate]=useState(day?.date??today),[weight,setWeight]=useState(day?.weightG==null?'':String(day.weightG/1000)),[steps,setSteps]=useState(day?.steps==null?'':String(day.steps)),[error,setError]=useState('');
 const first=useOpeningFocus<HTMLInputElement>(),save=useCheckedSave(client,write,onDone),current=data.days.find(x=>x.date===date)??null,saved=day?null:current;
 // The saved day the typed values are based on, taken when the form opened or the day was picked.
 const [seen,setSeen]=useState<WellnessDay|null>(()=>day??current),changed=!sameDay(seen,current);
 const pick=(next:string)=>{setDate(next);setSeen(data.days.find(x=>x.date===next)??null);};
 const load=()=>{setWeight(current?.weightG==null?'':String(current.weightG/1000));setSteps(current?.steps==null?'':String(current.steps));setError('');setSeen(current);};
 async function submit(event:FormEvent){
  event.preventDefault();
  const typedWeight=weight.trim()?parseWeight(weight):null,typedSteps=steps.trim()?parseSteps(steps):null;
  if(weight.trim()&&typedWeight===null){setError('Enter the weight in kilograms, for example 72.4.');return;}
  if(steps.trim()&&typedSteps===null){setError('Enter the steps as a whole number, for example 8200.');return;}
  if(!date||date>today){setError('Choose a day that is not in the future.');return;}
  if(typedWeight===null&&typedSteps===null){setError(day?'Enter a weight or steps. To remove the day, use Delete.':'Enter a weight, steps, or both.');return;}
  setError('');
  const plan=planDaySave(data,seen,{date,weightG:typedWeight,steps:typedSteps},!day);
  if(plan)await save({command:'save-day',profileId:data.profileId,...plan});
 }
 return <form className="wellness-panel wellness-form" onSubmit={event=>void submit(event)} noValidate><h3>{day?'Edit '+formatDay(day.date):'Add an entry'}</h3>
  <div className="wellness-fields"><label>Day<input ref={day?undefined:first} type="date" value={date} max={today} disabled={!!day} required onChange={event=>pick(event.target.value)}/></label><label>Weight in kg<input ref={day?first:undefined} inputMode="decimal" autoComplete="off" value={weight} maxLength={7} placeholder="Optional" onChange={event=>setWeight(event.target.value)}/></label><label>Steps<input inputMode="numeric" autoComplete="off" value={steps} maxLength={7} placeholder="Optional" onChange={event=>setSteps(event.target.value)}/></label></div>
  {saved&&<p className="wellness-hint">This day already has {amount(saved,'weightG').toLowerCase().replace('not recorded','no weight')} and {amount(saved,'steps').toLowerCase().replace('not recorded','no steps')}. A value you type replaces the saved one. A value you leave empty stays as it is.</p>}
  {day&&<p className="wellness-hint">Clearing a value removes it, so the day shows a gap.</p>}
  {changed&&<ChangedNotice saved={current?'Weight: '+amount(current,'weightG')+'. Steps: '+amount(current,'steps')+'.':'nothing recorded for this day'} onLoad={load} onKeep={()=>setSeen(current)}/>}
  <p className="wellness-error" role="alert">{error}</p><div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||changed}>Save entry</button><button type="button" onClick={onDone}>Cancel</button></div></form>;
}
function Figure({label,value,detail}:{label:string;value:string;detail:string}){return <div className="wellness-figure"><dt>{label}</dt><dd>{value}<small>{detail}</small></dd></div>;}
export function WellnessRecords({client,write,data,today,fresh}:Props){
 const [range,setRange]=useState<WellnessRange>(30),[open,setOpen]=useState<Open>(null),[limit,setLimit]=useState(BATCH),[target,setTarget]=useState('');
 const {days}=data,busy=blocked(write)||!fresh,close=()=>setOpen(null),weight=summarise(days,'weightG',range,today),steps=summarise(days,'steps',range,today);
 const period=range==='all'?'since the first record':'in the last '+range+' days',newest=[...days].reverse(),shown=Math.min(limit,newest.length),more=()=>setLimit(shown+BATCH);
 const scrolled=(event:UIEvent<HTMLDivElement>)=>{const box=event.currentTarget;if(shown<newest.length&&box.scrollHeight-box.scrollTop-box.clientHeight<200)more();};
 const threshold=parseSteps(target)||null,stepSeries=buildSeries(days,'steps',range,today),weightSeries=buildSeries(days,'weightG',range,today);
 const stretches=threshold===null?[]:stepStretches(days,threshold,rangeStart(days,range,today),today);
 if(open?.kind==='import')return <PacerImportPanel client={client} write={write} data={data} today={today} onClose={close}/>;
 return <>
  <div className="wellness-toolbar"><div className="wellness-segment" role="group" aria-label="Period">{RANGES.map(({value,label})=><button key={label} type="button" aria-pressed={range===value} onClick={()=>setRange(value)}>{label}</button>)}</div><div className="wellness-actions"><button type="button" className="wellness-primary" disabled={busy} onClick={()=>setOpen({kind:'add'})}>Add entry</button><button type="button" disabled={busy} onClick={()=>setOpen({kind:'import'})}>Import from Pacer</button></div></div>
  {open?.kind==='add'&&<EntryForm client={client} write={write} data={data} today={today} day={null} onDone={close}/>}
  {days.length===0?open===null&&<div className="wellness-panel wellness-empty"><h3>No entries yet</h3><p>Add today’s weight or steps, or import your history from a Pacer CSV file.</p></div>:<>
   <dl className="wellness-figures"><Figure label="Latest weight" value={weight.latest?kilograms(weight.latest.value)+' kg':'Not recorded'} detail={weight.latest?formatDay(weight.latest.date):period}/><Figure label="Weight change" value={weight.change===null?'Not available':(weight.change>0?'+':weight.change<0?'−':'')+kilograms(Math.abs(weight.change))+' kg'} detail={weight.change===null?'Needs two records '+period:'First to latest record '+period}/><Figure label="Average steps" value={steps.average===null?'Not recorded':steps.average.toLocaleString('en-GB')} detail={steps.recorded?'Over '+steps.recorded+(steps.recorded===1?' recorded day':' recorded days'):period}/></dl>
   <div className="wellness-charts"><section className="wellness-panel" aria-label="Weight graph"><WellnessChart key={'w'+range} series={weightSeries} metric="weightG" title="Weight" latest={weight.latest} enters={carriedIn(days,'weightG',rangeStart(days,range,today),today)} empty={'No weight recorded '+period+'.'}/></section><section className="wellness-panel" aria-label="Steps graph"><WellnessChart key={'s'+range} series={stepSeries} metric="steps" title="Daily steps" latest={steps.latest} empty={'No steps recorded '+period+'.'} trend={trendLine(days,'steps',stepSeries)} threshold={threshold} stretches={stretches} onThreshold={value=>setTarget(value===threshold?'':String(value))}/>{stepSeries.recorded>0&&<StretchPanel target={target} threshold={threshold} stretches={stretches} onTarget={setTarget}/>}</section></div>
   <section className="wellness-panel" aria-label="Entries"><div className="wellness-heading"><h3>Entries</h3><small>{days.length.toLocaleString('en-GB')} {days.length===1?'day':'days'}</small></div>
    <div className="wellness-entry-scroll" tabIndex={0} role="region" aria-label="Entry list" onScroll={scrolled}><ul className="wellness-entries">{newest.slice(0,shown).map(day=><li key={day.date}>{open?.kind==='edit'&&open.day.date===day.date?<EntryForm client={client} write={write} data={data} today={today} day={open.day} onDone={close}/>:open?.kind==='delete'&&open.day.date===day.date?<ConfirmDelete label="Delete entry" question={<>Delete {formatDay(day.date)}? Weight: {amount(day,'weightG')}. Steps: {amount(day,'steps')}. Both will be removed for good.</>} busy={busy} onCancel={close} onDelete={()=>void client.write({command:'delete-day',profileId:data.profileId,date:day.date,expected:data.revisions[monthOf(day.date)]??0}).then(done=>{if(done)close();})}/>
     :<><strong>{formatDay(day.date)}</strong><span data-missing={day.weightG===null}><small>Weight</small> {amount(day,'weightG')}</span><span data-missing={day.steps===null}><small>Steps</small> {day.steps===null?'Not recorded':day.steps.toLocaleString('en-GB')}</span><span className="wellness-actions"><button type="button" disabled={busy} aria-label={'Edit '+formatDay(day.date)} onClick={()=>setOpen({kind:'edit',day})}>Edit</button><button type="button" disabled={busy} aria-label={'Delete '+formatDay(day.date)} onClick={()=>setOpen({kind:'delete',day})}>Delete</button></span></>}</li>)}</ul>
     {shown<newest.length&&<button type="button" className="wellness-quiet" onClick={more}>Show more entries</button>}</div></section></>}
 </>;
}
