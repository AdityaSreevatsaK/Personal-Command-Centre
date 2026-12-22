import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {formatPlannerDeadline,formatPlannerInstant,formatPlannerTime,isDateOnlyDeadline} from '../productivity/planner-presentation';
import {workspaceHref} from './workspace-navigation';
import {prioritySentence,todayPrioritySummary} from './home-priorities';
import {clockLabel,greetingAt,moonLimb,moonPath,skyAt,stars,type SkyPhase,type SkyStyle} from './sky-model';
import {countdown,festivalDay,hasEligibleFeed,homeHeadlines,newsNotice,nextFestival} from './home-briefing';
import type {PublicNews} from './public-news';
import {failureReason,staleNotice,type Reading,type ResilientRead} from './resilient-read';
import {festivalDetail} from '../intelligence/festival-year-model';
import {indiaDateKey,type DailyPriorities as DailyOverviewData,type DeadlinePriority} from '../../../../../packages/shared-core/daily-overview';
export type DailyOverviewPort=ResilientRead<DailyOverviewData>;
export type Destination={id:string;title:string;description:string;icon:HomeIconName};
export type HomeIconName='menu'|'bell'|'settings'|'news'|'calendar'|'planner'|'wellness'|'applications'|'entertainment'|'finance'|'arrow'|'close'|'sun';
const paths:Record<HomeIconName,string>={menu:'M4 6h16M4 12h16M4 18h16',bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',news:'M4 3h16v18H4zM8 7h8M8 11h8M8 15h5',calendar:'M3 6h18v15H3zM7 3v6m10-6v6M3 11h18M8 15h3m2 0h3',planner:'M4 4h16v16H4zM8 9l2 2 5-5M8 16h8',wellness:'M3 12h4l2-6 4 12 3-6h5',applications:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',entertainment:'M3 5h18v14H3zM3 9h18M8 5v4m8-4v4M9 12l5 3-5 3z',finance:'M3 7h18v13H3zM3 7l3-4h12l3 4M8 13h8',arrow:'M5 12h14m-6-6 6 6-6 6',close:'M6 6l12 12M18 6 6 18',sun:'M12 3v2m0 14v2M3 12h2m14 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10'};
export function HomeIcon({name}:{name:HomeIconName}){return <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;}
const dateFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',weekday:'long',day:'numeric',month:'long',year:'numeric'});
function PriorityRow({item,observedAt}:{item:DeadlinePriority;observedAt:string}){
 const overdue=item.due!==null&&Date.parse(item.due)<Date.parse(observedAt);
 return <li className="home-priority-row"><span className="home-priority-mark" data-priority={item.priority}/><span><strong>{item.title}</strong><small>{item.kind==='task'?'Task':'Goal'}{item.priority==='high'?' · High priority':''}</small></span><time data-overdue={overdue}>{item.due===null?'No deadline':overdue?'Overdue · '+formatPlannerDeadline(item.due):formatPlannerDeadline(item.due)}</time></li>;
}
// One scenery file per phase. The drawn hills stay until it has loaded, or if it never does.
function Scenery({phase}:{phase:SkyPhase}){
 const [loaded,setLoaded]=useState(false);
 return <div className="sky-land" data-loaded={loaded}><svg viewBox="0 0 1200 160" preserveAspectRatio="none"><path d="M0 95C160 30 270 85 410 62S690 18 830 66 1080 50 1200 78V160H0Z"/><path d="M0 130C200 80 330 125 520 104S880 78 1200 122V160H0Z"/></svg><img src={'/assets/pcc-scene-'+phase+'.webp'} alt="" decoding="async" onLoad={()=>setLoaded(true)} onError={()=>setLoaded(false)}/></div>;
}
// The full disc is one image; a softened mask leaves the lit part, and earthshine the rest.
function Moon({phase}:{phase:number}){
 return <svg className="sky-moon" viewBox="-32 -32 64 64"><defs><filter id="sky-terminator" x="-40" y="-40" width="80" height="80" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="1.3"/></filter><mask id="sky-lit" x="-40" y="-40" width="80" height="80" maskUnits="userSpaceOnUse"><g filter="url(#sky-terminator)"><path d={moonPath(phase)} fill="#fff"/><path d={moonLimb(phase)} fill="none" stroke="#fff" strokeWidth="7"/></g></mask></defs>
  <circle className="sky-moon-dark" r="29.7"/><image className="sky-earthshine" href="/assets/pcc-moon.webp" x="-30" y="-30" width="60" height="60"/><g mask="url(#sky-lit)"><circle className="sky-moon-plain" r="29.4"/><image href="/assets/pcc-moon.webp" x="-30" y="-30" width="60" height="60"/></g></svg>;
}
function Stars(){return <>{stars.map((group,index)=><svg key={index} className="sky-stars" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMin slice">{group.map(([x,y,r,o])=><circle key={x+':'+y} cx={x} cy={y} r={r} opacity={o}/>)}</svg>)}</>;}
// Decorative only: the greeting, clock and sun time are ordinary text beside it.
function SkyScene({sky}:{sky:ReturnType<typeof skyAt>}){
 return <div className="sky-scene" aria-hidden="true">{sky.phase!=='day'&&<Stars/>}<div className="sky-track"><svg className="sky-arc" viewBox="0 0 1000 300" preserveAspectRatio="none"><path d="M0 300Q500 -210 1000 300" vectorEffect="non-scaling-stroke"/></svg><div className="sky-body" style={{left:sky.left+'%',top:sky.top+'%'}}>{sky.phase==='night'?<Moon phase={sky.moon}/>:<div className="sky-sun"/>}</div></div><Scenery key={sky.phase} phase={sky.phase}/></div>;
}
// Loading, failed and empty states share one quiet layout.
function Note({icon,busy=false,live=false,children}:{icon:HomeIconName;busy?:boolean;live?:boolean;children:React.ReactNode}){return <div className="home-note" data-busy={busy}><span className="home-note-icon"><HomeIcon name={icon}/></span><p role={live?'status':undefined}>{children}</p></div>;}
const petals=[0,45,90,135,180,225,270,315];
function Rangoli(){return <svg className="home-rangoli" aria-hidden="true" viewBox="-100 -100 200 200">{petals.map(turn=><g key={turn} transform={'rotate('+turn+')'}><path d="M0 -24C16 -44 16 -62 0 -84C-16 -62 -16 -44 0 -24Z"/><path d="M0 -36C7 -48 7 -58 0 -70C-7 -58 -7 -48 0 -36Z"/><path d="M0 -44C11 -56 11 -68 0 -80C-11 -68 -11 -56 0 -44Z" transform="rotate(22.5)"/><circle cy="-92" r="2.4"/><circle cy="-88" r="1.6" transform="rotate(22.5)"/></g>)}<circle r="22"/><circle r="13"/></svg>;}
// The refresh waits for the planner summary, so the two never compete.
function BriefingCards({port,now,settled}:{port:PublicNews;now:number;settled:boolean}){
 const reading=useSyncExternalStore(port.briefing.subscribe,port.briefing.getSnapshot),refreshing=useSyncExternalStore(port.refreshing.subscribe,port.refreshing.getSnapshot);
 const {data:view,pending,failure}=reading;
 useEffect(()=>{port.open();return()=>port.briefing.cancel()},[port]);
 useEffect(()=>{if(settled&&!pending)port.refreshIfEmpty()},[port,settled,pending]);
 const news=view?homeHeadlines(view,now):null,next=view?nextFestival(view,now):null;
 const lagging=view&&failure?(pending?'Still trying to update…':'Couldn’t update: '+failureReason(failure)+'. Showing what was loaded earlier.'):null;
 const story=(h:NonNullable<typeof news>['lead'])=><a href={h.url} target="_blank" rel="noopener noreferrer">{h.title}</a>;
 return <div className="home-column" data-briefing={pending?'loading':failure?'unavailable':'ready'}>
  <section className="home-panel home-news" aria-label="News briefing"><div className="home-card-heading"><h3>News briefing</h3>{news&&<small>{news.state==='current'?'Updated ':'Older stories · updated '}{formatPlannerInstant(news.observedAt)}</small>}</div>
   {!view?<Note icon="news" busy={pending} live>{pending?(failure?'Still trying to load news and festivals…':'Loading saved headlines…'):'News and festivals couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.'}</Note>:lagging&&<p className="home-stale" role="status">{lagging}</p>}
   {!pending&&failure&&<button type="button" onClick={port.briefing.load}>Try again</button>}
   {view&&!news&&<><Note icon="news" busy={refreshing.running} live>{newsNotice(view,refreshing,now)}</Note>{!pending&&!failure&&!refreshing.running&&hasEligibleFeed(view,now)&&<button type="button" onClick={port.refresh}>Fetch headlines</button>}</>}
   {news&&<><p className="home-lead">{story(news.lead)}</p><small>{news.lead.publisher} · {news.lead.date}</small>{news.more.length>0&&<ul>{news.more.map(h=><li key={h.id}>{story(h)}<small>{h.publisher}</small></li>)}</ul>}</>}</section>
  {next&&<section className="home-panel home-festival" aria-label="Next festival"><Rangoli/><h3>Next festival</h3><p className="home-festival-name">{next.festival.title}</p><p className="home-festival-date"><time dateTime={next.festival.date}>{festivalDay(next.festival.date,now)}</time></p><p className="home-countdown">{countdown(next.days)}</p><p className="home-festival-detail">{festivalDetail(next.festival)[1]}</p><small>{next.sameDay.length>0?'Also '+next.sameDay.join(', ')+' · ':''}Regional dates can vary</small></section>}
 </div>;
}
const notConnected:Reading<DailyOverviewData>=Object.freeze({data:null,pending:false,failure:null}),idle=()=>()=>{},none=()=>notConnected;
export function DailyOverview({port,briefing,sky:style='living',destinations,displayName}:{displayName?:string|undefined;port?:DailyOverviewPort|undefined;briefing?:PublicNews|undefined;sky?:SkyStyle;destinations:readonly Destination[]}){
 const [now,setNow]=useState(Date.now),reading=useSyncExternalStore(port?.subscribe??idle,port?.getSnapshot??none);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer)},[]);
 useEffect(()=>{if(!port)return;port.load();return()=>port.cancel()},[port]);
 const {data:summary,pending,failure}=reading;
 const expired=summary!==null&&indiaDateKey(Date.parse(summary.observedAt))!==indiaDateKey(now);
 const data=expired?null:summary;
 const priorities=todayPrioritySummary(data),stale=data?staleNotice(reading,formatPlannerTime(data.observedAt)):null;
 const absent=pending?(failure?'Still trying to reach your planner…':'Checking your planner…'):expired&&!failure?'Today has changed. Refresh to check current deadlines.':'Your planner summary couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.';
 const sky=skyAt(now),sentence=prioritySentence(data),next=data?[...data.today.items,...data.upcoming.items].find(item=>Date.parse(item.due)>now):undefined;
 return <section className="home-overview" aria-label="Dashboard overview" data-overview={!port?'not-connected':pending?'loading':!data?'unavailable':failure?'stale':'ready'}>
  <div className="home-greeting" data-sky={style} data-phase={sky.phase}>{style==='living'&&<SkyScene sky={sky}/>}
   <div className="home-hello"><p>{dateFormatter.format(now)}</p><h2>{greetingAt(now)}{displayName?', '+displayName:''}.</h2>{port&&<p className="home-sentence">{sentence===null?absent:data&&stale?sentence+' (as of '+formatPlannerTime(data.observedAt)+')':sentence}</p>}{next&&<p className="home-next"><strong>Next</strong> {next.title}, {isDateOnlyDeadline(next.due)&&indiaDateKey(Date.parse(next.due))===indiaDateKey(now)?'today':formatPlannerDeadline(next.due)}</p>}</div>
   <div className="home-clock"><strong>{clockLabel(sky.minute)}</strong><span>{sky.next.kind} in Bengaluru at {clockLabel(sky.next.minute)}</span></div>
  </div>
  <nav className="home-destinations" aria-label="Your destinations">{destinations.filter(item=>item.id!=='automation').map(item=>{const href=workspaceHref(item.id);return href?<a key={item.id} className="home-destination" href={href} title={item.description}><span><HomeIcon name={item.icon}/></span><strong>{item.title}</strong></a>:null;})}<a className="home-destination home-entertainment" href="https://taiyous-shared-core.pages.dev/" rel="noreferrer" referrerPolicy="no-referrer"><span><HomeIcon name="entertainment"/></span><strong>Entertainment</strong></a></nav>
  <div className="home-summary-grid" data-columns={port&&briefing?2:1}>{port&&<div className="home-column"><section className="home-panel home-today" aria-label="Today's priorities"><div className="home-card-heading"><h3>Today's priorities</h3>{priorities&&<p className="home-priority-counts"><span data-attention={priorities.overdue>0}><strong>{priorities.overdue}</strong> overdue</span><span><strong>{priorities.today}</strong> due today</span></p>}</div>{!data||!priorities?<><Note icon="planner" busy={pending} live>{absent}</Note>{!pending&&<button type="button" onClick={port.load}>{failure?'Try again':'Refresh'}</button>}</>:<><small className={stale?'home-stale':undefined} role="status">{stale??'Open tasks and goals · As of '+formatPlannerTime(data.observedAt)}</small>{!pending&&failure&&<button type="button" onClick={port.load}>Try again</button>}{priorities.items.length>0?<><ul>{priorities.items.map(item=><PriorityRow key={item.kind+':'+item.id} item={item} observedAt={data.observedAt}/>)}</ul>{priorities.hidden>0&&<p>{priorities.hidden} more {priorities.hidden===1?'deadline':'deadlines'} in your planner.</p>}</>:<Note icon="sun">No overdue or due-today open items.</Note>}</>}</section>
  <section className="home-panel" aria-label="Upcoming deadlines"><div className="home-card-heading"><h3>Upcoming deadlines</h3><small>Next 7 days</small></div>{!data?<Note icon="calendar" busy={pending}>{pending?'Checking deadlines…':'Deadlines can’t be checked right now.'}</Note>:data.upcoming.items.length?<><ul>{data.upcoming.items.map(item=><PriorityRow key={item.kind+':'+item.id} item={item} observedAt={data.observedAt}/>)}</ul>{data.upcoming.total>data.upcoming.items.length&&<p>{data.upcoming.total-data.upcoming.items.length} more in your planner.</p>}</>:<Note icon="calendar">No open deadlines in the next seven days.</Note>}</section>
  {data&&data.milestones.total>0&&<section className="home-panel home-milestones" aria-label="Next milestones"><div className="home-card-heading"><h3>Next milestones</h3><small>Goal deadlines, not milestone dates</small></div><ul>{data.milestones.items.map(milestone=><li className="home-priority-row" key={milestone.goalId}><span className="home-priority-mark"/><span><strong>{milestone.title}</strong><small>{milestone.goalTitle} · {milestone.remaining} unfinished</small></span><time>{formatPlannerDeadline(milestone.goalDue)}</time></li>)}</ul>{data.milestones.total>data.milestones.items.length&&<p>More dated goals in your planner.</p>}</section>}
  </div>}{briefing&&<BriefingCards port={briefing} now={now} settled={!port||!pending}/>}</div>
 </section>;
}
