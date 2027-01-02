// A sheet of a profile's own records to print for a doctor. The name and questions are typed
// each time: they live only in this page's memory, which is dropped when the page is left.
import React,{useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type CSSProperties} from 'react';
import type {Medicine,WellnessDay,WellnessDays,WellnessMedical,WellnessOverview} from '../../../../api/src/modules/health/wellness';
import {workspaceHref} from '../workspace/workspace-navigation';
import {useWhileShown} from '../workspace/route-focus';
import {useToday} from '../../core/use-today';
import type {WellnessClient} from './wellness-client';
import {addDays,formatDay,type Own} from './wellness-series';
import {countPages,ownRangesLine,PAGE,visitDatesError,visitMedicines,visitReport,type Piece,type Topic} from './doctor-visit';
import {useReading} from './use-reading';
import {defaultProfile} from './wellness-profile';
import {Failed,Loading,WellnessUnavailable} from './WellnessPage';
import './doctor-visit.css';
const TOPICS:readonly Readonly<{topic:Topic;label:string}>[]=[{topic:'pressure',label:'Blood pressure'},{topic:'sugar',label:'Blood sugar'},{topic:'weight',label:'Weight'},{topic:'steps',label:'Steps'}];
type SheetProps={days:readonly WellnessDay[];own:Own;medicines:readonly Medicine[]|null;from:string;to:string;topics:ReadonlySet<Topic>;name:string;questions:readonly string[]};
const medicineDates=({status,start,end}:Medicine)=>[start?'Since '+formatDay(start):'',end?'until '+formatDay(end):'',status==='stopped'?'stopped':''].filter(Boolean).join(', ').replace(/^./,first=>first.toUpperCase());
function Sheet({days,own,medicines,from,to,topics,name,questions}:SheetProps){
 const {summary,twice,columns,rows}=useMemo(()=>visitReport(days,from,to,topics),[days,from,to,topics]),ranges=ownRangesLine(own,topics);
 return <>
  <h3>Readings for a doctor’s visit</h3><p className="visit-meta"><span>{name&&<strong>{name}. </strong>}{formatDay(from)} to {formatDay(to)}</span><span>Self-recorded. Not a diagnosis.</span></p>
  {rows.length>0?<><h4>Summary</h4><table><thead><tr>{['Measure','Readings','Days','Latest','Average','Lowest','Highest'].map(title=><th key={title} scope="col">{title}</th>)}</tr></thead><tbody>{summary.map(row=><tr key={row.name}><th scope="row">{row.name}</th><td>{row.readings}</td><td>{row.days}</td><td>{row.latest}</td><td>{row.average}</td><td>{row.lowest}</td><td>{row.highest}</td></tr>)}</tbody></table>
   {twice&&<p className="visit-note">Blood pressure taken twice counts as two readings. If it is the latest, its average is shown.</p>}{ranges&&<p className="visit-note">{ranges}</p>}
   <h4>Every reading</h4><table className="visit-readings"><thead><tr><th scope="col">Date</th>{columns.map(title=><th key={title} scope="col" data-tags={title==='Tags'||undefined}>{title}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}><th scope="row">{formatDay(row.date)}</th>{row.cells.map((cell,at)=><td key={columns[at]} data-tags={columns[at]==='Tags'||undefined}>{cell}</td>)}</tr>)}</tbody></table></>
   :topics.size>0&&<p className="visit-line">No reading of the chosen kinds is recorded in these dates.</p>}
  {medicines&&(medicines.length===0?<p className="visit-line">No medicine is recorded for these dates.</p>:<><h4>Medicines, as recorded</h4><table><thead><tr>{['Medicine','Dose','When it is taken','Dates'].map(title=><th key={title} scope="col">{title}</th>)}</tr></thead><tbody>{medicines.map((medicine,i)=><tr key={i}><th scope="row">{medicine.name}</th><td>{medicine.dosage}</td><td>{medicine.schedule}</td><td>{medicineDates(medicine)}</td></tr>)}</tbody></table></>)}
  {questions.length>0&&<><h4>Questions to ask</h4><ol>{questions.map((question,i)=><li key={i}>{question}</li>)}</ol></>}
 </>;
}
// Where the browser may break the sheet: between rows, questions and lines, never after a heading.
function piecesOf(sheet:HTMLElement):readonly Piece[]{
 const {top,width}=sheet.getBoundingClientRect(),scale=width/sheet.offsetWidth||1;
 return [...sheet.querySelectorAll<HTMLElement>('h3,h4,p,li,tr')].map(element=>{const box=element.getBoundingClientRect(),head=element.closest('tbody')?.parentElement?.querySelector('thead');return {top:(box.top-top)/scale,bottom:(box.bottom-top)/scale,keep:/^H/.test(element.tagName)||element.closest('thead')!==null,repeat:head?.offsetHeight??0};});
}
// The sheet keeps its printed width, so its lines break as they will on paper, and is scaled to fit.
function Paper(props:SheetProps){
 const paper=useRef<HTMLDivElement>(null),sheet=useRef<HTMLDivElement>(null),[fit,setFit]=useState({pages:0,scale:1,height:0});
 useLayoutEffect(()=>{
  const outer=paper.current,inner=sheet.current;if(!outer||!inner)return;
  const content=inner.firstElementChild as HTMLElement,measure=()=>{const scale=Math.min(1,outer.clientWidth/inner.offsetWidth),next={pages:countPages(piecesOf(content)),scale,height:inner.offsetHeight*scale};setFit(old=>old.pages===next.pages&&old.scale===next.scale&&old.height===next.height?old:next);};
  measure();const observer=new ResizeObserver(measure);observer.observe(outer);observer.observe(content);
  return()=>observer.disconnect();
 },[]);
 return <div className="visit-preview"><p role="status">{fit.pages===1?'Preview. This fits on 1 A4 page.':'Preview. This needs about '+fit.pages+' A4 pages. For fewer, choose fewer days or include less.'}</p>
  <div ref={paper} className="visit-paper" style={{'--fit':fit.scale,'--tall':fit.height+'px'} as CSSProperties}><div ref={sheet} className="visit-sheet" style={{'--page':PAGE.width+'px'} as CSSProperties}><div><Sheet {...props}/></div></div></div></div>;
}
function Visit({client,profileId,own,today,version,attempt,retry,saving}:{client:WellnessClient;profileId:string;own:Own;today:string;version:number;attempt:number;retry:()=>void;saving:boolean}){
 const [from,setFrom]=useState(()=>addDays(today,-29)),[to,setTo]=useState(today),[topics,setTopics]=useState<ReadonlySet<Topic>>(()=>new Set(TOPICS.map(({topic})=>topic))),[withMedicines,setWithMedicines]=useState(false),[name,setName]=useState(''),[typed,setTyped]=useState('');
 const days=useReading<WellnessDays>(signal=>client.days(profileId,signal),profileId,version,attempt),medical=useReading<WellnessMedical>(signal=>client.medical(profileId,signal),withMedicines?profileId:null,version,attempt);
 const error=visitDatesError(from,to,today),questions=typed.split('\n').map(line=>line.trim()).filter(Boolean),nothing=topics.size===0&&!withMedicines&&questions.length===0;
 // Printing waits for what was asked for, so a sheet never leaves out something without saying so.
 const failure=days.failure??(withMedicines?medical.failure:null),read=days.data!==null&&(!withMedicines||medical.data!==null),ready=read&&!saving&&days.fresh&&(!withMedicines||medical.fresh)&&!error&&!nothing;
 const last=(count:number)=>{setTo(today);setFrom(addDays(today,1-count));};
 const toggle=(topic:Topic)=>setTopics(old=>{const next=new Set(old);if(!next.delete(topic))next.add(topic);return next;});
 const medicines=useMemo(()=>withMedicines&&medical.data&&!error?visitMedicines(medical.data.medicines,from,to):null,[withMedicines,medical.data,error,from,to]);
 return <div className="visit"><form className="wellness-panel wellness-form visit-options" noValidate onSubmit={event=>event.preventDefault()}>
   <div className="wellness-actions">{[30,90].map(count=><button key={count} type="button" aria-pressed={to===today&&from===addDays(today,1-count)} onClick={()=>last(count)}>Last {count} days</button>)}</div>
   <div className="visit-dates"><label>From<input type="date" max={today} value={from} onChange={event=>setFrom(event.target.value)}/></label><label>To<input type="date" max={today} value={to} onChange={event=>setTo(event.target.value)}/></label></div>
   <p className="wellness-error" role="alert">{error}</p>
   <fieldset><legend>Include</legend>{TOPICS.map(({topic,label})=><label key={topic}><input type="checkbox" checked={topics.has(topic)} onChange={()=>toggle(topic)}/>{label}</label>)}<label><input type="checkbox" checked={withMedicines} onChange={()=>setWithMedicines(!withMedicines)}/>Medicines</label></fieldset>
   {withMedicines&&<p className="wellness-hint">Lists active medicines and those stopped during or after these dates. A stopped medicine without an end date is left out.</p>}
   <label>Name to print, optional<input maxLength={60} autoComplete="off" value={name} onChange={event=>setName(event.target.value)}/></label>
   <label>Questions to ask, one on each line<textarea rows={4} maxLength={1200} autoComplete="off" value={typed} onChange={event=>setTyped(event.target.value)}/></label>
   <p className="wellness-hint">The name and questions are not saved. They are gone when you leave this page.</p>
   <p className="visit-warning"><strong>A printout or PDF is not protected by the app’s encryption.</strong> Anyone who has it can read it. Delete the file when you no longer need it, and look after the paper.</p>
   <button type="button" className="wellness-primary" disabled={!ready} onClick={()=>window.print()}>Print or save as PDF</button>
  </form>
  <div className="visit-result">{failure&&<Failed reason={failure} retry={retry}/>}{!read?!failure&&<Loading/>:!error&&(nothing?<p className="wellness-hint">Choose something to include.</p>:ready&&<Paper days={days.data!.days} own={own} medicines={medicines} from={from} to={to} topics={topics} name={name.trim()} questions={questions}/>)}</div></div>;
}
export function DoctorVisitPage({client}:{client:WellnessClient}){
 const {profileId,version:newest,write}=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot),version=useWhileShown(newest),today=useToday(),[attempt,setAttempt]=useState(0),retry=()=>{client.forget();setAttempt(n=>n+1);};
 const overview=useReading<WellnessOverview>(client.overview,'profiles',version,attempt),profiles=overview.data?.state==='ready'?overview.data.profiles:[],selected=profiles.find(p=>p.id===profileId)??defaultProfile(profiles,client.person);
 if(overview.data?.state==='unavailable')return <WellnessUnavailable retry={retry}/>;
 return <div className="wellness"><header className="wellness-head"><div><h2>Doctor visit</h2><p>Your own records on a sheet to print and take with you</p></div></header>
  {!overview.data?overview.failure?<Failed reason={overview.failure} retry={retry}/>:<Loading/>:!selected?<div className="wellness-panel wellness-empty"><p>There is no Wellness profile yet. <a href={workspaceHref('health')!}>Open Wellness</a> to add one.</p></div>:<>
   {/* The address names no profile, so these are buttons. A new choice starts a new sheet, so a typed name never sits above another person's readings. */}
   {profiles.length>1&&<div className="wellness-profiles"><div className="wellness-segment" role="group" aria-label="Profile">{profiles.map(profile=><button key={profile.id} type="button" aria-pressed={profile.id===selected.id} onClick={()=>client.choose(profile.id)}>{profile.name}</button>)}</div></div>}
   <Visit key={selected.id} client={client} profileId={selected.id} own={selected} today={today} version={version} attempt={attempt} retry={retry} saving={write.phase==='saving'}/></>}
 </div>;
}
