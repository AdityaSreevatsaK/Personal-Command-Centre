import React,{useEffect,useRef,useState} from 'react';
import {exerciseHistory,type Saved,type Session} from '../../../../api/src/modules/health/workouts';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {blocked,ConfirmDelete} from './WellnessForms';
import {sessionLine} from './workout-lines';
import {dayMonth,doneText,FELT,plural,sessionStatus,shortDate,STATUS} from './workout-model';
import {Mark,Pill,SessionFacts,Times,type WorkoutsData} from './WorkoutParts';
import type {OpenActions} from './WorkoutsToday';
const BATCH=6,BARS=12;
// The day of a workout as a small calendar leaf.
function Dated({date}:{date:string}){const [day,number,month]=shortDate(date).replace(',','').split(' ');return <span className="wk-date"><span>{day} </span><b>{number}</b><span> {month}</span></span>;}
type Props={profileId:string;data:WorkoutsData;client:WellnessClient;write:WellnessWrite;fresh:boolean;from:string;looking:boolean;opened:string|null;older:()=>void;edit:(session:Saved<Session>)=>void;resume:OpenActions['resume'];deleting:OpenActions['deleting'];discard:(id:string)=>boolean};
function SavedWorkouts({profileId,data,client,write,fresh,from,looking,opened,older,edit,resume,deleting,discard}:Props){
 const newest=[...data.sessions].reverse(),[open,setOpen]=useState(opened),[asking,setAsking]=useState(false),[limit,setLimit]=useState(()=>Math.max(BATCH,newest.findIndex(x=>x.id===opened)+1)),row=useRef<HTMLButtonElement>(null),busy=blocked(write)||!fresh;
 // Opened from another tab, so the focus goes to the workout that was asked for.
 useEffect(()=>{if(opened)row.current?.focus();},[]);
 return <section className="wellness-panel" aria-label="Saved workouts"><div className="wellness-heading"><h3>History</h3><small>{plural(newest.length,'workout')} since {dayMonth(from)}</small></div>
  {newest.length===0&&<p className="wellness-hint">No saved workouts yet.</p>}
  <ul className="wk-plain wk-list">{newest.slice(0,limit).map(entry=>{const {id,data:session}=entry,here=open===id,name=session.name+', '+shortDate(session.date),status=sessionStatus(session);return <li key={id}><button ref={id===opened?row:undefined} type="button" className="wk-row" aria-expanded={here} onClick={()=>{setOpen(here?null:id);setAsking(false);}}><Dated date={session.date}/><span className="wk-row-words"><strong>{session.name}</strong> <small>{sessionLine(session)}</small></span>{status==='open'?<Pill status={status}/>:status!=='done'&&<><Mark name={STATUS[status][1]}/><span className="wellness-hidden">{STATUS[status][0]}</span></>}</button>
   {here&&<div className="wk-detail"><Times session={session}/>{(session.effort||session.note)&&<p className="wk-note">{session.effort&&'Felt: '+FELT[session.effort].toLowerCase()+'. '}{session.note}</p>}<SessionFacts session={session}/>
    {asking?<ConfirmDelete label="Delete workout" question={<>Delete {name}? Its sets, notes and discomfort records go with it.</>} busy={busy} onCancel={()=>setAsking(false)} onDelete={()=>{if(discard(id))setAsking(false);else void client.write({command:'delete-workout-session',profileId,id,expected:entry.revision}).then(done=>{if(done)setAsking(false);});}}/>
     :<div className="wellness-actions"><button type="button" disabled={deleting(id)} aria-label={(session.status==='open'?'Continue ':'Edit ')+name} onClick={()=>{if(session.status==='open')resume(entry,false);else edit(entry);}}>{session.status==='open'?'Continue':'Edit'}</button><button type="button" disabled={busy} aria-label={'Delete '+name} onClick={()=>setAsking(true)}>Delete</button></div>}</div>}</li>;})}</ul>
  <div className="wellness-actions">{newest.length>limit&&<button type="button" className="wellness-quiet" onClick={()=>setLimit(limit+10)}>Show more</button>}{newest.length<=limit&&<button type="button" className="wellness-quiet" aria-disabled={looking||undefined} onClick={()=>{if(!looking){setLimit(limit+10);older();}}}>{looking?'Looking…':'Older workouts'}</button>}</div></section>;
}
function OverTime({data:{sessions,library}}:{data:WorkoutsData}){
 const [chosen,setChosen]=useState<string|null>(null),names=new Map(sessions.flatMap(x=>x.data.items).map(item=>[item.exerciseId,library.find(x=>x.id===item.exerciseId)?.data.name??item.name]));
 const used=[...names].filter(([id])=>exerciseHistory(sessions,id).length>0).sort((a,b)=>a[1].localeCompare(b[1],'en-GB')),id=used.find(([x])=>x===chosen)?.[0]??used[0]?.[0];
 if(!id)return null;
 const all=[...exerciseHistory(sessions,id)].reverse(),{unit,side}=all[0]!.item,alike=all.filter(({item})=>item.unit===unit&&item.side===side),times=alike.slice(0,BARS),most=Math.max(...times.map(x=>x.total)),several=new Set(times.map(x=>x.session)).size>1;
 return <section className="wellness-panel" aria-label="One exercise over time"><h3>Over time</h3><label><span className="wellness-hidden">Exercise</span><select value={id} onChange={event=>setChosen(event.target.value)}>{used.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
  <ol className="wk-plain wk-bars" aria-label={'Total '+unit+(side&&' each '+side)+', newest first'}>{times.map((time,i)=><li key={i}><div><strong>{shortDate(time.date)}</strong>{several&&<small>{time.session}</small>}</div><div><span className="wk-bar" aria-hidden="true"><i style={{width:Math.round(time.total/most*100)+'%'}}/></span><span>{doneText(time.item)}</span></div></li>)}</ol></section>;
}
export function WorkoutsHistory(props:Props){return <div className="wk-columns"><SavedWorkouts key={props.opened??''} {...props}/><OverTime data={props.data}/></div>;}
