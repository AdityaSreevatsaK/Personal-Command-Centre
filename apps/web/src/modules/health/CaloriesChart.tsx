// The graph of the calories burnt, below the steps graph: one bar a day in two parts, walking and on top of it workouts.
// The workout for every day is a third part at the very top, under its own name.
// Walking is there with the records. The workouts are added when they are read, and the page never waits for them.
import React,{useId,useMemo,useState,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react';
import {monthOf,type WellnessDay} from '../../../../api/src/modules/health/wellness';
import {useRouteFocus,useWhileShown} from '../workspace/route-focus';
import {energySeries,kcalText,type Burnt,type EnergyPart,type EnergyPoint,type EnergySeries} from './day-energy';
import {useReading,useSeenAgain} from './use-reading';
import {axisTicks,chartX,formatDay,formatPoint,rangeStart,type WellnessRange} from './wellness-series';
import {AxisDates,averagedText,barRadius,barWidth,HEIGHT,percent,readoutEvents,TOP,UNITS} from './WellnessChart';
import {useWorkouts,type WorkoutsEntry} from './workouts-entry';
export type WorkoutsPart='ready'|'loading'|'failed'|'none';
const TITLE='Calories burnt',GAP=2,LEAST=5,NOTHING:Burnt={days:[],marked:null};
const NOTES:Readonly<Record<WorkoutsPart,string>>={ready:'A low estimate from steps, workouts and weight.',loading:'Walking only so far. Workouts are loading.',failed:'Walking only. Workouts could not be loaded.',none:'Walking only. Workouts are not set up.'};
const words=({kcal,unknown}:EnergyPart,none:string)=>kcal!==null?kcalText(kcal):unknown?'No weight known':none;
// Workouts are striped, the one for every day is dotted, and each stands apart by a gap, so that nobody has to tell the
// colours from each other.
const filled=(fill:string|null)=>fill===null?{}:{style:{fill}};
function Key({fill}:{fill:string|null}){return <svg className="wellness-swatch" width="26" height="12" aria-hidden="true"><rect className="wellness-bar" x="8" y="0" width="10" height="12" rx="3" {...filled(fill)}/></svg>;}
type Row=Readonly<{name:string;value:string;sign:ReactNode;note?:string}>;
export function CaloriesChart({series,state,period}:{series:EnergySeries;state:WorkoutsPart;period:string}){
 const {points,unit,all}=series,id=useId(),[picked,setPicked]=useState<number|null>(null),[shown,setShown]=useState(false);
 const newest=points.map(({total})=>total!==null).lastIndexOf(true);
 if(newest<0)return <div className="wellness-chart wellness-calories"><h3>{TITLE}</h3><p className="wellness-chart-empty">{series.unweighed?'No weight is known for these days, so their calories cannot be worked out.':(state==='ready'?'No steps or workouts recorded ':'No steps recorded ')+period+'.'}</p></div>;
 const at=picked!==null&&picked<points.length?picked:newest,point=points[at]!,stops=points.map((_,i)=>i),stripes='url(#'+id+'stripes)',dots='url(#'+id+'dots)',{extra}=series,others=extra===null?'Workouts':'Home workout';
 const withWorkouts=state==='ready'?all.workouts.kcal!==null:state==='loading',withExtra=extra!==null&&all.extra.kcal!==null;
 const ticks=axisTicks(points.map(({from,to,total,recorded})=>({from,to,value:total,recorded})),'steps'),high=ticks.at(-1)!,floor=TOP+HEIGHT,y=(kcal:number)=>floor-HEIGHT*kcal/high,x=(i:number)=>chartX(i,points.length),bar=barWidth(points.length);
 const averaged=averagedText(unit),recorded=all.recorded+' of '+series.total+(series.total===1?' day':' days')+' recorded';
 const none=state==='ready'?'None':state==='loading'?'Loading':'Not known';
 const rows=(p:EnergyPoint):readonly Row[]=>[{name:'Walking',value:words(p.walking,'Not recorded'),sign:<Key fill={null}/>},{name:others,value:words(p.workouts,none),sign:<Key fill={stripes}/>},...(extra===null?[]:[{name:extra,value:words(p.extra,none),sign:<Key fill={dots}/>}]),...(p.total===null?[]:[{name:'Total',value:kcalText(p.total),sign:<svg className="wellness-swatch" width="26" height="12" aria-hidden="true"/>,...(p.recorded>1?{note:'average of '+p.recorded+' days'}:{})}])];
 const totals=points.flatMap(({total})=>total===null?[]:[total]),lowest=Math.min(...totals),highest=Math.max(...totals);
 const spoken=TITLE+': '+recorded+(averaged&&', '+averaged)+', from '+kcalText(lowest)+' to '+kcalText(highest)+'. A low estimate of what was burnt above rest'+(withExtra?', with walking below, '+(withWorkouts?others+' above it and ':'')+extra+' on top':withWorkouts?', with walking below and '+(extra===null?'workouts':others)+' on top':'')+'. Days without steps and without a workout are left blank.';
 // The upper part is rounded like any bar. A lower one is flat where the other stands on it. The workout for every day is
 // often small, so a bar that has it gives each part a height that can be seen. The part below gives way, and the bar grows
 // only when it is too low for them all.
 const drawn=({from,walking,workouts,extra:daily,total}:EnergyPoint,i:number)=>{
  if(total===null)return null;
  const chosen=shown&&i===at,place={x:percent(x(i)-bar/2),width:percent(bar),'data-picked':chosen},round=barRadius(points.length);
  const parts=[{name:'walking',kcal:walking.kcal,fill:null},{name:'workouts',kcal:workouts.kcal,fill:stripes},{name:'extra',kcal:daily.kcal,fill:dots}].filter(({kcal},part)=>kcal||!part&&!total),least=daily.kcal?LEAST+GAP:0;
  let top=Math.min(y(total),floor-Math.max(2,parts.length*least)),below=total;
  const bars=parts.reverse().map(({name,kcal,fill},part)=>{
   below-=kcal??0;const last=part===parts.length-1,next=last?floor+4:Math.max(Math.min(y(below),floor-2),top+least),height=last?next-top:Math.max(2,next-GAP-top),own=<rect key={name} className="wellness-bar" {...place} y={top} height={height} rx={last&&!part?round:part?0:Math.min(round,2)} {...filled(fill)}/>;
   top=next;return own;
  });
  return <g key={from}>{bars.reverse()}</g>;
 };
 return <figure className="wellness-chart wellness-calories"><svg className="wellness-stripes" width="0" height="0" aria-hidden="true"><defs><pattern id={id+'stripes'} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5"/><line y1="0" y2="5"/></pattern><pattern id={id+'dots'} className="wellness-dots" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4"/><circle cx="2" cy="2" r="1"/></pattern></defs></svg>
  <div className="wellness-chart-heading"><h3>{TITLE}</h3><small>{recorded}{averaged&&' · '+averaged}</small></div>
  <p className="wellness-reading"><strong>{kcalText(all.total!)}</strong><span>extra, above rest</span><small>{all.recorded>1?'Average of '+all.recorded+' recorded days':formatDay(points[newest]!.from)}</small></p>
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
  <p className="wellness-legend"><span><Key fill={null}/>Walking</span>{withWorkouts&&<span><Key fill={stripes}/>{others}</span>}{withExtra&&<span><Key fill={dots}/><span>{extra}</span></span>}</p>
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
 const read=useReading<boolean>(client&&(signal=>client.history(profileId,from,to,signal)),client?profileId:null,version,round),burnt=useMemo(()=>client?.burnt(profileId,from,to)??null,[client,changes,read.data,profileId,from,to]);
 const state:WorkoutsPart=burnt?'ready':!entry||read.data===false?'none':loaded==='failed'||read.failure?'failed':'loading',series=useMemo(()=>energySeries(days,burnt??NOTHING,heightMm,range,today),[days,burnt,heightMm,range,today]);
 return <section className="wellness-panel wellness-calories-panel" aria-label="Calories graph"><CaloriesChart key={range} series={series} state={state} period={period}/><div className="wellness-facts"><p>{NOTES[state]}</p>{series.unweighed&&series.all.total!==null&&<small>A day without a weight from the 90 days before it is left blank.</small>}</div></section>;
}
