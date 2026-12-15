import React,{useRef,useState,useSyncExternalStore} from 'react';
import {createPreviewStore,emptyForm,formFor,selectItems,summary,progress,deadline,DEMO_DAY,type Form,type Item,type Kind,type Filter,type Feedback,type Ref,type Note} from './model';
import './productivity.css';

const store=createPreviewStore();
type Screen=Kind|'notes';
const initialFilter=(kind:Kind):Filter=>({kind,query:'',status:'all',priority:'all',category:'',sort:'due'});
const titleFor=(s:Screen)=>s==='task'?'Tasks':s==='goal'?'Goals':'Quick notes';
const priorityLabel={high:'High',normal:'Normal',low:'Low'};
function ItemCard({item,onEdit,onAction,onFeedback}:{item:Item;onEdit:()=>void;onAction:(op:'complete'|'reopen'|'delete'|'restore')=>void;onFeedback:(r:Feedback)=>void}){
 const [adding,setAdding]=useState(false),[milestone,setMilestone]=useState('');
 const p=progress(item);
 return <article className="pcc-prod-card">
  <div className="pcc-prod-card-heading"><div className="pcc-prod-card-title">
   <span className={'pcc-prod-status '+(item.deleted?'is-deleted':item.status==='complete'?'is-complete':'')}>{item.deleted?'In trash':item.status==='complete'?'Complete':'Open'}</span>
   <h3>{item.title}</h3>
  </div><span className={'pcc-prod-priority priority-'+item.priority}>{priorityLabel[item.priority]} priority</span></div>
  <div className="pcc-prod-meta"><span>{deadline(item)}</span>{item.category&&<span className="pcc-prod-tag">{item.category}</span>}</div>
  {item.kind==='goal'&&!item.deleted&&<div className="pcc-prod-milestones">
   <div className="pcc-prod-progress-label"><strong>Milestones</strong><span>{p&&p.total?Math.round(p.percent??0)+'% · '+p.completed+'/'+p.total:'Not defined'}</span></div>
   {p&&p.total>0&&<progress aria-label={'Milestone progress for '+item.title} value={p.completed} max={p.total}/>}
   {item.milestones.length>0?<ul className="pcc-prod-checklist">{item.milestones.map(m=><li key={m.id}><label><input type="checkbox" checked={m.done} onChange={e=>onFeedback(store.milestone(item,{...m,done:e.currentTarget.checked}))}/><span className={m.done?'is-done':''}>{m.title}</span></label></li>)}</ul>:<p className="pcc-prod-muted">Add your first milestone to measure progress.</p>}
   {adding?<form className="pcc-prod-inline-form" onSubmit={e=>{e.preventDefault();const r=store.addMilestone(item,milestone);onFeedback(r);if(r.ok){setMilestone('');setAdding(false);}}}><label className="pcc-prod-grow">Milestone title<input autoFocus required maxLength={200} value={milestone} onChange={e=>setMilestone(e.currentTarget.value)} placeholder="A measurable next step"/></label><button type="submit" className="pcc-prod-primary">Add</button><button type="button" onClick={()=>{setAdding(false);setMilestone('');}}>Cancel</button></form>:<button type="button" className="pcc-prod-small" disabled={item.milestones.length>=50} onClick={()=>setAdding(true)}>+ Add milestone</button>}
  </div>}
  <div className="pcc-prod-actions">{item.deleted?<button type="button" onClick={()=>onAction('restore')}>Restore</button>:<><button type="button" className={item.status==='open'?'pcc-prod-primary':''} onClick={()=>onAction(item.status==='open'?'complete':'reopen')}>{item.status==='open'?'Complete':'Reopen'}</button><button type="button" onClick={onEdit}>Edit</button><button type="button" className="pcc-prod-danger" onClick={()=>onAction('delete')}>Move to trash</button></>}</div>
 </article>;
}
export default function Productivity(){
 const data=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 const [screen,setScreen]=useState<Screen>('task'),[filter,setFilter]=useState<Filter>(()=>initialFilter('task'));
 const [form,setForm]=useState<Form>(emptyForm),[editing,setEditing]=useState<Ref|null>(null);
 const [note,setNote]=useState(''),[noteEdit,setNoteEdit]=useState<Note|null>(null),[noteSearch,setNoteSearch]=useState('');
 const [feedback,setFeedback]=useState<Feedback|null>(null);
 const titleInput=useRef<HTMLInputElement>(null),noteInput=useRef<HTMLTextAreaElement>(null);
 const stats=summary(data),items=selectItems(data,filter);
 const categories=Array.from(new Set(data.items.filter(i=>i.kind===filter.kind&&(filter.status==='deleted'?i.deleted:!i.deleted)&&i.category).map(i=>i.category!))).sort();
 const notes=data.notes.filter(n=>n.body.toLowerCase().includes(noteSearch.trim().toLowerCase()));
 const resetForm=()=>{setEditing(null);setForm(emptyForm());};
 function navigate(next:Screen){setScreen(next);setFeedback(null);resetForm();setNoteEdit(null);setNote('');setNoteSearch('');if(next!=='notes')setFilter(initialFilter(next));}
 function edit(item:Item){setEditing({id:item.id,revision:item.revision});setForm(formFor(item));setFeedback(null);titleInput.current?.focus();}
 function report(r:Feedback){setFeedback(r);}
 function save(e:React.FormEvent){e.preventDefault();if(screen==='notes')return;const result=store.save(screen,form,editing??undefined);report(result);if(result.ok){resetForm();setFilter(initialFilter(screen));}}
 function saveNote(e:React.FormEvent){e.preventDefault();const r=store.saveNote(note,noteEdit?.id);report(r);if(r.ok){setNote('');setNoteEdit(null);setNoteSearch('');}}
 return <section className="pcc-prod" aria-label="Productivity workspace">
  <header className="pcc-prod-header"><div><p className="pcc-prod-eyebrow">PERSONAL WORKSPACE / PRODUCTIVITY</p><h1>Make room for what matters.</h1><p className="pcc-prod-muted">Organise the next action, track meaningful goals and capture ideas.</p></div><button type="button" onClick={()=>{report(store.reset());resetForm();setNote('');setNoteEdit(null);setNoteSearch('');setFilter(initialFilter(screen==='goal'?'goal':'task'));}}>Reset sample data</button></header>
  <div className="pcc-prod-notice"><strong>Synthetic preview</strong><span>Fictional sample records · Reference day {DEMO_DAY} · Changes stay in memory until reload. No reminders, sync or real records.</span></div>
  <div className="pcc-prod-stats" aria-label="Current demo task and goal counts">{[['Open tasks',stats.open],['Due or overdue',stats.due],['Completed tasks',stats.completed],['Active goals',stats.goals]].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
  <nav className="pcc-prod-tabs" aria-label="Productivity sections">{(['task','goal','notes'] as const).map(s=><button key={s} type="button" aria-pressed={screen===s} onClick={()=>navigate(s)}>{titleFor(s)}</button>)}</nav>
  {feedback&&<p className={'pcc-prod-feedback '+(feedback.ok?'':'is-error')} role={feedback.ok?'status':'alert'}>{feedback.message}</p>}
  {screen==='notes'?<div className="pcc-prod-layout"><section className="pcc-prod-composer"><h2>{noteEdit?'Edit note':'Quick capture'}</h2><p className="pcc-prod-muted">Capture an idea or next action. Notes here are fictional and not saved to a server.</p><form onSubmit={saveNote}><label>Note<textarea ref={noteInput} required maxLength={1000} rows={7} value={note} onChange={e=>setNote(e.currentTarget.value)} placeholder="Write a sample note…"/></label><div className="pcc-prod-muted">{note.length}/1000</div><div className="pcc-prod-actions"><button type="submit" className="pcc-prod-primary">{noteEdit?'Save note':'Capture note'}</button>{noteEdit&&<button type="button" onClick={()=>{setNote('');setNoteEdit(null);}}>Cancel</button>}</div></form></section><section className="pcc-prod-list"><div className="pcc-prod-list-heading"><h2>Captured notes <span>{notes.length}</span></h2><label>Search notes<input type="search" value={noteSearch} onChange={e=>setNoteSearch(e.currentTarget.value)} placeholder="Search notes"/></label></div>{notes.length===0?<div className="pcc-prod-empty">No matching notes. Capture an idea or change the search.</div>:notes.map(n=><article key={n.id} className="pcc-prod-card"><p className="pcc-prod-note">{n.body}</p><div className="pcc-prod-actions"><button type="button" onClick={()=>{setNoteEdit(n);setNote(n.body);setFeedback(null);noteInput.current?.focus();}}>Edit</button><button type="button" className="pcc-prod-danger" onClick={()=>{report(store.deleteNote(n.id));if(noteEdit?.id===n.id){setNoteEdit(null);setNote('');}}}>Delete note</button></div></article>)}</section></div>:<div className="pcc-prod-layout">
   <section className="pcc-prod-composer"><h2>{editing?'Edit '+screen:'New '+screen}</h2><p className="pcc-prod-muted">{screen==='task'?'Turn a thought into an actionable task.':'Define an outcome, then add milestones.'}</p><form onSubmit={save}>
    <label>Title<input ref={titleInput} required maxLength={200} value={form.title} onChange={e=>setForm({...form,title:e.currentTarget.value})} placeholder={screen==='task'?'What needs doing?':'What is the outcome?'}/></label>
    <label>Deadline (optional)<input type="date" value={form.day} onChange={e=>setForm({...form,day:e.currentTarget.value})}/></label>
    <label>Priority<select value={form.priority} onChange={e=>setForm({...form,priority:e.currentTarget.value as Form['priority']})}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label>
    <label>Category (optional)<input maxLength={64} value={form.category} onChange={e=>setForm({...form,category:e.currentTarget.value})} placeholder="e.g. Work"/></label>
    <div className="pcc-prod-actions"><button type="submit" className="pcc-prod-primary">{editing?'Save changes':'Create '+screen}</button>{editing&&<button type="button" onClick={resetForm}>Cancel edit</button>}</div>
   </form></section>
   <section className="pcc-prod-list"><div className="pcc-prod-list-heading"><h2>{titleFor(screen)} <span>{items.length}</span></h2><button type="button" className="pcc-prod-small" onClick={()=>setFilter(initialFilter(screen))}>Clear filters</button></div>
    <div className="pcc-prod-filters"><label className="pcc-prod-search">Search<input type="search" value={filter.query} onChange={e=>setFilter({...filter,query:e.currentTarget.value})} placeholder={'Search '+titleFor(screen).toLowerCase()}/></label>
     <label>Status<select value={filter.status} onChange={e=>setFilter({...filter,status:e.currentTarget.value as Filter['status'],category:''})}><option value="all">All active records</option><option value="open">Open</option><option value="complete">Completed</option><option value="deleted">Trash</option></select></label>
     <label>Priority<select value={filter.priority} onChange={e=>setFilter({...filter,priority:e.currentTarget.value as Filter['priority']})}><option value="all">Any priority</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></label>
     <label>Category<select value={filter.category} onChange={e=>setFilter({...filter,category:e.currentTarget.value})}><option value="">Any category</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
     <label>Sort<select value={filter.sort} onChange={e=>setFilter({...filter,sort:e.currentTarget.value as Filter['sort']})}><option value="due">Deadline</option><option value="priority">Priority</option><option value="title">Title</option></select></label></div>
    {items.length===0?<div className="pcc-prod-empty">{filter.status==='deleted'?'No items in trash.':'No matching items. Create one or change the filters.'}</div>:items.map(i=><ItemCard key={i.id} item={i} onEdit={()=>edit(i)} onFeedback={report} onAction={op=>{const r=store.change(i,op);report(r);if(r.ok&&editing?.id===i.id)resetForm();}}/>)}
   </section>
  </div>}
 </section>;
}
