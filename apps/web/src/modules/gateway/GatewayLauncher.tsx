import React,{useLayoutEffect,useMemo,useRef,useState} from 'react';
import {httpsUrl,searchDirectory,LIMITS,type Category,type Link,type Command,type Directory,type Failure} from '../../../../api/src/modules/gateway/domain';
import {VIEWS,emptyShortcuts,changeShortcuts,pruneShortcuts,isFavourite,shortcutView,filterShortcutCategory,type ShortcutView} from './shortcuts';
import type {Snapshot as PersistentSnapshot,Command as PersistentCommand} from './persistent-shortcuts';
import {GatewayMigration} from './GatewayMigration';
import type {GatewayMutation} from './directory-controller';
import './gateway.css';
import {showToast} from '../../core/toast-store';
// Integration supplies an authorised complete bounded snapshot and mutation adapter.
// No default links, network requests, browser storage, or production route here.
type MutationResult = {ok:true}|{ok:false;code:Failure|'UNAVAILABLE'|'UNAUTHENTICATED'};
type Persistent=Readonly<{state:PersistentSnapshot;submit:(command:PersistentCommand)=>Promise<void>}>;
type Props = {persistent?:Persistent;directory:Directory|null; status:'loading'|'ready'|'unavailable'; writeBlocked:boolean; mutate:(command:GatewayMutation)=>Promise<MutationResult>;importReady?:boolean|undefined;rollbackKey?:string|null|undefined};
const emptyCategory={label:'',order:0};
const emptyLink={label:'',url:'',categoryId:'',order:0};
const messages:Record<Failure|'UNAVAILABLE'|'UNAUTHENTICATED',string>={INVALID_INPUT:'Check the fields and HTTPS destination.',FORBIDDEN:'Access denied.',NOT_FOUND:'This item is no longer available.',CONFLICT:'The change conflicts with existing items.',PRECONDITION_REQUIRED:'Refresh before editing.',PRECONDITION_FAILED:'The item changed. Refresh and review your draft.',RATE_LIMITED:'Directory limit reached.',UNAVAILABLE:'Save could not be confirmed. Check the directory status before another action.',UNAUTHENTICATED:'Sign in again before editing.'};
export function GatewayLauncher(props:Props){
 if(props.status==='loading')return <section className="gateway" aria-label="Application directory" aria-busy="true"><div className="gw-empty"><p role="status">Loading application directory…</p><div className="gw-skeleton" aria-hidden="true">{[0,1,2].map(n=><span key={n}/>)}</div></div></section>;
 if(props.status!=='ready'||!props.directory)return <section className="gateway" aria-label="Application directory"><div className="gw-empty"><h2>Directory unavailable</h2><p role="alert">Refresh the directory to check your access. No records have been substituted.</p></div></section>;
 return <ReadyLauncher directory={props.directory} mutate={props.mutate} writeBlocked={props.writeBlocked!==false} persistent={props.persistent} importReady={props.importReady} rollbackKey={props.rollbackKey}/>;
}
// Parent must remount on any authenticated principal/session change.
function ReadyLauncher({directory,mutate,writeBlocked,persistent,importReady,rollbackKey}:{directory:Directory;mutate:Props['mutate'];writeBlocked:boolean;persistent?:Persistent|undefined;importReady?:boolean|undefined;rollbackKey?:string|null|undefined}){
 const [query,setQuery]=useState('');const [category,setCategory]=useState(emptyCategory);const [link,setLink]=useState(emptyLink);
 const [editingCategory,setEditingCategory]=useState<Category|null>(null);const [editingLink,setEditingLink]=useState<Link|null>(null);
 const [editor,setEditor]=useState<'category'|'link'|null>(null);
 const [sort,setSort]=useState<'saved'|'name'>('name');
 const [pending,setPending]=useState(false);const busy=useRef(false);const [notice,setNotice]=useState('');
 async function run(command:GatewayMutation,after?:()=>void){if(busy.current||writeBlocked)return;busy.current=true;setPending(true);setNotice('');try{const r=await mutate(command);if(r.ok){after?.();showToast('Saved.');}else setNotice(messages[r.code]??'Unable to save.');}catch{setNotice(messages.UNAVAILABLE);}finally{busy.current=false;setPending(false)}}
 const resetCategory=()=>{setEditingCategory(null);setCategory(emptyCategory);setEditor(null)};
 const resetLink=()=>{setEditingLink(null);setLink(emptyLink);setEditor(null)};
 const addCategory=()=>{setEditingLink(null);setEditingCategory(null);setCategory(emptyCategory);setEditor('category')};
 const addLink=(categoryId:string)=>{setEditingCategory(null);setEditingLink(null);setLink({...emptyLink,categoryId});setEditor('link')};
 const [view,setView]=useState<ShortcutView>('all');
 const [categoryFilter,setCategoryFilter]=useState('');
 const [local,setShortcuts]=useState(emptyShortcuts);
 const shortcuts=useMemo(()=>persistent?pruneShortcuts(directory,persistent.state.preferences??emptyShortcuts()):local,[directory,persistent?.state.preferences,!!persistent,local]);
 const blocked=!!persistent&&(pending||!persistent.state.preferences||persistent.state.blocked||persistent.state.busy);
 function save(command:PersistentCommand){if(persistent&&!blocked)void persistent.submit(command);}
 useLayoutEffect(()=>{setShortcuts(s=>pruneShortcuts(directory,s));},[directory]);
 const categorySelectable=view==='all'||view==='favourites'||view==='recent';
 const visible=useMemo(()=>{
  const result=filterShortcutCategory(shortcutView(searchDirectory(directory,query),shortcuts,view),categorySelectable?categoryFilter:'');
  if(sort!=='name'||view==='recent')return result;
  const byName=(a:{label:string},b:{label:string})=>a.label.localeCompare(b.label,'en',{sensitivity:'base',numeric:true});
  return {categories:result.categories,links:[...result.links].sort(byName)};
 },[directory,query,shortcuts,view,categorySelectable,categoryFilter,sort]);
 const visibleLinks=useMemo(()=>{const groups=new Map<string,Link[]>();for(const l of visible.links){const group=groups.get(l.categoryId);if(group)group.push(l);else groups.set(l.categoryId,[l]);}return groups;},[visible]);
 const categoryNames=useMemo(()=>new Map(directory.categories.map(c=>[c.id,c.label])),[directory]);
 const categoryCounts=useMemo(()=>{const counts=new Map<string,number>();for(const l of directory.links)counts.set(l.categoryId,(counts.get(l.categoryId)??0)+1);return counts;},[directory]);
 const chooseView=(v:ShortcutView)=>{setView(v);setCategoryFilter('')};
 function recordLaunch(l:Link){if(persistent)save({kind:'launch',link:{id:l.id,revision:l.revision}});else setShortcuts(s=>changeShortcuts(directory,s,{type:'launch',link:l}));}
 function renderLink(l:Link,showCategory=false){
  const safe=httpsUrl(l.url),pinned=isFavourite(directory,shortcuts,l);
  return <li className="gw-card" key={l.id}>
   <div className="gw-card-top"><span className="gw-monogram" aria-hidden="true">{Array.from(l.label.trim())[0]?.toLocaleUpperCase()||'?'}</span>{safe&&<button className="gw-star" type="button" aria-pressed={pinned} aria-label={(pinned?'Remove favourite ':'Add favourite ')+l.label} disabled={blocked} onClick={()=>persistent?save({kind:'toggle-favourite',link:{id:l.id,revision:l.revision}}):setShortcuts(s=>changeShortcuts(directory,s,{type:'toggle-favourite',link:l}))}><span aria-hidden="true">{pinned?'★':'☆'}</span></button>}</div>
   <div className="gw-card-copy">{safe?<a className="gw-card-link" href={safe.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={e=>{if(!e.defaultPrevented)recordLaunch(l)}} onAuxClick={e=>{if(e.button===1&&!e.defaultPrevented)recordLaunch(l)}}>{l.label} <span aria-hidden="true">↗</span></a>:<span>{l.label} (invalid destination)</span>}{safe&&<small>{safe.host}</small>}{showCategory&&<small>{categoryNames.get(l.categoryId)}</small>}</div>
   <div className="gw-card-actions"><button type="button" disabled={pending||writeBlocked} aria-label={'Edit '+l.label} onClick={()=>{setEditingCategory(null);setEditingLink(l);setLink({label:l.label,url:l.url,categoryId:l.categoryId,order:l.order});setEditor('link')}}>Edit</button><button type="button" disabled={pending||writeBlocked} aria-label={'Delete '+l.label} onClick={()=>{if(window.confirm('Delete '+l.label+' from your applications?'))void run({kind:'deleteLink',id:l.id,revision:l.revision},()=>{if(editingLink?.id===l.id)resetLink()})}}>Delete</button></div>
  </li>;
 }
 return <section className="gateway gw-library" aria-label="Application directory">
 <header className="gw-header"><div><small className="gw-overline">Your workspace</small><h2>Applications <span className="gw-count">{directory.links.length}</span></h2><p className="gw-muted">{directory.categories.length} {directory.categories.length===1?'category':'categories'} · {persistent&&!persistent.state.preferences?(persistent.state.busy?'Loading shortcuts…':'Saved shortcuts unavailable'):`${shortcuts.favourites.length} favourites`}</p></div>
 <div className="gateway-actions"><button className="gw-primary" type="button" disabled={pending||writeBlocked||!directory.categories.length} onClick={()=>addLink(categoryNames.has(categoryFilter)?categoryFilter:directory.categories[0]?.id||'')}>Add application</button><button type="button" disabled={pending||writeBlocked} onClick={addCategory}>Add category</button></div></header>
 <div className="gw-tabs" role="group" aria-label="Application views">{VIEWS.map(v=><button type="button" key={v.id} aria-pressed={view===v.id} onClick={()=>chooseView(v.id)}>{v.label}</button>)}</div>
 <div className="gw-toolbar"><label className="gw-search"><span className="gw-sr-only">Search applications</span><input type="search" placeholder="Search applications…" maxLength={120} value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button type="button" aria-label="Clear search" onClick={()=>setQuery('')}>Clear</button>}</label>
 {view!=='recent'&&<label className="gw-sort"><span className="gw-sr-only">Sort applications</span><select value={sort} onChange={e=>setSort(e.target.value==='name'?'name':'saved')}><option value="saved">Saved order</option><option value="name">Name A–Z</option></select></label>}
 {view==='recent'&&<button type="button" disabled={blocked||!shortcuts.recent.length} onClick={()=>persistent?save({kind:'clear-recent'}):setShortcuts(s=>changeShortcuts(directory,s,{type:'clear-recent'}))}>Clear recent launches</button>}
 <span className="gw-muted" role="status">{visible.links.length} shown</span></div>
 {categorySelectable&&<div className="gw-categories" role="group" aria-label="Filter by category"><button type="button" aria-pressed={categoryFilter===''} onClick={()=>setCategoryFilter('')}>All categories</button>{categoryFilter&&!categoryNames.has(categoryFilter)&&<button type="button" aria-pressed="true" onClick={()=>setCategoryFilter('')}>Unavailable category</button>}{directory.categories.map(c=><button type="button" key={c.id} aria-pressed={categoryFilter===c.id} onClick={()=>setCategoryFilter(c.id)}>{c.label} <span>{categoryCounts.get(c.id)??0}</span></button>)}</div>}
 <div className="gw-utility"><GatewayMigration directory={directory} commit={importReady&&!writeBlocked&&!pending?(command=>void run(command)):undefined} rollbackKey={rollbackKey}/><details><summary>Link and shortcut privacy</summary><p>Use approved public HTTPS destinations only. Never include credentials, private identifiers or sensitive information in labels or URLs. {persistent?'Favourites and recent launches are saved only in the authorised shortcut store.':'Favourites and recent launches are session-only and reset when the session ends.'} Recent launches record directory clicks, not browsing history or successful visits.</p></details></div>
 {blocked&&persistent&&<p className="gw-muted" role="status">Shortcut changes are temporarily unavailable. Links can still open without recording a launch.</p>}
 <p role="status" aria-live="polite">{notice}</p>
 {editor&&<div className="gateway-forms" aria-label="Application editor">
 {editor==='category'&&<form onSubmit={e=>{e.preventDefault();void run(editingCategory?{kind:'editCategory',id:editingCategory.id,revision:editingCategory.revision,...category}:{kind:'createCategory',...category},resetCategory)}}>
 <fieldset disabled={pending||writeBlocked}><legend>{editingCategory?'Edit category':'Add category'}</legend><label>Name <input autoFocus required maxLength={LIMITS.categoryLabel*2} value={category.label} onChange={e=>setCategory({...category,label:e.target.value})}/></label><label>Order <input type="number" min={0} max={LIMITS.order} step={1} required value={Number.isNaN(category.order)?'':category.order} onChange={e=>setCategory({...category,order:e.target.valueAsNumber})}/></label><button type="submit">Save category</button><button type="button" disabled={pending} onClick={resetCategory}>Cancel</button></fieldset></form>}
 {editor==='link'&&<form onSubmit={e=>{e.preventDefault();if(!httpsUrl(link.url)){setNotice(messages.INVALID_INPUT);return}void run(editingLink?{kind:'editLink',id:editingLink.id,revision:editingLink.revision,...link}:{kind:'createLink',...link},resetLink)}}>
 <fieldset disabled={pending||writeBlocked||!directory.categories.length}><legend>{editingLink?'Edit application':'Add application'}</legend><p className="gw-editor-help">Public HTTPS links only. No credentials or private identifiers.</p><label>Category <select autoFocus required value={link.categoryId} onChange={e=>setLink({...link,categoryId:e.target.value})}><option value="">Choose category</option>{directory.categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label><label>Name <input required maxLength={LIMITS.linkLabel*2} value={link.label} onChange={e=>setLink({...link,label:e.target.value})}/></label><label>HTTPS URL <input type="url" required maxLength={LIMITS.url} value={link.url} onChange={e=>setLink({...link,url:e.target.value})}/></label><label>Order <input type="number" min={0} max={LIMITS.order} step={1} required value={Number.isNaN(link.order)?'':link.order} onChange={e=>setLink({...link,order:e.target.valueAsNumber})}/></label><button type="submit">Save application</button><button type="button" disabled={pending} onClick={resetLink}>Cancel</button></fieldset></form>}</div>}
 {!visible.categories.length&&<p className="gw-empty">{persistent&&!persistent.state.preferences&&(view==='favourites'||view==='recent')?(persistent.state.busy?'Loading saved shortcuts…':'Saved shortcuts unavailable.'):query.trim()||categoryFilter?'No matching applications.':view==='favourites'?'Pin applications to see them here.':view==='recent'?'Launch an application to see it here.':view==='entertainment'||view==='engineering'?'Create a category named '+(view==='entertainment'?'Entertainment':'Engineering')+' and add approved links when directory editing is available.':'Add a category to get started.'}</p>}
 {view==='recent'?<section className="gateway-category" aria-label="Recent launches"><ul>{visible.links.map(l=>renderLink(l,true))}</ul></section>:visible.categories.map(c=><section key={c.id} className="gateway-category"><header className="gw-category-heading"><h3>{c.label}</h3><span className="gw-count">{categoryCounts.get(c.id)??0}</span><div className="gateway-actions"><button type="button" disabled={pending||writeBlocked} onClick={()=>addLink(c.id)}>Add link</button><button type="button" disabled={pending||writeBlocked} onClick={()=>{setEditingLink(null);setEditingCategory(c);setCategory({label:c.label,order:c.order});setEditor('category')}}>Edit category</button><button disabled={pending||writeBlocked||directory.links.some(l=>l.categoryId===c.id)} onClick={()=>void run({kind:'deleteCategory',id:c.id,revision:c.revision},()=>{if(editingCategory?.id===c.id)resetCategory()})}>Delete empty category</button></div></header>
 {!visibleLinks.get(c.id)?.length&&<p>No applications in this category{query.trim()?' match your search':''}.</p>}<ul>{(visibleLinks.get(c.id)??[]).map(l=>renderLink(l))}</ul></section>)}
 </section>
}
