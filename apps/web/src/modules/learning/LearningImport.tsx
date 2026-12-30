import React,{useEffect,useState} from 'react';
import {FormattedText,FormattedTitle} from '../../core/FormattedText';
import type {LearningClient,LearningList} from './learning-client';
import {LIST_EXAMPLE,LIST_INSTRUCTIONS,LIST_RULES,MOST_AT_ONCE,type ListEntry} from './learning-list';
import {questions} from './learning-model';
function CopyFormat(){
 const [said,setSaid]=useState('');
 useEffect(()=>{if(!said)return;const timer=setTimeout(()=>setSaid(''),2000);return()=>clearTimeout(timer);},[said]);
 return <button type="button" onClick={()=>{void navigator.clipboard.writeText(LIST_INSTRUCTIONS).then(()=>setSaid('Copied'),()=>setSaid('Copy failed'));}}><span aria-live="polite">{said||'Copy these instructions'}</span></button>;
}
const Format=()=><details className="lc-format"><summary>What the list looks like</summary><div><p className="lib-muted">You can give these instructions to an assistant that prepares the list.</p><ul>{LIST_RULES.map(rule=><li key={rule}>{rule}</li>)}</ul><pre tabIndex={0} aria-label="Example of a list">{LIST_EXAMPLE}</pre><CopyFormat/></div></details>;
const facts=({content}:ListEntry)=>content&&[content.topic,!content.short?'no answer yet':content.more?'answer and detail':'answer',...(content.sources.length?[content.sources.length+(content.sources.length===1?' source':' sources')]:[])].join(' · ');
function Entry({entry,number,ticked,busy,tick}:{entry:ListEntry;number:number;ticked:boolean;busy:boolean;tick:()=>void}){
 const {content,title,problems,twin,line}=entry,name=title?<FormattedTitle text={title} links={false}/>:'Entry without a question';
 if(!content)return <li className="lc-entry" data-wrong="true"><span aria-hidden="true">!</span><div><strong>{name}</strong><small className="lib-muted">Entry {number}, line {line}. Not added.</small><ul>{problems.map(text=><li key={text}>{text}</li>)}</ul></div></li>;
 return <li className="lc-entry"><input type="checkbox" id={'lc-entry-'+number} checked={ticked} disabled={busy} onChange={tick}/><div><label htmlFor={'lc-entry-'+number}><strong>{name}</strong></label><small className="lib-muted">{facts(entry)}</small>{twin&&<small className="lc-twin">{twin}</small>}
  {content.short&&<details><summary>See the answer</summary><div><FormattedText text={content.short}/>{content.more&&<FormattedText text={content.more}/>}{content.sources.length>0&&<ul>{content.sources.map(({name,url},i)=><li key={i}>{name} <bdi className="lib-muted">{url}</bdi></li>)}</ul>}</div></details>}</div></li>;
}
export function LearningImport({learning,list:{text,entries,batch},focus}:{learning:LearningClient;list:LearningList;focus:(id:string)=>void}){
 const [turned,setTurned]=useState<ReadonlySet<ListEntry>>(new Set()),[discarding,setDiscarding]=useState(false),running=batch?.running===true;
 // One that is there already is left out unless it is ticked.
 const ticked=(entry:ListEntry)=>(entry.twin===null)!==turned.has(entry),good=(entries??[]).filter(({content})=>content),chosen=good.filter(ticked);
 const wrong=(entries?.length??0)-good.length,twins=good.filter(({twin})=>twin).length,tooMany=chosen.length>MOST_AT_ONCE;
 const close=()=>{learning.closeList();focus('lc-add-many');};
 return <section className="lib-panel lib-editor lc-form" aria-labelledby="lc-list-title"><h3 id="lc-list-title" tabIndex={-1}>Add many questions</h3>
  {!batch&&<><div className="lc-field"><label htmlFor="lc-list-text">Paste your list</label><textarea id="lc-list-text" className="lc-list-text" rows={12} spellCheck={false} value={text} placeholder={'Topic: …\nQuestion: …\nAnswer: …\n===\nQuestion: …'} onChange={event=>{setDiscarding(false);learning.typeList(event.target.value);}}/></div><Format/></>}
  {entries&&<><p id="lc-list-found" tabIndex={-1} role="status">{entries.length?questions(entries.length)+' in the list.'+(wrong?' '+wrong+(wrong===1?' has a problem and is':' have a problem and are')+' left out'+(batch?'':' until corrected above')+'.':'')+(twins?' '+twins+(twins===1?' looks like one you have, so it is':' look like ones you have, so they are')+' not ticked.':''):'There is no question in this list.'}</p>
   {!batch&&<ul className="lc-entries">{entries.map((entry,i)=><Entry key={i} entry={entry} number={i+1} ticked={ticked(entry)} busy={running} tick={()=>setTurned(set=>{const next=new Set(set);if(!next.delete(entry))next.add(entry);return next;})}/>)}</ul>}</>}
  {batch&&<div className="lc-progress"><p>{running?'Please keep this page open.':questions(batch.waiting.length)+' of '+batch.total+' still to add.'}</p><progress max={batch.total} value={batch.total-batch.waiting.length} aria-label="Questions added"/></div>}
  {tooMany&&<p className="lc-error" role="alert">Up to {MOST_AT_ONCE} can be added at once, and {chosen.length} are ticked. Paste the list in parts.</p>}
  <div className="lib-actions">{batch?<><button type="button" id="lc-list-add" className="lib-primary" disabled={running} onClick={learning.resumeList}>Add the rest</button><button type="button" disabled={running} onClick={()=>{learning.stopList();focus('lc-list-text');}}>Back to the text</button></>
   :discarding?<><span>Discard the list?</span><button type="button" className="lib-danger" onClick={close}>Discard</button><button type="button" id="lc-list-keep" onClick={()=>{setDiscarding(false);focus('lc-list-cancel');}}>Keep it</button></>
   :<>{entries?<button type="button" id="lc-list-add" className="lib-primary" disabled={!chosen.length||tooMany} onClick={()=>learning.addList(chosen)}>Add {questions(chosen.length)}</button>:<button type="button" id="lc-list-preview" className="lib-primary" disabled={!text.trim()} onClick={()=>{learning.previewList();focus('lc-list-found');}}>Preview</button>}
    <button type="button" id="lc-list-cancel" onClick={()=>{if(text.trim()){setDiscarding(true);focus('lc-list-keep');}else close();}}>Cancel</button></>}</div></section>;
}
