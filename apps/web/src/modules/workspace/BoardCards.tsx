import React,{useSyncExternalStore} from 'react';
import {indiaDateKey,type DailyPriorities,type DeadlinePriority} from '../../../../../packages/shared-core/daily-overview';
import {longWeekends,type HolidayRow} from '../../../../../packages/shared-core/long-weekends';
import {festivalTitle} from '../intelligence/festival-year-model';
import {formatPlannerDeadline,formatPlannerTime,isDateOnlyDeadline} from '../productivity/planner-presentation';
import type {TaskActions,TaskActionState,TickTarget} from '../productivity/task-actions';
import {todayPrioritySummary} from './home-priorities';
import {dayTimeline,daysUntil,moonName,timelinePlace,weekendDays} from './home-board';
import {HomeIcon} from './HomeIcon';
import {Note} from './HomeCards';
import {failureReason,staleNotice,type Reading} from './resilient-read';
import {calendarProgress,clockLabel,moonPath,moonPhase,nextMoons,sunDay,type Sky} from './sky-model';
import {workspaceHref} from './workspace-navigation';
const idle=()=>()=>{},noActions:TaskActionState=Object.freeze({phase:'idle',changed:0,title:'',last:null,unknown:false});
const civil=(options:Intl.DateTimeFormatOptions)=>{const format=new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'});return (date:string)=>format.format(new Date(date+'T00:00:00Z'));};
const shortDay=civil({weekday:'short',day:'numeric'}),fullDay=civil({weekday:'short',day:'numeric',month:'long'});
const planner=()=>workspaceHref('productivity')!;
const Heading=({title,note}:{title:string;note?:React.ReactNode})=><div className="home-card-heading"><h3>{title}</h3>{note&&<small>{note}</small>}</div>;
function rowTime(item:DeadlinePriority,observedAt:string){
 if(Date.parse(item.due)<Date.parse(observedAt))return <time dateTime={item.due} data-overdue="true">Overdue · {formatPlannerDeadline(item.due)}</time>;
 return <time dateTime={item.due}>{isDateOnlyDeadline(item.due)?'Any time':formatPlannerTime(item.due).replace(/ IST$/,'')}</time>;
}
function Tick({target,done,locked,actions}:{target:TickTarget;done:boolean;locked:boolean;actions:TaskActions|undefined}){
 return <button type="button" className="home-check" aria-pressed={done} disabled={locked||!actions} aria-label={(done?'Reopen: ':'Mark done: ')+target.title} onClick={()=>actions?.tick(target,!done)}><span aria-hidden="true">✓</span></button>;
}
export function TasksTile({reading,expired,now,retry,actions,children}:{reading:Reading<DailyPriorities>;expired:boolean;now:number;retry:()=>void;actions?:TaskActions|undefined;children?:React.ReactNode}){
 const {phase}=useSyncExternalStore(actions?.subscribe??idle,actions?.getSnapshot??(()=>noActions));
 const {pending,failure}=reading,data=expired?null:reading.data;
 const stale=data?staleNotice(reading,formatPlannerTime(data.observedAt)):null;
 // Ticks act on the revision shown, so only a confirmed, current list accepts them.
 const locked=pending||failure!==null||phase!=='idle'&&phase!=='refused';
 // Every row of the bounded summary: up to four overdue and four due today.
 const summary=todayPrioritySummary(data,8),rows=summary?.items??[],hidden=summary?.hidden??0;
 const absent=pending?(failure?'Still trying to reach your planner…':'Checking your planner…'):expired&&!failure?'Today has changed. Refresh to check current deadlines.':'Your planner summary couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.';
 return <section id="home-tasks" className="home-panel home-today" aria-label="Today's tasks">
  <div className="home-card-heading"><h3>Today's tasks</h3>{data&&<p className="home-priority-counts"><span data-attention={data.overdue.total>0}><strong>{data.overdue.total}</strong> overdue</span><span><strong>{data.today.total}</strong> due today</span><span><strong>{data.done.total}</strong> done</span></p>}</div>
  {!data?<><Note icon="planner" busy={pending} live>{absent}</Note>{!pending&&<button type="button" onClick={retry}>{failure?'Try again':'Refresh'}</button>}</>:<>
   <small className={stale?'home-stale':undefined} role="status">{stale??'Open tasks and goals · As of '+formatPlannerTime(data.observedAt)}</small>{!pending&&failure&&<button type="button" onClick={retry}>Try again</button>}
   {rows.length>0?<ul className="home-tasks">{rows.map(item=><li key={item.kind+':'+item.id}>{item.kind==='task'?<Tick target={item} done={false} locked={locked} actions={actions}/>:<span className="home-goal-mark" aria-hidden="true"/>}<span><strong>{item.title}</strong><small>{item.kind==='task'?'Task':'Goal'}{item.priority==='high'?' · High priority':''}</small></span>{rowTime(item,data.observedAt)}</li>)}</ul>:<Note icon="sun">No overdue or due-today open items.</Note>}
   {hidden>0&&<p><a href={planner()}>{hidden} more in your planner</a></p>}
   {data.done.total>0&&<details className="home-done"><summary>{data.done.total} done today</summary><ul className="home-tasks">{data.done.items.map(item=><li key={item.id}><Tick target={item} done locked={locked} actions={actions}/><span><strong>{item.title}</strong></span></li>)}</ul></details>}
  </>}
  {children}
 </section>;
}
export function Timeline({data,now,sunrise,sunset}:{data:DailyPriorities|null;now:number;sunrise:number;sunset:number}){
 const entries=data?dayTimeline(data,now):[],at=new Date(now+330*60000),minute=at.getUTCHours()*60+at.getUTCMinutes();
 const partial=data!==null&&[data.overdue,data.today,data.done].some(group=>group.total>group.items.length);
 return <section className="home-panel home-timeline" aria-label="Day timeline"><Heading title="Your day" note="Sunrise to night"/>
  <div className="home-daybar" aria-hidden="true"><i className="home-nowline" style={{left:timelinePlace(minute,sunrise)+'%'}}/>{entries.map((entry,index)=><i key={entry.key} data-done={entry.done} style={{left:timelinePlace(entry.minute,sunrise)+'%'}}>{index+1}</i>)}</div>
  <p className="home-scale"><span>Sunrise {clockLabel(sunrise)}</span><span>Sunset {clockLabel(sunset)}</span><span>11 pm</span></p>
  {!data?<Note icon="planner">Timed tasks appear when your planner summary loads.</Note>:entries.length===0?<Note icon="sun">Nothing has a set time today.</Note>:<ol className="home-agenda">{entries.map((entry,index)=><li key={entry.key} data-done={entry.done}><b>{index+1}</b><span>{clockLabel(entry.minute)}</span><span>{entry.title}{entry.done&&<span className="home-hidden"> (done)</span>}</span></li>)}</ol>}
  {partial&&<p><small>Only the first few items are shown here.</small></p>}
 </section>;
}
function Ring({name,note,value,tone}:{name:string;note:string;value:number|null;tone:'today'|'goal'}){
 return <li><div className="home-ring" data-tone={tone}><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42"/>{value!==null&&value>0&&<circle className="home-ring-value" cx="50" cy="50" r="42" pathLength="100" strokeDasharray={value+' 100'}/>}</svg><b>{value===null?'–':value+'%'}</b></div><strong>{name}</strong><small>{note}</small></li>;
}
const percent=(done:number,total:number)=>total?Math.round(done/total*100):null;
export function Goals({data}:{data:DailyPriorities|null}){
 const total=data?data.done.total+data.today.total+data.overdue.total:0;
 return <section id="home-goals" className="home-panel home-goals" aria-label="Goal progress"><Heading title="Goals" note={<a href={planner()}>Planner</a>}/>
  {!data?<Note icon="planner">Goals appear when your planner summary loads.</Note>:total===0&&data.goals.total===0?<Note icon="sun">No open goals. Add one in your planner, with milestones to track.</Note>:<>
   <ul className="home-rings">{total>0&&<Ring tone="today" name="Today" note={data.done.total+' of '+total+' done'} value={percent(data.done.total,total)}/>}{data.goals.items.map(goal=><Ring key={goal.id} tone="goal" name={goal.title} note={goal.total?goal.done+' of '+goal.total+' milestones':'No milestones yet'} value={percent(goal.done,goal.total)}/>)}</ul>
   {data.goals.total===0&&<p>No open goals.</p>}{data.goals.total>data.goals.items.length&&<p><small>{data.goals.total-data.goals.items.length} more goals in your planner.</small></p>}
   {data.milestones.items.length>0&&<ul className="home-milestones" aria-label="Next milestones">{data.milestones.items.map(milestone=><li key={milestone.goalId}><strong>{milestone.title}</strong><small>{milestone.goalTitle} · goal due {formatPlannerDeadline(milestone.goalDue)}</small></li>)}</ul>}
  </>}
 </section>;
}
export function Countdowns({data,now}:{data:DailyPriorities|null;now:number}){
 return <section id="home-countdowns" className="home-panel home-countdowns" aria-label="Countdowns"><Heading title="Countdowns" note="Days to go"/>
  {!data?<Note icon="calendar">Countdowns appear when your planner summary loads.</Note>:data.countdowns.total===0?<Note icon="calendar">Give a task or goal a date and the category “Countdown” to count down to it.</Note>:<ul className="home-counts">{data.countdowns.items.map(item=>{const days=daysUntil(item.due,now);return <li key={item.kind+':'+item.id}><span className="home-count-number"><b>{days}</b>{days===1?'day':'days'}</span><span><strong>{item.title}</strong><small>{fullDay(indiaDateKey(Date.parse(item.due)))}</small></span></li>;})}</ul>}
  {data&&data.countdowns.total>data.countdowns.items.length&&<p><small>{data.countdowns.total-data.countdowns.items.length} later ones are in your planner.</small></p>}
 </section>;
}
export function LongWeekends({rows,pending,now}:{rows:readonly HolidayRow[]|null;pending:boolean;now:number}){
 const found=rows?longWeekends(rows,now).slice(0,3):[];
 return <section id="home-weekends" className="home-panel home-weekends" aria-label="Long weekends"><Heading title="Long weekends" note="Dashed: take leave"/>
  {!rows?<Note icon="calendar" busy={pending}>{pending?'Loading the holiday calendar…':'The holiday calendar isn’t available, so no dates are shown.'}</Note>:found.length===0?<Note icon="calendar">No long weekends in the listed public holidays.</Note>:<ul className="home-weekend-list">{found.map(weekend=><li key={weekend.start+weekend.days}><p><strong>{festivalTitle(weekend.holidays[0]!)}</strong><small>{weekend.days} days · {weekend.leave?'1 leave':'no leave'}</small></p><ol>{weekendDays(weekend).map(day=><li key={day.date} data-kind={day.kind}>{shortDay(day.date)}{day.kind!=='off'&&<span className="home-hidden"> ({day.kind==='leave'?'take leave':'public holiday'})</span>}</li>)}</ol></li>)}</ul>}
  {found.length>0&&<p><small>Karnataka public holidays, assuming Saturdays and Sundays off.</small></p>}
 </section>;
}
export function SunMoonYear({sky,now}:{sky:Sky;now:number}){
 const day=sunDay(now),moon=moonPhase(now),{full,new:next}=nextMoons(now),{year,month}=calendarProgress(now);
 const t=Math.min(1,Math.max(0,(sky.minute-day.sunrise)/day.length)),up=sky.minute>=day.sunrise&&sky.minute<day.sunset;
 const today=indiaDateKey(now),when=(date:string)=>date===today?'today':fullDay(date);
 return <section id="home-sun" className="home-panel home-sun" aria-label="Sun, moon and year"><Heading title="Sun, moon and year" note={Math.floor(day.length/60)+' h '+day.length%60+' min of daylight'}/>
  <div className="home-sunrow"><div><svg className="home-arc" viewBox="0 0 300 110" aria-hidden="true"><path className="home-arc-path" d="M10 100Q150 -60 290 100"/><path className="home-arc-ground" d="M0 100H300"/><circle cx={10+280*t} cy={(1-t)**2*100-2*t*(1-t)*60+t*t*100} r="10" opacity={up?1:0.3}/></svg>
    <p className="home-scale"><span>Sunrise {clockLabel(day.sunrise)}</span><span>Sunset {clockLabel(day.sunset)}</span></p></div>
   <div className="home-moon"><svg viewBox="-32 -32 64 64" aria-hidden="true"><circle r="30"/><path d={moonPath(moon)}/></svg><strong>{moonName(moon)}</strong><small>Full moon {when(full)}</small><small>New moon {when(next)}</small></div></div>
  <p><small>Evening golden hour {clockLabel(day.eveningGolden.from)} to {clockLabel(day.eveningGolden.to)}. Calculated for Bengaluru.</small></p>
  <div className="home-year"><p><strong>{today.slice(0,4)} is {year.percent}% done</strong><small>Day {year.day} of {year.days} · month {month.percent}% done</small></p><progress aria-label={'Year '+year.percent+' percent done'} value={year.percent} max={100}/></div>
 </section>;
}
// One announcement per write, with undo. It stays until dealt with unless the write was confirmed.
export function TaskToast({actions}:{actions:TaskActions}){
 const {phase,last,title,unknown}=useSyncExternalStore(actions.subscribe,actions.getSnapshot);
 const unsure=phase==='unconfirmed'||phase==='checking';
 const text=unsure?'“'+title+'” was sent, but the planner hasn’t confirmed it.':phase==='refused'?'The planner isn’t accepting changes right now. Nothing was sent.':unknown?'“'+title+'” couldn’t be confirmed. Your list now shows what the planner has.':phase==='saving'?'Saving “'+title+'”…':last?(last.done?'Done: ':'Reopened: ')+last.title:null;
 React.useEffect(()=>{if(phase!=='idle'||!last)return;const timer=setTimeout(actions.dismiss,8000);return()=>clearTimeout(timer);},[actions,phase,last]);
 return <div className="home-toast" role="status" data-open={text!==null}>{text!==null&&<><span>{text}</span>
  {unsure?<button type="button" disabled={phase==='checking'} onClick={actions.check}>{phase==='checking'?'Checking…':'Check if it was saved'}</button>:<>{phase==='idle'&&last&&<button type="button" onClick={()=>actions.tick(last,!last.done)}>Undo</button>}{phase!=='saving'&&<button type="button" aria-label="Dismiss" onClick={actions.dismiss}><HomeIcon name="close"/></button>}</>}</>}</div>;
}
