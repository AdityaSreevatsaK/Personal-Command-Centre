import React,{useCallback,useEffect,useState,useSyncExternalStore,type CSSProperties,type ReactNode} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {formatPlannerDeadline,formatPlannerTime,isDateOnlyDeadline} from '../productivity/planner-presentation';
import type {QuickAdd} from '../productivity/quick-add';
import type {Festival,View} from '../intelligence/public-intelligence-model';
import {workspaceHref} from './workspace-navigation';
import {dayTurn,plannerLines,type HomeSummary} from './home-priorities';
import {dayTotals,dueGroups} from './home-day';
import {DueTabs,DueTiles,TaskNotice,useClearedLight,useFirstTask,useTaskActions,type DueDay} from './PriorityTasks';
import type {TaskActions} from '../productivity/task-actions';
import {EveningPanel,useEvening} from './EveningClose';
import {dayClosed,type EveningClose} from './evening-close';
import type {ClosingSteps} from './closing-steps';
import {greetingAt,greetingEms,skyAt,type SkyStyle} from './sky-model';
import {useHomeFestivals} from './home-festivals';
import type {HomeShortcuts} from './home-shortcuts';
import {useSteadyHeight,useTroubled} from './home-loading';
import {calendarNotice} from '../calendar/CalendarViews';
import {useCalendar,type CalendarClient} from '../calendar/calendar-client';
import {BillsLine,useBillsLine} from '../bills/BillsLine';
import type {Bills} from '../bills/bills-client';
import {HomeIcon,type HomeIconName} from './HomeIcon';
import {HomeClock,HomeTithi,SkyScene} from './HomeSky';
import {Festivals,NewsBriefing,Note,Placeholder,QuickAddTask,Shortcuts} from './HomeCards';
import type {WeatherClient} from '../weather/weather-client';
import type {NewsRefresh,PublicNews} from './public-news';
import {useNewsRefresh} from './use-news-refresh';
import {useNow} from '../../core/use-today';
import {useWorthSaying} from '../../core/use-worth-saying';
import {createStore,type Reading,type ResilientRead} from './resilient-read';
import {indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
export type DailyOverviewPort=ResilientRead<HomeSummary>&Readonly<{tasks?:TaskActions;evening?:EveningClose;steps?:ClosingSteps}>;
export type Destination={id:string;title:string;description:string;icon:HomeIconName};
// The pages the bar names, in this order. Every other page is in the menu that More opens.
const BAR=['productivity','google-calendar','notes','bills','outings','health','prompts','learning'];
// Optional: the festival card has a complete layout without a picture.
export type FestivalPicture=(festival:Festival)=>string|null;
// Events and festival names stand among the tasks, so the list waits this long for them at most.
const LIST_WAIT_MS=1000;
const todayHref=workspaceHref('productivity',{view:'today'})!;
const dateFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const notConnected:Reading<HomeSummary>=Object.freeze({data:null,pending:false,failure:null}),noBriefing:Reading<View>=Object.freeze({data:null,pending:false,failure:null}),notRefreshing:NewsRefresh=Object.freeze({running:false,automatic:false,result:null});
const idle=()=>()=>{};
// Reads the planner summary when the page opens, and once more on each new day that finds it open.
// `day` is the day that the rest of the page may be read for. It is null after midnight until the summary is asked for.
function useSummary(port:DailyOverviewPort|undefined,now:number):Readonly<{reading:Reading<HomeSummary>;expired:boolean;day:string|null}>{
 const kept=useSyncExternalStore(port?.subscribe??idle,port?.getSnapshot??(()=>notConnected)),today=indiaDateKey(now);
 const [asked,setAsked]=useState(today),[spread]=useState(Math.random),{expired,turning,wait}=dayTurn(kept.data,asked,now,spread);
 // Without a connection nothing is asked: the page says that the summary is missing, and coming back online looks again.
 const waiting=turning&&navigator.onLine;
 useEffect(()=>{if(!port)return;port.load();return()=>port.cancel()},[port]);
 useEffect(()=>{
  if(!port||!waiting)return;
  // A page hidden by now asks when it is seen again, because `now` moves on then.
  const timer=setTimeout(()=>{if(document.visibilityState!=='visible')return;setAsked(indiaDateKey(Date.now()));port.load();},wait);
  return()=>clearTimeout(timer);
 },[port,waiting,now]);
 // Until it is asked for, the missing summary is like one still on its way, and yesterday's failure is over.
 return {reading:waiting?{data:kept.data,pending:true,failure:null}:kept,expired,day:turning?null:today};
}
// The same width as the two columns in workspace-home.css.
const columnQuery=()=>matchMedia('(min-width:1061px)'),twoColumns=()=>columnQuery().matches,onColumns=(changed:()=>void)=>{const query=columnQuery();query.addEventListener('change',changed);return()=>query.removeEventListener('change',changed);};
export function DailyOverview({port,briefing,quickAdd,shortcuts,weather,festivalImage,sky:style='living',destinations,more,menuOpen,displayName,calendar,forecast,bills}:{more:()=>void;menuOpen:boolean;bills?:Bills|undefined;forecast?:WeatherClient|undefined;calendar?:CalendarClient|undefined;displayName?:string|undefined;port?:DailyOverviewPort|undefined;briefing?:PublicNews|undefined;quickAdd?:QuickAdd|undefined;shortcuts?:HomeShortcuts|undefined;weather?:ReactNode;festivalImage?:FestivalPicture|undefined;sky?:SkyStyle;destinations:readonly Destination[]}){
 const now=useNow(),[preview]=useState(()=>createStore<number|null>(null)),{reading,expired,day:readFor}=useSummary(port,now);
 const news=useSyncExternalStore(briefing?.briefing.subscribe??idle,briefing?.briefing.getSnapshot??(()=>noBriefing)),refreshing=useSyncExternalStore(briefing?.refreshing.subscribe??idle,briefing?.refreshing.getSnapshot??(()=>notRefreshing));
 // The morning brief, since removed, kept a date in this browser.
 useEffect(()=>{try{localStorage.removeItem('pcc.home.brief.v1');}catch{/* nothing is kept */}},[]);
 useEffect(()=>{if(!briefing)return;briefing.open();return()=>briefing.briefing.cancel()},[briefing]);
 const {data:summary,pending,failure}=reading,settled=!port||!pending;
 // The refresh waits for the planner summary, so the two never compete.
 useNewsRefresh(briefing,settled,news.pending);
 // A check the owner asked for says so; the page's own checks stay silent.
 const [asked,setAsked]=useState(false);
 useEffect(()=>{if(!pending)setAsked(false);},[pending]);
 const reload=useCallback(()=>port?.load(),[port]);
 const data=expired?null:summary;
 // Ticks need the revisions of the newer reply; an older one is still shown, without them.
 const changes=useTaskActions(port?.tasks,reading,reload),tasks=data?.done?port?.tasks:undefined;
 const evening=useEvening(port?.evening),closed=evening!==null&&dayClosed(evening.memory,now),first=useFirstTask(evening?.memory.firsts[indiaDateKey(now)],tasks,data);
 const totals=data?dayTotals(data,changes.results,now):null,light=useClearedLight(totals?.cleared??false,changes.last);
 const troubled=useTroubled(reading),newsTroubled=useTroubled(news);
 const lines=plannerLines(reading,{expired,troubled,asOf:summary?formatPlannerTime(summary.observedAt):''});
 const sky=skyAt(now),next=data?[...data.today.items,...data.upcoming.items].find(item=>Date.parse(item.due)>now):undefined;
 const today=indiaDateKey(now),greeting=greetingAt(now)+(displayName?', '+displayName:'')+'.';
 const festivals=useHomeFestivals(briefing,news.data,today);
 const events=useCalendar(calendar),billsLine=useBillsLine(bills,settled,readFor);
 // The list fills in once, when the planner, calendar and festivals have all answered, so that no
 // row moves under a finger. After the planner has, a slower one is waited for only briefly, and
 // a list already shown stays.
 const checking=data===null&&pending&&!lines.card,partial=news.data===null&&news.pending&&!newsTroubled||festivals.waiting||events.state==='loading';
 const late=useWorthSaying(!partial,false,checking?null:LIST_WAIT_MS),[listed,setListed]=useState(false),waiting=checking||partial&&!late&&!listed;
 useEffect(()=>{if(!waiting)setListed(true);},[waiting]);
 const groups=dueGroups(data,data?changes.results:[],now,first,{events:events.data?.events,festivals:festivals.rows}),notice=calendarNotice(events),unread=events.state==='loading';
 // Without a planner answer the calendar's events are still shown, under what is said about the planner.
 const [day,setDay]=useState<DueDay>('today'),eventsOnly=!data&&!waiting&&[groups.today,groups.tomorrow,groups.week].some(group=>group.rows.length>0),due={groups,totals:data&&totals,planner:port!==undefined,reading:unread,tasks,state:changes,now},list=(eventsOnly||data&&totals)&&(closed?<DueTiles {...due}/>:<DueTabs {...due} day={day} onDay={setDay}/>);
 // Calendar events and the bills line join the planner column later, so it holds its height for them too.
 // The next visit starts on Today, so only that tab's height is worth keeping. A closed day has its own.
 const holding=data===null||waiting||events.state==='loading'||billsLine.waiting,finished=!holding&&!pending&&!failure&&(closed||day==='today'),kept=closed?'-closed':'';
 const column=useSteadyHeight<HTMLDivElement>('planner'+kept,holding,finished),card=useSteadyHeight('today'+kept,holding,finished);
 // Two columns end the second one with the festivals and the apps; one column keeps them after News.
 const wide=useSyncExternalStore(onColumns,twoColumns),festivalCard=briefing&&(festivals.upcoming.length>0||festivals.allHidden||festivals.waiting||news.pending&&news.data===null)&&<div className="home-column home-festival-column"><Festivals festivals={festivals.upcoming} now={now} image={festivalImage} pending={news.pending||festivals.waiting} allHidden={festivals.allHidden}/></div>;
 const side=Boolean(weather||wide&&festivalCard),apps=shortcuts&&<Shortcuts port={shortcuts} quiet={settled&&!news.pending}/>;
 return <section className="home-overview" aria-label="Dashboard overview" data-overview={!port?'not-connected':pending?'loading':!data?'unavailable':failure?'stale':'ready'}>
  <div className="home-greeting" data-sky={style==='calm'?'calm':'living'} data-phase={sky.phase}>{style!=='calm'&&<SkyScene now={now} still={style==='still'} weather={forecast} onPreview={preview.set}/>}
   <div className="home-hello"><p>{dateFormatter.format(now)}</p><h2 style={{'--greeting-ems':greetingEms(greeting)} as CSSProperties}>{greeting}</h2>{port&&<p className="home-sentence">{data?<a href={todayHref}>{lines.banner}</a>:lines.banner||'\u00a0'}</p>}</div>
   <div className="home-aside">{next&&<a className="home-next" href={workspaceHref('productivity',{view:next.kind,id:next.id})!}><strong>Next</strong> {plainTitle(next.title)}, {isDateOnlyDeadline(next.due)&&indiaDateKey(Date.parse(next.due))===indiaDateKey(now)?'today':formatPlannerDeadline(next.due)}</a>}<HomeClock sky={sky} preview={preview}/></div>
   <HomeTithi now={now}/>
  </div>
  <nav className="home-destinations" aria-label="Your destinations">{BAR.flatMap(id=>destinations.filter(item=>item.id===id)).map(item=><a key={item.id} className="home-destination" href={workspaceHref(item.id)!} title={item.description}><span><HomeIcon name={item.icon}/></span><strong>{item.title}</strong></a>)}<button type="button" className="home-destination home-more" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={more}><span><HomeIcon name="menu"/></span><strong>More</strong></button></nav>
  {(port||weather||eventsOnly||notice||briefing)&&<div className="home-row">{port?<div ref={column.ref} {...column.hold} className="home-column home-main"><section ref={card.ref} {...card.hold} className="home-panel home-today home-hit-panel" data-light={light} aria-label="What’s due?" aria-busy={waiting&&!asked}><div className="home-card-heading"><h3><a className="home-stretch" href={todayHref}>What’s due?</a></h3></div>{!data||!totals||waiting?pending||waiting?<Placeholder shape="today">{!data&&(lines.card||asked)&&<Note icon="planner" live>{lines.card||'Checking your planner…'}</Note>}</Placeholder>:<><Note icon="planner" live>{lines.card}</Note><button type="button" onClick={()=>{setAsked(true);port.load();}}>Try again</button></>:<><small className={lines.stale?'home-stale':undefined} role="status">{lines.card}</small>{list}{tasks&&<TaskNotice tasks={tasks} state={changes} cleared={totals.cleared}/>}{!pending&&failure&&<button type="button" onClick={port.load}>Try again</button>}</>}{eventsOnly&&list}{!waiting&&(notice||unread)&&<p className="calendar-notice" role="status">{notice??'Your calendar is still being read, so its events aren’t shown yet.'}</p>}<BillsLine text={billsLine.text}/>{quickAdd&&<QuickAddTask port={quickAdd} now={now} usual={closed?'tomorrow':'none'} onSaved={reload}/>}</section>
  {port.evening&&evening&&<EveningPanel steps={port.steps} evening={port.evening} state={evening} changes={changes} data={data} events={events} now={now}/>}</div>
  :(eventsOnly||notice)&&<div className="home-column home-main"><section className="home-panel home-today" aria-label="On your calendar"><div className="home-card-heading"><h3><a href={workspaceHref('google-calendar')!}>On your calendar</a></h3></div>{list}{notice&&<p className="calendar-notice" role="status">{notice}</p>}</section></div>}
   {side&&<div className="home-column home-side">{weather}
    {wide&&festivalCard}{wide&&apps}</div>}
   {briefing&&<NewsBriefing port={briefing} reading={news} refreshing={refreshing} troubled={newsTroubled} now={now}/>}
   {!wide&&festivalCard}</div>}
  {!(wide&&side)&&apps}
 </section>;
}
