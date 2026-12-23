import React,{useId,useState,type PointerEvent} from 'react';
import {axisTicks,dateMarks,formatDay,formatPoint,formatValue,kilograms,type Series} from './wellness-series';
import type {WellnessMetric} from '../../../../api/src/modules/health/wellness';
const TOP=14,HEIGHT=200,UNITS={day:'day',week:'week',month:'month'} as const;
// Positions are percentages, so the chart fits any width while text keeps its size.
export function WellnessChart({series,metric,title,empty}:{series:Series;metric:WellnessMetric;title:string;empty:string}){
 const {points,unit}=series,id=useId(),latest=points.reduce((found,p,i)=>p.value===null?found:i,-1),[picked,setPicked]=useState<number|null>(null);
 if(latest<0)return <div className="wellness-chart"><h3>{title}</h3><p className="wellness-chart-empty">{empty}</p></div>;
 const at=Math.min(picked??latest,points.length-1),point=points[at]!,ticks=axisTicks(points,metric),low=ticks[0]!,high=ticks.at(-1)!;
 const bar=Math.min(94/points.length*.68,5),x=(i:number)=>points.length===1?50:3+94*i/(points.length-1),y=(value:number)=>TOP+HEIGHT*(1-(value-low)/(high-low)),pc=(n:number)=>n.toFixed(3)+'%';
 const averaged=unit==='day'?'':UNITS[unit]+'ly averages of recorded days',reading=point.value===null?'not recorded':formatValue(point.value,metric)+(unit==='day'?'':' average of '+point.recorded+(point.recorded===1?' day':' days'));
 const follow=(event:PointerEvent<SVGSVGElement>)=>{const box=event.currentTarget.getBoundingClientRect();if(box.width>0)setPicked(Math.max(0,Math.min(points.length-1,Math.round(((event.clientX-box.left)/box.width*100-3)/94*(points.length-1)))));};
 const recorded=series.recorded+' of '+series.total+(series.total===1?' day':' days')+' recorded',range=points.flatMap(p=>p.value===null?[]:[p.value]);
 return <figure className="wellness-chart" data-metric={metric}><div className="wellness-chart-heading"><h3>{title}</h3><small>{recorded}{averaged&&' · '+averaged}</small></div>
  <p className="wellness-reading"><strong data-missing={point.value===null}>{reading}</strong><span>{formatPoint(point,unit)}</span></p>
  <div className="wellness-plot"><div className="wellness-scale" aria-hidden="true">{ticks.map(tick=><span key={tick}><svg width="100%" height={TOP+HEIGHT+8}><text x="100%" y={y(tick)+4} textAnchor="end">{metric==='weightG'?kilograms(tick):tick.toLocaleString('en-GB')}</text></svg></span>)}</div>
   <svg className="wellness-graph" width="100%" height={TOP+HEIGHT+8} role="img" aria-labelledby={id} onPointerMove={follow} onPointerDown={follow}><title id={id}>{title+': '+recorded+(averaged&&', '+averaged)+', from '+formatValue(Math.min(...range),metric)+' to '+formatValue(Math.max(...range),metric)+'. Days without a record are left blank.'}</title>
    {ticks.map(tick=><line key={tick} className="wellness-grid" x1="0" x2="100%" y1={y(tick)} y2={y(tick)}/>)}
    <line className="wellness-cursor" x1={pc(x(at))} x2={pc(x(at))} y1={TOP} y2={TOP+HEIGHT}/>
    {metric==='steps'?points.map((p,i)=>p.value===null?null:<rect key={p.from} className="wellness-bar" data-picked={i===at} x={pc(x(i)-bar/2)} width={pc(bar)} y={Math.min(y(p.value),TOP+HEIGHT-2)} height={Math.max(TOP+HEIGHT-y(p.value),2)} rx={points.length>60?0:2}/>)
    :<>{points.map((p,i)=>{const before=points[i-1];return p.value===null||!before||before.value===null?null:<line key={p.from} className="wellness-line" x1={pc(x(i-1))} y1={y(before.value)} x2={pc(x(i))} y2={y(p.value)}/>;})}{points.map((p,i)=>p.value===null||points.length>60&&i!==at&&(points[i-1]?.value??null)!==null&&(points[i+1]?.value??null)!==null?null:<circle key={p.from} className="wellness-dot" data-picked={i===at} cx={pc(x(i))} cy={y(p.value)} r={i===at?6:points.length>60?2.5:3.5}/>)}</>}
   </svg></div>
  <div className="wellness-dates" aria-hidden="true">{dateMarks(points.length).map(i=><span key={i}>{unit==='month'?points[i]!.from.slice(0,7):formatDay(points[i]!.from,series.total>300)}</span>)}</div>
  {points.length>1&&<label className="wellness-explore"><span>Explore {UNITS[unit]}s</span><input type="range" min={0} max={points.length-1} step={1} value={at} aria-valuetext={formatPoint(point,unit)+', '+reading} onChange={event=>setPicked(Number(event.target.value))}/></label>}
  <details className="wellness-table"><summary>Show as a table</summary><div tabIndex={0} role="region" aria-label={title+' table'}><table><thead><tr><th scope="col">{unit==='day'?'Day':unit==='week'?'Week':'Month'}</th><th scope="col">{unit==='day'?title:'Average'}</th>{unit!=='day'&&<th scope="col">Days recorded</th>}</tr></thead><tbody>{[...points].reverse().map(p=><tr key={p.from}><th scope="row">{formatPoint(p,unit)}</th><td>{p.value===null?'Not recorded':formatValue(p.value,metric)}</td>{unit!=='day'&&<td>{p.recorded}</td>}</tr>)}</tbody></table></div></details>
 </figure>;
}
