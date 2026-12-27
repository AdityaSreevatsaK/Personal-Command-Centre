import React,{useCallback,useEffect,useMemo,useState,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {formatPlannerDeadline,formatPlannerTime,isDateOnlyDeadline} from '../productivity/planner-presentation';
import type {QuickAdd} from '../productivity/quick-add';
import type {Festival,View} from '../intelligence/public-intelligence-model';
import {workspaceHref} from './workspace-navigation';
import {plannerLines} from './home-priorities';
import {dayTotals,dueGroups,finishedToday} from './home-day';
import {DueList,TaskNotice,useClearedLight,useFirstTask,useTaskActions} from './PriorityTasks';
import type {TaskActions} from '../productivity/task-actions';
import {EveningPanel,useEvening} from './EveningClose';
import type {EveningClose} from './evening-close';
import {greetingAt,greetingEms,skyAt,type SkyStyle} from './sky-model';
import {upcomingFestivals} from './home-briefing';
import type {HomeShortcuts} from './home-shortcuts';
import {QUIET_MS,useSteadyHeight,useTroubled} from './home-loading';
import {emptyDayLine,weekAhead,weekLine} from './home-week';
import {calendarNotice,TodayEvents} from '../calendar/CalendarViews';
import {useCalendar,type CalendarClient} from '../calendar/calendar-client';
import {BillsLine,useBillsLine} from '../bills/BillsLine';
import type {Bills} from '../bills/bills-client';
import {HomeIcon,type HomeIconName} from './HomeIcon';
import {HomeClock,SkyScene} from './HomeSky';
import {Festivals,NewsBriefing,Note,Placeholder,QuickAddTask,Shortcuts,WeekAhead} from './HomeCards';
import type {WeatherClient} from '../weather/weather-client';
import type {NewsRefresh,PublicNews} from './public-news';
import {useNewsRefresh} from './use-news-refresh';
import {useWorthSaying} from '../../core/use-worth-saying';
import {createStore,type Reading,type ResilientRead} from './resilient-read';
import {indiaDateKey,type DailyPriorities as DailyOverviewData} from '../../../../../packages/shared-core/daily-overview';
export type DailyOverviewPort=ResilientRead<DailyOverviewData>&Readonly<{tasks?:TaskActions;evening?:EveningClose}>;
export type Destination={id:string;title:string;description:string;icon:HomeIconName};
// Optional: the festival card has a complete layout without a picture.
export type FestivalPicture=(festival:Festival)=>string|null;
const todayHref=workspaceHref('productivity',{view:'today'})!;
const dateFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const notConnected:Reading<DailyOverviewData>=Object.freeze({data:null,pending:false,failure:null}),noBriefing:Reading<View>=Object.freeze({data:null,pending:false,failure:null}),notRefreshing:NewsRefresh=Object.freeze({running:false,automatic:false,result:null});
const idle=()=>()=>{};
// The same width as the two columns in workspace-home.css.
const columnQuery=()=>matchMedia('(min-width:1061px)'),twoColumns=()=>columnQuery().matches,onColumns=(changed:()=>void)=>{const query=columnQuery();query.addEventListener('change',changed);return()=>query.removeEventListener('change',changed);};
export function DailyOverview({port,briefing,quickAdd,shortcuts,weather,festivalImage,sky:style='living',destinations,displayName,calendar,forecast,bills}:{bills?:Bills|undefined;forecast?:WeatherClient|undefined;calendar?:CalendarClient|undefined;displayName?:string|undefined;port?:DailyOverviewPort|undefined;briefing?:PublicNews|undefined;quickAdd?:QuickAdd|undefined;shortcuts?:HomeShortcuts|undefined;weather?:ReactNode;festivalImage?:FestivalPicture|undefined;sky?:SkyStyle;destinations:readonly Destination[]}){
 const [now,setNow]=useState(Date.now),[preview]=useState(()=>createStore<number|null>(null)),reading=useSyncExternalStore(port?.subscribe??idle,port?.getSnapshot??(()=>notConnected));
 const news=useSyncExternalStore(briefing?.briefing.subscribe??idle,briefing?.briefing.getSnapshot??(()=>noBriefing)),refreshing=useSyncExternalStore(briefing?.refreshing.subscribe??idle,briefing?.refreshing.getSnapshot??(()=>notRefreshing));
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer)},[]);
 // The morning brief, since removed, kept a date in this browser.
 useEffect(()=>{try{localStorage.removeItem('pcc.home.brief.v1');}catch{/* nothing is kept */}},[]);
 useEffect(()=>{if(!port)return;port.load();return()=>port.cancel()},[port]);
 useEffect(()=>{if(!briefing)return;briefing.open();return()=>briefing.briefing.cancel()},[briefing]);
 const {data:summary,pending,failure}=reading,settled=!port||!pending;
 // The refresh waits for the planner summary, so the two never compete.
 useNewsRefresh(briefing,settled,news.pending);
 // A check the owner asked for says so; the page's own checks stay silent.
 const [asked,setAsked]=useState(false);
 useEffect(()=>{if(!pending)setAsked(false);},[pending]);
 const reload=useCallback(()=>port?.load(),[port]);
 const expired=summary!==null&&indiaDateKey(Date.parse(summary.observedAt))!==indiaDateKey(now);
 const data=expired?null:summary;
 // Ticks need the revisions of the newer reply; an older one is still shown, without them.
 const changes=useTaskActions(port?.tasks,reading,reload),tasks=data?.done?port?.tasks:undefined;
 const evening=useEvening(port?.evening),first=useFirstTask(evening?.memory.firsts[indiaDateKey(now)],tasks,data);
 const groups=data?dueGroups(data,changes.results,now,first):null,totals=data?dayTotals(data,changes.results,now):null,light=useClearedLight(totals?.cleared??false,changes.last);
 const troubled=useTroubled(reading),newsTroubled=useTroubled(news);
 const lines=plannerLines(reading,{expired,troubled,asOf:summary?formatPlannerTime(summary.observedAt):''});
 const sky=skyAt(now),next=data?[...data.today.items,...data.upcoming.items].find(item=>Date.parse(item.due)>now):undefined;
 const today=indiaDateKey(now),greeting=greetingAt(now)+(displayName?', '+displayName:'')+'.';
 // The card shows the first three.
 const festivals=useMemo(()=>news.data?upcomingFestivals(news.data,Date.parse(today+'T12:00:00+05:30'),7):[],[news.data,today]);
 const events=useCalendar(calendar),billsLine=useBillsLine(bills,settled);
 // The week fills in once, when the planner, festivals and calendar have all answered. After
 // the planner has, a slower one is waited for only briefly.
 const checking=data===null&&pending&&!lines.card,partial=news.data===null&&news.pending&&!newsTroubled||events.state==='loading';
 const late=useWorthSaying(!partial,false,checking?null:QUIET_MS),weekWaiting=port!==undefined&&(checking||partial&&!late);
 const week=weekWaiting?weekAhead(null,[],now):weekAhead(data,news.data?.calendar.data??[],now,events.data?.events,data?finishedToday(data,changes.results,now):[]);
 const complete=(!briefing||news.data?.calendar.data!=null)&&(events.state==='none'||events.state==='ready');
 const showWeek=port!==undefined||(news.data?.calendar.data??[]).some(festival=>festival.date>=today)||week.days.some(day=>day.events.length>0);
 // Calendar events and the bills line join the planner column later, so it holds its height for them too.
 const holding=data===null||events.state==='loading'||billsLine.waiting,finished=!holding&&!pending&&!failure;
 const column=useSteadyHeight<HTMLDivElement>('planner',holding,finished),card=useSteadyHeight('today',holding,finished);
 // Two columns end the second one with the festivals and the apps; one column keeps them after News.
 const wide=useSyncExternalStore(onColumns,twoColumns),festivalCard=briefing&&(festivals.length>0||news.pending&&news.data===null)&&<div className="home-column home-festival-column"><Festivals festivals={festivals.slice(0,3)} now={now} image={festivalImage} pending={news.pending}/></div>;
 const side=Boolean(weather||showWeek||wide&&festivalCard),apps=shortcuts&&<Shortcuts port={shortcuts} quiet={settled&&!news.pending}/>;
 return <section className="home-overview" aria-label="Dashboard overview" data-overview={!port?'not-connected':pending?'loading':!data?'unavailable':failure?'stale':'ready'}>
  <div className="home-greeting" data-sky={style==='calm'?'calm':'living'} data-phase={sky.phase}>{style!=='calm'&&<SkyScene now={now} still={style==='still'} weather={forecast} onPreview={preview.set}/>}
   <div className="home-hello"><p>{dateFormatter.format(now)}</p><h2 style={{'--greeting-ems':greetingEms(greeting)} as CSSProperties}>{greeting}</h2>{port&&<p className="home-sentence">{data?<a href={todayHref}>{lines.banner}</a>:lines.banner||'\u00a0'}</p>}</div>
   <div className="home-aside">{next&&<a className="home-next" href={workspaceHref('productivity',{view:next.kind,id:next.id})!}><strong>Next</strong> {plainTitle(next.title)}, {isDateOnlyDeadline(next.due)&&indiaDateKey(Date.parse(next.due))===indiaDateKey(now)?'today':formatPlannerDeadline(next.due)}</a>}<HomeClock sky={sky} preview={preview}/></div>
  </div>
  <nav className="home-destinations" aria-label="Your destinations">{destinations.filter(item=>item.id!=='automation').map(item=>{const href=workspaceHref(item.id);return href?<a key={item.id} className="home-destination" href={href} title={item.description}><span><HomeIcon name={item.icon}/></span><strong>{item.title}</strong></a>:null;})}<a className="home-destination home-entertainment" href="https://taiyous-shared-core.pages.dev/" rel="noreferrer" referrerPolicy="no-referrer"><span><HomeIcon name="entertainment"/></span><strong>Entertainment</strong></a></nav>
  {(port||weather||showWeek||briefing)&&<div className="home-row">{port&&<div ref={column.ref} {...column.hold} className="home-column home-main"><section ref={card.ref} {...card.hold} className="home-panel home-today home-hit-panel" data-light={light} aria-label="What is due" aria-busy={checking&&!asked}><div className="home-card-heading"><h3><a className="home-stretch" href={todayHref}>What is due</a></h3></div>{!groups||!totals?pending?<Placeholder shape="today">{(lines.card||asked)&&<Note icon="planner" live>{lines.card||'Checking your planner…'}</Note>}</Placeholder>:<><Note icon="planner" live>{lines.card}</Note><button type="button" onClick={()=>{setAsked(true);port.load();}}>{failure?'Try again':'Refresh'}</button></>:<><small className={lines.stale?'home-stale':undefined} role="status">{lines.card}</small><DueList groups={groups} totals={totals} tasks={tasks} state={changes} now={now}/>{tasks&&<TaskNotice tasks={tasks} state={changes} cleared={totals.cleared}/>}{!pending&&failure&&<button type="button" onClick={port.load}>Try again</button>}</>}<BillsLine text={billsLine.text}/><TodayEvents view={events} now={now} href={workspaceHref('google-calendar')!}/>{quickAdd&&<QuickAddTask port={quickAdd} now={now} onSaved={reload}/>}</section>
  {port.evening&&evening&&<EveningPanel evening={port.evening} state={evening} changes={changes} data={data} events={events} now={now}/>}</div>}
   {side&&<div className="home-column home-side">{weather}
    {showWeek&&<WeekAhead week={week} line={weekLine(week,{waiting:weekWaiting,known:data!==null,pending,complete})} waiting={weekWaiting} known={data!==null} now={now} planner={port!==undefined} festivals={briefing!==undefined} none={date=>emptyDayLine(data,date,now,complete)} notice={calendarNotice(events)}/>}
    {wide&&festivalCard}{wide&&apps}</div>}
   {briefing&&<NewsBriefing port={briefing} reading={news} refreshing={refreshing} troubled={newsTroubled} now={now}/>}
   {!wide&&festivalCard}</div>}
  {!(wide&&side)&&apps}
 </section>;
}
