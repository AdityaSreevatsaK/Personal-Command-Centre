import React,{memo,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {LEARNING_LIMITS} from '../../../../../packages/shared-core/learning';
import {FormattedTitle} from '../../core/FormattedText';
import {dismissToast,showProblem} from '../../core/toast-store';
import {useWorthSaying} from '../../core/use-worth-saying';
import {failureReason,staleNotice} from '../workspace/resilient-read';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {workspaceHref} from '../workspace/workspace-navigation';
import {LearningAnswer} from './LearningAnswer';
import {LearningEditor} from './LearningEditor';
import {LearningImport} from './LearningImport';
import {LearningPractice,usePractice} from './LearningPractice';
import type {LearningClient,LearningNotice} from './learning-client';
import {findQuestions,isReadable,newestFirst,questions,topicsOf,type SavedQuestion} from './learning-model';
import '../library/library.css';
import './learning.css';
// More questions than this are drawn only when asked for.
const SHOWN=100;
// More topics than this would push the questions off a phone's screen as buttons, so they become one list.
const TOPIC_BUTTONS=10;
const PROBLEMS:readonly LearningNotice['phase'][]=['refused','full','changed','unconfirmed'];
const toggled=(ids:ReadonlySet<string>,id:string,on=!ids.has(id)):ReadonlySet<string>=>{const next=new Set(ids);if(on)next.add(id);else next.delete(id);return next;};
// Everything but a success, which is a toast. A save that is over in a moment is not mentioned.
function Notice({learning,notice}:{learning:LearningClient;notice:LearningNotice|null}){
 const slow=useWorthSaying(notice?.phase!=='sending',false,700),shown=notice!==null&&(notice.phase!=='sending'||slow);
 return <div className="lib-status" role="status">{shown&&<div className="lib-notice"><p>{notice.text}</p>
  {notice.phase==='unconfirmed'?<button type="button" id="lc-check" className="lib-primary" onClick={learning.check}>Check now</button>:PROBLEMS.includes(notice.phase)&&<button type="button" onClick={learning.dismiss}>Close</button>}</div>}</div>;
}
type Actions=Readonly<{show:(id:string)=>void;more:(id:string)=>void;ask:(id:string,on:boolean)=>void;edit:(item:SavedQuestion)=>void;remove:(item:SavedQuestion)=>void}>;
const Item=memo(({item,inAnswer,open,longer,asking,blocked,actions}:{item:SavedQuestion;inAnswer:boolean;open:boolean;longer:boolean;asking:boolean;blocked:boolean;actions:Actions})=>{
 const {id,content:q}=item,answered=q.short!=='',title='lc-q-'+id;
 const removal=asking?<><span>Delete this question for good?</span><button type="button" className="lib-danger" disabled={blocked} onClick={()=>actions.remove(item)}>Delete</button><button type="button" id={'lc-keep-'+id} onClick={()=>actions.ask(id,false)}>Keep it</button></>
  :<button type="button" id={'lc-delete-'+id} disabled={blocked} aria-describedby={title} onClick={()=>actions.ask(id,true)}>Delete</button>;
 return <li className="lc-item" data-open={open}><div className="lc-row"><div><span className="lc-topic">{q.topic}{inAnswer&&!open&&<i> · your words are in the answer</i>}</span><h3 id={title} tabIndex={-1}><FormattedTitle text={q.question} links={false}/></h3></div>
   {answered?<button type="button" className="lc-show" aria-expanded={open} aria-describedby={title} onClick={()=>actions.show(id)}>{open?'Hide answer':'Show answer'}</button>
    :<button type="button" id={'lc-edit-'+id} className="lc-show" disabled={blocked} aria-describedby={title} onClick={()=>actions.edit(item)}>Add answer</button>}</div>
  {!answered&&<div className="lc-foot"><p className="lib-muted">No answer yet.</p><div className="lib-actions">{removal}</div></div>}
  {answered&&open&&<div className="lc-answer"><LearningAnswer content={q} longer={longer} title={title} more={()=>actions.more(id)}/>
   <div className="lib-actions">{!asking&&<button type="button" id={'lc-edit-'+id} disabled={blocked} aria-describedby={title} onClick={()=>actions.edit(item)}>Edit</button>}{removal}</div></div>}</li>;
});
const none:ReadonlySet<string>=new Set();
export function LearningPage({learning}:{learning:LearningClient}){
 const reading=useSyncExternalStore(learning.reading.subscribe,learning.reading.getSnapshot),{draft,list,notice,done}=useSyncExternalStore(learning.editing.subscribe,learning.editing.getSnapshot),{active,focus:view}=useRouteFocus(),practising=view?.view==='practice';
 const [query,setQuery]=useState(''),[topic,setTopic]=useState<string|null>(null),[open,setOpen]=useState(none),[longer,setLonger]=useState(none),[asking,setAsking]=useState<string|null>(null),[all,setAll]=useState<string|null>(null);
 // Each visit reads again, so a change made on another device is seen.
 useEffect(()=>{if(!active)return;learning.reading.load();return()=>learning.reading.cancel();},[learning,active]);
 useEffect(()=>{
  if(active||!notice||!PROBLEMS.includes(notice.phase))return;
  const id=showProblem('Learning corner: '+notice.text,{label:'Open Learning corner',run:()=>navigate(workspaceHref('learning')!)});return()=>dismissToast(id);
 },[active,notice]);
 // A control that has just been used may be gone, so focus moves only once its new place is drawn.
 const target=useRef<string|null>(null),[,redraw]=useState(0),focus=(id:string)=>{target.current=id;redraw(n=>n+1);};
 useEffect(()=>{const id=target.current;if(id===null)return;target.current=null;document.getElementById(id)?.focus();});
 const items=newestFirst(reading.data?.items??[]),topics=topicsOf(items),chosen=topic!==null&&topics.includes(topic)?topic:null,found=findQuestions(items,query,chosen),practice=usePractice(items,topics,practising);
 const practised=useRef(practising);
 useEffect(()=>{if(practised.current&&!practising&&active&&document.activeElement===document.body)focus('lc-practice');practised.current=practising;},[practising]);
 // A finished change is shown, whatever was filtered before.
 const seen=useRef(done);
 useEffect(()=>{
  if(!done||seen.current===done)return;seen.current=done;setAsking(null);
  if(done.did==='saved'&&!found.some(({item})=>item.id===done.id)||done.did==='added'){setQuery('');setTopic(null);}
  if(!active)return;
  if(done.did==='another')focus('lc-question');else if(done.did==='added')focus(list?'lc-list-text':'lc-count');else focus(done.did==='saved'?'lc-q-'+done.id:'lc-count');
 });
 // While a change is on its way the form is switched off, which drops the focus. It comes back with the answer.
 const phase=notice?.phase;
 useEffect(()=>{if(!active||document.activeElement!==document.body)return;if(phase==='unconfirmed')focus('lc-check');else if(phase&&PROBLEMS.includes(phase))focus(draft?'lc-save':list?'lc-list-add':'lc-count');},[phase]);
 // One set of functions for all rows, so that opening one answer draws only that row again.
 const latest=useRef({learning,focus});latest.current={learning,focus};
 const [actions]=useState<Actions>(()=>({
  show:id=>{setOpen(ids=>toggled(ids,id));setLonger(ids=>toggled(ids,id,false));setAsking(null);},
  more:id=>setLonger(ids=>toggled(ids,id)),
  ask:(id,on)=>{setAsking(on?id:null);latest.current.focus((on?'lc-keep-':'lc-delete-')+id);},
  edit:item=>{setAsking(null);latest.current.learning.edit(item);latest.current.focus(item.content.short?'lc-form-title':'lc-short');},
  remove:item=>latest.current.learning.remove(item)
 }));
 const status=<Notice learning={learning} notice={notice}/>,busy=phase==='sending'||phase==='checking'||phase==='unconfirmed',{data,pending,failure}=reading;
 // Typed text outranks the list: it stays on screen whatever the last read said.
 if(draft)return <div className="lib lc">{status}<LearningEditor key={draft.id} learning={learning} draft={draft} saved={data?.items.find(({id})=>id===draft.id)??null} topics={topics} busy={busy} focus={focus}/></div>;
 if(list)return <div className="lib lc">{status}<LearningImport learning={learning} list={list} focus={focus}/></div>;
 if(!data)return <div className="lib lc">{status}<div className="lib-panel"><p role="status">{pending?failure?'Still trying to load your questions…':'Loading your questions…':'Your questions couldn’t be loaded: '+failureReason(failure??'failed')+'.'}</p>{!pending&&<button type="button" onClick={learning.reading.load}>Try again</button>}</div></div>;
 if(!data.available)return <div className="lib lc">{status}<div className="lib-panel"><h3>Not set up yet</h3><p className="lib-muted" role="status">Learning corner is not switched on for this site, so nothing is loaded or saved here. The rest of Taiyou Home works as usual.</p><button type="button" disabled={pending} onClick={learning.reading.load}>Check again</button></div></div>;
 const stale=staleNotice(reading,'earlier'),locked=data.items.filter(item=>!isReadable(item)).length,filtered=chosen!==null||query.trim()!=='',here=JSON.stringify([chosen,query]),drawn=all===here?found:found.slice(0,SHOWN);
 const old=stale&&failure&&<div className="lib-notice"><p role="status">{stale}</p>{!pending&&<button type="button" onClick={learning.reading.load}>Try again</button>}</div>;
 if(practising&&items.length)return <div className="lib lc">{status}{old}<LearningPractice items={items} topics={topics} practice={practice} busy={busy} answer={actions.edit}/></div>;
 return <div className="lib lc">{status}{old}
  <div className="lib-tools"><input type="search" id="lc-search" aria-label="Search questions and answers" placeholder="Search questions and answers" autoComplete="off" value={query} onChange={event=>setQuery(event.target.value)}/>
   <button type="button" id="lc-add" className="lib-primary" disabled={busy} onClick={()=>{learning.add(chosen??'');focus('lc-question');}}>New question</button><button type="button" id="lc-add-many" disabled={busy} onClick={()=>{learning.openList();focus('lc-list-text');}}>Add many</button>{items.length>0&&<a id="lc-practice" className="ws-view" href={workspaceHref('learning',{view:'practice'})!}>Practice</a>}</div>
  {topics.length>TOPIC_BUTTONS?<label className="lc-pick"><span>Topic</span><select value={chosen??''} onChange={event=>setTopic(event.target.value||null)}><option value="">All ({items.length})</option>{topics.map(name=><option key={name} value={name}>{name} ({items.filter(({content})=>content.topic===name).length})</option>)}</select></label>
   :topics.length>0&&<div className="lib-filter" role="group" aria-label="Filter by topic"><button type="button" aria-pressed={chosen===null} onClick={()=>setTopic(null)}>All {items.length}</button>{topics.map(name=><button key={name} type="button" aria-pressed={chosen===name} onClick={()=>setTopic(name)}>{name} {items.filter(({content})=>content.topic===name).length}</button>)}</div>}
  {locked>0&&<p className="lib-notice" role="alert">{questions(locked)} can’t be opened. {locked===1?'It doesn’t':'They don’t'} open with this site’s current encryption key, or a newer version of the app saved {locked===1?'it':'them'}. Nothing has been deleted.</p>}
  {data.items.length>LEARNING_LIMITS.records*.95&&<p className="lib-notice">{questions(data.items.length)} saved, of the {LEARNING_LIMITS.records.toLocaleString('en-IN')} there is room for.</p>}
  <div className="lc-count"><span className="lib-muted" id="lc-count" tabIndex={-1} role="status">{questions(found.length)}{filtered&&' found'}</span>{found.some(({item})=>open.has(item.id))&&<button type="button" className="lc-quiet" onClick={()=>{setOpen(none);setLonger(none);setAsking(null);focus('lc-count');}}>Hide all answers</button>}</div>
  {found.length?<ul className="lc-list">{drawn.map(({item,inAnswer})=><Item key={item.id} item={item} inAnswer={inAnswer} open={open.has(item.id)} longer={longer.has(item.id)} asking={asking===item.id} blocked={busy} actions={actions}/>)}</ul>
   :<div className="lib-panel"><p className="lib-muted">{items.length?'Nothing matches your search.':'No questions yet.'}</p></div>}
  {drawn.length<found.length&&<div className="lib-actions"><button type="button" onClick={()=>{setAll(here);focus('lc-q-'+found[drawn.length]!.item.id);}}>Show {(found.length-drawn.length).toLocaleString('en-IN')} more</button></div>}
 </div>;
}
