// Whose records these are, and the three facts that stay in view while the graphs scroll. On a
// wide window they stand in the empty margins; elsewhere they share one line at the top.
import React,{useEffect,useState,type ReactNode,type RefObject} from 'react';
import type {WellnessDay,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import {HomeIcon} from '../workspace/HomeIcon';
import {sideFacts,type SideFact} from './wellness-facts';
import {StreakSign} from './StepStreaks';
import './wellness-aside.css';
// The words in `long` are left out where there is little room.
const long=(text:string)=><span className="wellness-side-long">{text}</span>;
const LABELS:Readonly<Record<SideFact['kind'],ReactNode>>={weight:<>{long('Current ')}weight</>,target:<>Target{long(' weight')}</>,momentum:<>Momentum{long(' streak')}</>};
function FactBox({fact:{kind,value,note,link},setupHref}:{fact:SideFact;setupHref:string}){
 return <div className="wellness-figure" data-kind={kind} data-noted={note!==undefined}><dt>{kind==='momentum'&&<StreakSign kind={kind} size={14}/>}<span>{LABELS[kind]}</span>{note&&<small>{note}</small>}</dt><dd>{link?<><span className="wellness-hidden">Not set. </span><a href={setupHref}>{value}</a></>:value}</dd></div>;
}
// `people` is the profile switch. The name takes its place once it has scrolled away. `days` is
// null where only the name is shown.
export function WellnessAside({profile,days,today,setupHref,people}:{profile:WellnessProfile;days:readonly WellnessDay[]|null;today:string;setupHref:string;people:RefObject<HTMLDivElement|null>}){
 const [past,setPast]=useState(false);
 useEffect(()=>{
  const choice=people.current;if(!choice)return;
  // A hidden screen has no position, so its switch does not count as scrolled away.
  const seen=new IntersectionObserver(entries=>{const last=entries.at(-1)!;setPast(!last.isIntersecting&&last.boundingClientRect.bottom<0);});
  seen.observe(choice);return()=>seen.disconnect();
 },[people]);
 const back=()=>{
  const choice=people.current,calm=window.matchMedia('(prefers-reduced-motion:reduce)').matches;
  choice?.querySelector<HTMLElement>('[aria-current=true]')?.focus({preventScroll:true});choice?.scrollIntoView({block:'center',behavior:calm?'auto':'smooth'});
 };
 return <div className="wellness-side" data-past={past}><div className="wellness-side-line">
  <button type="button" className="wellness-quiet wellness-side-name" onClick={back}><span>{profile.name}</span><span className="wellness-hidden">, back to the profile choice</span><HomeIcon name="arrow"/></button>
  {days&&<dl aria-label="At a glance">{sideFacts(days,profile,today).map(fact=><FactBox key={fact.kind} fact={fact} setupHref={setupHref}/>)}</dl>}
 </div></div>;
}
