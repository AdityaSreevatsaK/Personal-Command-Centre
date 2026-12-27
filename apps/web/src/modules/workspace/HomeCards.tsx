import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {formatPlannerInstant,formatPlannerTime,isDateOnlyDeadline} from '../productivity/planner-presentation';
import {plannerToday} from '../productivity/planner-fields';
import {quickAddCommand,type QuickAdd,type QuickAddDue} from '../productivity/quick-add';
import {typedTaskCommand} from '../productivity/typed-task';
import {QuickAddStatus} from '../productivity/QuickAddStatus';
import {LAPSED,TypedDate,useTypedTask} from '../productivity/TypedDate';
import {festivalDetail} from '../intelligence/festival-year-model';
import {FestivalNames} from '../intelligence/FestivalNames';
import {NewsImage} from '../intelligence/NewsImage';
import {LABELS,type Category,type Festival,type Headline,type View} from '../intelligence/public-intelligence-model';
import {awaitingHeadlines,countdown,festivalDay,hasEligibleFeed,homeHeadlines,newsLines,type UpcomingFestival} from './home-briefing';
import {QUIET_MS,useSteadyHeight,useTroubled} from './home-loading';
import {firstShortcuts,type HomeShortcuts} from './home-shortcuts';
import {TileIcon,useSharedIcons} from '../gateway/LinkIcons';
import type {Week,WeekDay} from './home-week';
import {eventTime} from '../calendar/CalendarViews';
import {HomeIcon,type HomeIconName} from './HomeIcon';
import type {NewsRefresh,PublicNews} from './public-news';
import {failureReason,type Reading} from './resilient-read';
import {workspaceHref} from './workspace-navigation';
import {useWorthSaying} from '../../core/use-worth-saying';
import './home-loading.css';
// Failed, slow and empty states share one quiet layout.
export function Note({icon,live=false,children}:{icon:HomeIconName;live?:boolean;children:React.ReactNode}){return <div className="home-note"><span className="home-note-icon"><HomeIcon name={icon}/></span><p role={live?'status':undefined}>{children}</p></div>;}
const Loading=()=><span className="home-hidden">Loading</span>;
// A still block of about the final size. A note goes inside it, so showing one moves nothing.
export function Placeholder({shape,children}:{shape:'today'|'news'|'pulls'|'apps';children?:React.ReactNode}){return <div className="home-wait" data-shape={shape}>{children||<Loading/>}</div>;}
// Same-origin pictures only. A missing or broken one leaves the text layout.
function Picture({src,className}:{src:string|null|undefined;className:string}){
 const [broken,setBroken]=useState<string|null>(null),[decoded,setDecoded]=useState<string|null>(null);
 return src&&broken!==src?<img className={className} src={src} alt="" loading="lazy" decoding="async" data-loaded={decoded===src} onLoad={event=>{const done=()=>setDecoded(src);event.currentTarget.decode().then(done,done);}} onError={()=>setBroken(src)}/>:null;
}
const petals=[0,45,90,135,180,225,270,315];
function Rangoli(){return <svg className="home-rangoli" aria-hidden="true" viewBox="-100 -100 200 200">{petals.map(turn=><g key={turn} transform={'rotate('+turn+')'}><path d="M0 -24C16 -44 16 -62 0 -84C-16 -62 -16 -44 0 -24Z"/><path d="M0 -36C7 -48 7 -58 0 -70C-7 -58 -7 -48 0 -36Z"/><path d="M0 -44C11 -56 11 -68 0 -80C-11 -68 -11 -56 0 -44Z" transform="rotate(22.5)"/><circle cy="-92" r="2.4"/><circle cy="-88" r="1.6" transform="rotate(22.5)"/></g>)}<circle r="22"/><circle r="13"/></svg>;}
const dayPart=(options:Intl.DateTimeFormatOptions)=>{const format=new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'});return (date:string)=>format.format(new Date(date+'T00:00:00Z'));};
const weekday=dayPart({weekday:'short'}),dayNumber=dayPart({day:'numeric'}),month=dayPart({month:'short'}),spoken=dayPart({weekday:'long',day:'numeric',month:'long'});

const dueChoices=[['today','Today'],['tomorrow','Tomorrow'],['pick','Pick a date']] as const;
export function QuickAddTask({port,now,onSaved}:{port:QuickAdd;now:number;onSaved:()=>void}){
 const state=useSyncExternalStore(port.subscribe,port.getSnapshot),{phase,saved}=state;
 const typed=useTypedTask(),{text:title,task}=typed,[choice,setChoice]=useState<QuickAddDue>('none'),[picked,setPicked]=useState('');
 const field=useRef<HTMLInputElement>(null),seen=useRef(saved),sent=useRef(false);
 // The search box saves through the same port, so only what was sent from here is cleared.
 useEffect(()=>{if(phase==='refused')sent.current=false;},[phase]);
 useEffect(()=>{if(seen.current===saved)return;seen.current=saved;onSaved();if(!sent.current)return;sent.current=false;typed.type('');setChoice('none');setPicked('');field.current?.focus();},[saved,onSaved,typed.type]);
 const locked=phase==='saving'||phase==='checking'||phase==='unconfirmed';
 const command=(at:number)=>task.when?typedTaskCommand(task,at):quickAddCommand(title,choice,picked,at),ready=task.when?task.title!=='':command(now)!==null;
 return <form className="home-quick" aria-label="Quick add task" onSubmit={event=>{event.preventDefault();if(locked)return;
  // The page clock can lag after sleep, so "today" is worked out again when it is sent.
  const at=Date.now(),fresh=command(at);if(fresh){sent.current=true;port.submit(fresh);}
  else if(task.when)typed.readAgain();}}>
  <div className="home-quick-row"><span className="home-quick-mark"><HomeIcon name="plus"/></span><input ref={field} aria-label="New task" placeholder="Add a task" maxLength={200} autoComplete="off" value={title} readOnly={locked} onChange={event=>typed.type(event.target.value)}/><button type="submit" className="home-quick-add" disabled={!ready||locked}>{phase==='saving'?'Adding…':'Add'}</button></div>
  <div className="home-quick-due" role="group" aria-label="Due date, optional"><TypedDate typed={typed} locked={locked} chosen={()=>field.current?.focus()}/>{task.when?<span className="typed-preview">{task.title?<>Adds “{task.title}”.</>:'Add a few words to name the task.'}{task.note?' '+task.note:''}</span>:<>{dueChoices.map(([id,label])=><button key={id} type="button" aria-pressed={choice===id} disabled={locked} onClick={()=>setChoice(choice===id?'none':id)}>{label}</button>)}{choice==='pick'&&<input type="date" aria-label="Due date" min={plannerToday(now)} max="2099-12-31" value={picked} disabled={locked} onChange={event=>setPicked(event.target.value)}/>}{task.note&&<span className="typed-preview">{task.note}</span>}</>}</div>
  {typed.lapsed&&<p className="home-quick-status" role="alert">{LAPSED}</p>}
  <QuickAddStatus port={port}/>
 </form>;
}

const counted=(count:number,word:string)=>count>0?[count+' '+word+(count===1?'':'s')]:[];
// What a pill hides, for its mark and for screen readers.
const dayCount=(day:WeekDay)=>[...counted(day.festivals.length+day.events.length,'event'),...counted(day.items.length,'deadline')].join(', ');
// One day at a time is a long bar with everything it holds. The other six are pills below it that
// take its place when pressed. The choice lasts until the page is left; Today is open to begin with.
// Only the title opens the Calendar page. A task or festival still opens itself.
// The seven days are known at once, so they are their own placeholder.
export function WeekAhead({week,line,waiting,known,now,planner,festivals,none,notice}:{week:Week;line:string;waiting:boolean;known:boolean;now:number;planner:boolean;festivals:boolean;none:(date:string)=>string;notice?:string|null}){
 const today=plannerToday(now),[chosen,setChosen]=useState<string|null>(null),list=useRef<HTMLOListElement>(null);
 // A chosen day that has passed is no longer in the week, which then opens on Today again.
 const open=week.days.find(day=>day.date===chosen)?.date??today,days=[...week.days].sort((a,b)=>Number(b.date===open)-Number(a.date===open));
 // The height kept for the next visit is Today's, which is how that visit starts.
 const {ref,hold}=useSteadyHeight('week',waiting||!known,known&&!waiting&&open===today);
 // The pressed pill moves to the front of the list, and a moved element can lose the focus.
 useEffect(()=>{if(chosen)list.current?.querySelector('button')?.focus();},[chosen]);
 return <section ref={ref} {...hold} className="home-panel home-week" aria-label="Week ahead" aria-busy={waiting}><div className="home-card-heading"><h3><a href={workspaceHref('google-calendar')!}>Week ahead</a></h3>{line?<small>{line}</small>:<Loading/>}</div>
  <ol ref={list} data-moved={chosen!==null}>{days.map(day=>{const isOpen=day.date===open,count=dayCount(day);return <li key={day.date} data-open={isOpen} data-today={day.date===today} data-weekend={['Sat','Sun'].includes(weekday(day.date))} data-empty={count===''}>
   <button type="button" className="home-week-day" aria-expanded={isOpen} aria-disabled={isOpen} aria-current={day.date===today?'date':undefined} onClick={()=>{if(!isOpen)setChosen(day.date);}}><span className="home-week-name" aria-hidden="true">{day.date===today?'Today':weekday(day.date)}</span><span className="home-week-number" aria-hidden="true">{dayNumber(day.date)}</span><time className="home-hidden" dateTime={day.date}>{spoken(day.date)}</time>{count&&<><span className="home-hidden">, {count}</span>{!isOpen&&<span className="home-week-mark" data-festival={day.festivals.length>0} aria-hidden="true"/>}</>}</button>
   {isOpen&&(count?<ul>{day.festivals.map(festival=><li key={festival.id} className="home-week-festival home-hit">{festivals?<a className="home-stretch" href={workspaceHref('calendar',{view:'day',date:festival.date})!}><FestivalNames names={[festival.title]}/></a>:<FestivalNames names={[festival.title]}/>}</li>)}{day.events.map((event,index)=><li key={'event:'+index} className="home-week-event"><span>{event.title}</span>{!event.allDay&&<time dateTime={event.start}>{eventTime(event,day.date)}</time>}</li>)}{day.items.map(item=><li key={item.kind+':'+item.id} className="home-hit" data-priority={item.priority} data-upcoming={item.upcoming} data-done={item.done}><span>{planner?<a className="home-stretch" href={workspaceHref('productivity',{view:item.kind,id:item.id})!}>{plainTitle(item.title)}</a>:plainTitle(item.title)}{item.repeat&&<><span aria-hidden="true"> ↻</span><span className="home-hidden">{item.upcoming?' Upcoming repeat':' Repeating task'}</span></>}</span>{!isDateOnlyDeadline(item.due)&&<time dateTime={item.due}>{formatPlannerTime(item.due).replace(/ IST$/,'').replace(/^0/,'')}</time>}{item.done?<span className="home-hidden">Done</span>:item.priority==='high'&&<span className="home-hidden">High priority</span>}</li>)}</ul>:!waiting&&<p>{none(day.date)}</p>)}
  </li>;})}</ol>{/* Today's priorities already announces the same notice. */}{notice&&<p className="calendar-notice" role={planner?undefined:'status'}>{notice}</p>}</section>;
}

// The first festival leads with its picture, or with the drawn rangoli without one.
export function Festivals({festivals,now,image,pending}:{festivals:readonly UpcomingFestival[];now:number;image?:((festival:Festival)=>string|null)|undefined;pending:boolean}){
 const next=festivals[0],{ref,hold}=useSteadyHeight('festivals',!next&&pending,next!==undefined&&!pending);
 if(!next)return pending?<div {...hold} className="home-panel home-festivals home-festivals-wait" aria-hidden="true"/>:null;
 const picture=image?.(next.festival)??null;
 return <section ref={ref} className="home-panel home-festivals" aria-label="Upcoming festivals"><div className="home-festival home-hit" data-picture={picture!==null}>{picture?<Picture className="home-festival-picture" src={picture}/>:<Rangoli/>}
   <div className="home-festival-text"><h3>{next.days===0?'Today is':'Next festival'}</h3><p className="home-festival-name"><a className="home-stretch" href={workspaceHref('calendar',{view:'day',date:next.festival.date})!}><FestivalNames names={[next.title]}/></a></p><p className="home-festival-date"><time dateTime={next.festival.date}>{festivalDay(next.festival.date,now)}</time></p><p className="home-countdown">{countdown(next.days)}</p><p className="home-festival-detail">{festivalDetail(next.festival)[1]}</p>{next.sameDay.length>0&&<small>Also <FestivalNames names={next.sameDay}/></small>}</div></div>
  {festivals.length>1&&<ul className="home-festival-more">{festivals.slice(1).map(({festival,title,days,sameDay})=><li key={festival.id} className="home-hit"><span className="home-date-tile" aria-hidden="true"><Picture className="home-date-picture" src={image?.(festival)}/><b>{dayNumber(festival.date)}</b>{month(festival.date)}</span><span><strong><a className="home-stretch" href={workspaceHref('calendar',{view:'day',date:festival.date})!}><FestivalNames names={[title]}/></a></strong><small>{festivalDay(festival.date,now)}{sameDay.length>0&&<> · also <FestivalNames names={sameDay}/></>}</small></span><small className="home-festival-days">{countdown(days)}</small></li>)}</ul>}
  <p className="home-festival-foot"><small>Regional dates can vary</small><a href={workspaceHref('calendar')!}>All festivals</a></p></section>;
}

export function NewsBriefing({port,reading,refreshing,troubled,now,foot}:{foot?:React.ReactNode;port:PublicNews;reading:Reading<View>;refreshing:NewsRefresh;troubled:boolean;now:number}){
 const {data:view,pending,failure}=reading,news=view?homeHeadlines(view,now):null;
 // The page's own first fetch is explained only if it takes long; one the owner asked for, at once.
 const slow=useWorthSaying(view===null||news!==null,view!==null&&!awaitingHeadlines(view,refreshing,now),refreshing.running&&!refreshing.automatic?0:QUIET_MS);
 const {waiting,note,stale}=newsLines(reading,refreshing,{troubled,slow},now),message=note&&<Note icon="news" live>{note}</Note>;
 const {ref,hold}=useSteadyHeight('news',waiting,news!==null&&!pending&&!failure);
 const link=(h:Headline)=><a className="home-stretch" href={h.url} target="_blank" rel="noopener noreferrer">{h.title}</a>;
 const desk=(category:Category)=><a href={workspaceHref('intelligence',{view:'desk',desk:category})!}>{LABELS[category]}</a>;
 return <section ref={ref} {...hold} className="home-panel home-news home-hit-panel" aria-label="News briefing" aria-busy={waiting&&!note} data-briefing={pending?'loading':failure?'unavailable':waiting?'loading':'ready'}><div className="home-card-heading"><h3><a className="home-stretch" href={workspaceHref('intelligence')!}>News briefing</a></h3>{news&&<small>{news.state==='current'?'Updated ':'Older stories · updated '}{formatPlannerInstant(news.observedAt)} · <a href={workspaceHref('intelligence')!}>All news</a></small>}</div>
  {waiting?<Placeholder shape="news">{message}</Placeholder>:message}
  {view&&note&&!pending&&!failure&&!refreshing.running&&hasEligibleFeed(view,now)&&<button type="button" onClick={port.refresh}>Fetch headlines</button>}
  {news&&!news.lead&&<Note icon="news">No major stories in the saved headlines. Everything else is on the News page.</Note>}
  {news?.lead&&<div className="home-stories" data-more={news.more.length>0}><article className="home-lead-story home-hit">{news.lead.image?<NewsImage key={news.lead.image} name={news.lead.image}/>:null}<p className="home-desk">{desk(news.lead.category)}</p><p className="home-lead">{link(news.lead)}</p><small>{news.lead.publisher} · {festivalDay(news.lead.date,now)}</small></article>
   {news.more.length>0&&<ul>{news.more.map(h=><li key={h.id} className="home-hit"><span><small className="home-desk">{desk(h.category)}</small>{link(h)}<small>{h.publisher}</small></span>{news.more.some(x=>x.image)?<NewsImage key={h.image} name={h.image}/>:null}</li>)}</ul>}</div>}
  {/* Below the stories, so a failed update never moves them. */}{stale&&<p className="home-stale" role="status">{stale}</p>}{!pending&&failure&&<button type="button" onClick={port.briefing.load}>Try again</button>}{foot}</section>;
}

// Icons wait for the names here and for the page's own summaries (`quiet`), so they delay neither.
// Until they have answered or failed a tile stays blank, so no letter is shown first and then replaced.
export function Shortcuts({port,quiet}:{port:HomeShortcuts;quiet:boolean}){
 const reading=useSyncExternalStore(port.subscribe,port.getSnapshot),{data,pending,failure}=reading,directory=data?.directory;
 const troubled=useTroubled(reading),waiting=!directory&&pending,{ref,hold}=useSteadyHeight('apps',!directory,directory!==undefined);
 const shared=useSharedIcons(port.icons,data?.scope??null,!pending&&quiet),icons=shared?.icons;
 useEffect(()=>{port.load();return()=>port.cancel()},[port]);
 const links=directory?firstShortcuts(directory):[],more=directory?directory.links.length-links.length:0,all=workspaceHref('gateway')!;
 return <section ref={ref} {...hold} className="home-panel home-apps home-hit-panel" aria-label="Application shortcuts" aria-busy={waiting&&!troubled}><div className="home-card-heading"><h3><a className="home-stretch" href={all}>Your apps</a></h3>{links.length>0&&<a href={all}>{more>0?more+' more':'Manage'}</a>}</div>
  {waiting?<Placeholder shape="apps">{troubled&&<Note icon="applications" live>Still trying to load your applications…</Note>}</Placeholder>
  :!directory?<><Note icon="applications" live>Applications couldn’t be loaded{failure?': '+failureReason(failure):''}.</Note><button type="button" onClick={port.load}>Try again</button></>
  :links.length===0?<div className="home-invite"><span className="home-note-icon"><HomeIcon name="applications"/></span><p>Keep the sites you open every day one tap away.</p><a href={all}>Add an application</a></div>
  :<ul>{links.map(link=><li key={link.id}><a className="home-app" href={link.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><TileIcon className="home-app-mark" name={link.label} letters={shared?[...link.label][0]?.toLocaleUpperCase('en-IN'):''} src={icons?.get(link.id)}/><span className="home-app-name">{link.label}</span></a></li>)}</ul>}</section>;
}
