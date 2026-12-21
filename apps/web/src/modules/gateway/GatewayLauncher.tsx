import React,{useLayoutEffect,useRef,useState} from 'react';
import {httpsUrl,searchDirectory,LIMITS,type Category,type Link,type Command,type Directory,type Failure} from '../../../../api/src/modules/gateway/domain';
import {VIEWS,emptyShortcuts,changeShortcuts,pruneShortcuts,isFavourite,shortcutView,filterShortcutCategory,type ShortcutView} from './shortcuts';
import type {Snapshot as PersistentSnapshot,Command as PersistentCommand} from './persistent-shortcuts';
import {GatewayMigration} from './GatewayMigration';
import type {GatewayMutation} from './directory-controller';
import './gateway.css';
// Integration supplies an authorised complete bounded snapshot and mutation adapter.
// No default links, network requests, browser storage, or production route here.
type MutationResult = {ok:true}|{ok:false;code:Failure|'UNAVAILABLE'|'UNAUTHENTICATED'};
type Persistent=Readonly<{state:PersistentSnapshot;submit:(command:PersistentCommand)=>Promise<void>}>;
type Props = {persistent?:Persistent;directory:Directory|null; status:'loading'|'ready'|'unavailable'; writeBlocked:boolean; mutate:(command:GatewayMutation)=>Promise<MutationResult>;importReady?:boolean|undefined;rollbackKey?:string|null|undefined};
const emptyCategory={label:'',order:0};
const emptyLink={label:'',url:'',categoryId:'',order:0};
const messages:Record<Failure|'UNAVAILABLE'|'UNAUTHENTICATED',string>={INVALID_INPUT:'Check the fields and HTTPS destination.',FORBIDDEN:'Access denied.',NOT_FOUND:'This item is no longer available.',CONFLICT:'The change conflicts with existing items.',PRECONDITION_REQUIRED:'Refresh before editing.',PRECONDITION_FAILED:'The item changed. Refresh and review your draft.',RATE_LIMITED:'Directory limit reached.',UNAVAILABLE:'Save could not be confirmed. Check the directory status before another action.',UNAUTHENTICATED:'Sign in again before editing.'};
export function GatewayLauncher(props:Props){
 if(props.status==='loading')return <section aria-label="Application directory"><p role="status">Loading directory…</p></section>;
 if(props.status!=='ready'||!props.directory)return <section aria-label="Application directory"><p role="alert">Directory unavailable.</p></section>;
 return <ReadyLauncher directory={props.directory} mutate={props.mutate} writeBlocked={props.writeBlocked!==false} persistent={props.persistent} importReady={props.importReady} rollbackKey={props.rollbackKey}/>;
}
// Parent must remount on any authenticated principal/session change.
function ReadyLauncher({directory,mutate,writeBlocked,persistent,importReady,rollbackKey}:{directory:Directory;mutate:Props['mutate'];writeBlocked:boolean;persistent?:Persistent|undefined;importReady?:boolean|undefined;rollbackKey?:string|null|undefined}){
 const [query,setQuery]=useState('');const [category,setCategory]=useState(emptyCategory);const [link,setLink]=useState(emptyLink);
 const [editingCategory,setEditingCategory]=useState<Category|null>(null);const [editingLink,setEditingLink]=useState<Link|null>(null);
 const [pending,setPending]=useState(false);const busy=useRef(false);const [notice,setNotice]=useState('');
 async function run(command:GatewayMutation,after?:()=>void){if(busy.current||writeBlocked)return;busy.current=true;setPending(true);setNotice('');try{const r=await mutate(command);if(r.ok){after?.();setNotice('Saved.');}else setNotice(messages[r.code]??'Unable to save.');}catch{setNotice(messages.UNAVAILABLE);}finally{busy.current=false;setPending(false)}}
 const resetCategory=()=>{setEditingCategory(null);setCategory(emptyCategory)};
 const resetLink=()=>{setEditingLink(null);setLink(emptyLink)};
 const [view,setView]=useState<ShortcutView>('all');
 const [categoryFilter,setCategoryFilter]=useState('');
 const [local,setShortcuts]=useState(emptyShortcuts);
 const shortcuts=persistent?pruneShortcuts(directory,persistent.state.preferences??emptyShortcuts()):local;
 const blocked=!!persistent&&(!persistent.state.preferences||persistent.state.blocked||persistent.state.busy);
 function save(command:PersistentCommand){if(persistent&&!blocked)void persistent.submit(command);}
 useLayoutEffect(()=>{setShortcuts(s=>pruneShortcuts(directory,s));},[directory]);
 const categorySelectable=view==='all'||view==='favourites'||view==='recent';
 const visible=filterShortcutCategory(shortcutView(searchDirectory(directory,query),shortcuts,view),categorySelectable?categoryFilter:'');
 function recordLaunch(l:Link){if(persistent)save({kind:'launch',link:{id:l.id,revision:l.revision}});else setShortcuts(s=>changeShortcuts(directory,s,{type:'launch',link:l}));}
 function renderLink(l:Link,showCategory=false){
  const safe=httpsUrl(l.url),pinned=isFavourite(directory,shortcuts,l);
  return <li key={l.id}><div>{safe?<a href={safe.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={e=>{if(!e.defaultPrevented)recordLaunch(l)}} onAuxClick={e=>{if(e.button===1&&!e.defaultPrevented)recordLaunch(l)}}>{l.label} <span aria-hidden="true">↗</span></a>:<span>{l.label} (invalid destination)</span>}{safe&&<small>{safe.host}</small>}{showCategory&&<small>{directory.categories.find(c=>c.id===l.categoryId)?.label}</small>}</div><div className="gateway-actions">{safe&&<button type="button" aria-pressed={pinned} aria-label={(pinned?'Remove favourite ':'Add favourite ')+l.label} disabled={blocked} onClick={()=>persistent?save({kind:'toggle-favourite',link:{id:l.id,revision:l.revision}}):setShortcuts(s=>changeShortcuts(directory,s,{type:'toggle-favourite',link:l}))}>{pinned?'Unpin':'Pin'}</button>}<button disabled={pending||writeBlocked} aria-label={'Edit '+l.label} onClick={()=>{setEditingLink(l);setLink({label:l.label,url:l.url,categoryId:l.categoryId,order:l.order})}}>Edit</button><button disabled={pending||writeBlocked} aria-label={'Delete '+l.label} onClick={()=>void run({kind:'deleteLink',id:l.id,revision:l.revision},()=>{if(editingLink?.id===l.id)resetLink()})}>Delete</button></div></li>;
 }
 return <section className="gateway" aria-label="Application directory"><h2>Applications</h2>
 <p>Use approved destinations only. Never include credentials, private identifiers or sensitive information in labels or URLs.</p>
 <p>{persistent?'Favourites and recent launches are saved only in the authorised shortcut store.':'Favourites and recent launches are session-only and reset when the session ends.'} Recent launches record directory clicks, not browsing history or successful visits. {blocked?'Saved shortcut changes are unavailable; links still open without recording a launch.':''}</p>
 <div className="gateway-actions" role="group" aria-label="Application views">{VIEWS.map(v=><button type="button" key={v.id} aria-pressed={view===v.id} onClick={()=>{setView(v.id);setCategoryFilter('')}}>{v.label}</button>)}{view==='recent'&&<button type="button" disabled={blocked||!shortcuts.recent.length} onClick={()=>persistent?save({kind:'clear-recent'}):setShortcuts(s=>changeShortcuts(directory,s,{type:'clear-recent'}))}>Clear recent launches</button>}</div>
 <label>Search applications <input type="search" maxLength={120} value={query} onChange={e=>setQuery(e.target.value)}/></label>
 {categorySelectable&&<label>Filter by category <select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">All categories</option>{categoryFilter&&!directory.categories.some(c=>c.id===categoryFilter)&&<option value={categoryFilter}>Unavailable category</option>}{directory.categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label>}
 <GatewayMigration directory={directory} commit={importReady&&!writeBlocked&&!pending?(command=>void run(command)):undefined} rollbackKey={rollbackKey}/>
 <p role="status" aria-live="polite">{notice}</p>
 <div className="gateway-forms">
 <form onSubmit={e=>{e.preventDefault();void run(editingCategory?{kind:'editCategory',id:editingCategory.id,revision:editingCategory.revision,...category}:{kind:'createCategory',...category},resetCategory)}}>
 <fieldset disabled={pending||writeBlocked}><legend>{editingCategory?'Edit category':'Add category'}</legend><label>Name <input required maxLength={LIMITS.categoryLabel*2} value={category.label} onChange={e=>setCategory({...category,label:e.target.value})}/></label><label>Order <input type="number" min={0} max={LIMITS.order} step={1} required value={Number.isNaN(category.order)?'':category.order} onChange={e=>setCategory({...category,order:e.target.valueAsNumber})}/></label><button type="submit">Save category</button>{editingCategory&&<button type="button" onClick={resetCategory}>Cancel</button>}</fieldset></form>
 <form onSubmit={e=>{e.preventDefault();if(!httpsUrl(link.url)){setNotice(messages.INVALID_INPUT);return}void run(editingLink?{kind:'editLink',id:editingLink.id,revision:editingLink.revision,...link}:{kind:'createLink',...link},resetLink)}}>
 <fieldset disabled={pending||writeBlocked||!directory.categories.length}><legend>{editingLink?'Edit application':'Add application'}</legend><label>Category <select required value={link.categoryId} onChange={e=>setLink({...link,categoryId:e.target.value})}><option value="">Choose category</option>{directory.categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label><label>Name <input required maxLength={LIMITS.linkLabel*2} value={link.label} onChange={e=>setLink({...link,label:e.target.value})}/></label><label>HTTPS URL <input type="url" required maxLength={LIMITS.url} value={link.url} onChange={e=>setLink({...link,url:e.target.value})}/></label><label>Order <input type="number" min={0} max={LIMITS.order} step={1} required value={Number.isNaN(link.order)?'':link.order} onChange={e=>setLink({...link,order:e.target.valueAsNumber})}/></label><button type="submit">Save application</button>{editingLink&&<button type="button" onClick={resetLink}>Cancel</button>}</fieldset></form></div>
 {!visible.categories.length&&<p>{persistent&&!persistent.state.preferences&&(view==='favourites'||view==='recent')?(persistent.state.busy?'Loading saved shortcuts…':'Saved shortcuts unavailable.'):query.trim()||categoryFilter?'No matching applications.':view==='favourites'?'Pin applications to see them here.':view==='recent'?'Launch an application to see it here.':view==='entertainment'||view==='engineering'?'Create a category named '+(view==='entertainment'?'Entertainment':'Engineering')+' and add approved links when directory editing is available.':'Add a category to get started.'}</p>}
 {view==='recent'?<section className="gateway-category" aria-label="Recent launches"><ul>{visible.links.map(l=>renderLink(l,true))}</ul></section>:visible.categories.map(c=><section key={c.id} className="gateway-category"><h3>{c.label}</h3><div className="gateway-actions"><button disabled={pending||writeBlocked} onClick={()=>{setEditingCategory(c);setCategory({label:c.label,order:c.order})}}>Edit category</button><button disabled={pending||writeBlocked||directory.links.some(l=>l.categoryId===c.id)} onClick={()=>void run({kind:'deleteCategory',id:c.id,revision:c.revision},()=>{if(editingCategory?.id===c.id)resetCategory()})}>Delete empty category</button></div>
 {!visible.links.some(l=>l.categoryId===c.id)&&<p>No applications in this category{query.trim()?' match your search':''}.</p>}<ul>{visible.links.filter(l=>l.categoryId===c.id).map(l=>renderLink(l))}</ul></section>)}
 </section>
}
