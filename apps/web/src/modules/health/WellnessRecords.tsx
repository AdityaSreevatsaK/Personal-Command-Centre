import React,{useState,type FormEvent,type UIEvent} from 'react';
import {monthOf,type WellnessDay,type WellnessDays,type WellnessMetric,type WellnessProfile} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {buildSeries,carriedIn,formatDay,formatValue,kilograms,parseSteps,parseWeight,planDaySave,rangeStart,rateSteps,rateTargetWeight,rateWeight,type Rating,sameDay,stepStretches,summarise,trendLine,type WellnessRange} from './wellness-series';
import {StretchPanel,WellnessChart} from './WellnessChart';
import {PacerImportPanel} from './PacerImportPanel';
import {bmiOf} from '../../../../api/src/modules/health/domain';
import {blocked,ChangedNotice,ConfirmDelete,TargetsForm,useCheckedSave,useOpeningFocus} from './WellnessForms';
type Props={client:WellnessClient;write:WellnessWrite;profile:WellnessProfile;data:WellnessDays;today:string;fresh:boolean};
type Open=Readonly<{kind:'add'|'import'|'targets'}>|Readonly<{kind:'edit'|'delete';day:WellnessDay}>|null;
const RANGES:readonly Readonly<{value:WellnessRange;label:string}>[]=[{value:7,label:'7 days'},{value:30,label:'30 days'},{value:90,label:'90 days'},{value:'all',label:'All time'}],BATCH=30;
const amount=(day:WellnessDay,metric:WellnessMetric)=>day[metric]===null?'Not recorded':formatValue(day[metric],metric);
function EntryForm({client,write,data,today,day,onDone}:Omit<Props,'fresh'|'profile'>&{day:WellnessDay|null;onDone:()=>void}){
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
function Figure({label,value,detail,rating=null}:{label:string;value:string;detail:string;rating?:Rating|null}){return <div className="wellness-figure"><dt>{label}</dt><dd>{value}{rating&&<span className="wellness-level" data-level={rating.level}>{rating.label}</span>}<small>{detail}</small></dd></div>;}
// BMI, height and targets for one profile. Without what a colour needs, it says what to set.
function BodyFigures({profile,days,busy,onEdit}:{profile:WellnessProfile;days:readonly WellnessDay[];busy:boolean;onEdit:()=>void}){
 const {heightMm,targetWeightG,targetSteps}=profile,weighed=days.filter(day=>day.weightG!==null).at(-1);
 const bmi=heightMm!==null&&weighed?bmiOf(weighed.weightG!,heightMm):null;
 return <section className="wellness-panel" aria-label="Height and targets"><div className="wellness-heading"><h3>Height and targets</h3><button type="button" disabled={busy} onClick={onEdit}>Edit height and targets</button></div>
  <dl className="wellness-figures">
   <Figure label="BMI" value={bmi===null?'Not available':bmi.toFixed(1)} rating={bmi===null?null:rateWeight(weighed!.weightG!,heightMm!)} detail={bmi!==null?'From the weight on '+formatDay(weighed!.date):heightMm===null?'Set your height to see BMI':'Add a weight to see BMI'}/>
   <Figure label="Height" value={heightMm===null?'Not set':heightMm/10+' cm'} detail={heightMm===null?'Set your height':'Used for BMI'}/>
   <Figure label="Target weight" value={targetWeightG===null?'Not set':kilograms(targetWeightG)+' kg'} rating={targetWeightG===null||heightMm===null?null:rateTargetWeight(targetWeightG,heightMm)} detail={targetWeightG===null?'Set a target weight':heightMm===null?'Set your height to check this target':'For your height'}/>
   <Figure label="Target steps" value={targetSteps===null?'Not set':targetSteps.toLocaleString('en-GB')} detail={targetSteps===null?'Set a step target':'Each day'}/>
  </dl>
  <small>General guide only, not medical advice. BMI bands use the Indian and Asian cut-offs.</small></section>;
}
export function WellnessRecords({client,write,profile,data,today,fresh}:Props){
 const [range,setRange]=useState<WellnessRange>(30),[open,setOpen]=useState<Open>(null),[limit,setLimit]=useState(BATCH),[typed,setTarget]=useState<string|null>(null);
 // Until a value is picked, the steps highlight follows the profile's step target.
 const target=typed??String(profile.targetSteps??'');
 const {days}=data,busy=blocked(write)||!fresh,close=()=>setOpen(null),weight=summarise(days,'weightG',range,today),steps=summarise(days,'steps',range,today);
 const period=range==='all'?'since the first record':'in the last '+range+' days',newest=[...days].reverse(),shown=Math.min(limit,newest.length),more=()=>setLimit(shown+BATCH);
 const scrolled=(event:UIEvent<HTMLDivElement>)=>{const box=event.currentTarget;if(shown<newest.length&&box.scrollHeight-box.scrollTop-box.clientHeight<200)more();};
 const threshold=parseSteps(target)||null,stepSeries=buildSeries(days,'steps',range,today),weightSeries=buildSeries(days,'weightG',range,today);
 const stretches=threshold===null?[]:stepStretches(days,threshold,rangeStart(days,range,today),today);
 if(open?.kind==='import')return <PacerImportPanel client={client} write={write} data={data} today={today} onClose={close}/>;
 const body=<BodyFigures profile={profile} days={days} busy={blocked(write)} onEdit={()=>setOpen({kind:'targets'})}/>;
 const latestRating=weight.latest&&profile.heightMm!==null?rateWeight(weight.latest.value,profile.heightMm):null;
 const averageRating=steps.average!==null&&profile.targetSteps!==null?rateSteps(steps.average,profile.targetSteps):null;
 return <>
  <div className="wellness-toolbar"><div className="wellness-segment" role="group" aria-label="Period">{RANGES.map(({value,label})=><button key={label} type="button" aria-pressed={range===value} onClick={()=>setRange(value)}>{label}</button>)}</div><div className="wellness-actions"><button type="button" className="wellness-primary" disabled={busy} onClick={()=>setOpen({kind:'add'})}>Add entry</button><button type="button" disabled={busy} onClick={()=>setOpen({kind:'import'})}>Import from Pacer</button></div></div>
  {open?.kind==='add'&&<EntryForm client={client} write={write} data={data} today={today} day={null} onDone={close}/>}
  {open?.kind==='targets'&&<TargetsForm client={client} write={write} profile={profile} onDone={close}/>}
  {days.length===0?open===null&&<><div className="wellness-panel wellness-empty"><h3>No entries yet</h3><p>Add today’s weight or steps, or import your history from a Pacer CSV file.</p></div>{body}</>:<>
   <dl className="wellness-figures"><Figure label="Latest weight" rating={latestRating} value={weight.latest?kilograms(weight.latest.value)+' kg':'Not recorded'} detail={weight.latest?formatDay(weight.latest.date):period}/><Figure label="Weight change" value={weight.change===null?'Not available':(weight.change>0?'+':weight.change<0?'−':'')+kilograms(Math.abs(weight.change))+' kg'} detail={weight.change===null?'Needs two records '+period:'First to latest record '+period}/><Figure label="Average steps" rating={averageRating} value={steps.average===null?'Not recorded':steps.average.toLocaleString('en-GB')} detail={steps.recorded?'Over '+steps.recorded+(steps.recorded===1?' recorded day':' recorded days'):period}/></dl>
   {body}
   <div className="wellness-charts"><section className="wellness-panel" aria-label="Weight graph"><WellnessChart key={'w'+range} series={weightSeries} metric="weightG" title="Weight" goal={profile.targetWeightG} latest={weight.latest} enters={carriedIn(days,'weightG',rangeStart(days,range,today),today)} empty={'No weight recorded '+period+'.'}/></section><section className="wellness-panel" aria-label="Steps graph"><WellnessChart key={'s'+range} series={stepSeries} metric="steps" title="Daily steps" goal={profile.targetSteps} latest={steps.latest} empty={'No steps recorded '+period+'.'} trend={trendLine(days,'steps',stepSeries)} threshold={threshold} stretches={stretches} onThreshold={value=>setTarget(value===threshold?'':String(value))}/>{stepSeries.recorded>0&&<StretchPanel goal={profile.targetSteps} target={target} threshold={threshold} stretches={stretches} onTarget={setTarget}/>}</section></div>
   <section className="wellness-panel" aria-label="Entries"><div className="wellness-heading"><h3>Entries</h3><small>{days.length.toLocaleString('en-GB')} {days.length===1?'day':'days'}</small></div>
    <div className="wellness-entry-scroll" tabIndex={0} role="region" aria-label="Entry list" onScroll={scrolled}><table className="wellness-entries"><thead><tr><th scope="col">Date</th><th scope="col">Weight</th><th scope="col">Steps</th><th scope="col"><span className="wellness-hidden">Actions</span></th></tr></thead><tbody>{newest.slice(0,shown).map(day=><tr key={day.date}>{open?.kind==='edit'&&open.day.date===day.date?<td colSpan={4}><EntryForm client={client} write={write} data={data} today={today} day={open.day} onDone={close}/></td>:open?.kind==='delete'&&open.day.date===day.date?<td colSpan={4}><ConfirmDelete label="Delete entry" question={<>Delete {formatDay(day.date)}? Weight: {amount(day,'weightG')}. Steps: {amount(day,'steps')}. Both will be removed for good.</>} busy={busy} onCancel={close} onDelete={()=>void client.write({command:'delete-day',profileId:data.profileId,date:day.date,expected:data.revisions[monthOf(day.date)]??0}).then(done=>{if(done)close();})}/></td>
     :<><th scope="row">{formatDay(day.date)}</th><td data-missing={day.weightG===null}>{amount(day,'weightG')}</td><td data-missing={day.steps===null}>{day.steps===null?'Not recorded':day.steps.toLocaleString('en-GB')}</td><td><span className="wellness-actions"><button type="button" disabled={busy} aria-label={'Edit '+formatDay(day.date)} onClick={()=>setOpen({kind:'edit',day})}>Edit</button><button type="button" disabled={busy} aria-label={'Delete '+formatDay(day.date)} onClick={()=>setOpen({kind:'delete',day})}>Delete</button></span></td></>}</tr>)}</tbody></table>
     {shown<newest.length&&<button type="button" className="wellness-quiet" onClick={more}>Show more entries</button>}</div></section></>}
 </>;
}
