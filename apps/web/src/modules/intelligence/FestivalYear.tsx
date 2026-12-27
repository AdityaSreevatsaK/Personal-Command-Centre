import './festival-year.css';
import React,{useEffect,useId,useRef,useState,useSyncExternalStore} from 'react';
import {festivalKey} from '../../../../../packages/shared-core/hidden-festivals';
import {nothingHidden,type HiddenFestivals} from './hidden-festivals';
import type {Festival} from './public-intelligence-model';
import {FESTIVAL_CREDITS,festivalImage} from './festival-images';
import {ViewLink} from '../workspace/ViewLink';
import {FESTIVAL_RANGE_END,festivalContextLinks,festivalDateParts,festivalDaysAway,festivalDetail,festivalEnglish,festivalLeave,festivalPast,festivalSourceLabel,festivalTitle,groupFestivalYear,type FestivalFilter,type FestivalMonth} from './festival-year-model';
import {festivalName} from './festival-year-model';
import {isKannada} from './festival-names';
import {FestivalNames} from './FestivalNames';
const FILTERS=[['hindu','Hindu festivals'],['major','Major festivals'],['other','Other religious festivals'],['holiday','Government holidays'],['all','All dates']] as const;
type Size='lead'|'card'|'line';
const unwatched=()=>()=>{},nowhere=()=>nothingHidden;
// Stands in, at the same size, for a date without a verified picture.
const FestivalMotif=()=><svg className="festival-motif" viewBox="0 0 120 120" aria-hidden="true">{[0,45,90,135,180,225,270,315].map(turn=><path key={turn} d="M60 56C48 44 50 26 60 14C70 26 72 44 60 56Z" transform={'rotate('+turn+' 60 60)'}/>)}<circle cx="60" cy="60" r="5"/><circle cx="60" cy="60" r="52"/></svg>;
// A linked date opens on every row, so that date is always among them.
export function FestivalYear({rows,hiding,focusDate=null,filter,filterHref}:{rows:readonly Festival[];hiding?:HiddenFestivals|undefined;focusDate?:string|null;filter:FestivalFilter;filterHref:(filter:FestivalFilter)=>string}){
 const [showEarlier,setShowEarlier]=useState(()=>focusDate!==null&&festivalPast(focusDate,Date.now())),earlierId=useId(),now=Date.now(),{earlier,upcoming,nextId}=groupFestivalYear(rows,filter,now);
 const {state,hidden,failed}=useSyncExternalStore(hiding?.subscribe??unwatched,hiding?.getSnapshot??nowhere),[said,setSaid]=useState<Readonly<{id:string;name:string;off:boolean}>|null>(null);
 useEffect(()=>hiding?.load(),[hiding]);
 const page=useRef<HTMLElement>(null),listed=focusDate!==null&&rows.some(e=>e.date===focusDate);
 useEffect(()=>{if(focusDate===null)return;const first=page.current?.querySelector<HTMLElement>('.festival-item[data-focus]');(first??page.current)?.scrollIntoView({block:first?'center':'start'});first?.focus({preventScroll:true});},[focusDate]);
 // Past the reviewed range there is nothing ahead, so the earlier dates are the page.
 const ended=upcoming.length===0,open=showEarlier||ended;
 const sources=[...new Map(rows.flatMap(e=>[...e.sources.map(url=>({url,label:festivalSourceLabel(url)})),...festivalContextLinks(e)]).map(s=>[s.url,s] as const)).values()];
 const references=(e:Festival)=>[...new Set([...e.sources,...festivalContextLinks(e).map(x=>x.url)])].map(url=>sources.findIndex(s=>s.url===url)+1).join(', ');
 const item=(e:Festival)=>{
  const linked=e.date===focusDate,size:Size=linked?'card':festivalPast(e.date,now)||filter!=='major'?'line':e.id===nextId?'lead':'card',image=festivalImage(e.id),when=festivalDateParts(e.date),leave=festivalLeave(e,filter),title=festivalTitle(e),kannada=isKannada(title),off=hidden.has(festivalKey(e.id)),problem=failed.get(festivalKey(e.id));
  return <li key={e.id} className="festival-item" {...(linked?{'data-focus':true,tabIndex:-1}:{})} data-size={size} data-past={festivalPast(e.date,now)}>
   <div className="festival-art">{image?<img src={image.src} alt={image.alt} width="512" height="640" loading="lazy" decoding="async"/>:<FestivalMotif/>}</div>
   <time dateTime={e.date} className="festival-when"><strong>{when.day}</strong><span>{when.month}</span></time>
   <div className="festival-copy"><p className="festival-away">{when.weekday} · {festivalDaysAway(e.date,now)}</p><h4><FestivalNames names={[filter==='all'&&!kannada?festivalName(e.title):title]}/></h4>{linked&&kannada?<p className="festival-english">{festivalEnglish(e)}</p>:null}<p>{festivalDetail(e)[1]}</p>{leave?<p className="festival-leave">{leave}</p>:null}<div className="festival-foot"><p className="festival-refs">Source {references(e)}</p>{off?<p className="festival-off">Hidden from homepage</p>:null}{hiding&&state!=='unavailable'?<button type="button" disabled={state!=='ready'} onClick={()=>{setSaid({id:e.id,name:title,off:!off});hiding.set(e.id,!off);}}>{off?'Show on homepage':'Hide from homepage'}<span className="festival-sr">: <FestivalNames names={[title]}/></span></button>:null}</div>{problem?<p role="alert" className="festival-unsaved">{problem}</p>:null}</div>
  </li>;};
 const month=(m:FestivalMonth)=><section className="festival-month" data-count={m.rows.length} key={m.month} aria-label={m.label}><h3>{m.label}</h3><ul className="festival-grid">{m.rows.map(item)}</ul></section>;
 return <section ref={page} className="festival-year" aria-label="Festival dates">
  {focusDate!==null&&!listed&&<p role="status" className="intel-notice">No reviewed festival is listed on {festivalDateParts(focusDate).day} {festivalDateParts(focusDate).month} {focusDate.slice(0,4)}.</p>}
  <header className="festival-year-head"><div><h3>{ended?'Earlier dates':'Coming up'}</h3><p>Bengaluru and Karnataka{hidden.size>0?' · '+hidden.size+' hidden from homepage':''}</p></div>{earlier.length>0&&!ended?<button type="button" className="festival-earlier" aria-expanded={open} aria-controls={earlierId} onClick={()=>setShowEarlier(x=>!x)}>{open?'Hide earlier dates':'Earlier dates'}</button>:null}</header>
  <p role="status" className="festival-sr">{said&&hidden.has(festivalKey(said.id))===said.off?<><FestivalNames names={[said.name]}/>{said.off?' is hidden from the homepage.':' shows on the homepage.'}</>:null}</p>
  {state==='failed'?<p role="alert" className="intel-notice">The list of festivals hidden from the homepage couldn’t be loaded, so it can’t be changed now. <button type="button" onClick={hiding?.load}>Try again</button></p>:null}
  <div className="festival-filters" role="group" aria-label="Festival categories">{FILTERS.map(([key,label])=><ViewLink key={key} href={filterHref(key)} selected={filter===key}>{label}</ViewLink>)}</div>
  {earlier.length>0?<div className="festival-year-months" id={earlierId} hidden={!open}>{open?earlier.map(month):null}</div>:null}
  <div className="festival-year-months festival-upcoming">{upcoming.map(month)}</div>
  <p className="intel-caption">{nextId===null?'Nothing further in this list. ':''}Reviewed dates run to {FESTIVAL_RANGE_END}. Regional observances and government leave can differ, and lunar dates and local processions may need confirmation.</p>
  <details className="intel-sources"><summary>Sources and date conventions ({sources.length})</summary><ol aria-label="Unique calendar sources">{sources.map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a></li>)}</ol><p>Manually selected regional panchang dates from December 2026 to December 2027. Leave for 2027 follows Karnataka DPAR 12 HHL 2026 (21 November 2026); leave for December 2026 follows a published report of the state's 2026 list. Not a live panchang or exhaustive leave calendar. Weekly holidays are not individually listed. Family observance and local event schedules require confirmation.</p></details>
  <details className="intel-sources festival-credits"><summary>Picture credits ({FESTIVAL_CREDITS.length})</summary><ul>{FESTIVAL_CREDITS.map(c=><li key={c.src}><a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">{c.title}</a><span>{c.creator} · {c.licenceUrl?<a href={c.licenceUrl} target="_blank" rel="noopener noreferrer">{c.licence}</a>:c.licence}</span></li>)}</ul><p>Pictures are cropped and resized. A cropped CC BY-SA picture is shared under the same licence.</p></details>
 </section>;
}
