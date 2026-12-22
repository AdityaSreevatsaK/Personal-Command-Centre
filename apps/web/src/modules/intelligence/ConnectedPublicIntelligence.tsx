import {FestivalYear} from './FestivalYear';
import './intelligence-editorial.css';
import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {CATEGORIES,LABELS,READER_SOURCE_LABELS,decodePublicIntelligence,getDailyNewsHighlights,formatFestivalDate,filterNews,getEditorialStories,selectTopStories,getEditionStatus,describeRefresh,reviewedStoryContext,type EditorialStory,type Category,type View} from './public-intelligence-model';
// Port is provided by the verified workspace via scoped same-origin GET transport.
// Never calls publisher URLs, storage, or a mock fallback.
export interface PublicIntelligenceReadPort {read(signal:AbortSignal):Promise<unknown>;refresh?(signal:AbortSignal):Promise<{data:unknown;claimed:number;published:number}>;current():boolean;subscribe(listener:()=>void):()=>void}
const ist=(t:string|null)=>t===null?'Not yet':new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
type Load={key:string;port:PublicIntelligenceReadPort;generation:number;view:View|null;failed:boolean};
export function ConnectedPublicIntelligence({port,sessionKey,page='briefing',onCachedView}:{port:PublicIntelligenceReadPort;sessionKey:string;page?:'briefing'|'calendar';onCachedView?:(view:View)=>void}){
 const refreshAbort=useRef<AbortController|null>(null);const [refreshing,setRefreshing]=useState(false),[refreshNotice,setRefreshNotice]=useState('');
 const active=useSyncExternalStore(listener=>port.subscribe(listener),()=>port.current(),()=>false);
 const kind=page;const [category,setCategory]=useState<Category|'all'>('all'),[query,setQuery]=useState(''),[generation,setGeneration]=useState(0),[load,setLoad]=useState<Load|null>(null);
 useEffect(()=>{setLoad(null);setCategory('all');setQuery('');},[sessionKey,port]);
 useEffect(()=>{if(!active)return;const abort=new AbortController();setLoad(null);void port.read(abort.signal).then(raw=>{const view=decodePublicIntelligence(raw);if(!view)throw Error('UNAVAILABLE');if(!abort.signal.aborted&&port.current()){setLoad({key:sessionKey,port,generation,view,failed:false});if(page==='briefing')onCachedView?.(view);}}).catch(()=>{if(!abort.signal.aborted&&port.current())setLoad({key:sessionKey,port,generation,view:null,failed:true});});return()=>abort.abort();},[port,sessionKey,generation,active,page,onCachedView]);
 useEffect(()=>()=>refreshAbort.current?.abort(),[port,sessionKey,active]);
 async function refresh(){if(!active||refreshAbort.current||!port.refresh)return;const a=new AbortController();refreshAbort.current=a;setRefreshing(true);setRefreshNotice('');try{const result=await port.refresh(a.signal),view=decodePublicIntelligence(result.data);if(!view||!port.current()||a.signal.aborted)throw Error('UNAVAILABLE');setLoad({key:sessionKey,port,generation,view,failed:false});if(page==='briefing')onCachedView?.(view);setRefreshNotice(describeRefresh(result.claimed,result.published));}catch{if(!a.signal.aborted&&port.current())setRefreshNotice('Could not confirm update. Previous edition retained where available.');}finally{if(refreshAbort.current===a){refreshAbort.current=null;if(!a.signal.aborted)setRefreshing(false);}}}
 if(!active)return <section aria-label="Intelligence"><p role="status">Intelligence unavailable.</p></section>;
 const accepted=load&&load.key===sessionKey&&load.port===port&&load.generation===generation?load:null;
 const view=accepted?.view,brief=view?.briefing,calendar=view?.calendar;
 const matches=new Set(filterNews(brief?.data?.items??[],category,query).map(h=>h.id));
 const stories=view?getEditorialStories(view).filter(s=>matches.has(s.primary.id)||s.alternatives.some(h=>matches.has(h.id))):[];
 const top=selectTopStories(stories),lead=top[0],featured=top.slice(1),rest=stories.filter(s=>!top.includes(s));
 const groups=CATEGORIES.filter(cat=>category==='all'||cat===category).map(cat=>({category:cat,stories:rest.filter(s=>s.primary.category===cat)})).filter(g=>g.stories.length);
 const count=stories.length,newsSources=view?.sources?.filter(x=>x.source!=='arxiv-ai')??[],edition=getEditionStatus(view??null);

 return <section aria-label="Intelligence" className="intel-editorial">
  <div className="intel-toolbar">{kind==='briefing'?<><span className="intel-caption">{edition.last?'Updated '+ist(edition.last)+' IST':'No cached edition'}{edition.older?' · Includes older stories':''}{edition.partial?' · Partial coverage':''}</span><button type="button" disabled={!accepted||refreshing||!port.refresh} onClick={()=>void refresh()}>{refreshing?'Updating…':'Refresh'}</button></>:null}</div>
  {refreshNotice&&<p role="status" className="intel-caption">{refreshNotice}</p>}
  {accepted?.failed?<p role="alert" className="intel-notice">Cached edition unavailable.</p>:!view?<p role="status" className="intel-notice">Loading cached edition…</p>:kind==='briefing'?<>
   <div className="intel-filter"><div role="group" aria-label="Filter news categories"><button type="button" aria-pressed={category==='all'} onClick={()=>setCategory('all')}>All</button>{CATEGORIES.map(c=><button type="button" key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{LABELS[c]}</button>)}</div><label>Search <input value={query} maxLength={120} onChange={e=>setQuery(e.target.value)} placeholder="Headline or publisher" /></label></div>
   {count===0?<p role="status" className="intel-notice">No matching editorial headlines. Refresh to retrieve eligible sources.</p>:<>
    <section className="intel-top-edition" aria-label="Top stories">{lead?<EditorialCard key={lead.primary.id} story={lead} lead/>:null}{featured.length?<div className="intel-top-grid">{featured.map(story=><EditorialCard key={story.primary.id} story={story}/>)}</div>:null}</section>
    {groups.length?<div className="intel-desks">{groups.map(g=><section className="intel-desk" key={g.category} aria-label={LABELS[g.category]}><div className="intel-desk-heading"><h3>{LABELS[g.category]}</h3></div><div className="intel-card-list">{g.stories.map(story=><EditorialCard key={story.primary.id} story={story}/>)}</div></section>)}</div>:null}
   </>}
   {view.sources?<details className="intel-sources"><summary>Source details · {newsSources.filter(s=>s.status!=='unavailable').length}/{newsSources.length} available</summary><p className="intel-caption">Cached reads do not fetch publishers. Each feed may be checked once every six hours. Story dates are publication dates, not refresh times.</p><div className="intel-source-grid">{newsSources.map(x=><article key={x.source} className="intel-source"><strong>{READER_SOURCE_LABELS[x.source]}</strong><span className="intel-chip" data-state={x.status}>{x.status==='stale'?'Older / stale':x.status}</span><small>Observed {ist(x.observedAt)} IST</small><small>Next eligible {ist(x.nextAttemptAt)} IST</small></article>)}</div></details>:null}
  </>:!calendar?.data?<p role="status" className="intel-notice">Calendar unavailable.</p>:<FestivalYear rows={calendar.data}/>} 
 </section>;
}

// Pure slot: receives the already validated, current scoped cached view.
// Never mounts a loader or starts a request on Overview. Parent must supply
// current data and discard it on session/profile/generation changes.
export function NewsHighlights({view,openNews}:{view:View|null;openNews:()=>void}){
 const headlines=view?getDailyNewsHighlights(view):[];
 return <section aria-label="Daily news highlights" className="intel-home-highlights"><div className="intel-desk-heading"><h2>Today's reading</h2><button type="button" onClick={openNews}>Open News</button></div>{view?.briefing.freshness.status==='stale'?<p className="intel-caption">Older cached edition</p>:null}{headlines.length?<ul>{headlines.map(h=><li key={h.id}><span className="intel-kicker">{LABELS[h.category]}</span><a href={h.url} target="_blank" rel="noopener noreferrer">{h.title}</a><small>{h.publisher} · {formatFestivalDate(h.date)}</small></li>)}</ul>:<p className="intel-caption">No current cached headlines available in this view.</p>}</section>;
}

// Per-admitted-session ephemeral projection, not an authority cache. Never
// stores a credential or requests data. The caller owns the session fence.
export function createNewsHighlightsStore(current:()=>boolean,subscribeCurrent:(listener:()=>void)=>()=>void){
 let view:View|null=null;const listeners=new Set<()=>void>();
 const notify=()=>{for(const listener of listeners)listener();};
 const getSnapshot=()=>{if(!current())view=null;return view;};
 const publish=(value:View)=>{if(!current()){view=null;notify();return;}view=value;notify();};
 const subscribe=(listener:()=>void)=>{listeners.add(listener);const unsubscribe=subscribeCurrent(()=>{if(!current())view=null;listener();});return()=>{listeners.delete(listener);unsubscribe();};};
 return Object.freeze({getSnapshot,publish,subscribe});
}
export function CachedNewsHighlights({store,openNews}:{store:ReturnType<typeof createNewsHighlightsStore>;openNews:()=>void}){
 const view=useSyncExternalStore(store.subscribe,store.getSnapshot,()=>null);
 return <NewsHighlights view={view} openNews={openNews}/>;
}

function EditorialCard({story,lead=false}:{story:EditorialStory;lead?:boolean}){
 const [imageFailed,setImageFailed]=useState(false),h=story.primary,context=reviewedStoryContext(h),image=imageFailed?undefined:context?.image;
 return <article className={'intel-editorial-card '+(lead?'intel-featured':'')+(image?' intel-has-image':'')}>
  {image?<figure><img src={image.src} alt={image.alt} width={image.width} height={image.height} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setImageFailed(true)}/><figcaption>{image.credit}</figcaption></figure>:null}
  <div className="intel-story-copy"><div className="intel-kicker">{lead?'TOP STORY · ':''}{LABELS[h.category]}</div>
  {lead?<h3><a href={h.url} target="_blank" rel="noopener noreferrer">{h.title}</a></h3>:<h4><a href={h.url} target="_blank" rel="noopener noreferrer">{h.title}</a></h4>}
  {context?<p className="intel-summary">{context.summary}</p>:null}
  <p className="intel-byline">{h.publisher} · {formatFestivalDate(h.date)}</p>
  {story.alternatives.length?<details><summary>{story.alternatives.length} matching headline link(s)</summary>{story.alternatives.map(a=><p key={a.id}><a href={a.url} target="_blank" rel="noopener noreferrer">{a.publisher} · {a.title}</a></p>)}</details>:null}</div>
 </article>;
}
