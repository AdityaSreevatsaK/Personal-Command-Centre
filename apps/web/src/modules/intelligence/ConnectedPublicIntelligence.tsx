import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {CATEGORIES,LABELS,decodePublicIntelligence,filterNews,filterCalendar,type Category,type View,type Festival} from './public-intelligence-model';
// Port is provided by the verified workspace via scoped same-origin GET transport.
// Never calls publisher URLs, storage, or a mock fallback.
export interface PublicIntelligenceReadPort {read(signal:AbortSignal):Promise<unknown>;current():boolean;subscribe(listener:()=>void):()=>void}
type Load={key:string;port:PublicIntelligenceReadPort;generation:number;view:View|null;failed:boolean};
export function ConnectedPublicIntelligence({port,sessionKey}:{port:PublicIntelligenceReadPort;sessionKey:string}){
 const active=useSyncExternalStore(listener=>port.subscribe(listener),()=>port.current(),()=>false);
 const [kind,setKind]=useState<'briefing'|'calendar'>('briefing'),[category,setCategory]=useState<Category|'all'>('all'),[query,setQuery]=useState(''),[month,setMonth]=useState('2027-01'),[eventKind,setEventKind]=useState<'all'|Festival['kind']>('all'),[generation,setGeneration]=useState(0),[load,setLoad]=useState<Load|null>(null);
 useEffect(()=>{setLoad(null);setCategory('all');setQuery('');setMonth('2027-01');setEventKind('all');},[sessionKey,port]);
 useEffect(()=>{if(!active)return;const abort=new AbortController();setLoad(null);void port.read(abort.signal).then(raw=>{const view=decodePublicIntelligence(raw);if(!view)throw Error('UNAVAILABLE');if(!abort.signal.aborted&&port.current())setLoad({key:sessionKey,port,generation,view,failed:false});}).catch(()=>{if(!abort.signal.aborted&&port.current())setLoad({key:sessionKey,port,generation,view:null,failed:true});});return()=>abort.abort();},[port,sessionKey,generation,active]);
 if(!active)return <section aria-label="Intelligence"><p role="status">Intelligence unavailable.</p></section>;
 const accepted=load&&load.key===sessionKey&&load.port===port&&load.generation===generation?load:null;
 const view=accepted?.view,brief=view?.briefing,calendar=view?.calendar;
 return <section aria-label="Intelligence"><h2>Briefing and calendar</h2>
 <div role="group" aria-label="Choose intelligence view"><button aria-pressed={kind==='briefing'} onClick={()=>setKind('briefing')}>Briefing</button><button aria-pressed={kind==='calendar'} onClick={()=>setKind('calendar')}>Calendar</button><button onClick={()=>{setLoad(null);setGeneration(x=>x+1)}}>Reload admitted data</button></div>
 {accepted?.failed?<p role="alert">Intelligence unavailable. No stored fallback has been used.</p>:!view?<p role="status">Loading verified sources…</p>:kind==='briefing'?(!brief?.data?<p role="status">No independently admitted news coverage.</p>:<>
 <p>{brief.freshness.status==='fresh'?'Fresh':'Stale'} · Partial coverage · Observed {brief.freshness.observedAt}</p>
 <div role="group" aria-label="Filter news categories"><button aria-pressed={category==='all'} onClick={()=>setCategory('all')}>All categories</button>{CATEGORIES.map(c=><button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{LABELS[c]} ({brief.data!.categories[c]==='partial'?'partial':'unavailable'})</button>)}</div>
 <label>Search headlines <input value={query} maxLength={120} onChange={e=>setQuery(e.target.value)} /></label><button onClick={()=>{setQuery('');setCategory('all')}}>Clear filters</button>
 {filterNews(brief.data.items,category,query).length===0?<p>No matching headlines in admitted coverage.</p>:<ul>{filterNews(brief.data.items,category,query).map(h=><li key={h.id}><strong>{h.title}</strong><p>{LABELS[h.category]} · {h.publisher} · {h.dateKind==='first_submitted'?'Submitted':'Published'} {h.date}</p><p>{h.kind==='research_preprint'?'Research preprint':'Official source release'} · {h.acquisition==='recorded_public'?'Recorded public example':'Feed metadata'}</p><a href={h.url} target="_blank" rel="noopener noreferrer">Open original source</a></li>)}</ul>}
 </>):(!calendar?.data?<p role="status">No independently admitted regional calendar coverage.</p>:<><p>{calendar.freshness.status==='fresh'?'Fresh':'Stale'} · Partial regional coverage · Observed {calendar.freshness.observedAt}</p><p>2027 Bengaluru dates are unconfirmed for your family tradition. Public holidays and observances are separate; reminders are not enabled.</p>
 <label>Month <select value={month} onChange={e=>setMonth(e.target.value)}>{Array.from({length:12},(_,i)=>{const m=`2027-${String(i+1).padStart(2,'0')}`;return <option value={m} key={m}>{new Date(m+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'})}</option>})}</select></label>
 <div role="group" aria-label="Filter calendar entries">{(['all','observance','public_holiday'] as const).map(k=><button key={k} aria-pressed={eventKind===k} onClick={()=>setEventKind(k)}>{k==='all'?'All':k==='observance'?'Observances':'Public holidays'}</button>)}</div>
 {filterCalendar(calendar.data,month,eventKind).length===0?<p>No entries in the admitted coverage for this selection.</p>:<ul>{filterCalendar(calendar.data,month,eventKind).map(e=><li key={e.id}><strong>{e.title}</strong><p>{e.date} · {e.kind==='observance'?'Religious observance':'Public holiday'} · {e.region} · Unconfirmed</p>{e.sources.map((s,i)=><a key={s} href={s} target="_blank" rel="noopener noreferrer">Source {i+1} </a>)}</li>)}</ul>}</>)}
 </section>;
}
