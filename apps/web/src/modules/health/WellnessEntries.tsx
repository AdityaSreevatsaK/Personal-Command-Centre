// Every recorded day, to edit or delete, every reading logged with a time or tags, and the runs of steps.
import React,{useState,type CSSProperties,type UIEvent} from 'react';
import {monthOf,type WellnessDay,type WellnessDays,type WellnessProfile} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {periodEnd} from './wellness-period';
import {PeriodSwitch,periodText} from './WellnessPeriod';
import {formatDay,rangeStart,SUGAR,type WellnessRange} from './wellness-series';
import {amount,EntryForm} from './WellnessEntryForm';
import {LoggedReadings} from './WellnessLog';
import {StepRuns} from './StepStreaks';
import {hasPressure,Missing,PressureCell,SugarCell,vitalsText} from './WellnessVitals';
import {blocked,ConfirmDelete} from './WellnessForms';
type Open=Readonly<{kind:'edit'|'delete';day:WellnessDay}>|null;
const BATCH=30;
type Props={client:WellnessClient;write:WellnessWrite;profile:WellnessProfile;data:WellnessDays;today:string;fresh:boolean;range:WellnessRange;rangeHref:(range:WellnessRange)=>string};
export function WellnessEntries({client,write,profile,data,today,fresh,range,rangeHref}:Props){
 const [open,setOpen]=useState<Open>(null),[limit,setLimit]=useState(BATCH),close=()=>setOpen(null);
 const {days}=data,sugars=SUGAR.filter(({metric})=>days.some(day=>day[metric]!==undefined)),pressure=days.some(hasPressure),columns=4+sugars.length+Number(pressure),busy=blocked(write)||!fresh,logged=days.some(day=>day.log),walked=days.some(day=>day.steps!==null),from=rangeStart(days,range,today),to=periodEnd(range,today),period=periodText(range);
 const newest=[...days].reverse(),shown=Math.min(limit,newest.length),more=()=>setLimit(shown+BATCH);
 const scrolled=(event:UIEvent<HTMLDivElement>)=>{const box=event.currentTarget;if(shown<newest.length&&box.scrollHeight-box.scrollTop-box.clientHeight<200)more();};
 if(days.length===0)return <div className="wellness-panel wellness-empty"><h3>No entries yet</h3><p>Every day you record is listed here, to change or delete.</p></div>;
 return <>
   {/* The roles repeat what the elements mean, because the table is laid out as a grid and some browsers then drop its table semantics. */}
   <section className="wellness-panel" aria-label="Entries"><div className="wellness-heading"><h3>Entries</h3><small>{days.length.toLocaleString('en-GB')} {days.length===1?'day':'days'}</small></div>
    <div className="wellness-entry-scroll" tabIndex={0} role="region" aria-label="Entry list" onScroll={scrolled}><table className="wellness-entries" role="table" style={{'--readings':String(columns-1)} as CSSProperties}><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Date</th><th scope="col" role="columnheader">Weight</th><th scope="col" role="columnheader">Steps</th>{sugars.map(({metric,name,full})=><th key={metric} scope="col" role="columnheader"><span aria-hidden="true">{name}</span><span className="wellness-hidden">{full}</span> <small>mg/dL</small></th>)}{pressure&&<th scope="col" role="columnheader">BP <small>mmHg</small></th>}<th scope="col" role="columnheader"><span className="wellness-hidden">Actions</span></th></tr></thead><tbody role="rowgroup">{newest.slice(0,shown).map(day=><tr key={day.date} role="row">{open?.kind==='edit'&&open.day.date===day.date?<td role="cell" colSpan={columns}><EntryForm client={client} write={write} data={data} today={today} day={open.day} onDone={close}/></td>:open?.kind==='delete'&&open.day.date===day.date?<td role="cell" colSpan={columns}><ConfirmDelete label="Delete entry" question={<>Delete {formatDay(day.date)}? Weight: {amount(day,'weightG')}. Steps: {amount(day,'steps')}.{vitalsText(day)} Everything recorded for this day will be removed for good.</>} busy={busy} onCancel={close} onDelete={()=>void client.write({command:'delete-day',profileId:data.profileId,date:day.date,expected:data.revisions[monthOf(day.date)]??0}).then(done=>{if(done)close();})}/></td>
     :<><th scope="row" role="rowheader">{formatDay(day.date)}</th><td role="cell" data-name="Weight" data-missing={day.weightG===null}>{day.weightG===null?<Missing/>:amount(day,'weightG')}</td><td role="cell" data-name="Steps" data-missing={day.steps===null}>{day.steps===null?<Missing/>:day.steps.toLocaleString('en-GB')}</td>{sugars.map(({metric,name})=><td key={metric} role="cell" className="wellness-entry-vital" data-name={name} data-missing={day[metric]===undefined}><SugarCell value={day[metric]} metric={metric} own={profile}/></td>)}{pressure&&<td role="cell" className="wellness-entry-vital" data-name="BP" data-missing={!hasPressure(day)}><PressureCell day={day} own={profile}/></td>}<td role="cell"><span className="wellness-actions"><button type="button" disabled={busy} aria-label={'Edit '+formatDay(day.date)} onClick={()=>setOpen({kind:'edit',day})}>Edit</button><button type="button" disabled={busy} aria-label={'Delete '+formatDay(day.date)} onClick={()=>setOpen({kind:'delete',day})}>Delete</button></span></td></>}</tr>)}</tbody></table>
     {shown<newest.length&&<button type="button" className="wellness-quiet" onClick={more}>Show more entries</button>}</div></section>
   {/* The entries above always cover every day. */}
   {(logged||walked)&&<div className="wellness-toolbar"><PeriodSwitch days={days} today={today} range={range} rangeHref={rangeHref}/></div>}
   <LoggedReadings client={client} write={write} data={data} own={profile} from={from} to={to} period={period} busy={busy}/>
   {walked&&<StepRuns days={days} goal={profile.targetSteps} from={from} to={to} today={today} period={period}/>}
 </>;
}
