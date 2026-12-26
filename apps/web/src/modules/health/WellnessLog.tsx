// Logging a reading, or a whole day at once, and the list of readings with a time or tags.
import React,{useEffect,useRef,useState,type FormEvent} from 'react';
import {addSitting,averagePressure,readingsIn,removeSitting,timeInIndia,type LoggedReading} from '../../../../api/src/modules/health/wellness-log';
import {MAX_SITTINGS,monthOf,TAGS,validPressure,type Pressure,type Sitting,type Tag,type WellnessDays} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {formatDay,formatPressure,formatValue,parseReading,parseWeight,ratePressure,rateSugar,TAG_NAMES,type Own} from './wellness-series';
import {blocked,ConfirmDelete,useCheckedSave,useOpeningFocus} from './WellnessForms';
import {Level} from './WellnessVitals';
import {EntryForm} from './WellnessEntryForm';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {oddValues,slipHint,type OddField} from './wellness-outliers';
import './wellness-log.css';
const KINDS=[{kind:'bp',name:'Blood pressure'},{kind:'sugar',name:'Blood sugar'},{kind:'weight',name:'Weight'},{kind:'day',name:'Steps or whole day'}] as const;
type AnyKind=typeof KINDS[number]['kind'];
type Kind=Exclude<AnyKind,'day'>;
const SUGARS=[{key:'fbs',name:'Fasting (FBS)'},{key:'pp',name:'After meal (PP)'},{key:'rbs',name:'Random (RBS)'}] as const;
const QUIET_SECONDS=60,BATCH=30;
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
const clock=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
type LogProps={client:WellnessClient;write:WellnessWrite;data:WellnessDays;today:string;onDone:()=>void};
function KindSwitch({kind,disabled=false,onKind}:{kind:AnyKind;disabled?:boolean;onKind:(kind:AnyKind)=>void}){return <div className="wellness-segment" role="group" aria-label="Kind of reading">{KINDS.map(({kind:of,name})=><button key={of} type="button" aria-pressed={kind===of} disabled={disabled} onClick={()=>onKind(of)}>{name}</button>)}</div>;}
// Steps are a day's total without a time, so they are typed in the form for a whole day, which also takes the other values.
export function LogReading(props:LogProps){
 // The day is kept from one form to the other. While a save is unsettled its form stays, with what was typed.
 const [form,setForm]=useState<AnyKind>('bp'),[date,setDate]=useState(props.today);
 return form==='day'?<EntryForm {...props} day={null} start={date} onDate={setDate} kinds={<KindSwitch kind="day" disabled={blocked(props.write)} onKind={setForm}/>}/>:<LogForm {...props} start={form} date={date} setDate={setDate} onDay={()=>setForm('day')}/>;
}
function LogForm({client,write,data,today,start,date,setDate,onDay,onDone}:LogProps&{start:Kind;date:string;setDate:(date:string)=>void;onDay:()=>void}){
 const [kind,setKind]=useState<Kind>(start),[time,setTime]=useState(()=>timeInIndia(Date.now())),[tags,setTags]=useState<readonly Tag[]>([]),[value,setValue]=useState(''),[error,setError]=useState('');
 const [step,setStep]=useState<'first'|'quiet'|'second'>('first'),[one,setOne]=useState<readonly [string,string]>(['','']),[two,setTwo]=useState<readonly [string,string]>(['','']),[left,setLeft]=useState(QUIET_SECONDS);
 const field=useOpeningFocus<HTMLInputElement>(),skip=useRef<HTMLButtonElement>(null),moved=useRef(false),save=useCheckedSave(client,write,onDone);
 // What the question about odd values is for: which button asked, and whether it names the first pressure.
 const {odd,withdraw,asks}=useOddQuestion(),[asked,setAsked]=useState({firstOnly:false,inFirst:false});
 const go=(next:typeof step)=>{moved.current=true;setError('');setStep(next);};
 useEffect(()=>{
  if(step!=='quiet')return;
  const ends=Date.now()+QUIET_SECONDS*1000;setLeft(QUIET_SECONDS);
  const timer=setInterval(()=>{const seconds=Math.ceil((ends-Date.now())/1000);if(seconds>0)setLeft(seconds);else go('second');},250);
  return()=>clearInterval(timer);
 },[step]);
 // Focus follows only when the control that had it is gone, so the end of the quiet
 // minute never pulls anyone out of the tags or the time.
 useEffect(()=>{if(!moved.current||document.activeElement&&document.activeElement!==document.body)return;(step==='quiet'?skip:field).current?.focus();},[step]);
 const first=parsePressure(one),second=parsePressure(two),average=first.pair&&second.pair?averagePressure([first.pair,second.pair]):null,sugar=sugarOf(tags);
 function reading():Omit<Sitting,'at'|'tags'>|string{
  if(kind==='bp'){
   if(!first.pair)return first.error;
   return second.pair?{bp:[first.pair,second.pair]}:second.error;
  }
  if(kind==='weight'){const weightG=parseWeight(value);return weightG===null?'Enter the weight in kilograms, for example 72.4.'+slipHint('weightG',value):{weightG};}
  const amount=parseReading(value,sugar.key);return amount===null?'Enter the blood sugar as a whole number in mg/dL, for example 95.'+slipHint(sugar.key,value):sugar.key==='fbs'?{fbs:amount}:sugar.key==='pp'?{pp:amount}:{rbs:amount};
 }
 function send(values:Omit<Sitting,'at'|'tags'>|string,firstOnly:boolean,sure:boolean){
  if(typeof values==='string'){setError(values);return;}
  if(!date||date>today){setError('Choose a day that is not in the future.');return;}
  if(date===today&&time>timeInIndia(Date.now())){setError('Choose a time that is not in the future.');return;}
  const plan=addSitting(data.days.find(day=>day.date===date)??null,date,{at:time||null,tags,...values});
  if(!plan){setError('This day already holds '+MAX_SITTINGS+' readings, the most it can. Nothing was saved.');return;}
  setError('');
  if(!sure){
   const {bp=[],...others}=values,[inFirst=[],inSecond=[]]=bp.map(([systolic,diastolic])=>oddValues(data.days,date,{systolic,diastolic},false));
   setAsked({firstOnly,inFirst:inFirst.length>0});
   if(asks([...inFirst,...inSecond,...oddValues(data.days,date,others,false)]))return;
  }
  void save({command:'save-day',profileId:data.profileId,...plan,expected:data.revisions[monthOf(date)]??0});
 }
 const sendAll=(sure:boolean)=>send(reading(),false,sure),sendFirst=(sure:boolean)=>send(first.pair?{bp:[first.pair]}:first.error,true,sure);
 // Enter does what the main button does, so it never saves one reading by accident.
 const submit=(event:FormEvent)=>{event.preventDefault();if(kind==='bp'&&step==='first'){if(first.pair)go('quiet');else setError(first.error);}else sendAll(false);};
 const number=(label:string,name:OddField,text:string,onText:(text:string)=>void,ref?:typeof field)=><label>{label}<input data-field={name} ref={ref} inputMode={kind==='weight'?'decimal':'numeric'} autoComplete="off" maxLength={kind==='weight'?7:4} value={text} onChange={event=>onText(event.target.value)}/></label>;
 const pressure=(pair:readonly [string,string],set:(pair:readonly [string,string])=>void)=><div className="wellness-log-row">{number('Upper (systolic)','systolic',pair[0],text=>set([text,pair[1]]),field)}{number('Lower (diastolic)','diastolic',pair[1],text=>set([pair[0],text]))}</div>;
 const firstText=first.pair?.join('/')??'';
 return <form className="wellness-panel wellness-form wellness-log" aria-label="Log a reading" onSubmit={submit} onChange={withdraw} noValidate><h3>Log a reading</h3>
  <KindSwitch kind={kind} disabled={step!=='first'||blocked(write)} onKind={of=>{if(of==='day'){onDay();return;}setKind(of);setValue('');setError('');withdraw();}}/>
  {kind==='bp'?<>
   {step==='first'?pressure(one,setOne):<div className="wellness-quiet-minute"><div><small>First reading</small><strong>{firstText}</strong></div>{step==='quiet'&&<><div><small>Second reading in</small><strong role="timer" aria-live="off">{clock(left)}</strong></div><button ref={skip} type="button" onClick={()=>{withdraw();go('second');}}>Take it now</button></>}</div>}
   {step==='second'&&pressure(two,setTwo)}
   <p role="status" className="wellness-hint">{step==='first'?'In mmHg. A second reading is optional.':step==='quiet'?'A quiet minute before the second reading. You can skip it.':average?'Average of the two: '+formatPressure(...average)+'. Both readings are kept.':'Enter the second reading to see the average.'}</p>
  </>:kind==='sugar'?<><div className="wellness-log-row">{number('Reading in mg/dL',sugar.key,value,setValue,field)}</div><p role="status" className="wellness-hint">Saved as {sugar.name}. The Fasting and After meal tags choose this.</p></>:<div className="wellness-log-row">{number('Weight in kg','weightG',value,setValue,field)}</div>}
  <div className="wellness-tags" role="group" aria-label="Tags, optional"><span aria-hidden="true">Tags, optional</span>{TAGS.map(tag=><button key={tag} type="button" aria-pressed={tags.includes(tag)} onClick={()=>{setTags(toggled(tags,tag));withdraw();}}>{TAG_NAMES[tag]}</button>)}</div>
  <div className="wellness-fields wellness-log-when"><label>Day<input type="date" value={date} max={today} required onChange={event=>setDate(event.target.value)}/></label><label>Time, optional<input type="time" value={time} onChange={event=>setTime(event.target.value)}/></label></div>
  <p className="wellness-error" role="alert">{error}</p>
  {odd.length>0?<OddQuestion odd={odd} busy={blocked(write)} onSave={()=>asked.firstOnly?sendFirst(true):sendAll(true)} onChange={()=>{withdraw();if(asked.inFirst&&step!=='first')go('first');}}/>:<div className="wellness-actions">
   {step!=='quiet'&&<button type="submit" className="wellness-primary" disabled={blocked(write)}>{kind!=='bp'?'Save reading':step==='first'?'Next: second reading':'Save both readings'}</button>}
   {kind==='bp'&&<button type="button" disabled={blocked(write)} onClick={()=>sendFirst(false)}>{step==='first'?'Save one reading':'Save the first only'}</button>}
   {step!=='first'&&<button type="button" onClick={()=>go('first')}>Change the first reading</button>}
   <button type="button" onClick={onDone}>Cancel</button>
  </div>}</form>;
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
