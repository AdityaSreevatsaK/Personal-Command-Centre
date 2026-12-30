// Whose records these are, and the five facts that stay in view while the graphs scroll. On a
// wide window they stand in the empty margins; elsewhere they share one line at the top.
import React,{useEffect,useState,type CSSProperties,type ReactNode,type RefObject} from 'react';
import type {WellnessDay,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import {HomeIcon} from '../workspace/HomeIcon';
import {greetingEms} from '../workspace/sky-model';
import {sideFacts,type SideFact} from './wellness-facts';
import {StreakSign} from './StepStreaks';
import {Level} from './WellnessVitals';
import './wellness-aside.css';
const LABELS:Readonly<Record<SideFact['kind'],string>>={weight:'Current weight',bmi:'BMI','target-weight':'Target weight',target:'Target streak',momentum:'Momentum streak'};
// On a phone the short words are seen and the full ones are only read out.
const Words=({full,short}:{full:string;short:ReactNode})=><><span className="wellness-side-full">{full}</span><span className="wellness-side-short" aria-hidden="true">{short}</span></>;
const signOf=(kind:SideFact['kind'])=>(kind==='target'||kind==='momentum')&&<StreakSign kind={kind} size={14}/>;
// There the two streaks stand under one heading, each over the steps it counts. Once today
// counts in one of them, only the other can still be older, so the date then names its steps.
// A date with its year leaves no room for the word before it.
function streakHeading(facts:readonly SideFact[]):string{
 const streaks=facts.filter(({kind,link})=>signOf(kind)&&!link),dated=streaks.filter(({note})=>note),first=dated[0];
 if(!first)return 'Days in a row';
 return dated.length<streaks.length?first.brief+' '+first.note:(/\d{4}$/.test(first.note??'')?'':'Streak ')+first.note;
}
const headingOf=(kind:SideFact['kind'],streaks:ReactNode):ReactNode=>kind==='weight'?'Weight':kind==='bmi'?'BMI':kind==='target-weight'?'Target':streaks;
// The date of a weight stands beside its label, and on a phone under its number.
const under=({kind,note,brief}:SideFact):ReactNode=>kind==='weight'?note:brief&&<>{brief}{signOf(kind)&&brief.endsWith('+')&&<span className="wellness-side-steps"> steps</span>}</>;
function FactBox({fact,heading,setupHref}:{fact:SideFact;heading:ReactNode;setupHref:string}){
 const {kind,value,short=value,unit,detail='',rating,note,link}=fact,below=under(fact),words=<Words full={value} short={<>{short}{unit&&<span className="wellness-side-unit">{unit}</span>}</>}/>;
 return <div className="wellness-figure" data-kind={kind}><dt>{signOf(kind)}<Words full={LABELS[kind]} short={heading}/>{note&&<small>{note}</small>}</dt><dd>{link?<><span className="wellness-hidden">Not set. </span><a href={setupHref}>{words}</a></>:words}{rating&&<>{' '}<small><Level rating={rating}/></small></>}{below&&<>{' '}<small><Words full={detail} short={below}/></small></>}</dd></div>;
}
function SideFacts({facts,setupHref}:{facts:readonly SideFact[];setupHref:string}){
 const streaks=streakHeading(facts);
 return <dl aria-label="At a glance">{facts.map(fact=><FactBox key={fact.kind} fact={fact} heading={headingOf(fact.kind,streaks)} setupHref={setupHref}/>)}</dl>;
}
// The greeting's estimate is up to a tenth too wide, which would make a name smaller than it needs to be.
const nameEms=(name:string)=>greetingEms(name)*.95;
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
  <button type="button" className="wellness-quiet wellness-side-name" style={{'--name-ems':nameEms(profile.name)} as CSSProperties} onClick={back}><span>{profile.name}</span><span className="wellness-hidden">, back to the profile choice</span><HomeIcon name="arrow"/></button>
  {days&&<SideFacts facts={sideFacts(days,profile,today)} setupHref={setupHref}/>}
 </div></div>;
}
