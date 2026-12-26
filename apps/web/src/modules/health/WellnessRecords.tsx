import React,{useState,type CSSProperties,type FormEvent,type UIEvent} from 'react';
import {fromLog} from '../../../../api/src/modules/health/wellness-log';
import {monthOf,VITAL_KEYS,type Vital,type WellnessDay,type WellnessDays,type WellnessProfile} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {buildSeries,carriedIn,formatDay,formatPressureRange,formatRange,formatValue,kilograms,parseReading,parseSteps,parseWeight,planDaySave,rangeStart,rateWeight,sameDay,stepMarks,stepStretches,summarise,trendLine,type WellnessRange} from './wellness-series';
import {StretchPanel,WellnessChart} from './WellnessChart';
import {PacerImportPanel} from './PacerImportPanel';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {oddValues,slipHint} from './wellness-outliers';
import {StepStreaks} from './StepStreaks';
import {LogForm,LoggedReadings} from './WellnessLog';
import {Figure,hasPressure,Missing,PressureCell,SUGAR,SugarCell,VitalCharts,VitalFigures,vitalsText} from './WellnessVitals';
import {bmiOf} from '../../../../api/src/modules/health/domain';
import {ViewLink} from '../workspace/ViewLink';
import {HomeIcon} from '../workspace/HomeIcon';
import {blocked,ChangedNotice,ConfirmDelete,TargetsForm,useCheckedSave,useOpeningFocus} from './WellnessForms';
type Props={client:WellnessClient;write:WellnessWrite;profile:WellnessProfile;data:WellnessDays;today:string;fresh:boolean};
type Open=Readonly<{kind:'add'|'log'|'import'|'targets'}>|Readonly<{kind:'edit'|'delete';day:WellnessDay}>|null;
const RANGES:readonly Readonly<{value:WellnessRange;label:string}>[]=[{value:7,label:'7 days'},{value:30,label:'30 days'},{value:90,label:'90 days'},{value:'all',label:'All time'}],BATCH=30;
const amount=(day:WellnessDay,metric:'weightG'|'steps')=>day[metric]===null?'Not recorded':formatValue(day[metric],metric);
const typedVitals=(day:WellnessDay|null)=>Object.fromEntries(VITAL_KEYS.map(key=>[key,day?.[key]===undefined?'':String(day[key])])) as Record<Vital,string>;
const READINGS:readonly Readonly<{key:Vital;label:string}>[]=[{key:'fbs',label:'Fasting sugar (FBS), mg/dL'},{key:'pp',label:'After-meal sugar (PP), mg/dL'},{key:'rbs',label:'Random sugar (RBS), mg/dL'},{key:'systolic',label:'BP systolic (upper)'},{key:'diastolic',label:'BP diastolic (lower)'}];
function EntryForm({client,write,data,today,day,onDone}:Omit<Props,'fresh'|'profile'>&{day:WellnessDay|null;onDone:()=>void}){
 const [date,setDate]=useState(day?.date??today),[weight,setWeight]=useState(day?.weightG==null?'':String(day.weightG/1000)),[steps,setSteps]=useState(day?.steps==null?'':String(day.steps)),[error,setError]=useState(''),[vitals,setVitals]=useState(()=>typedVitals(day));
 const first=useOpeningFocus<HTMLInputElement>(),save=useCheckedSave(client,write,onDone),current=data.days.find(x=>x.date===date)??null,saved=day?null:current;
 // A value that comes from a logged reading changes only with that reading.
 const locked=fromLog(current),savedText=(key:'weightG'|Vital)=>{const value=current?.[key]??null;return value===null?'':String(key==='weightG'?value/1000:value);};
 const typedText=(key:'weightG'|Vital,typed:string)=>!locked.has(key)?typed:day?savedText(key):'';
 // The saved day the typed values are based on, taken when the form opened or the day was picked.
 const [seen,setSeen]=useState<WellnessDay|null>(()=>day??current),changed=!sameDay(seen,current);
 const {odd,withdraw,asks}=useOddQuestion(),asking=odd.length>0&&!changed;
 const pick=(next:string)=>{setDate(next);setSeen(data.days.find(x=>x.date===next)??null);};
 const load=()=>{setWeight(current?.weightG==null?'':String(current.weightG/1000));setSteps(current?.steps==null?'':String(current.steps));setVitals(typedVitals(current));setError('');setSeen(current);withdraw();};
 // `sure` is the answer to the question about odd values.
 async function send(sure:boolean){
  const weightText=typedText('weightG',weight),typedWeight=weightText.trim()?parseWeight(weightText):null,typedSteps=steps.trim()?parseSteps(steps):null;
  if(weightText.trim()&&typedWeight===null){setError('Enter the weight in kilograms, for example 72.4.'+slipHint('weightG',weightText));return;}
  if(steps.trim()&&typedSteps===null){setError('Enter the steps as a whole number, for example 8200.'+slipHint('steps',steps));return;}
  if(!date||date>today){setError('Choose a day that is not in the future.');return;}
  const readings:Partial<Record<Vital,number>>={};
  for(const {key,label} of READINGS){
   const text=typedText(key,vitals[key]);if(!text.trim())continue;
   const value=parseReading(text,key);
   if(value===null){setError(label+': enter a whole number, for example '+(key==='systolic'?'120':key==='diastolic'?'80':'95')+'.'+slipHint(key,text));return;}
   readings[key]=value;
  }
  if((readings.systolic===undefined)!==(readings.diastolic===undefined)){setError('Enter both blood pressure numbers, or neither.');return;}
  if(readings.systolic!==undefined&&readings.systolic<=readings.diastolic!){setError('The upper blood pressure number must be higher than the lower one.');return;}
  if(typedWeight===null&&typedSteps===null&&Object.keys(readings).length===0){setError(day?'Enter at least one value. To remove the day, use Delete.':'Enter at least one value.');return;}
  setError('');
  if(!sure&&asks(oddValues(data.days,date,{weightG:typedWeight,steps:typedSteps,...readings},true)))return;
  const plan=planDaySave(data,seen,{date,weightG:typedWeight,steps:typedSteps,...readings},!day);
  if(plan)await save({command:'save-day',profileId:data.profileId,...plan});
 }
 return <form className="wellness-panel wellness-form" onSubmit={(event:FormEvent)=>{event.preventDefault();void send(false);}} onChange={withdraw} noValidate><h3>{day?'Edit '+formatDay(day.date):'Add an entry'}</h3>
  <div className="wellness-fields"><label>Day<input ref={day?undefined:first} type="date" value={date} max={today} disabled={!!day} required onChange={event=>pick(event.target.value)}/></label><label>Weight in kg<input data-field="weightG" ref={day&&!locked.has('weightG')?first:undefined} inputMode="decimal" autoComplete="off" value={locked.has('weightG')?savedText('weightG'):weight} disabled={locked.has('weightG')} maxLength={7} placeholder="Optional" onChange={event=>setWeight(event.target.value)}/></label><label>Steps<input data-field="steps" ref={day&&locked.has('weightG')?first:undefined} inputMode="numeric" autoComplete="off" value={steps} maxLength={7} placeholder="Optional" onChange={event=>setSteps(event.target.value)}/></label></div>
  <div className="wellness-fields">{READINGS.map(({key,label})=><label key={key}>{label}<input data-field={key} inputMode="numeric" autoComplete="off" value={locked.has(key)?savedText(key):vitals[key]} disabled={locked.has(key)} maxLength={4} placeholder="Optional" onChange={event=>setVitals({...vitals,[key]:event.target.value})}/></label>)}</div>
  {saved&&<p className="wellness-hint">This day already has {amount(saved,'weightG').toLowerCase().replace('not recorded','no weight')} and {amount(saved,'steps').toLowerCase().replace('not recorded','no steps')}.{vitalsText(saved)} A value you type replaces the saved one. A value you leave empty stays as it is.</p>}
  {locked.size>0&&<p className="wellness-hint">A value you cannot change here comes from a logged reading. To change it, remove that reading under Logged readings and log it again.</p>}
  {day&&<p className="wellness-hint">Clearing a value removes it, so the day shows a gap.</p>}
  {changed&&<ChangedNotice saved={current?'Weight: '+amount(current,'weightG')+'. Steps: '+amount(current,'steps')+'.'+vitalsText(current):'nothing recorded for this day'} onLoad={load} onKeep={()=>{setSeen(current);withdraw();}}/>}
  <p className="wellness-error" role="alert">{error}</p>{asking?<OddQuestion odd={odd} busy={blocked(write)} onSave={()=>void send(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||changed}>Save entry</button><button type="button" onClick={onDone}>Cancel</button></div>}</form>;
}
// BMI, height and targets for one profile. Without what a colour needs, it says what to set.
function BodyFigures({profile,days,busy,onEdit}:{profile:WellnessProfile;days:readonly WellnessDay[];busy:boolean;onEdit:()=>void}){
 const {heightMm,targetWeightG,targetSteps,rbsRange,ranges}=profile,weighed=days.filter(day=>day.weightG!==null).at(-1);
 const bmi=heightMm!==null&&weighed?bmiOf(weighed.weightG!,heightMm):null;
 // Own ranges are optional, so only those that are set have a tile.
 const own=[...([['FBS',ranges?.fbs],['PP',ranges?.pp],['RBS',rbsRange]] as const).flatMap(([name,range])=>range?[{name,text:formatRange(range)}]:[]),...(ranges?.bp?[{name:'BP',text:formatPressureRange(ranges.bp)}]:[])];
 return <section className="wellness-panel wellness-targets" aria-label="Height and targets"><div className="wellness-heading"><h3>Height and targets</h3><button type="button" className="wellness-edit" aria-label="Edit height and targets" title="Edit height and targets" disabled={busy} onClick={onEdit}><HomeIcon name="edit"/></button></div>
  <dl className="wellness-figures">
   <Figure label="BMI" value={bmi===null?'Not available':bmi.toFixed(1)} rating={bmi===null?null:rateWeight(weighed!.weightG!,heightMm!)} detail={bmi!==null?'From the weight on '+formatDay(weighed!.date):heightMm===null?'Set your height to see BMI':'Add a weight to see BMI'}/>
   <Figure label="Height" value={heightMm===null?'Not set':heightMm/10+' cm'} detail={heightMm===null?'Set your height':undefined}/>
   <Figure label="Target weight" value={targetWeightG===null?'Not set':kilograms(targetWeightG)+' kg'} detail={targetWeightG===null?'Set a target weight':undefined}/>
   <Figure label="Target steps" value={targetSteps===null?'Not set':targetSteps.toLocaleString('en-GB')} detail={targetSteps===null?'Set a step target':undefined}/>
  </dl>
  {own.length>0&&<dl className="wellness-figures">{own.map(({name,text})=><Figure key={name} label={'Good '+name+' range'} value={text}/>)}</dl>}</section>;
}
export function WellnessRecords({client,write,profile,data,today,fresh,range,rangeHref}:Props&{range:WellnessRange;rangeHref:(range:WellnessRange)=>string}){
 const [open,setOpen]=useState<Open>(null),[limit,setLimit]=useState(BATCH),[typed,setTarget]=useState<string|null>(null);
 // Until a value is picked, the steps highlight follows the profile's step target.
 const target=typed??String(profile.targetSteps??'');
 const {days}=data,sugars=SUGAR.filter(({metric})=>days.some(day=>day[metric]!==undefined)),pressure=days.some(hasPressure),columns=4+sugars.length+Number(pressure),busy=blocked(write)||!fresh,close=()=>setOpen(null),weight=summarise(days,'weightG',range,today),steps=summarise(days,'steps',range,today);
 const period=range==='all'?'since the first record':'in the last '+range+' days',newest=[...days].reverse(),shown=Math.min(limit,newest.length),more=()=>setLimit(shown+BATCH);
 const scrolled=(event:UIEvent<HTMLDivElement>)=>{const box=event.currentTarget;if(shown<newest.length&&box.scrollHeight-box.scrollTop-box.clientHeight<200)more();};
 const threshold=parseSteps(target)||null,stepSeries=buildSeries(days,'steps',range,today),weightSeries=buildSeries(days,'weightG',range,today);
 const stretches=threshold===null?[]:stepStretches(days,threshold,rangeStart(days,range,today),today);
 if(open?.kind==='import')return <PacerImportPanel client={client} write={write} data={data} today={today} onClose={close}/>;
 const body=<BodyFigures profile={profile} days={days} busy={blocked(write)} onEdit={()=>setOpen({kind:'targets'})}/>;
 return <>
  <div className="wellness-toolbar"><div className="wellness-segment" role="group" aria-label="Period">{RANGES.map(({value,label})=><ViewLink key={label} href={rangeHref(value)} selected={range===value}>{label}</ViewLink>)}</div><div className="wellness-actions"><button type="button" className="wellness-primary" disabled={busy} onClick={()=>setOpen({kind:'log'})}>Log a reading</button><button type="button" disabled={busy} onClick={()=>setOpen({kind:'add'})}>Add entry</button><button type="button" disabled={busy} onClick={()=>setOpen({kind:'import'})}>Import a CSV file</button></div></div>
  {open?.kind==='add'&&<EntryForm client={client} write={write} data={data} today={today} day={null} onDone={close}/>}
  {open?.kind==='log'&&<LogForm client={client} write={write} data={data} today={today} onDone={close}/>}
  {open?.kind==='targets'&&<TargetsForm client={client} write={write} profile={profile} days={days} onDone={close}/>}
  {days.length===0?open===null&&<><div className="wellness-panel wellness-empty"><h3>No entries yet</h3><p>Add today’s weight, steps, blood sugar or blood pressure, or import your history from a CSV file.</p></div>{body}</>:<>
   <dl className="wellness-figures"><Figure label="Latest weight" value={weight.latest?kilograms(weight.latest.value)+' kg':'Not recorded'} detail={weight.latest?formatDay(weight.latest.date):period}/><Figure label="Weight change" value={weight.change===null?'Not available':(weight.change>0?'+':weight.change<0?'−':'')+kilograms(Math.abs(weight.change))+' kg'} detail={weight.change===null?(range==='all'?'Needs two records':'Needs two records '+period):(range==='all'?'First to latest record':'First to latest record '+period)}/><Figure label={steps.recorded===1?'Steps':'Average steps'} value={steps.average===null?'Not recorded':steps.average.toLocaleString('en-GB')} detail={steps.recorded===1?formatDay(steps.latest!.date):steps.recorded?'Over '+steps.recorded+' recorded days':period}/></dl>
   {body}
   <StepStreaks days={days} target={profile.targetSteps} today={today}/>
   <VitalFigures days={days} today={today} own={profile}/>
   <VitalCharts days={days} range={range} today={today} period={period} own={profile}/>
   <div className="wellness-charts"><section className="wellness-panel" aria-label="Weight graph"><WellnessChart key={'w'+range} series={weightSeries} metric="weightG" name="Weight" title="Weight" goal={profile.targetWeightG} summary={weight} enters={carriedIn(days,'weightG',rangeStart(days,range,today,['weightG']),today)} empty={'No weight recorded '+period+'.'}/></section><section className="wellness-panel" aria-label="Steps graph"><WellnessChart key={'s'+range} series={stepSeries} metric="steps" name="Steps" title="Daily steps" goal={profile.targetSteps} summary={steps} empty={'No steps recorded '+period+'.'} trend={trendLine(days,'steps',stepSeries)} marks={stepMarks(days,range,today)} threshold={threshold} stretches={stretches} onThreshold={value=>setTarget(value===threshold?'':String(value))}/>{stepSeries.recorded>0&&<StretchPanel goal={profile.targetSteps} target={target} threshold={threshold} stretches={stretches} onTarget={setTarget}/>}</section></div>
   <LoggedReadings client={client} write={write} data={data} own={profile} from={rangeStart(days,range,today)} today={today} period={period} busy={busy}/>
   {/* The roles repeat what the elements mean, because the table is laid out as a grid and some browsers then drop its table semantics. */}
   <section className="wellness-panel" aria-label="Entries"><div className="wellness-heading"><h3>Entries</h3><small>{days.length.toLocaleString('en-GB')} {days.length===1?'day':'days'}</small></div>
    <div className="wellness-entry-scroll" tabIndex={0} role="region" aria-label="Entry list" onScroll={scrolled}><table className="wellness-entries" role="table" style={{'--readings':String(columns-1)} as CSSProperties}><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Date</th><th scope="col" role="columnheader">Weight</th><th scope="col" role="columnheader">Steps</th>{sugars.map(({metric,name,full})=><th key={metric} scope="col" role="columnheader"><span aria-hidden="true">{name}</span><span className="wellness-hidden">{full}</span> <small>mg/dL</small></th>)}{pressure&&<th scope="col" role="columnheader">BP <small>mmHg</small></th>}<th scope="col" role="columnheader"><span className="wellness-hidden">Actions</span></th></tr></thead><tbody role="rowgroup">{newest.slice(0,shown).map(day=><tr key={day.date} role="row">{open?.kind==='edit'&&open.day.date===day.date?<td role="cell" colSpan={columns}><EntryForm client={client} write={write} data={data} today={today} day={open.day} onDone={close}/></td>:open?.kind==='delete'&&open.day.date===day.date?<td role="cell" colSpan={columns}><ConfirmDelete label="Delete entry" question={<>Delete {formatDay(day.date)}? Weight: {amount(day,'weightG')}. Steps: {amount(day,'steps')}.{vitalsText(day)} Everything recorded for this day will be removed for good.</>} busy={busy} onCancel={close} onDelete={()=>void client.write({command:'delete-day',profileId:data.profileId,date:day.date,expected:data.revisions[monthOf(day.date)]??0}).then(done=>{if(done)close();})}/></td>
     :<><th scope="row" role="rowheader">{formatDay(day.date)}</th><td role="cell" data-name="Weight" data-missing={day.weightG===null}>{day.weightG===null?<Missing/>:amount(day,'weightG')}</td><td role="cell" data-name="Steps" data-missing={day.steps===null}>{day.steps===null?<Missing/>:day.steps.toLocaleString('en-GB')}</td>{sugars.map(({metric,name})=><td key={metric} role="cell" className="wellness-entry-vital" data-name={name} data-missing={day[metric]===undefined}><SugarCell value={day[metric]} metric={metric} own={profile}/></td>)}{pressure&&<td role="cell" className="wellness-entry-vital" data-name="BP" data-missing={!hasPressure(day)}><PressureCell day={day} own={profile}/></td>}<td role="cell"><span className="wellness-actions"><button type="button" disabled={busy} aria-label={'Edit '+formatDay(day.date)} onClick={()=>setOpen({kind:'edit',day})}>Edit</button><button type="button" disabled={busy} aria-label={'Delete '+formatDay(day.date)} onClick={()=>setOpen({kind:'delete',day})}>Delete</button></span></td></>}</tr>)}</tbody></table>
     {shown<newest.length&&<button type="button" className="wellness-quiet" onClick={more}>Show more entries</button>}</div></section></>}
 </>;
}
