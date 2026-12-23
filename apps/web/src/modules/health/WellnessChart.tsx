import React,{useId,useState,type KeyboardEvent,type PointerEvent} from 'react';
import {axisTicks,dateMarks,formatDay,formatPoint,formatPressure,formatValue,kilograms,STRETCH_RULE,TREND_DAYS,type Series,type SeriesPoint,type Stretch,type Summary} from './wellness-series';
import type {WellnessMetric} from '../../../../api/src/modules/health/wellness';
const TOP=14,HEIGHT=200,UNITS={day:'day',week:'week',month:'month'} as const;
// A second line read with the first, over the same days: diastolic under systolic.
type Pair=Readonly<{series:Series;latest:number;enters:number|null}>;
type Props={pair?:Pair|undefined;series:Series;metric:WellnessMetric;title:string;empty:string;latest:Summary['latest'];trend?:readonly (number|null)[];enters?:number|null;goal?:number|null;
 threshold?:number|null;stretches?:readonly Stretch[];onThreshold?:(value:number)=>void};
const span=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
// Positions are percentages, so the chart fits any width while text keeps its size.
export function WellnessChart({pair,series,metric,title,empty,latest,trend,enters=null,goal=null,threshold=null,stretches=[],onThreshold}:Props){
 const {points,unit}=series,id=useId(),[picked,setPicked]=useState<number|null>(null),[shown,setShown]=useState(false);
 // Weight is recorded now and then, so its readout steps between readings.
 const stops=points.flatMap((p,i)=>metric==='steps'||p.value!==null?[i]:[]),recordedAt=points.flatMap((p,i)=>p.value===null?[]:[i]),newest=recordedAt.at(-1);
 if(newest===undefined||!latest)return <div className="wellness-chart"><h3>{title}</h3><p className="wellness-chart-empty">{empty}</p></div>;
 const at=picked!==null&&stops.includes(picked)?picked:newest,point=points[at]!,position=stops.indexOf(at);
 const under=(i:number)=>pair!.series.points[i]!.value!,second=pair?recordedAt.map(under):[];
 const ticks=axisTicks(points,metric,[threshold,enters,goal,pair?.enters??null,...second].filter(value=>value!==null)),low=ticks[0]!,high=ticks.at(-1)!,slot=points.length===1?94:94/(points.length-1);
 const bar=Math.min(94/points.length*.68,5),x=(i:number)=>points.length===1?50:3+slot*i,y=(value:number)=>TOP+HEIGHT*(1-(value-low)/(high-low)),pc=(n:number)=>n.toFixed(3)+'%';
 const averaged=unit==='day'?'':UNITS[unit]+'ly averages of recorded days';
 const describe=(p:SeriesPoint,i:number)=>p.value===null?'Not recorded':(pair?formatPressure(p.value,under(i)):formatValue(p.value,metric))+(unit==='day'||p.recorded===1?'':' average of '+p.recorded+' days');
 const recorded=series.recorded+' of '+series.total+(series.total===1?' day':' days')+' recorded',range=recordedAt.map(i=>points[i]!.value!);
 const extent=(values:readonly number[])=>'from '+formatValue(Math.min(...values),metric)+' to '+formatValue(Math.max(...values),metric);
 const summary=title+': '+recorded+(averaged&&', '+averaged)+', '+(pair?'systolic '+extent(range)+', diastolic '+extent(second):extent(range))+'. '+(metric==='steps'?'Days without a record are left blank.':'The line joins readings across days without one.')+(goal===null?'':' Target: '+formatValue(goal,metric)+'.');
 const average=trend?.[at]??null,trendName=TREND_DAYS[unit]+'-day average';
 // A lone reading whose average reads the same would only be shown twice.
 const repeated=average!==null&&point.recorded===1&&formatValue(average,metric)===formatValue(point.value!,metric);
 const show=(index:number)=>{setPicked(index);setShown(true);};
 const follow=(event:PointerEvent<HTMLDivElement>)=>{const box=event.currentTarget.getBoundingClientRect();if(box.width<=0)return;const across=(event.clientX-box.left)/box.width*100;show(stops.reduce((best,i)=>Math.abs(x(i)-across)<Math.abs(x(best)-across)?i:best,stops[0]!));};
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape'){setShown(false);return;}
  const moves:Record<string,number>={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,PageDown:-7,PageUp:7,Home:-stops.length,End:stops.length},move=moves[event.key];
  if(move===undefined)return;event.preventDefault();show(stops[Math.max(0,Math.min(stops.length-1,position+move))]!);
 };
 // Highlight edges, placed by date inside the slot of the week or month they fall in.
 const edge=(day:string,after:number)=>{const i=points.findIndex(p=>p.to>=day),p=points[i]!;return Math.max(0,Math.min(100,x(i)+slot*((span(p.from,day)-1+after)/span(p.from,p.to)-.5)));};
 const line=(from:number,to:number,a:number,b:number,key:string,className:string)=><line key={key} className={className} x1={pc(x(from))} y1={y(a)} x2={pc(x(to))} y2={y(b)}/>;
 const trendLines=(className:string)=>trend?.map((value,i,all)=>{const before=all[i-1];return value===null||before===null||before===undefined?null:line(i-1,i,before,value,points[i]!.from,className);});
 const readings=(valueAt:(i:number)=>number,before:number|null,lineClass:string)=><>{before!==null&&<line className={lineClass} x1="0" y1={y(before)} x2={pc(x(recordedAt[0]!))} y2={y(valueAt(recordedAt[0]!))}/>}{recordedAt.slice(1).map((i,n)=>line(recordedAt[n]!,i,valueAt(recordedAt[n]!),valueAt(i),points[i]!.from,lineClass))}{recordedAt.map(i=><circle key={points[i]!.from} className="wellness-dot" data-picked={shown&&i===at} cx={pc(x(i))} cy={y(valueAt(i))} r={shown&&i===at?6:recordedAt.length>60?2.5:4}/>)}</>;
 return <figure className="wellness-chart" data-metric={metric}><div className="wellness-chart-heading"><h3>{title}</h3><small>{recorded}{averaged&&' · '+averaged}</small></div>
  <p className="wellness-reading"><strong>{pair?formatPressure(latest.value,pair.latest):formatValue(latest.value,metric)}</strong><span>Latest, {formatDay(latest.date)}</span></p>
  <div className="wellness-plot"><div className="wellness-scale">{ticks.map(tick=>onThreshold&&tick>0?<button key={tick} type="button" className="wellness-tick" style={{top:y(tick)}} aria-pressed={threshold===tick} aria-label={'Highlight stretches at or above '+formatValue(tick,metric)} onClick={()=>onThreshold(tick)}>{tick.toLocaleString('en-GB')}</button>:<span key={tick} style={{top:y(tick)}} aria-hidden="true">{metric==='weightG'?kilograms(tick):tick.toLocaleString('en-GB')}</span>)}</div>
   <div className="wellness-graph-area" role="slider" tabIndex={0} aria-label={title+' by '+UNITS[unit]} aria-describedby={id} aria-valuemin={0} aria-valuemax={stops.length-1} aria-valuenow={position} aria-valuetext={formatPoint(point,unit)+', '+describe(point,at)}
    onPointerMove={follow} onPointerDown={follow} onPointerLeave={event=>{if(event.pointerType==='mouse')setShown(false);}} onFocus={()=>setShown(true)} onBlur={()=>setShown(false)} onKeyDown={keys}>
    <svg className="wellness-graph" width="100%" height={TOP+HEIGHT+8} aria-hidden="true">
     {stretches.map(run=>{const from=edge(run.from,0),width=edge(run.to,1)-from;return <g key={run.from} className="wellness-stretch"><rect x={pc(from)} width={pc(width)} y={TOP} height={HEIGHT}/><rect className="wellness-stretch-mark" x={pc(from)} width={pc(width)} y={TOP-6} height={4}/></g>;})}
     {ticks.map(tick=><line key={tick} className="wellness-grid" x1="0" x2="100%" y1={y(tick)} y2={y(tick)}/>)}
     {shown&&<line className="wellness-cursor" x1={pc(x(at))} x2={pc(x(at))} y1={TOP} y2={TOP+HEIGHT}/>}
     {metric==='steps'?recordedAt.map(i=>{const p=points[i]!;return <rect key={p.from} className="wellness-bar" data-picked={shown&&i===at} x={pc(x(i)-bar/2)} width={pc(bar)} y={Math.min(y(p.value!),TOP+HEIGHT-2)} height={Math.max(TOP+HEIGHT-y(p.value!),2)} rx={points.length>60?0:2}/>;})
     :<>{readings(i=>points[i]!.value!,enters,'wellness-line')}{pair&&readings(under,pair.enters,'wellness-line wellness-line-second')}</>}
     {trendLines('wellness-casing')}{trendLines('wellness-trend')}
     {goal!==null&&goal!==threshold&&<><line className="wellness-casing" x1="0" x2="100%" y1={y(goal)} y2={y(goal)}/><line className="wellness-goal-line" x1="0" x2="100%" y1={y(goal)} y2={y(goal)}/></>}
     {threshold!==null&&<><line className="wellness-casing" x1="0" x2="100%" y1={y(threshold)} y2={y(threshold)}/><line className="wellness-threshold-line" x1="0" x2="100%" y1={y(threshold)} y2={y(threshold)}/></>}
    </svg>
    {shown&&<div className="wellness-tooltip" style={{left:pc(x(at)),transform:'translateX(-'+pc(x(at))+')'}}><span>{formatPoint(point,unit)}</span><strong>{describe(point,at)}</strong>{average!==null&&!repeated&&<span>{trendName}: {formatValue(average,metric)}</span>}</div>}
   </div></div>
  <div className="wellness-dates" aria-hidden="true">{dateMarks(points.length).map(i=><span key={i}>{unit==='month'?points[i]!.from.slice(0,7):formatDay(points[i]!.from,series.total>300)}</span>)}</div>
  <p className="wellness-hidden" id={id}>{summary}</p>
  {pair&&<p className="wellness-legend"><span className="wellness-key" data-key="first" aria-hidden="true"/>Systolic (upper number)<span className="wellness-key" data-key="second" aria-hidden="true"/>Diastolic (lower number)</p>}
  {trend&&<p className="wellness-legend"><span className="wellness-key" aria-hidden="true"/>Line: {trendName} of recorded days</p>}
  {goal!==null&&<p className="wellness-legend"><span className="wellness-key" data-key={goal===threshold?'threshold':'goal'} aria-hidden="true"/>Target: {formatValue(goal,metric)}</p>}
 </figure>;
}
// Chooses the value to highlight and lists the stretches that reach it.
export function StretchPanel({target,threshold,goal,stretches,onTarget}:{goal:number|null;target:string;threshold:number|null;stretches:readonly Stretch[];onTarget:(value:string)=>void}){
 return <div className="wellness-stretches"><div className="wellness-actions"><label>Highlight stretches at or above<input inputMode="numeric" autoComplete="off" maxLength={7} value={target} placeholder="10000" onChange={event=>onTarget(event.target.value)}/></label><button type="button" aria-pressed={threshold===10000} onClick={()=>onTarget('10000')}>10,000</button>{goal!==null&&goal!==10000&&<button type="button" aria-pressed={threshold===goal} onClick={()=>onTarget(String(goal))}>My target</button>}{target!==''&&<button type="button" onClick={()=>onTarget('')}>Clear</button>}</div>
  <p role="status">{threshold===null?(target===''?'Pick a number on the graph’s scale, or type one.':'Enter a whole number of steps above zero.'):(stretches.length===0?'No stretch':stretches.length===1?'1 stretch':stretches.length+' stretches')+' at or above '+formatValue(threshold,'steps')+' in this period.'}</p>
  {stretches.length>0&&<ul tabIndex={0} aria-label="Stretches, newest first">{[...stretches].reverse().map(run=><li key={run.from}><strong>{formatDay(run.from)} to {formatDay(run.to)}</strong><span>{run.days} days{run.days>run.over?', '+(run.days-run.over)+' below or not recorded':''}</span></li>)}</ul>}
  {threshold!==null&&<small>A stretch starts and ends on a day at or above the value, with at least {STRETCH_RULE.minimum} such days. Any {STRETCH_RULE.window} days in it may hold up to {STRETCH_RULE.breaks} days below the value or not recorded.</small>}
 </div>;
}
