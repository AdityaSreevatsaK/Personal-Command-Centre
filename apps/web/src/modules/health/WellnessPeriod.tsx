// The choice of the period on the Wellness screens, and the averages over it.
import React,{useRef,useState,type FormEvent} from 'react';
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {navigate} from '../workspace/route-focus';
import {ViewLink} from '../workspace/ViewLink';
import {FIRST_DAY,isDated,monthChoices,monthOnly,ownDates,periodBounds,periodEnd} from './wellness-period';
import {formatPoint,formatSpan,periodAverages,rangeStart,type WellnessRange} from './wellness-series';
import {useOpeningFocus} from './WellnessForms';
import {Figure} from './WellnessVitals';
const RANGES:readonly Readonly<{value:WellnessRange;label:string}>[]=[{value:7,label:'7 days'},{value:30,label:'30 days'},{value:90,label:'90 days'},{value:'all',label:'All time'}];
const monthName=(month:string)=>formatPoint({from:month+'-01',to:month+'-01'},'month');
export function periodText(range:WellnessRange):string{
 if(range==='all')return 'since the first record';
 if(!isDated(range))return 'in the last '+range+' days';
 const month=monthOnly(range),{from,to}=periodBounds(range);
 return month?'in '+monthName(month):(from===to?'on ':'from ')+formatSpan(from,to);
}
type Choice=Readonly<{days:readonly WellnessDay[];today:string;range:WellnessRange;rangeHref:(range:WellnessRange)=>string}>;
function OwnDates({from:first,to:last,today,onShow,onCancel}:{from:string;to:string;today:string;onShow:(from:string,to:string)=>void;onCancel:()=>void}){
 const [from,setFrom]=useState(first),[to,setTo]=useState(last),field=useOpeningFocus<HTMLInputElement>();
 const submit=(event:FormEvent)=>{event.preventDefault();onShow(from,to);};
 return <form className="wellness-own-dates" aria-label="Own dates" onSubmit={submit} onKeyDown={event=>{if(event.key==='Escape')onCancel();}}>
  <label>From<input ref={field} type="date" required min={FIRST_DAY} max={today} value={from} onChange={event=>setFrom(event.target.value)}/></label>
  <label>To<input type="date" required min={from||FIRST_DAY} max={today} value={to} onChange={event=>setTo(event.target.value)}/></label>
  <div className="wellness-actions"><button type="submit" className="wellness-primary">Show</button><button type="button" onClick={onCancel}>Cancel</button></div></form>;
}
export function PeriodSwitch({days,today,range,rangeHref}:Choice){
 const [choosing,setChoosing]=useState(false),opener=useRef<HTMLButtonElement>(null),close=()=>{setChoosing(false);opener.current?.focus();};
 const month=monthOnly(range),months=monthChoices(days[0]?.date??today,today,month),at=month?months.indexOf(month):-1,own=isDated(range)&&!month?periodBounds(range):null;
 const step=(name:string,sign:string,to:string|undefined)=><ViewLink href={rangeHref(to?to as WellnessRange:range)} selected={false} disabled={!to} aria-label={name+(to?', '+monthName(to):'')}><span aria-hidden="true">{sign}</span></ViewLink>;
 return <div className="wellness-period">
  <div className="wellness-segment" role="group" aria-label="Period">{RANGES.map(({value,label})=><ViewLink key={label} href={rangeHref(value)} selected={range===value}>{label}</ViewLink>)}</div>
  <div className="wellness-segment wellness-dated" role="group" aria-label="A month or own dates">
   {month&&step('Previous month','‹',months[at+1])}
   <select aria-label="Month" data-selected={month!==null} value={month??''} onChange={event=>navigate(rangeHref(event.target.value as WellnessRange))}>{!month&&<option value="" disabled hidden>Month</option>}{months.map(each=><option key={each} value={each}>{monthName(each)}</option>)}</select>
   {month&&step('Next month','›',months[at-1])}
   <button ref={opener} type="button" aria-expanded={choosing} aria-current={own?true:undefined} onClick={()=>setChoosing(!choosing)}>{own?<><span className="wellness-hidden">Own dates: </span>{formatSpan(own.from,own.to)}</>:'Own dates'}</button></div>
  {choosing&&<OwnDates from={rangeStart(days,range,today)} to={periodEnd(range,today)} today={today} onShow={(from,to)=>{close();navigate(rangeHref(ownDates(from,to)));}} onCancel={close}/>}
 </div>;
}
// Nothing when the period has no record, as the page then says so itself, or only weights, which are never averaged.
export function PeriodAverages({days,today,range}:Omit<Choice,'rangeHref'>){
 const averages=periodAverages(days,range,today);if(!averages.length)return null;
 return <section className="wellness-panel wellness-averages" aria-label="Averages"><h3>Averages {periodText(range)}</h3>
  <dl className="wellness-figures">{averages.map(({name,value,recorded})=><Figure key={name} label={name} value={value} detail={recorded.toLocaleString('en-GB')+(recorded===1?' recorded day':' recorded days')}/>)}</dl></section>;
}
