import React,{useEffect,useRef,useState,useSyncExternalStore,type ReactNode,type RefObject} from 'react';
import type {CalendarView} from '../calendar/calendar-client';
import {LABELS,type View} from '../intelligence/public-intelligence-model';
import {UMBRELLA,WeatherIcon} from '../weather/WeatherCard';
import type {WeatherClient} from '../weather/weather-client';
import {useWorthSaying} from '../../core/use-worth-saying';
import type {DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import type {Weather} from '../../../../../packages/shared-core/weather';
import {HomeIcon} from './HomeIcon';
import type {FirstTask} from './home-day';
import {QUIET_MS,useSteadyHeight} from './home-loading';
import {briefDay,eventFact,finishBrief,finishedBrief,headlinesPart,startFact,weatherFact,type Part} from './morning-brief';
import type {NewsRefresh} from './public-news';
import type {Reading} from './resilient-read';
import {plainWorkspaceClick,workspaceHref} from './workspace-navigation';
import './morning-brief.css';
export type BriefState=Readonly<{open:boolean;finished:boolean;finish:()=>void;reopen:()=>void;moved:RefObject<boolean>}>;
// `open`: the brief takes the News briefing's place. `finished`: it was read or skipped this
// morning and can be opened again. Reopening lasts for the visit; the stored date stays.
export function useMorningBrief(now:number):BriefState{
 const day=briefDay(now),[read,setRead]=useState(finishedBrief),moved=useRef(false),finished=day!==null&&read===day;
 return {open:day!==null&&!finished,finished,moved,
  finish(){if(day===null)return;finishBrief(day);moved.current=true;setRead(day);},
  reopen(){moved.current=true;setRead(null);}};
}
// Done, Skip and Open it again disappear when used, so focus goes to the card that takes over.
function useTakeFocus(moved:RefObject<boolean>){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!moved.current)return;moved.current=false;const card=ref.current?.closest('section');card?.setAttribute('tabindex','-1');card?.focus({preventScroll:true});},[moved]);
 return ref;
}
export function BriefLink(){
 return <a className="home-next" href="#morning-brief" onClick={event=>{if(!plainWorkspaceClick(event))return;event.preventDefault();const card=document.getElementById('morning-brief');card?.scrollIntoView({block:'start'});card?.focus({preventScroll:true});}}><strong>Morning brief</strong> about a minute</a>;
}
// The foot of the News briefing for the rest of the morning.
export function BriefAgain({brief}:{brief:BriefState}){
 const ref=useTakeFocus(brief.moved);
 return <div ref={ref} className="home-brief-foot"><span>Morning brief finished.</span><button type="button" onClick={brief.reopen}>Open it again</button></div>;
}
type Row=Readonly<{icon:ReactNode;title:string;note?:string;href?:string|null}>;
// A part that is late or failed says so in its own row, and the rows keep their size.
function row<T extends object>(part:Part<T>,icon:ReactNode,waiting:string,failed:string,filled:(value:T)=>Row):Row|null{
 return part===null?null:part==='waiting'?{icon,title:waiting}:part==='failed'?{icon,title:failed}:filled(part);
}
const noWeather:Reading<Weather>=Object.freeze({data:null,pending:false,failure:null}),idle=()=>()=>{};
type Props={brief:BriefState;now:number;planner:Reading<unknown>|null;data:DailyPriorities|null;news:Reading<View>;refreshing:NewsRefresh;events:CalendarView;
 // The weather card's own client: it is read here, never opened, so the card makes the only request.
 forecast?:WeatherClient|undefined;
 // The task chosen for today in last night's close, as Today's priorities already looked it up.
 first:FirstTask|null};
export function MorningBrief({brief,now,planner,data,news,refreshing,events,forecast,first}:Props){
 const reading=useSyncExternalStore(forecast?.subscribe??idle,forecast?.getSnapshot??(()=>noWeather));
 const weather=weatherFact(forecast?reading:null,now),event=eventFact(events,now),start=startFact(planner,data,first,now),headlines=headlinesPart(news,refreshing,now);
 // Everything appears at once. A slow part is waited for only briefly, then fills its own row.
 const partial=[weather,event,start,headlines].includes('waiting'),late=useWorthSaying(!partial,false,QUIET_MS);
 const [shown,setShown]=useState(false),[expected,setExpected]=useState(false),ready=shown||!partial||late;
 useEffect(()=>{if(ready)setShown(true);},[ready]);
 // A calendar found to be missing only after the brief appeared keeps its row, so nothing moves.
 useEffect(()=>{if(ready&&event==='waiting')setExpected(true);},[ready,event]);
 const steady=useSteadyHeight('brief',!ready,ready&&!partial),focus=useTakeFocus(brief.moved);
 const calendar=<HomeIcon name="calendar"/>,planned=<HomeIcon name="planner"/>;
 const rows:readonly Row[]=[
  row(weather,<HomeIcon name="weather"/>,'Checking the weather…','The weather couldn’t be loaded.',fact=>({icon:<WeatherIcon code={fact.code} day={fact.day}/>,title:fact.title,note:fact.condition+' · '+UMBRELLA[fact.umbrella],href:workspaceHref('weather')})),
  row(event,calendar,'Checking your calendar…','Your calendar couldn’t be loaded.',fact=>({icon:calendar,...fact,href:workspaceHref('google-calendar')}))??(expected?{icon:calendar,title:'Google Calendar is not connected.'}:null),
  row(start,planned,'Checking your planner…','Your planner isn’t available right now.',({item,...fact})=>({icon:planned,...fact,href:item&&workspaceHref('productivity',{view:item.kind,id:item.id})}))
 ].filter(entry=>entry!==null);
 const stories=typeof headlines==='string'||headlines===null?[]:headlines.items,caption=headlines==='waiting'?'Checking the headlines…':headlines==='failed'?'The headlines couldn’t be loaded.':headlines?.caption;
 return <section ref={steady.ref} {...steady.hold} id="morning-brief" className="home-panel home-brief" aria-label="Morning brief" aria-busy={!ready} tabIndex={-1}>
  <div className="home-card-heading"><h3>Morning brief</h3><span className="home-brief-aside"><small>About a minute</small><button type="button" className="home-brief-skip" aria-label="Skip this morning’s brief" onClick={brief.finish}>Skip</button></span></div>
  {!ready?<div className="home-brief-body home-brief-wait"><span className="home-hidden">Loading</span></div>:<div className="home-brief-body">
   {rows.length>0&&<ul className="home-brief-facts">{rows.map((entry,index)=><li key={index} className={entry.href?'home-hit':undefined}>{entry.icon}<span><strong>{entry.href?<a className="home-stretch" href={entry.href}>{entry.title}</a>:entry.title}</strong>{entry.note&&<small>{entry.note}</small>}</span></li>)}</ul>}
   <div className="home-brief-news"><p>{caption}</p>{stories.length>0&&<ul>{stories.map(story=><li key={story.id} className="home-hit"><small>{LABELS[story.category]} · {story.publisher}</small><a className="home-stretch" href={story.url} target="_blank" rel="noopener noreferrer">{story.title}</a></li>)}</ul>}</div>
  </div>}
  <div ref={focus} className="home-brief-foot"><strong>That’s all for today.</strong><button type="button" className="home-brief-done" onClick={brief.finish}>Done</button></div>
 </section>;
}
