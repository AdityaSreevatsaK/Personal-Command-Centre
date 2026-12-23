import React,{useCallback,useEffect,useMemo,useState,useSyncExternalStore,type CSSProperties} from 'react';
import {formatPlannerDeadline,formatPlannerTime,isDateOnlyDeadline} from '../productivity/planner-presentation';
import type {QuickAdd} from '../productivity/quick-add';
import type {Festival,View} from '../intelligence/public-intelligence-model';
import {workspaceHref} from './workspace-navigation';
import {prioritySentence} from './home-priorities';
import {clockLabel,greetingAt,greetingEms,skyAt,type SkyStyle} from './sky-model';
import {upcomingFestivals} from './home-briefing';
import type {HomeShortcuts} from './home-shortcuts';
import {weekAhead} from './home-week';
import {HomeIcon,type HomeIconName} from './HomeIcon';
import {SkyScene} from './HomeSky';
import {Countdowns,Goals,LongWeekends,SunMoonYear,TasksTile,Timeline} from './BoardCards';
import type {TaskActions} from '../productivity/task-actions';
import {weatherCondition} from '../../../../../packages/shared-core/weather';
import {AirTile,useWeather,WeatherPanel} from '../weather/WeatherCard';
import type {WeatherClient} from '../weather/weather-client';
import {Festivals,NewsBriefing,Note,QuickAddTask,Shortcuts,WeekAhead} from './HomeCards';
import type {NewsRefresh,PublicNews} from './public-news';
import {useNewsRefresh} from './use-news-refresh';
import {failureReason,staleNotice,type Reading,type ResilientRead} from './resilient-read';
import {indiaDateKey,type DailyPriorities as DailyOverviewData} from '../../../../../packages/shared-core/daily-overview';
export type DailyOverviewPort=ResilientRead<DailyOverviewData>;
export type Destination={id:string;title:string;description:string;icon:HomeIconName};
// Optional: the festival card has a complete layout without a picture.
export type FestivalPicture=(festival:Festival)=>string|null;
const dateFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const notConnected:Reading<DailyOverviewData>=Object.freeze({data:null,pending:false,failure:null}),noBriefing:Reading<View>=Object.freeze({data:null,pending:false,failure:null}),notRefreshing:NewsRefresh=Object.freeze({running:false,automatic:false,result:null});
const idle=()=>()=>{};
export function DailyOverview({port,briefing,quickAdd,taskActions,shortcuts,weather,festivalImage,sky:style='living',destinations,displayName,clock=Date.now}:{displayName?:string|undefined;port?:DailyOverviewPort|undefined;briefing?:PublicNews|undefined;quickAdd?:QuickAdd|undefined;taskActions?:TaskActions|undefined;shortcuts?:HomeShortcuts|undefined;weather?:(()=>WeatherClient)|undefined;festivalImage?:FestivalPicture|undefined;sky?:SkyStyle;destinations:readonly Destination[];clock?:()=>number}){
 const forecast=useWeather(weather,clock),[now,setNow]=useState(clock),reading=useSyncExternalStore(port?.subscribe??idle,port?.getSnapshot??(()=>notConnected));
 const news=useSyncExternalStore(briefing?.briefing.subscribe??idle,briefing?.briefing.getSnapshot??(()=>noBriefing)),refreshing=useSyncExternalStore(briefing?.refreshing.subscribe??idle,briefing?.refreshing.getSnapshot??(()=>notRefreshing));
 useEffect(()=>{const timer=setInterval(()=>setNow(clock()),60000);return()=>clearInterval(timer)},[]);
 useEffect(()=>{if(!port)return;port.load();return()=>port.cancel()},[port]);
 useEffect(()=>{if(!briefing)return;briefing.open();return()=>briefing.briefing.cancel()},[briefing]);
 const {data:summary,pending,failure}=reading,settled=!port||!pending;
 // The refresh waits for the planner summary, so the two never compete.
 useNewsRefresh(briefing,settled,news.pending);
 const reload=useCallback(()=>port?.load(),[port]);
 const expired=summary!==null&&indiaDateKey(Date.parse(summary.observedAt))!==indiaDateKey(now);
 const data=expired?null:summary;
 const stale=data?staleNotice(reading,formatPlannerTime(data.observedAt)):null;
 const absent=pending?(failure?'Still trying to reach your planner…':'Checking your planner…'):expired&&!failure?'Today has changed. Refresh to check current deadlines.':'Your planner summary couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.';
 const sky=skyAt(now),sentence=prioritySentence(data),next=data?[...data.today.items,...data.upcoming.items].find(item=>Date.parse(item.due)>now):undefined;
 const today=indiaDateKey(now),greeting=greetingAt(now)+(displayName?', '+displayName:'')+'.';
 // Seven dates cover the week strip; the card shows the first three.
 const festivals=useMemo(()=>news.data?upcomingFestivals(news.data,Date.parse(today+'T12:00:00+05:30'),7):[],[news.data,today]);
 const week=weekAhead(data,festivals.flatMap(({festival:{id,date},title,sameDay})=>[{id,title,date},...sameDay.map(other=>({id:id+':'+other,title:other,date}))]),now);
 const showWeek=data!==null||festivals.length>0||port!==undefined&&pending;
 const calendar=news.data?.calendar.data??null;
 const conditions=forecast?.reading.data&&forecast.now-Date.parse(forecast.reading.data.observedAt)<45*60000?forecast.reading.data:null;
 return <section className="home-overview" aria-label="Dashboard overview" data-overview={!port?'not-connected':pending?'loading':!data?'unavailable':failure?'stale':'ready'}>
  <div className="home-greeting" data-sky={style} data-phase={sky.phase}>{style==='living'&&<SkyScene sky={sky}/>}
   <div className="home-hello"><p>{dateFormatter.format(now)}</p><h2 style={{'--greeting-ems':greetingEms(greeting)} as CSSProperties}>{greeting}</h2>{port&&<p className="home-sentence">{sentence===null?absent:data&&stale?sentence+' (as of '+formatPlannerTime(data.observedAt)+')':sentence}</p>}{next&&<p className="home-next"><strong>Next</strong> {next.title}, {isDateOnlyDeadline(next.due)&&indiaDateKey(Date.parse(next.due))===indiaDateKey(now)?'today':formatPlannerDeadline(next.due)}</p>}</div>
   <div className="home-clock"><strong>{clockLabel(sky.minute)}</strong><span>{sky.next.kind} in Bengaluru at {clockLabel(sky.next.minute)}</span>{conditions&&<span>{Math.round(conditions.current.temperature)}° · {weatherCondition(conditions.current.code).text}</span>}</div>
  </div>
  <nav className="home-destinations" aria-label="Your destinations">{destinations.filter(item=>item.id!=='automation').map(item=>{const href=workspaceHref(item.id);return href?<a key={item.id} className="home-destination" href={href} title={item.description}><span><HomeIcon name={item.icon}/></span><strong>{item.title}</strong></a>:null;})}<a className="home-destination home-entertainment" href="https://taiyous-shared-core.pages.dev/" rel="noreferrer" referrerPolicy="no-referrer"><span><HomeIcon name="entertainment"/></span><strong>Entertainment</strong></a></nav>
  <div className="home-board">
   {port&&<><TasksTile reading={reading} expired={expired} now={now} retry={port.load} actions={taskActions}>{quickAdd&&<QuickAddTask port={quickAdd} now={now} onSaved={reload}/>}</TasksTile><Timeline data={data} now={now} sunrise={sky.sunrise} sunset={sky.sunset}/></>}
   {forecast&&<AirTile reading={forecast.reading} now={forecast.now}/>}
   {port&&<><Goals data={data}/><Countdowns data={data} now={now}/></>}
   {briefing&&<><LongWeekends rows={calendar} pending={news.pending} now={now}/><NewsBriefing port={briefing} reading={news} refreshing={refreshing} now={now}/></>}
   {briefing&&(festivals.length>0||news.pending)&&<Festivals festivals={festivals.slice(0,3)} now={now} image={festivalImage} pending={news.pending}/>}
   {forecast&&<WeatherPanel reading={forecast.reading} now={forecast.now} retry={forecast.retry}/>}
   <SunMoonYear sky={sky} now={now}/>
   {showWeek&&<WeekAhead week={week} known={data!==null} pending={pending} now={now}/>}
   {shortcuts&&<Shortcuts port={shortcuts} settled={settled}/>}
  </div>
 </section>;
}
