// Logging a reading, or a whole day at once, and the list of readings with a time or tags.
import React,{useState,type FormEvent} from 'react';
import {addSitting,averagePressure,readingsIn,removeSitting,timeInIndia,type LoggedReading} from '../../../../api/src/modules/health/wellness-log';
import {MAX_SITTINGS,monthOf,TAGS,validPressure,type Pressure,type Sitting,type Tag,type WellnessDays} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {formatDay,formatPressure,formatValue,parseReading,parseSteps,parseWeight,planDaySave,ratePressure,rateSugar,TAG_NAMES,type Own} from './wellness-series';
import {blocked,ChangedNotice,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {Level} from './WellnessVitals';
import {EntryForm} from './WellnessEntryForm';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {TimeField} from '../../core/TimeField';
import {useUnsavedText} from '../../core/use-unsaved-text';
import {oddValues,slipHint,type OddField} from './wellness-outliers';
import './wellness-log.css';
const KINDS=[{kind:'steps',name:'Steps'},{kind:'weight',name:'Weight'},{kind:'bp',name:'Blood pressure'},{kind:'sugar',name:'Blood sugar'},{kind:'day',name:'Whole day'}] as const;
type AnyKind=typeof KINDS[number]['kind'];
type Kind=Exclude<AnyKind,'day'>;
const SUGARS=[{key:'fbs',name:'Fasting (FBS)'},{key:'pp',name:'After meal (PP)'},{key:'rbs',name:'Random (RBS)'}] as const;
const BATCH=30;
const sugarOf=(tags:readonly Tag[])=>SUGARS[tags.includes('fasting')?0:tags.includes('after-meal')?1:2];
// A reading is either fasting or after a meal, so choosing one lets go of the other.
function toggled(tags:readonly Tag[],tag:Tag):readonly Tag[]{
 const other=tag==='fasting'?'after-meal':tag==='after-meal'?'fasting':null;
 return tags.includes(tag)?tags.filter(x=>x!==tag):TAGS.filter(x=>x===tag||x!==other&&tags.includes(x));
}
function parsePressure([upper,lower]:readonly [string,string]):Readonly<{pair:Pressure|null;error:string}>{
 const systolic=parseReading(upper,'systolic'),diastolic=parseReading(lower,'diastolic');
 if(systolic===null||diastolic===null)return {pair:null,error:'Enter both blood pressure numbers as whole numbers, for example 120 and 80.'+(slipHint('systolic',upper)||slipHint('diastolic',lower))};
 return validPressure(systolic,diastolic)?{pair:[systolic,diastolic],error:''}:{pair:null,error:'The upper blood pressure number must be higher than the lower one.'};
}
type LogProps={client:WellnessClient;write:WellnessWrite;data:WellnessDays;today:string;onDone:()=>void};
function KindSwitch({kind,disabled=false,onKind}:{kind:AnyKind;disabled?:boolean;onKind:(kind:AnyKind)=>void}){return <div className="wellness-segment" role="group" aria-label="Kind of reading">{KINDS.map(({kind:of,name})=><button key={of} type="button" aria-pressed={kind===of} disabled={disabled} onClick={()=>onKind(of)}>{name}</button>)}</div>;}
// Each tab takes one kind of value. Whole day is the form that takes all of them.
export function LogReading(props:LogProps){
 // The day is kept from one form to the other. While a save is unsettled its form stays, with what was typed.
 const [form,setForm]=useState<AnyKind>('steps'),[date,setDate]=useState(props.today);
 return form==='day'?<EntryForm {...props} day={null} start={date} onDate={setDate} kinds={<KindSwitch kind="day" disabled={blocked(props.write)} onKind={setForm}/>}/>:<LogForm {...props} start={form} date={date} setDate={setDate} onDay={()=>setForm('day')}/>;
}
function LogForm({client,write,data,today,start,date,setDate,onDay,onDone}:LogProps&{start:Kind;date:string;setDate:(date:string)=>void;onDay:()=>void}){
 const stepsOn=(day:string)=>data.days.find(x=>x.date===day)?.steps??null;
 const [kind,setKind]=useState<Kind>(start),[time,setTime]=useState(()=>timeInIndia(Date.now())),[tags,setTags]=useState<readonly Tag[]>([]),[value,setValue]=useState(''),[pressure,setPressure]=useState<readonly [string,string]>(['','']),[error,setError]=useState('');
 const field=useOpeningFocus<HTMLInputElement>(),save=useCheckedSave(client,write,onDone),{odd,withdraw,asks}=useOddQuestion(),sugar=sugarOf(tags);
 // Steps replace the day's saved total, so a total that changed since it was shown is shown again before saving.
 const savedSteps=stepsOn(date),[seenSteps,setSeenSteps]=useState(()=>stepsOn(date)),changed=kind==='steps'&&seenSteps!==savedSteps;
 // A typed blood pressure is kept while another kind is shown.
 useUnsavedText(pressure.some(text=>text.trim())||value.trim()!==''&&!(kind==='steps'&&value===String(savedSteps)),false);
 function reading(of:Exclude<Kind,'steps'>):Omit<Sitting,'at'|'tags'>|string{
  if(of==='bp'){const {pair,error}=parsePressure(pressure);return pair?{bp:[pair]}:error;}
  if(of==='weight'){const weightG=parseWeight(value);return weightG===null?'Enter the weight in kilograms, for example 72.4.'+slipHint('weightG',value):{weightG};}
  const amount=parseReading(value,sugar.key);return amount===null?'Enter the blood sugar as a whole number in mg/dL, for example 95.'+slipHint(sugar.key,value):sugar.key==='fbs'?{fbs:amount}:sugar.key==='pp'?{pp:amount}:{rbs:amount};
 }
 // `sure` is the answer to the question about odd values.
 function sendSteps(sure:boolean){
  const steps=parseSteps(value);
  if(steps===null){setError('Enter the steps as a whole number, for example 8200.'+slipHint('steps',value));return;}
  if(!date||date>today){setError('Choose a day that is not in the future.');return;}
  setError('');
  if(!sure&&asks(oddValues(data.days,date,{steps},true)))return;
  const plan=changed?null:planDaySave(data,data.days.find(day=>day.date===date)??null,{date,weightG:null,steps},true);
  if(plan)void save({command:'save-day',profileId:data.profileId,...plan});
 }
 function sendReading(of:Exclude<Kind,'steps'>,sure:boolean){
  const values=reading(of);
  if(typeof values==='string'){setError(values);return;}
  if(!date||date>today){setError('Choose a day that is not in the future.');return;}
  if(date===today&&time>timeInIndia(Date.now())){setError('Choose a time that is not in the future.');return;}
  const plan=addSitting(data.days.find(day=>day.date===date)??null,date,{at:time||null,tags,...values});
  if(!plan){setError('This day already holds '+MAX_SITTINGS+' readings, the most it can. Nothing was saved.');return;}
  setError('');
  const {bp,...others}=values,[systolic,diastolic]=bp?.[0]??[];
  if(!sure&&asks(oddValues(data.days,date,{systolic:systolic??null,diastolic:diastolic??null,...others},false)))return;
  void save({command:'save-day',profileId:data.profileId,...plan,expected:data.revisions[monthOf(date)]??0});
 }
 const send=(sure:boolean)=>kind==='steps'?sendSteps(sure):sendReading(kind,sure);
 const number=(label:string,name:OddField,text:string,onText:(text:string)=>void,ref?:typeof field)=><label>{label}<input data-field={name} ref={ref} inputMode={kind==='weight'?'decimal':'numeric'} autoComplete="off" maxLength={kind==='weight'||kind==='steps'?7:4} value={text} onChange={event=>onText(event.target.value)}/></label>;
 return <form className="wellness-panel wellness-form wellness-log" aria-label="Log a reading" onSubmit={(event:FormEvent)=>{event.preventDefault();send(false);}} onChange={withdraw} noValidate><h3>Log a reading</h3>
  <KindSwitch kind={kind} disabled={blocked(write)} onKind={of=>{if(of==='day'){onDay();return;}setKind(of);setValue('');setError('');setSeenSteps(savedSteps);withdraw();}}/>
  {kind==='bp'?<><div className="wellness-log-row">{number('Upper (systolic)','systolic',pressure[0],text=>setPressure([text,pressure[1]]),field)}{number('Lower (diastolic)','diastolic',pressure[1],text=>setPressure([pressure[0],text]))}</div><p className="wellness-hint">In mmHg.</p></>
  :kind==='sugar'?<><div className="wellness-log-row">{number('Reading in mg/dL',sugar.key,value,setValue,field)}</div><p role="status" className="wellness-hint">Saved as {sugar.name}. The Fasting and After meal tags choose this.</p></>
  :kind==='weight'?<div className="wellness-log-row">{number('Weight in kg','weightG',value,setValue,field)}</div>
  :<><div className="wellness-log-row">{number('Total steps of the day','steps',value,setValue,field)}</div><p role="status" className="wellness-hint">{savedSteps===null?'No steps are saved for this day yet.':'This day already has '+formatValue(savedSteps,'steps')+'. Saving replaces that total.'}</p></>}
  {kind!=='steps'&&<div className="wellness-tags" role="group" aria-label="Tags, optional"><span aria-hidden="true">Tags, optional</span>{TAGS.map(tag=><button key={tag} type="button" aria-pressed={tags.includes(tag)} onClick={()=>{setTags(toggled(tags,tag));withdraw();}}>{TAG_NAMES[tag]}</button>)}</div>}
  <div className="wellness-fields wellness-log-when"><label>Day<input type="date" value={date} max={today} required onChange={event=>{setDate(event.target.value);setSeenSteps(stepsOn(event.target.value));}}/></label>{kind!=='steps'&&<TimeField label="Time, optional" optional value={time} onChange={at=>{setTime(at);withdraw();}}/>}</div>
  {changed&&<ChangedNotice saved={savedSteps===null?'no steps for this day':formatValue(savedSteps,'steps')} onLoad={()=>{setValue(savedSteps===null?'':String(savedSteps));setError('');setSeenSteps(savedSteps);withdraw();field.current?.focus();}} onKeep={()=>{setSeenSteps(savedSteps);withdraw();field.current?.focus();}}/>}
  <p className="wellness-error" role="alert">{error}</p>
  {odd.length>0&&!changed?<OddQuestion odd={odd} busy={blocked(write)} onSave={()=>send(true)} onChange={withdraw}/>:<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={blocked(write)||changed}>Save reading</button><button type="button" onClick={onDone}>Cancel</button></div>}</form>;
}
function what({bp,weightG,...sugars}:Sitting,own:Own){
 const average=bp&&averagePressure(bp);
 return [
  ...(bp&&average?[{key:'bp',name:'Blood pressure',value:formatPressure(...average),more:bp.length===2?'Average of '+bp.map(pair=>pair.join('/')).join(' and '):'',rating:ratePressure(...average,own)}]:[]),
  ...SUGARS.flatMap(({key,name})=>{const value=sugars[key];return value===undefined?[]:[{key,name,value:formatValue(value,key),more:'',rating:rateSugar(value,key,own)}];}),
  ...(weightG===undefined?[]:[{key:'weightG',name:'Weight',value:formatValue(weightG,'weightG'),more:'',rating:null}])
 ];
}
const when=({day,sitting}:LoggedReading)=>formatDay(day.date)+(sitting.at?', '+sitting.at:'');
export function LoggedReadings({client,write,data,own,from,today,period,busy}:{client:WellnessClient;write:WellnessWrite;data:WellnessDays;own:Own;from:string;today:string;period:string;busy:boolean}){
 const [tag,setTag]=useState<Tag|null>(null),[limit,setLimit]=useState(BATCH),[removing,setRemoving]=useState<Sitting|null>(null),save=useCheckedSave(client,write,()=>setRemoving(null));
 if(!data.days.some(day=>day.log))return null;
 const found=readingsIn(data.days,from,today,tag);
 const remove=({day,sitting}:LoggedReading)=>{const plan=removeSitting(day,sitting),expected=data.revisions[monthOf(day.date)]??0;void save(plan?{command:'save-day',profileId:data.profileId,...plan,expected}:{command:'delete-day',profileId:data.profileId,date:day.date,expected});};
 return <section className="wellness-panel" aria-label="Logged readings"><div className="wellness-heading"><h3>Logged readings</h3><small role="status">{found.length.toLocaleString('en-GB')} {found.length===1?'reading':'readings'}{tag&&' tagged '+TAG_NAMES[tag]}</small></div>
  <div className="wellness-tags" role="group" aria-label="Show readings tagged"><span aria-hidden="true">Show readings tagged</span>{[null,...TAGS].map(of=><button key={of??'all'} type="button" aria-pressed={tag===of} onClick={()=>{setTag(of);setLimit(BATCH);}}>{of===null?'All':TAG_NAMES[of]}</button>)}</div>
  {found.length===0?<p className="wellness-hint">{tag?'No reading with this tag ':'No reading with a time or tags '}{period}.</p>:<ul className="wellness-readings">{found.slice(0,limit).map(reading=>{
   const {day,sitting}=reading,parts=what(sitting,own),title=when(reading);
   if(removing===sitting)return <li key={day.date+day.log!.indexOf(sitting)} data-asking="true"><ConfirmDelete label="Remove reading" question={<>Remove {parts.map(({name,value})=>name+' '+value).join(', ')}, {title}? The day then shows its other readings, if it has any.</>} busy={busy} onCancel={()=>setRemoving(null)} onDelete={()=>remove(reading)}/></li>;
   return <li key={day.date+day.log!.indexOf(sitting)}><time dateTime={day.date+(sitting.at?'T'+sitting.at:'')}>{title}</time>
    <div>{parts.map(({key,name,value,more,rating})=><div key={key} className="wellness-read"><span>{name} <strong>{value}</strong></span>{rating&&<Level rating={rating}/>}{more&&<small>{more}</small>}</div>)}{sitting.tags.length>0&&<ul className="wellness-tag-list" aria-label="Tags">{sitting.tags.map(name=><li key={name}>{TAG_NAMES[name]}</li>)}</ul>}</div>
    <button type="button" disabled={busy} aria-label={'Remove the reading of '+title} onClick={()=>setRemoving(sitting)}>Remove</button></li>;})}</ul>}
  {found.length>limit&&<button type="button" className="wellness-quiet" onClick={()=>setLimit(limit+BATCH)}>Show more readings</button>}
 </section>;
}
