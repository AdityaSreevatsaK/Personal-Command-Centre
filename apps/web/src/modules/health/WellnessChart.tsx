import React,{useId,useState,type CSSProperties,type KeyboardEvent,type PointerEvent,type ReactNode} from 'react';
import {axisDate,axisTicks,chartX,dateMarks,formatDay,formatPoint,formatPressure,formatValue,headline,kilograms,lonePoint,longGap,LONG_GAP_DAYS,STRETCH_RULE,TREND_DAYS,type Entry,type Series,type SeriesPoint,type StepMark,type Stretch,type Summary} from './wellness-series';
import type {WellnessMetric} from '../../../../api/src/modules/health/wellness';
// Label distances: a share of the graph's width, and pixels below its point.
const LABEL_REACH=12,LABEL_DROP=20;
// The least room, in pixels, between two scale buttons and between two counts beside the graph.
const SCALE_GAP=24,COUNT_GAP=15;
// Above this many readings the points would merge into a band, so the line is drawn alone.
const CROWDED=120;
// The shaded areas between the step marks.
const BANDS=[{kind:'green',from:10000,to:15000},{kind:'orange',from:15000,to:20000}] as const;
const TOP=14,HEIGHT=200,UNITS={day:'day',week:'week',month:'month'} as const;
// Up to three lines share a graph: fasting, post meal and random sugar, or systolic and
// diastolic. A line with a short name is labelled on the graph when it is a single point.
// The level is the word for its latest reading, where one exists.
type Line=Readonly<{name:string;short?:string;level?:ReactNode;series:Series;summary:Summary;enters:Entry|null}>;
type Props={name:string;short?:string;level?:ReactNode;others?:readonly Line[];series:Series;metric:WellnessMetric;title:string;empty:string;summary:Summary;trend?:readonly (number|null)[];enters?:Entry|null;goal?:number|null;marks?:readonly StepMark[];
 threshold?:number|null;stretches?:readonly Stretch[];onThreshold?:(value:number)=>void};
// Everything a chart can draw. One colour and one line style each, in the plot, legend and readout.
const RANKS=['first','second','third'] as const;
type Kind='bar'|(typeof RANKS)[number]|'gap'|'average'|'goal'|'threshold'|'stretch'|(typeof BANDS)[number]['kind'];
type Row=Readonly<{kind:Kind;name:string;value:string;note?:string}>;
const GUIDES:Partial<Record<Kind,string>>={gap:'wellness-gap',average:'wellness-trend',goal:'wellness-goal-line',threshold:'wellness-threshold-line'};
// The lines differ by dashes and by round, square and triangular points as well as by colour.
const lineClass=(n:number,long=false)=>'wellness-line'+(n?' wellness-line-'+RANKS[n]!:'')+(long?' wellness-line-long':'');
function Mark({n,x,y,r,picked=false}:{n:number;x:string|number;y:number;r:number;picked?:boolean}){
 // A path cannot be placed by percentage, so the triangle sits in an inner graphic that can.
 if(n===2)return <svg x={x} y={y} width="1" height="1" overflow="visible"><path className="wellness-dot wellness-dot-third" data-picked={picked} d={'M0 '+-1.4*r+'L'+1.3*r+' '+.9*r+'H'+-1.3*r+'Z'}/></svg>;
 return n?<rect className="wellness-dot wellness-dot-second" data-picked={picked} x={x} y={y} width={2*r} height={2*r} transform={'translate('+-r+' '+-r+')'}/>:<circle className="wellness-dot" data-picked={picked} cx={x} cy={y} r={r}/>;
}
function Key({kind}:{kind:Kind}){
 const n=Math.max(0,RANKS.findIndex(rank=>rank===kind));
 return <svg className="wellness-swatch" width="26" height="12" aria-hidden="true">{kind==='bar'?<rect className="wellness-bar" x="8" y="0" width="10" height="12" rx="3"/>:kind==='green'||kind==='orange'?<rect className="wellness-band" data-band={kind} x=".5" y=".5" width="25" height="11"/>:kind==='stretch'?<g className="wellness-stretch"><rect width="26" height="12"/><rect className="wellness-stretch-mark" width="26" height="4"/></g>:GUIDES[kind]?<line className={GUIDES[kind]} x1="1" x2="25" y1="6" y2="6"/>:<><line className={lineClass(n)} x1="1" x2="25" y1="6" y2="6"/><Mark n={n} x={13} y={6} r={4}/></>}</svg>;
}
const averageText=(value:string,{recorded}:Summary)=>'Average '+value+' over '+recorded+' recorded days';
const span=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
// Positions are percentages, so the chart fits any width while text keeps its size.
export function WellnessChart({name,short,level,others=[],series,metric,title,empty,summary,trend,enters=null,goal=null,marks=[],threshold=null,stretches=[],onThreshold}:Props){
 const {points,unit}=series,id=useId(),[picked,setPicked]=useState<number|null>(null),[shown,setShown]=useState(false);
 const lines:readonly Line[]=[{name,series,summary,enters,level,...(short?{short}:{})},...others],pressure=metric==='systolic';
 const valueAt=(line:Line,i:number)=>line.series.points[i]!.value,recordedIn=(line:Line)=>points.flatMap((_,i)=>valueAt(line,i)===null?[]:[i]);
 // Weight and readings are taken now and then, so their readout steps between readings.
 const recordedAt=[...new Set(lines.flatMap(recordedIn))].sort((a,b)=>a-b),stops=metric==='steps'?points.map((_,i)=>i):recordedAt,newest=recordedAt.at(-1);
 if(newest===undefined)return <div className="wellness-chart"><h3>{title}</h3><p className="wellness-chart-empty">{empty}</p></div>;
 const at=picked!==null&&stops.includes(picked)?picked:newest,point=points[at]!,position=stops.indexOf(at);
 // A mark that a day reached stays on the scale, even above every weekly average. One that no day reached is drawn only where the scale already goes that far.
 const ticks=axisTicks(lines.flatMap(line=>line.series.points),metric,[threshold,goal,...marks.map(mark=>mark.days>0?mark.steps:null),...lines.map(line=>line.enters?.value??null)].filter(value=>value!==null)),low=ticks[0]!,high=ticks.at(-1)!;
 const slot=100/points.length,bar=Math.min(slot*.68,5),x=(i:number)=>chartX(i,points.length),y=(value:number)=>TOP+HEIGHT*(1-(value-low)/(high-low)),pc=(n:number)=>n.toFixed(3)+'%';
 const markLines=marks.filter(mark=>mark.steps<=high),bands=marks.length?BANDS.filter(band=>band.to<=high):[],grid=[...new Set([...ticks,...markLines.map(mark=>mark.steps)])];
 const scale=[...markLines.reduce<readonly number[]>((named,{steps})=>named.every(tick=>Math.abs(y(tick)-y(steps))>=SCALE_GAP)?[...named,steps]:named,ticks)].sort((a,b)=>a-b);
 // Each count sits at the end of its line; on a very tall scale it moves up to clear the one below.
 const counts=markLines.reduce<readonly Readonly<{mark:StepMark;top:number;text:string}>[]>((placed,mark)=>[...placed,{mark,top:Math.min(y(mark.steps),(placed.at(-1)?.top??Infinity)-COUNT_GAP),text:mark.days.toLocaleString('en-GB')+'/'+series.recorded.toLocaleString('en-GB')}],[]);
 // Long periods name the year. Daily points reach the very edge, so the last of those wider dates is kept inside the panel.
 const dated=series.total>300;
 const averaged=unit==='day'?'':UNITS[unit]+'ly averages of recorded days';
 // Steps are named beside the number, so the unit is left out there.
 const amount=(value:number)=>metric==='steps'?value.toLocaleString('en-GB'):formatValue(value,metric);
 const average=trend?.[at]??null,trendName=TREND_DAYS[unit]+'-day average',trendDrawn=trend?.some((value,i)=>value!==null&&(trend[i-1]??null)!==null)??false;
 const shownValues=lines.map((line,n):Row=>{const p:SeriesPoint=line.series.points[at]!;return {kind:metric==='steps'?'bar':RANKS[n]!,name:line.name,value:p.value===null?'Not recorded':amount(p.value),...(p.recorded>1?{note:'average of '+p.recorded+' days'}:{})};});
 // A highlight equal to the target is the same line, so it is drawn and named once.
 const fixed:Row[]=[...(goal===null?[]:[{kind:'goal' as const,name:goal===threshold?'Target and highlight':'Target',value:amount(goal)}]),...(threshold===null||threshold===goal?[]:[{kind:'threshold' as const,name:'Highlight',value:amount(threshold)}])];
 const measured:Row[]=[...shownValues,...(trendDrawn&&average!==null?[{kind:'average' as const,name:trendName,value:amount(average)}]:[])];
 // Lines read together say when there is no line to see.
 const drawn=({name,series:own}:Line)=>name+(others.length===0||own.recorded>0&&lonePoint(own)===null?'':own.recorded===0?', none recorded':', '+own.recorded+(own.recorded===1?' reading':' readings'));
 const joins=metric==='steps'?[]:lines.map(line=>recordedIn(line).map((i,k,own)=>k?longGap(points[own[k-1]!]!.to,points[i]!.from):line.enters?.long??false)),gaps=joins.flat().includes(true);
 const legend=[...shownValues.map(({kind},n)=>({kind,text:drawn(lines[n]!)+(kind==='bar'&&averaged?', '+UNITS[unit]+'ly averages':'')})),...(gaps?[{kind:'gap' as const,text:'Over '+LONG_GAP_DAYS+' days apart'}]:[]),...(trendDrawn?[{kind:'average' as const,text:trendName}]:[]),...fixed.map(({kind,name,value})=>({kind,text:name+' '+value})),...(stretches.length?[{kind:'stretch' as const,text:'Highlighted stretch'}]:[]),...bands.map(({kind,from,to})=>({kind,text:from.toLocaleString('en-GB')+' to '+to.toLocaleString('en-GB')}))];
 const days=series.total===1?' day':' days',recorded=(others.length&&!pressure?lines.map(line=>(line.short??line.name)+' '+line.series.recorded).join(', '):series.recorded)+' of '+series.total+days+' recorded';
 const extent=(line:Line)=>{const values=recordedIn(line).map(i=>valueAt(line,i)!);return values.length?'from '+formatValue(Math.min(...values),metric)+' to '+formatValue(Math.max(...values),metric):'not recorded';};
 const spoken=title+': '+recorded+(averaged&&', '+averaged)+', '+(others.length?lines.map(line=>line.name+' '+extent(line)).join(', '):extent(lines[0]!))+'. '+(metric==='steps'?'Days without a record are left blank.':'The line joins readings across days without one'+(gaps?', and is fainter where they are more than '+LONG_GAP_DAYS+' days apart.':'.'))+(trendDrawn?' The line over the bars is the '+trendName+' of recorded days.':'')+fixed.map(row=>' '+row.name+': '+row.value+'.').join('')+markLines.map(mark=>' '+mark.days+' of '+series.recorded+' recorded days at or above '+formatValue(mark.steps,metric)+'.').join('');
 const first=headline(summary,metric),other=others[0]?headline(others[0].summary,metric):null;
 const headings=pressure?[{name:'',value:first&&other?formatPressure(first.value,other.value):'Not recorded',note:first?.note,level,average:first?.average!==undefined&&other?.average!==undefined?averageText(formatPressure(first.average,other.average),summary):''}]:lines.map(line=>{const head=headline(line.summary,metric);return {name:others.length?line.name:'',value:head?formatValue(head.value,metric):'Not recorded',note:head?.note,level:line.level,average:head?.average===undefined?'':averageText(formatValue(head.average,metric),line.summary)};});
 const show=(index:number)=>{setPicked(index);setShown(true);};
 const follow=(event:PointerEvent<HTMLDivElement>)=>{const box=event.currentTarget.getBoundingClientRect();if(box.width<=0)return;const across=(event.clientX-box.left)/box.width*100;show(stops.reduce((best,i)=>Math.abs(x(i)-across)<Math.abs(x(best)-across)?i:best,stops[0]!));};
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape'){setShown(false);return;}
  const moves:Record<string,number>={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,PageDown:-7,PageUp:7,Home:-stops.length,End:stops.length},move=moves[event.key];
  if(move===undefined)return;event.preventDefault();show(stops[Math.max(0,Math.min(stops.length-1,position+move))]!);
 };
 // Highlight edges, placed by date inside the slot of the week or month they fall in.
 const edge=(day:string,after:number)=>{const i=points.findIndex(p=>p.to>=day),p=points[i]!;return Math.max(0,Math.min(100,x(i)+slot*((span(p.from,day)-1+after)/span(p.from,p.to)-.5)));};
 const segment=(from:number,to:number,a:number,b:number,key:string,className:string)=><line key={key} className={className} x1={pc(x(from))} y1={y(a)} x2={pc(x(to))} y2={y(b)}/>;
 const trendLines=(className:string)=>trend?.map((value,i,all)=>{const before=all[i-1];return value===null||before===null||before===undefined?null:segment(i-1,i,before,value,points[i]!.from,className);});
 const readings=(line:Line,n:number)=>{const own=recordedIn(line),start=own[0],crowded=own.length>CROWDED;return start===undefined?null:<g key={n}>{line.enters!==null&&<line className={lineClass(n,line.enters.long)} x1="0" y1={y(line.enters.value)} x2={pc(x(start))} y2={y(valueAt(line,start)!)}/>}{own.slice(1).map((i,before)=>segment(own[before]!,i,valueAt(line,own[before]!)!,valueAt(line,i)!,points[i]!.from,lineClass(n,joins[n]![before+1])))}{own.map((i,k)=>
  // A crowded line keeps the picked point, the newest one and those beside a long gap.
  crowded&&!(shown&&i===at)&&!joins[n]![k]&&joins[n]![k+1]===false?null:<Mark key={points[i]!.from} n={n} x={pc(x(i))} y={y(valueAt(line,i)!)} r={shown&&i===at?6:own.length===1?5:own.length>60?2.5:4} picked={shown&&i===at}/>)}</g>;};
 // A single point is named on the graph, on the side away from the nearest points of the other lines.
 const label=(line:Line,n:number)=>{
  const i=lonePoint(line.series);if(i===null||!line.short)return null;
  const value=valueAt(line,i)!,across=x(i),near=lines.flatMap((other,m)=>{const j=m===n?undefined:recordedIn(other).filter(j=>Math.abs(x(j)-across)<=LABEL_REACH).sort((a,b)=>Math.abs(a-i)-Math.abs(b-i))[0];return j===undefined?[]:[{value:valueAt(other,j)!,rank:m}];});
  const over=near.filter(point=>point.value>value||point.value===value&&point.rank<n).length,side=!over?'above':over<near.length||y(value)>TOP+HEIGHT-LABEL_DROP?'beside':'below';
  const anchor=side==='beside'?(across>50?'end':'start'):across<LABEL_REACH?'start':across>100-LABEL_REACH?'end':'middle';
  return <text key={line.name} className="wellness-point-label" x={pc(across)} y={y(value)} dx={side!=='beside'?0:across>50?-11:11} dy={side==='above'?-11:side==='below'?LABEL_DROP:4} textAnchor={anchor}>{line.short} {value.toLocaleString('en-GB')}</text>;
 };
 return <figure className="wellness-chart" data-metric={metric}><div className="wellness-chart-heading"><h3>{title}</h3>{metric==='steps'?<small title={recorded}><span aria-hidden="true">{series.recorded.toLocaleString('en-GB')}</span><span className="wellness-hidden">{recorded}</span></small>:<small>{recorded}{averaged&&' · '+averaged}</small>}</div>
  {headings.map(head=><p key={head.name} className="wellness-reading">{head.name&&<span>{head.name}</span>}<strong>{head.value}</strong>{head.note&&<span>{head.note}</span>}{head.level}{head.average&&<small>{head.average}</small>}</p>)}
  <div className="wellness-plot" {...(counts.length?{'data-counted':true,style:{'--counts':Math.max(...counts.map(({text})=>text.length))+'ch'} as CSSProperties}:{})}><div className="wellness-scale">{scale.map(tick=>onThreshold&&tick>0?<button key={tick} type="button" className="wellness-tick" style={{top:y(tick)}} aria-pressed={threshold===tick} aria-label={'Highlight stretches at or above '+formatValue(tick,metric)} onClick={()=>onThreshold(tick)}>{tick.toLocaleString('en-GB')}</button>:<span key={tick} style={{top:y(tick)}} aria-hidden="true">{metric==='weightG'?kilograms(tick):tick.toLocaleString('en-GB')}</span>)}</div>
   <div className="wellness-graph-area" role="slider" tabIndex={0} aria-label={title+' by '+UNITS[unit]} aria-describedby={id} aria-valuemin={0} aria-valuemax={stops.length-1} aria-valuenow={position} aria-valuetext={[formatPoint(point,unit),...measured.map(row=>row.name+': '+row.value+(row.note?', '+row.note:''))].join(', ')}
    onPointerMove={follow} onPointerDown={follow} onPointerCancel={()=>setShown(false)} onPointerLeave={event=>{if(event.pointerType==='mouse')setShown(false);}} onFocus={()=>setShown(true)} onBlur={()=>setShown(false)} onKeyDown={keys}>
    <svg className="wellness-graph" width="100%" height={TOP+HEIGHT+8} aria-hidden="true">
     {stretches.map(run=>{const from=edge(run.from,0),width=edge(run.to,1)-from;return <g key={run.from} className="wellness-stretch"><rect x={pc(from)} width={pc(width)} y={TOP} height={HEIGHT}/><rect className="wellness-stretch-mark" x={pc(from)} width={pc(width)} y={TOP-6} height={4}/></g>;})}
     {/* The shade covers the highlight's tint, so green and orange look the same all the way across; the strip above still marks each stretch. */}
     {bands.map(({kind,from,to})=><rect key={kind} className="wellness-band" data-band={kind} width="100%" y={y(to)} height={y(from)-y(to)}/>)}
     {grid.map(tick=><line key={tick} className="wellness-grid" x1="0" x2="100%" y1={y(tick)} y2={y(tick)}/>)}
     {shown&&<line className="wellness-cursor" x1={pc(x(at))} x2={pc(x(at))} y1={TOP} y2={TOP+HEIGHT}/>}
     {/* Bars run past the baseline, where the inner graphic cuts them off, so only their tops are rounded. */}
     {metric==='steps'?<svg width="100%" height={TOP+HEIGHT}>{recordedAt.map(i=>{const p=points[i]!,top=Math.min(y(p.value!),TOP+HEIGHT-2);return <rect key={p.from} className="wellness-bar" data-picked={shown&&i===at} x={pc(x(i)-bar/2)} width={pc(bar)} y={top} height={TOP+HEIGHT+4-top} rx={points.length>60?1:4}/>;})}</svg>:<>{lines.map(readings)}{lines.map(label)}</>}
     {goal!==null&&<><line className="wellness-casing" x1="0" x2="100%" y1={y(goal)} y2={y(goal)}/><line className="wellness-goal-line" x1="0" x2="100%" y1={y(goal)} y2={y(goal)}/></>}
     {threshold!==null&&threshold!==goal&&<><line className="wellness-casing" x1="0" x2="100%" y1={y(threshold)} y2={y(threshold)}/><line className="wellness-threshold-line" x1="0" x2="100%" y1={y(threshold)} y2={y(threshold)}/></>}
     {trendDrawn&&<>{trendLines('wellness-casing')}{trendLines('wellness-trend')}</>}
    </svg>
    {shown&&<div className="wellness-tooltip" data-side={x(at)>50?'left':'right'} style={{'--at':pc(x(at)),'--clear':pc(metric==='steps'?bar/2:0)} as CSSProperties}><strong>{formatPoint(point,unit)}</strong>{[...measured,...fixed].map(row=><span key={row.kind}><Key kind={row.kind}/><span>{row.name}{row.note&&<small>{row.note}</small>}</span><b>{row.value}</b></span>)}</div>}
   </div>
   {counts.length>0&&<div className="wellness-reached" aria-hidden="true">{counts.map(({mark,top,text})=><span key={mark.steps} style={{top}} title={mark.days+' of '+series.recorded+' recorded days at or above '+formatValue(mark.steps,metric)}>{text}</span>)}</div>}
   <div className="wellness-dates" aria-hidden="true">{dateMarks(points.length).map(i=>{const [top,bottom]=axisDate(points[i]!.from,unit,dated);return <span key={i} style={{left:dated&&unit==='day'?'min('+pc(x(i))+',100% - 8px)':pc(x(i))}}><span>{top}</span><span>{bottom}</span></span>;})}</div></div>
  <p className="wellness-hidden" id={id}>{spoken}</p>
  {(legend.length>1||metric==='steps'&&averaged!=='')&&<p className="wellness-legend">{legend.map(({kind,text})=><span key={kind}><Key kind={kind}/>{text}</span>)}</p>}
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
