// The last seven days in words, with earlier weeks a step at a time.
import React,{useId,useState} from 'react';
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays,formatDay,type Own} from './wellness-series';
import {weekRecap} from './wellness-recap';
export function WellnessRecap({days,own,today}:{days:readonly WellnessDay[];own:Own;today:string}){
 const id=useId(),[back,setBack]=useState(0),first=days[0];
 if(!first)return null;
 const {from,to,sentences}=weekRecap(days,addDays(today,-7*back),own),earliest=from<=first.date;
 // Not `disabled`, which would drop the keyboard focus at the last step.
 const step=(label:string,by:number,ended:boolean)=><button type="button" aria-disabled={ended||undefined} onClick={()=>{if(!ended)setBack(back+by);}}>{label}</button>;
 return <section className="wellness-panel wellness-recap" aria-labelledby={id}><div className="wellness-heading"><h3 id={id}>{back===0?'The last 7 days':'7 days to '+formatDay(to)}</h3><div className="wellness-actions">{step('Earlier week',1,earliest)}{step('Later week',-1,back===0)}</div></div>
  <div role="status"><small>{formatDay(from,from.slice(0,4)!==to.slice(0,4))} to {formatDay(to)}</small><p>{sentences.join(' ')}</p></div></section>;
}
