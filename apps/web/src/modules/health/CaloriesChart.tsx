// The graph of the calories burnt, below the steps graph: one bar a day in two parts, walking and on top of it workouts.
// Walking is there with the records. The workouts are added when they are read, and the page never waits for them.
import React,{useId,useMemo,useState,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react';
import {monthOf,type WellnessDay} from '../../../../api/src/modules/health/wellness';
import {useRouteFocus,useWhileShown} from '../workspace/route-focus';
import {energySeries,kcalText,type EnergyPart,type EnergyPoint,type EnergySeries} from './day-energy';
import {useReading,useSeenAgain} from './use-reading';
import {axisTicks,chartX,formatDay,formatPoint,rangeStart,type WellnessRange} from './wellness-series';
import {AxisDates,averagedText,barRadius,barWidth,HEIGHT,percent,readoutEvents,TOP,UNITS} from './WellnessChart';
import {useWorkouts,type WorkoutsEntry} from './workouts-entry';
export type WorkoutsPart='ready'|'loading'|'failed'|'none';
const TITLE='Calories burnt',GAP=2;
const NOTES:Readonly<Record<WorkoutsPart,string>>={ready:'A low estimate from steps, workouts and weight.',loading:'Walking only so far. Workouts are loading.',failed:'Walking only. Workouts could not be loaded.',none:'Walking only. Workouts are not set up.'};
const amount=(kcal:number)=>kcal===0?'Under 10 kcal':kcalText(kcal);
const words=({kcal,unknown}:EnergyPart,none:string)=>kcal!==null?amount(kcal):unknown?'No weight known':none;
// Workouts are striped and stand apart by a gap, so that nobody has to tell the two colours from each other.
function Key({stripes}:{stripes:string|null}){return <svg className="wellness-swatch" width="26" height="12" aria-hidden="true"><rect className="wellness-bar" x="8" y="0" width="10" height="12" rx="3" {...(stripes===null?{}:{style:{fill:stripes}})}/></svg>;}
type Row=Readonly<{name:string;value:string;sign:ReactNode;note?:string}>;
export function CaloriesChart({series,state,period}:{series:EnergySeries;state:WorkoutsPart;period:string}){
 const {points,unit,all}=series,id=useId(),[picked,setPicked]=useState<number|null>(null),[shown,setShown]=useState(false);
 const newest=points.map(({total})=>total!==null).lastIndexOf(true);
 if(newest<0)return <div className="wellness-chart wellness-calories"><h3>{TITLE}</h3><p className="wellness-chart-empty">{series.unweighed?'No weight is known for these days, so their calories cannot be worked out.':(state==='ready'?'No steps or workouts recorded ':'No steps recorded ')+period+'.'}</p></div>;
 const at=picked!==null&&picked<points.length?picked:newest,point=points[at]!,stops=points.map((_,i)=>i),stripes='url(#'+id+'stripes)',withWorkouts=state==='ready'?all.workouts.kcal!==null:state==='loading';
 const ticks=axisTicks(points.map(({from,to,total,recorded})=>({from,to,value:total,recorded})),'steps'),high=ticks.at(-1)!,floor=TOP+HEIGHT,y=(kcal:number)=>floor-HEIGHT*kcal/high,x=(i:number)=>chartX(i,points.length),bar=barWidth(points.length);
 const averaged=averagedText(unit),recorded=all.recorded+' of '+series.total+(series.total===1?' day':' days')+' recorded';
 const none=state==='ready'?'None':state==='loading'?'Loading':'Not known';
 const rows=(p:EnergyPoint):readonly Row[]=>[{name:'Walking',value:words(p.walking,'Not recorded'),sign:<Key stripes={null}/>},{name:'Workouts',value:words(p.workouts,none),sign:<Key stripes={stripes}/>},...(p.total===null?[]:[{name:'Total',value:amount(p.total),sign:<svg className="wellness-swatch" width="26" height="12" aria-hidden="true"/>,...(p.recorded>1?{note:'average of '+p.recorded+' days'}:{})}])];
 const totals=points.flatMap(({total})=>total===null?[]:[total]),lowest=Math.min(...totals),highest=Math.max(...totals);
 const spoken=TITLE+': '+recorded+(averaged&&', '+averaged)+', from '+amount(lowest)+' to '+amount(highest)+'. A low estimate of what was burnt above rest'+(withWorkouts?', with walking below and workouts on top':'')+'. Days without steps and without a workout are left blank.';
 // The upper part is rounded like any bar. The lower one is flat where the other stands on it.
 const drawn=({from,walking,workouts,total}:EnergyPoint,i:number)=>{
  if(total===null)return null;
  const chosen=shown&&i===at,place={x:percent(x(i)-bar/2),width:percent(bar),'data-picked':chosen},round=barRadius(points.length),lower=walking.kcal??0,split=workouts.kcal&&lower?Math.min(y(lower),floor-2):null;
  const top=Math.min(y(total),floor-2),whole={...place,y:top,height:floor+4-top,rx:round};
  if(split===null)return <rect key={from} className="wellness-bar" {...whole} {...(workouts.kcal?{style:{fill:stripes}}:{})}/>;
  return <g key={from}><rect className="wellness-bar" {...place} y={split} height={floor+4-split}/><rect className="wellness-bar" {...place} y={top} height={Math.max(2,split-GAP-top)} rx={Math.min(round,2)} style={{fill:stripes}}/></g>;
 };
 return <figure className="wellness-chart wellness-calories"><svg className="wellness-stripes" width="0" height="0" aria-hidden="true"><defs><pattern id={id+'stripes'} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5"/><line y1="0" y2="5"/></pattern></defs></svg>
  <div className="wellness-chart-heading"><h3>{TITLE}</h3><small>{recorded}{averaged&&' · '+averaged}</small></div>
  <p className="wellness-reading"><strong>{amount(all.total!)}</strong><span>extra, above rest</span><small>{all.recorded>1?'Average of '+all.recorded+' recorded days':formatDay(points[newest]!.from)}</small></p>
  <div className="wellness-plot"><div className="wellness-scale">{ticks.map(tick=><span key={tick} style={{top:y(tick)}} aria-hidden="true">{tick.toLocaleString('en-GB')}</span>)}</div>
   <div className="wellness-graph-area" role="slider" tabIndex={0} aria-label={TITLE+' by '+UNITS[unit]} aria-describedby={id} aria-valuemin={0} aria-valuemax={stops.length-1} aria-valuenow={at} aria-valuetext={[formatPoint(point,unit),...rows(point).map(row=>row.name+': '+row.value+(row.note?', '+row.note:''))].join(', ')} {...readoutEvents(stops,at,points.length,setPicked,setShown)}>
    <svg className="wellness-graph" width="100%" height={floor+8} aria-hidden="true">
     {ticks.map(tick=><line key={tick} className="wellness-grid" x1="0" x2="100%" y1={y(tick)} y2={y(tick)}/>)}
     {shown&&<line className="wellness-cursor" x1={percent(x(at))} x2={percent(x(at))} y1={TOP} y2={floor}/>}
     <svg width="100%" height={floor}>{points.map(drawn)}</svg>
    </svg>
    {shown&&<div className="wellness-tooltip" data-side={x(at)>50?'left':'right'} style={{'--at':percent(x(at)),'--clear':percent(bar/2)} as CSSProperties}><strong>{formatPoint(point,unit)}</strong>{rows(point).map(({name,value,sign,note})=><span key={name}>{sign}<span>{name}{note&&<small>{note}</small>}</span><b>{value}</b></span>)}</div>}
   </div>
   <AxisDates points={points} unit={unit} total={series.total}/></div>
  <p className="wellness-hidden" id={id}>{spoken}</p>
  <p className="wellness-legend"><span><Key stripes={null}/>Walking</span>{withWorkouts&&<span><Key stripes={stripes}/>Workouts</span>}</p>
 </figure>;
}
const nothing=()=>()=>{},zero=()=>0;
type Props={entry:WorkoutsEntry|undefined;profileId:string;days:readonly WellnessDay[];heightMm:number|null;range:WellnessRange;today:string;period:string;version:number;attempt:number};
export function CaloriesPanel({entry,profileId,days,heightMm,range,today,period,version,attempt}:Props){
 const loaded=useWorkouts(entry,true),client=loaded&&loaded!=='failed'?loaded.client:null,seen=useSeenAgain(useRouteFocus().active);
 // Every set that is logged changes the client, and the graph need not follow while the page is hidden.
 const changes=useWhileShown(useSyncExternalStore(client?.subscribe??nothing,client?.getSnapshot??zero,client?.getSnapshot??zero));
 // Over all time it is every month with workouts, and the client knows the first one.
 const from=range==='all'?'':monthOf(rangeStart(days,range,today)),to=monthOf(today),round=seen*1e14+attempt*1e12+Number((from+to).replaceAll('-',''));
 const read=useReading<boolean>(client&&(signal=>client.history(profileId,from,to,signal)),client?profileId:null,version,round),workouts=useMemo(()=>client?.burnt(profileId,from,to)??null,[client,changes,read.data,profileId,from,to]);
 const state:WorkoutsPart=workouts?'ready':!entry||read.data===false?'none':loaded==='failed'||read.failure?'failed':'loading',series=useMemo(()=>energySeries(days,workouts??[],heightMm,range,today),[days,workouts,heightMm,range,today]);
 return <section className="wellness-panel wellness-calories-panel" aria-label="Calories graph"><CaloriesChart key={range} series={series} state={state} period={period}/><div className="wellness-facts"><p>{NOTES[state]}</p>{series.unweighed&&series.all.total!==null&&<small>A day without a weight from the 90 days before it is left blank.</small>}</div></section>;
}
