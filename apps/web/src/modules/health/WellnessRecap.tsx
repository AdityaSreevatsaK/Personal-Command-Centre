// Seven days at a glance and what changed, with earlier weeks a step at a time.
import React,{useId,useState} from 'react';
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays,formatDay,type Own} from './wellness-series';
import {weekRecap} from './wellness-recap';
export function WellnessRecap({days,own,today}:{days:readonly WellnessDay[];own:Own;today:string}){
 const id=useId(),[back,setBack]=useState(0),first=days[0];
 if(!first)return null;
 const {from,to,blocks}=weekRecap(days,addDays(today,-7*back),own),earliest=from<=first.date;
 // Not `disabled`, which would drop the keyboard focus at the last step.
 const step=(label:string,by:number,ended:boolean)=><button type="button" aria-disabled={ended||undefined} onClick={()=>{if(!ended)setBack(back+by);}}>{label}</button>;
 return <section className="wellness-panel wellness-recap" aria-labelledby={id}><div className="wellness-heading"><div><h3 id={id}>Weekly recap</h3>
   {/* Changing the week announces its dates and what it holds, not every figure. */}
   <p className="wellness-hint" role="status">{back===0&&'Last 7 days, '}{formatDay(from,from.slice(0,4)!==to.slice(0,4))} to {formatDay(to)}<span className="wellness-hidden">: {blocks.length?blocks.map(block=>block.name.toLowerCase()).join(', '):'nothing logged'}</span></p></div>
   <div className="wellness-actions">{step('Earlier week',1,earliest)}{step('Later week',-1,back===0)}</div></div>
  {blocks.length?<dl className="wellness-figures" data-blocks={blocks.length}>{blocks.map(({name,label,value,change,notes})=><div key={name} className="wellness-figure"><dt><strong>{name}</strong> {label}</dt><dd>{value}</dd><dd className="wellness-change">{change}</dd>{notes.map(note=><dd key={note} className="wellness-note">{note}</dd>)}</div>)}</dl>:<p>Nothing was logged in these 7 days.</p>}</section>;
}
