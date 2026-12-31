import {FestivalYear} from './FestivalYear';
import './intelligence-editorial.css';
import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {festivalList,workspaceHref} from '../workspace/workspace-navigation';
import {ViewLink} from '../workspace/ViewLink';
import {NewsImage} from './NewsImage';
import {NewsReports} from './NewsReports';
import {LABELS,READER_SOURCE_LABELS,buildDailyPublicBrief,filterNews,homeTopStories,newsDay,type Category,type Headline} from './public-intelligence-model';
import {useToday} from '../../core/use-today';
import {newsNotice,newsSwitchedOff} from '../workspace/home-briefing';
import type {PublicNews} from '../workspace/public-news';
import {useNewsRefresh} from '../workspace/use-news-refresh';
import {failureReason} from '../workspace/resilient-read';
// Reads come from the verified workspace via the scoped same-origin transport.
// Never calls publisher URLs, storage, or a mock fallback.
const ist=(t:string)=>new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
// The headline search outlives the News page, which is unmounted on navigation. Held in
// memory per session's news instance only; unlike the desk, it never goes in the address.
const savedSearch=new WeakMap<PublicNews,string>();
export function ConnectedPublicIntelligence({news,page='briefing'}:{news:PublicNews;page?:'briefing'|'calendar'}){
 const active=useSyncExternalStore(news.subscribe,news.current,()=>false);useToday();
 const source=page==='calendar'?news.calendar:news.briefing,{data:view,pending,failure}=useSyncExternalStore(source.subscribe,source.getSnapshot),refreshing=useSyncExternalStore(news.refreshing.subscribe,news.refreshing.getSnapshot);
 // The desk, festival list and linked date come from the address.
 const {focus}=useRouteFocus(),desk=page==='briefing'&&focus?.view==='desk'?focus.desk:null,date=page==='calendar'&&focus?.view==='day'?focus.date:null;
 const festivals=festivalList(focus);
 // Arriving on a linked desk starts with an empty search, so nothing hides its stories.
 const arrivedOnDesk=useRef(desk!==null),[query,setQuery]=useState(()=>desk?'':savedSearch.get(news)??'');
 const shownCategory:Category|'all'=desk??'all',pageTop=useRef<HTMLElement>(null);
 const deskHref=(category:Category|'all')=>workspaceHref('intelligence',category==='all'?undefined:{view:'desk',desk:category})!;
 const clearFilters=()=>{setQuery('');navigate(deskHref('all'))};
 useEffect(()=>{if(arrivedOnDesk.current)pageTop.current?.scrollIntoView({block:'start'});},[!view]);
 useEffect(()=>{savedSearch.set(news,query);},[news,query]);
 useEffect(()=>{if(!active)return;if(page==='calendar')news.calendar.load();else news.open();return()=>source.cancel();},[news,page,source,active]);
 useNewsRefresh(news,active&&page==='briefing',pending);
 if(!active)return <section aria-label="Intelligence"><p role="status">{page==='calendar'?'Festivals':'News'} unavailable.</p></section>;
 const subject=page==='calendar'?'Festival dates':'News',brief=view?.briefing,calendar=view?.calendar,daily=view?buildDailyPublicBrief(view):null;
 const lagging=!failure?null:pending?(view?'Still trying to update…':'Still trying to load '+(page==='calendar'?'festival dates':'news')+'…'):view?'Couldn’t update: '+failureReason(failure)+'. Showing what was loaded earlier.':subject+' couldn’t be loaded: '+failureReason(failure)+'.';
 const off=view!==null&&newsSwitchedOff(view),notice=page==='briefing'&&view?newsNotice(view,refreshing,Date.now()):null;
 // The desk is filtered below: a folded report may have come from another one.
 const matches=new Set(filterNews(brief?.data?.items??[],'all',query).map(h=>h.id));
 const groups=daily?.categories.filter(g=>shownCategory==='all'||g.category===shownCategory).map(g=>({...g,entries:g.entries.filter(e=>matches.has(e.primary.id)||e.alternatives.some(a=>matches.has(a.id)))}))??[];
 const shown=groups.filter(g=>g.entries.length),entries=shown.flatMap(g=>g.entries),count=entries.length;
 // The lead is the most important story in view, not the first desk's newest.
 const top=view?homeTopStories(view).map(h=>h.id):[],topId=top.find(id=>entries.some(e=>e.primary.id===id)),lead=entries.find(e=>e.primary.id===topId)??entries[0];
 // A story without a picture gets a placeholder, to line up with its neighbours. A desk with no
 // pictures stays text only, unless it is short enough to share a row with a desk that has some.
 const desks=shown.map(g=>({...g,rest:g.entries.filter(e=>e!==lead)})).filter(g=>g.rest.length),short=(rows:typeof entries)=>rows.length<4,pictured=(rows:typeof entries)=>rows.some(e=>e.primary.image);
 const shortPictured=desks.some(g=>short(g.rest)&&pictured(g.rest)),framed=(rows:typeof entries)=>pictured(rows)||short(rows)&&shortPictured;
 const available=view?.sources?.filter(x=>x.status!=='unavailable').length??0;

 const about=(h:Headline)=><p>{h.kind==='publisher_headline'?null:h.kind==='official_release'?'Official release · ':'Research preprint · '}{h.publisher} · <time dateTime={h.date}>{newsDay(h.date,daily?.day??h.date)}</time></p>;
 const others=(rows:readonly Headline[])=><NewsReports key={rows[0]?.id} reports={rows} about={about}/>;
 return <section ref={pageTop} aria-label="Intelligence" className="intel-editorial">
  <div className="intel-toolbar">{page==='briefing'?<><h2>News</h2>{!off&&<><span className="intel-caption">{!brief?(pending?'Loading':'Not loaded'):brief.freshness.status==='fresh'?'Current':brief.freshness.status==='stale'?'Older saved headlines':'No saved headlines'} · {available}/{view?.sources?.length??0} feeds</span><button type="button" disabled={refreshing.running||pending&&!view} onClick={news.refresh}>{refreshing.running?'Refreshing…':'Refresh sources'}</button></>}</>:null}</div>
  {lagging&&<p role={pending?'status':'alert'} className="intel-notice">{lagging}{!pending&&<> <button type="button" onClick={source.load}>Try again</button></>}</p>}
  {notice&&brief?.data&&<p role="status" className="intel-caption">{notice}</p>}
  {!view?(!failure&&<p role="status" className="intel-notice">{page==='calendar'?'Loading festival dates…':'Loading saved headlines…'}</p>):page==='briefing'?<>
   {!off&&<div className="intel-filter"><div role="group" aria-label="Filter news categories"><ViewLink href={deskHref('all')} selected={shownCategory==='all'}>All desks</ViewLink>{daily?.categories.filter(g=>g.entries.length).map(g=><ViewLink key={g.category} href={deskHref(g.category)} selected={shownCategory===g.category}>{LABELS[g.category]} <span>{g.entries.length}</span></ViewLink>)}</div><label>Search headlines <input value={query} maxLength={120} onChange={e=>setQuery(e.target.value)} placeholder="Search title or publisher" /></label>{query||shownCategory!=='all'?<button type="button" onClick={clearFilters}>Clear filters</button>:null}</div>}
   {!brief?.data?<p role="status" className="intel-notice">{notice}</p>:count===0?<p role="status" className="intel-notice">{daily?.distinctCount?'No headlines match this search or category. '+daily.distinctCount+' saved under All desks.':'The saved headlines are more than a day old. Choose Refresh sources to update them.'}</p>:<>
    {lead?<article className="intel-lead">{lead.primary.image?<a className="intel-lead-image" href={lead.primary.url} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true"><NewsImage key={lead.primary.image} name={lead.primary.image}/></a>:null}<div className="intel-lead-text"><div className="intel-kicker">Top story · {LABELS[lead.primary.category]}</div><h3><a href={lead.primary.url} target="_blank" rel="noopener noreferrer">{lead.primary.title}</a></h3>{about(lead.primary)}<a className="intel-link" href={lead.primary.url} target="_blank" rel="noopener noreferrer">Read at {lead.primary.publisher}</a>{others(lead.alternatives)}</div></article>:null}
    <div className="intel-desks">{desks.map(g=><section className="intel-desk" data-count={Math.min(g.rest.length,5)} key={g.category} aria-label={LABELS[g.category]}><div className="intel-desk-heading"><h3>{LABELS[g.category]}</h3><span>{g.entries.length===1?'1 story':g.entries.length+' stories'}{g.today?' · '+g.today+' today':''}</span></div><div className="intel-card-list">{g.rest.map(({primary:h,alternatives})=><article className="intel-story" key={h.id}>{framed(g.rest)?<NewsImage key={h.image} name={h.image}/>:null}<div className="intel-story-text"><h4><a href={h.url} target="_blank" rel="noopener noreferrer">{h.title}</a></h4>{about(h)}{others(alternatives)}</div></article>)}</div></section>)}</div>
   </>}
   {view.sources?<details className="intel-sources"><summary>Where this comes from · {available} available, {view.sources.filter(x=>x.status==='stale').length} older or stale, {view.sources.filter(x=>x.status==='unavailable').length} unavailable</summary><p className="intel-caption">Opening a page fetches a feed at most once every six hours. Refresh sources fetches at once, unless a feed was checked less than five minutes ago.</p><div className="intel-source-grid">{view.sources.map(x=><article key={x.source} className="intel-source"><strong>{READER_SOURCE_LABELS[x.source]}</strong><span className="intel-chip" data-state={x.status}>{x.status==='stale'?'Older / stale':x.status}</span><small>Observed {x.observedAt===null?'not yet':ist(x.observedAt)+' IST'}</small><small>Next automatic refresh from {x.nextAttemptAt===null?'now':ist(x.nextAttemptAt)+' IST'}</small></article>)}</div></details>:null}
  </>:!calendar?.data?<p role="status" className="intel-notice">Festival dates unavailable.</p>:<FestivalYear key={date??''} rows={calendar.data} hiding={news.hiddenFestivals} focusDate={date} filter={festivals} filterHref={filter=>workspaceHref('calendar',{view:'filter',filter})!}/>}
 </section>;
}
