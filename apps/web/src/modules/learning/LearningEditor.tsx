import React,{useState,type FormEvent,type KeyboardEvent} from 'react';
import {LEARNING_LIMITS as LIMITS,type LearningItem} from '../../../../../packages/shared-core/learning';
import {FormatHint} from '../../core/FormattedText';
import {HomeIcon} from '../workspace/HomeIcon';
import {draftChanged,type LearningClient,type LearningDraft} from './learning-client';
import {isReadable,readForm,type FormErrors,type LearningForm,type SourceField} from './learning-model';
const noErrors:FormErrors=new Map();
export function LearningEditor({learning,draft,saved,topics,busy,focus}:{learning:LearningClient;draft:LearningDraft;saved:LearningItem|null;topics:readonly string[];busy:boolean;focus:(id:string)=>void}){
 const [errors,setErrors]=useState(noErrors),[discarding,setDiscarding]=useState(false);
 const {form,revision}=draft,isNew=revision===null&&!saved,name=isNew?'New question':'Edit question';
 // The saved version is no longer the one this was typed over.
 const changed=revision!==(saved?.revision??null);
 const set=(change:Partial<LearningForm>)=>{setErrors(noErrors);setDiscarding(false);learning.change({...form,...change});};
 const source=(key:number,change:Partial<SourceField>)=>set({sources:form.sources.map(row=>row.key===key?{...row,...change}:row)});
 const addSource=()=>{const key=Math.max(-1,...form.sources.map(row=>row.key))+1;set({sources:[...form.sources,{key,name:'',url:''}]});focus('lc-name-'+key);};
 const save=(another:boolean)=>{
  if(busy||changed)return;
  const {content,errors:found}=readForm(form,draft,topics),[first]=found.keys();setErrors(found);
  if(content)learning.save(content,another);else if(first)focus(first);
 };
 const close=()=>{learning.discard();focus(isNew?'lc-add':'lc-edit-'+draft.id);};
 // The message stands under its field and is read with it.
 const at=(id:string,hint='')=>({id,'aria-invalid':errors.has(id)||undefined,'aria-describedby':[errors.has(id)&&id+'-error',hint].filter(Boolean).join(' ')||undefined});
 const problem=(id:string)=>errors.has(id)&&<span id={id+'-error'} className="lc-error" role="alert">{errors.get(id)}</span>;
 const keys=(event:KeyboardEvent)=>{if(event.key==='Enter'&&event.ctrlKey&&isNew&&!event.nativeEvent.isComposing){event.preventDefault();save(true);}};
 return <form className="lib-panel lib-editor lc-form" aria-labelledby="lc-form-title" noValidate onKeyDown={keys} onSubmit={(event:FormEvent)=>{event.preventDefault();save(false);}}><h3 id="lc-form-title" tabIndex={-1}>{name}</h3>
  <fieldset disabled={busy}>
   <div className="lc-field"><label htmlFor="lc-question">Question</label><textarea {...at('lc-question')} className="lc-form-q" rows={2} maxLength={LIMITS.question} value={form.question} onChange={event=>set({question:event.target.value})}/>{problem('lc-question')}</div>
   <div className="lc-field"><label htmlFor="lc-topic">Topic</label><input {...at('lc-topic')} list="lc-topics" maxLength={LIMITS.topic} autoComplete="off" placeholder="Choose one or type a new one" value={form.topic} onChange={event=>set({topic:event.target.value})}/><datalist id="lc-topics">{topics.map(topic=><option key={topic} value={topic}/>)}</datalist>{problem('lc-topic')}</div>
   <div className="lc-field"><label htmlFor="lc-short">Short answer</label><textarea {...at('lc-short','lc-short-hint')} className="lc-form-s" rows={3} maxLength={LIMITS.short} value={form.short} onChange={event=>set({short:event.target.value})}/>{problem('lc-short')}<small id="lc-short-hint" className="ft-hint">You can leave this empty and add the answer later.</small></div>
   <div className="lc-field"><label htmlFor="lc-more">More detail (optional)</label><textarea {...at('lc-more','lc-format')} className="lc-form-m" rows={5} maxLength={LIMITS.more} value={form.more} onChange={event=>set({more:event.target.value})}/>{problem('lc-more')}<FormatHint id="lc-format"/></div>
   <fieldset className="lc-group"><legend>Sources of the answer</legend>{form.sources.map(({key,name,url},i)=>{const id='lc-url-'+key;return <div key={key} className="lc-source"><label>Name<input id={'lc-name-'+key} maxLength={LIMITS.sourceName} autoComplete="off" value={name} onChange={event=>source(key,{name:event.target.value})}/></label>
     <label>Address<input {...at(id)} type="url" inputMode="url" placeholder="https://" maxLength={LIMITS.sourceUrl} autoComplete="off" value={url} onChange={event=>source(key,{url:event.target.value})}/></label>
     <button type="button" className="lc-remove" aria-label={'Remove source '+(i+1)} onClick={()=>{set({sources:form.sources.filter(row=>row.key!==key)});focus('lc-source-add');}}><HomeIcon name="close"/></button>{problem(id)}</div>;})}
    <div><button type="button" id="lc-source-add" disabled={form.sources.length>=LIMITS.sources} onClick={addSource}>Add a source</button></div></fieldset>
  </fieldset>
  {changed&&<div className="lib-notice" role="alert"><p>{saved?'This question was changed after you opened it.':'This question was deleted after you opened it. Saving adds it again.'}</p><div className="lib-actions">{saved&&isReadable(saved)&&<button type="button" disabled={busy} onClick={()=>{setErrors(noErrors);learning.takeSaved(saved);focus('lc-form-title');}}>Use the saved version</button>}<button type="button" disabled={busy} onClick={()=>{learning.keepTyped(saved);focus('lc-save');}}>Keep what I typed</button></div></div>}
  {discarding?<div className="lib-actions"><span>Discard what you typed?</span><button type="button" className="lib-danger" disabled={busy} onClick={close}>Discard</button><button type="button" id="lc-keep-editing" onClick={()=>{setDiscarding(false);focus('lc-cancel');}}>Keep editing</button></div>
   :<div className="lib-actions"><button type="submit" id="lc-save" className="lib-primary" disabled={busy||changed}>Save</button>{isNew&&<button type="button" disabled={busy||changed} aria-keyshortcuts="Control+Enter" title="Ctrl+Enter" onClick={()=>save(true)}>Save and add another</button>}<button type="button" id="lc-cancel" disabled={busy} onClick={()=>{if(draftChanged(draft)){setDiscarding(true);focus('lc-keep-editing');}else close();}}>Cancel</button></div>}
 </form>;
}
