import React,{useLayoutEffect,useMemo,useRef,useState} from 'react';
import {httpsUrl,searchDirectory,LIMITS,type Category,type Link,type Command,type Directory} from '../../../../api/src/modules/gateway/domain';
import {VIEWS,emptyShortcuts,changeShortcuts,pruneShortcuts,isFavourite,shortcutView,filterShortcutCategory,type ShortcutView} from './shortcuts';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {workspaceHref} from '../workspace/workspace-navigation';
import {OwnPageTiles} from './OwnPages';
import {findOwnPages,useOwnPages} from './own-pages';
import {groupStyles,tileStyle} from './tile-groups';
import {IconImport,LinkIconEditor,TileIcon,type LinkIcons} from './LinkIcons';
import type {Snapshot as PersistentSnapshot,Command as PersistentCommand} from './persistent-shortcuts';
import {takeFocus} from './SaveMessage';
import {GatewayMigration} from './GatewayMigration';
import {IMPORT_UNDONE} from './migration';
import type {GatewayMutation,MutationResult} from './directory-controller';
import './gateway.css';
import {byName} from '../../core/by-name';
import {showToast} from '../../core/toast-store';
import {useUnsavedText} from '../../core/use-unsaved-text';
// Integration supplies an authorised complete bounded snapshot and mutation adapter.
// No default links, network requests, browser storage, or production route here.
type Persistent=Readonly<{state:PersistentSnapshot;submit:(command:PersistentCommand)=>Promise<void>}>;
type Props = {persistent?:Persistent;directory:Directory|null; status:'loading'|'ready'|'unavailable'; writeBlocked:boolean; mutate:(command:GatewayMutation)=>Promise<MutationResult>;importReady?:boolean|undefined;rollbackKey?:string|null|undefined;icons?:LinkIcons|undefined;tools?:React.ReactNode};
const emptyCategory={label:'',order:0};
const emptyLink={label:'',url:'',categoryId:'',order:0};
// UNAVAILABLE is empty because the page says it, with its button.
const messages:Record<Extract<MutationResult,{ok:false}>['code'],string>={INVALID_INPUT:'Check the fields and HTTPS destination.',FORBIDDEN:'Access denied.',NOT_FOUND:'This was deleted somewhere else, so your change was not saved.',CONFLICT:'Your change was not saved. Check what you entered and try again.',PRECONDITION_REQUIRED:'Refresh before editing.',PRECONDITION_FAILED:'This was changed somewhere else, so your change was not saved. The page now shows the latest version. Start your change again from there.',RATE_LIMITED:'There is no room for more, so your change was not saved.',UNSAVED:'Your change was not saved. Try again.',UNAVAILABLE:'',UNREACHED:'The server could not be reached, so nothing was changed. Try again.',UNAUTHENTICATED:'Sign in again before editing.'};
const PAGES='Pages in this app';
const saveName=(command:GatewayMutation)=>command.kind+('id' in command?':'+command.id:'');
export function GatewayLauncher(props:Props){
 if(props.status==='loading')return <section className="gateway" aria-label="Application directory" aria-busy="true"><div className="gw-empty"><p role="status">Loading application directory…</p><div className="gw-skeleton" aria-hidden="true">{[0,1,2].map(n=><span key={n}/>)}</div></div></section>;
 // The page above says why, with a button to try again.
 if(props.status!=='ready'||!props.directory)return <section className="gateway" aria-label="Application directory"/>;
 return <ReadyLauncher directory={props.directory} mutate={props.mutate} writeBlocked={props.writeBlocked!==false} persistent={props.persistent} importReady={props.importReady} rollbackKey={props.rollbackKey} icons={props.icons} tools={props.tools}/>;
}
// Outside the heading, so the heading stays the category's exact name.
function CategoryCount({count}:{count:number}){return <span className="gw-count">{count}<span className="gw-sr-only">{count===1?' application':' applications'}</span></span>;}
// Parent must remount on any authenticated principal/session change.
function ReadyLauncher({directory,mutate,writeBlocked,persistent,importReady,rollbackKey,icons,tools}:{directory:Directory;mutate:Props['mutate'];writeBlocked:boolean;persistent?:Persistent|undefined;importReady?:boolean|undefined;rollbackKey?:string|null|undefined;icons?:LinkIcons|undefined;tools?:React.ReactNode}){
 const [query,setQuery]=useState('');const [category,setCategory]=useState(emptyCategory);const [link,setLink]=useState(emptyLink);
 const [editingCategory,setEditingCategory]=useState<Category|null>(null);const [editingLink,setEditingLink]=useState<Link|null>(null);
 const [editor,setEditor]=useState<'category'|'link'|null>(null);
 // A new one counts once it has a name or an address: its category and place are filled in already.
 const typedLink=({label,url,categoryId,order}:typeof link)=>editingLink?[label,url,categoryId,order]:[label,url],typedCategory=({label,order}:typeof category)=>editingCategory?[label,order]:[label];
 useUnsavedText(editor==='link'?typedLink(link):editor==='category'?typedCategory(category):null,editor==='link'?typedLink(editingLink??emptyLink):editor==='category'?typedCategory(editingCategory??emptyCategory):null);
 const [sort,setSort]=useState<'saved'|'name'>('name');
 // The name of the save under way, so only the button that was pressed says so. The refs stop a second press
 // that arrives before the buttons are redrawn.
 const [saving,setSaving]=useState(''),pending=saving!=='';const busy=useRef(false);const [notice,setNotice]=useState(''),[done,setDone]=useState(''),failed=notice!==''&&notice!==done;
 const [pinning,setPinning]=useState('');const pinBusy=useRef(false);
 const press=(name:string,text:React.ReactNode,label?:string)=>{const pressed=saving===name||pinning===name;return {'aria-busy':pressed||undefined,'aria-label':pressed?undefined:label,children:pressed?'Saving…':text};};
 const noticeRef=useRef<HTMLParagraphElement>(null),manage=useRef<HTMLButtonElement>(null),[imported,setImported]=useState(''),[transfers,setTransfers]=useState(0);
 // An import panel closes only once its save is confirmed. The message replaces it, and
 // takes the focus unless that has already moved elsewhere.
 function confirmed(message:string){setDone(message);setNotice(message);const at=document.activeElement;if(!at||at===document.body||at.closest('.gw-utility')||noticeRef.current?.contains(at))noticeRef.current?.focus();}
 function refused(message:string){setNotice(message);if(message)takeFocus(noticeRef.current);}
 async function run(command:GatewayMutation,after?:()=>void,done?:string){if(busy.current||writeBlocked)return;busy.current=true;setSaving(saveName(command));if(command.kind!=='rollbackImport')setNotice('');try{const r=await mutate(command);if(r.ok){after?.();if(done)confirmed(done);else showToast('Saved.');}else refused(messages[r.code]??'Unable to save.');}catch{setNotice(messages.UNAVAILABLE);}finally{busy.current=false;setSaving('')}}
 // The new key closes and clears the links panel.
 const transfer=(command:GatewayMutation,done:string)=>void run(command,()=>{if(command.kind==='importPortable')setImported(done);setTransfers(n=>n+1);},done);
 const resetCategory=()=>{setEditingCategory(null);setCategory(emptyCategory);setEditor(null)};
 const resetLink=()=>{setEditingLink(null);setLink(emptyLink);setEditor(null)};
 const addCategory=()=>{setEditingLink(null);setEditingCategory(null);setCategory(emptyCategory);setEditor('category')};
 const addLink=(categoryId:string)=>{setEditingCategory(null);setEditingLink(null);setLink({...emptyLink,categoryId});setEditor('link')};
 // The chosen view and category come from the address, so they survive reload and Back.
 const {focus}=useRouteFocus(),linked=focus?.view==='apps'?focus:null,view:ShortcutView=linked?.tab??'all',categoryFilter=linked?.category??'';
 const select=(tab:ShortcutView,category:string)=>navigate(workspaceHref('gateway',tab==='all'&&!category?undefined:{view:'apps',tab,category:category||null})??workspaceHref('gateway')!);
 // An empty directory has nothing to launch, so it opens ready for the first category.
 const [managing,setManaging]=useState(()=>!directory.categories.length);
 const [local,setShortcuts]=useState(emptyShortcuts);
 const shortcuts=useMemo(()=>persistent?pruneShortcuts(directory,persistent.state.preferences??emptyShortcuts()):local,[directory,persistent?.state.preferences,!!persistent,local]);
 const blocked=!!persistent&&(pending||!persistent.state.preferences||persistent.state.blocked||persistent.state.busy);
 async function save(command:PersistentCommand,name:string){if(!persistent||blocked||pinBusy.current)return;if(failed)setNotice('');pinBusy.current=true;setPinning(name);try{await persistent.submit(command);}finally{pinBusy.current=false;setPinning('');}}
 useLayoutEffect(()=>{setShortcuts(s=>pruneShortcuts(directory,s));},[directory]);
 const categorySelectable=view==='all'||view==='favourites'||view==='recent';
 const inOrder=<T extends {label:string}>(list:readonly T[])=>sort==='name'?[...list].sort((a,b)=>byName(a.label,b.label)):list;
 const visible=useMemo(()=>{
  const result=filterShortcutCategory(shortcutView(searchDirectory(directory,query),shortcuts,view),categorySelectable?categoryFilter:'');
  if(view==='recent')return result;
  return {categories:inOrder(result.categories),links:inOrder(result.links)};
 },[directory,query,shortcuts,view,categorySelectable,categoryFilter,sort]);
 const visibleLinks=useMemo(()=>{const groups=new Map<string,Link[]>();for(const l of visible.links){const group=groups.get(l.categoryId);if(group)group.push(l);else groups.set(l.categoryId,[l]);}return groups;},[visible]);
 const categoryNames=useMemo(()=>new Map(directory.categories.map(c=>[c.id,c.label])),[directory]);
 const categoryCounts=useMemo(()=>{const counts=new Map<string,number>();for(const l of directory.links)counts.set(l.categoryId,(counts.get(l.categoryId)??0)+1);return counts;},[directory]);
 // A chosen view or category narrows the page to applications, so only the full list also finds the app's own pages.
 const ownPages=useOwnPages(),foundPages=useMemo(()=>view==='all'&&!categoryFilter?findOwnPages(ownPages,query):[],[ownPages,query,view,categoryFilter]);
 const chooseView=(v:ShortcutView)=>select(v,'');
 const toggleManaging=()=>{if(managing){resetCategory();resetLink()}setManaging(!managing)};
 // Its result is never shown, so it does not hold up the next star either.
 function recordLaunch(l:Link){if(persistent){if(!blocked)void persistent.submit({kind:'launch',link:{id:l.id,revision:l.revision}});}else setShortcuts(s=>changeShortcuts(directory,s,{type:'launch',link:l}));}
 function renderLink(l:Link,index:number,showCategory=false){
  const safe=httpsUrl(l.url),pinned=isFavourite(directory,shortcuts,l);
  return <li className="gw-card" key={l.id} style={tileStyle(index)}>
   <TileIcon name={l.label} src={icons?.icons.get(l.id)}/>
   {safe?<a className="gw-card-link" href={safe.url} target="_blank" title={safe.host} rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={e=>{if(!e.defaultPrevented)recordLaunch(l)}} onAuxClick={e=>{if(e.button===1&&!e.defaultPrevented)recordLaunch(l)}}><span className="gw-card-name">{l.label}</span></a>:<span className="gw-card-name">{l.label} (invalid destination)</span>}
   {safe&&managing&&<small>{safe.host}</small>}{showCategory&&<small>{categoryNames.get(l.categoryId)}</small>}
   {safe&&<button className="gw-star" type="button" aria-pressed={pinned} disabled={blocked} onClick={()=>persistent?void save({kind:'toggle-favourite',link:{id:l.id,revision:l.revision}},'star:'+l.id):setShortcuts(s=>changeShortcuts(directory,s,{type:'toggle-favourite',link:l}))} {...press('star:'+l.id,<span aria-hidden="true">{pinned?'★':'☆'}</span>,(pinned?'Remove favourite ':'Add favourite ')+l.label)}/>}
   {managing&&<div className="gw-card-actions"><button type="button" disabled={pending||writeBlocked} aria-label={'Edit '+l.label} onClick={()=>{setEditingCategory(null);setEditingLink(l);setLink({label:l.label,url:l.url,categoryId:l.categoryId,order:l.order});setEditor('link')}}>Edit</button><button type="button" disabled={pending||writeBlocked} onClick={()=>{if(window.confirm('Delete '+l.label+' from your applications?'))void run({kind:'deleteLink',id:l.id,revision:l.revision},()=>{if(editingLink?.id===l.id)resetLink()})}} {...press('deleteLink:'+l.id,'Delete','Delete '+l.label)}/></div>}
  </li>;
 }
 // Empty categories matter only while managing them or when one is chosen by name.
 const shown=useMemo(()=>managing||categoryFilter?visible.categories:visible.categories.filter(c=>visibleLinks.has(c.id)),[managing,categoryFilter,visible,visibleLinks]);
 const pageCount=foundPages.length;
 const panels=useMemo(()=>groupStyles([...(pageCount?[{label:PAGES,count:pageCount}]:[]),...shown.map(c=>({label:c.label,count:visibleLinks.get(c.id)?.length??0}))],managing),[pageCount,shown,visibleLinks,managing]);
 return <section className={'gateway gw-library'+(managing?' gw-managing':'')} aria-label="Application directory">
 <header className="gw-header"><h2>Other applications <span className="gw-count">{directory.links.length}</span></h2>
 <label className="gw-search"><span className="gw-sr-only">Search applications and pages</span><input type="search" placeholder="Search applications and pages…" maxLength={120} value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button type="button" aria-label="Clear search" onClick={()=>setQuery('')}>Clear</button>}</label>
 {categorySelectable&&<label><span className="gw-sr-only">Filter by category</span><select className="gw-filter" value={categoryFilter} onChange={e=>select(view,e.target.value)}><option value="">All categories</option>{categoryFilter&&!categoryNames.has(categoryFilter)&&<option value={categoryFilter}>Unavailable category</option>}{inOrder(directory.categories).map(c=><option key={c.id} value={c.id}>{c.label} ({categoryCounts.get(c.id)??0})</option>)}</select></label>}
 <label><span className="gw-sr-only">Application view</span><select className="gw-view" value={view} onChange={e=>chooseView(VIEWS.find(v=>v.id===e.target.value)?.id??'all')}>{VIEWS.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
 {view==='recent'&&<button type="button" disabled={blocked||!shortcuts.recent.length} onClick={()=>persistent?void save({kind:'clear-recent'},'clear-recent'):setShortcuts(s=>changeShortcuts(directory,s,{type:'clear-recent'}))} {...press('clear-recent','Clear recent launches')}/>}
 <button ref={manage} type="button" aria-expanded={managing} disabled={pending} onClick={toggleManaging}>{managing?'Done':'Manage'}</button>
 <span className="gw-sr-only" role="status">{visible.links.length+foundPages.length} shown</span><span className="gw-sr-only" role="status">{pending||pinning?'Saving…':''}</span></header>
 <p ref={noticeRef} className={failed?'gw-said':undefined} tabIndex={-1} role="status" aria-live="polite">{notice}{failed&&<> <button type="button" onClick={()=>setNotice('')}>Close</button></>}{notice&&notice===imported&&rollbackKey&&<> <button type="button" disabled={!importReady||pending||writeBlocked} onClick={()=>transfer({kind:'rollbackImport',originalKey:rollbackKey},IMPORT_UNDONE)} {...press('rollbackImport','Undo import')}/></>}</p>
 {managing&&<div className="gw-manage" role="group" aria-label="Manage applications">
 <div className="gateway-actions"><button className="gw-primary" type="button" disabled={pending||writeBlocked||!directory.categories.length} onClick={()=>addLink(categoryNames.has(categoryFilter)?categoryFilter:directory.categories[0]?.id||'')}>Add application</button><button type="button" disabled={pending||writeBlocked} onClick={addCategory}>Add category</button>
 {view!=='recent'&&<label className="gw-sort"><span className="gw-sr-only">Sort applications</span><select value={sort} onChange={e=>setSort(e.target.value==='name'?'name':'saved')}><option value="saved">Saved order</option><option value="name">Name A–Z</option></select></label>}
 {tools}</div>
 <div className="gw-utility"><GatewayMigration key={transfers} directory={directory} commit={importReady&&(pending||!writeBlocked)?transfer:undefined} saving={saving} rollbackKey={rollbackKey}/>{icons?.available?<IconImport directory={directory} icons={icons} onSaved={message=>{showToast(message);takeFocus(manage.current);}}/>:icons&&<span>{icons.failed?'Icons could not be loaded.':'Icons are not set up yet.'}</span>}<details><summary>Link and shortcut privacy</summary><p>Use approved public HTTPS destinations only. Never include credentials, private identifiers or sensitive information in labels or URLs. {persistent?'Favourites and recent launches are saved only in the authorised shortcut store.':'Favourites and recent launches are session-only and reset when the session ends.'} Recent launches record directory clicks, not browsing history or successful visits.</p></details></div>
 </div>}
 {editor&&<div className="gateway-forms" aria-label="Application editor">
 {editor==='category'&&<form onSubmit={e=>{e.preventDefault();void run(editingCategory?{kind:'editCategory',id:editingCategory.id,revision:editingCategory.revision,...category}:{kind:'createCategory',...category},resetCategory)}}>
 <fieldset disabled={pending||writeBlocked}><legend>{editingCategory?'Edit category':'Add category'}</legend><label>Name <input autoFocus required maxLength={LIMITS.categoryLabel*2} value={category.label} onChange={e=>setCategory({...category,label:e.target.value})}/></label><label>Order <input type="number" min={0} max={LIMITS.order} step={1} required value={Number.isNaN(category.order)?'':category.order} onChange={e=>setCategory({...category,order:e.target.valueAsNumber})}/></label><button type="submit" {...press(editingCategory?'editCategory:'+editingCategory.id:'createCategory','Save category')}/><button type="button" disabled={pending} onClick={resetCategory}>Cancel</button></fieldset></form>}
 {editor==='link'&&<form onSubmit={e=>{e.preventDefault();if(!httpsUrl(link.url)){setNotice(messages.INVALID_INPUT);return}void run(editingLink?{kind:'editLink',id:editingLink.id,revision:editingLink.revision,...link}:{kind:'createLink',...link},resetLink)}}>
 <fieldset disabled={pending||writeBlocked||!directory.categories.length}><legend>{editingLink?'Edit application':'Add application'}</legend><p className="gw-editor-help">Public HTTPS links only. No credentials or private identifiers.</p><label>Category <select autoFocus required value={link.categoryId} onChange={e=>setLink({...link,categoryId:e.target.value})}><option value="">Choose category</option>{directory.categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label><label>Name <input required maxLength={LIMITS.linkLabel*2} value={link.label} onChange={e=>setLink({...link,label:e.target.value})}/></label><label>HTTPS URL <input type="url" required maxLength={LIMITS.url} value={link.url} onChange={e=>setLink({...link,url:e.target.value})}/></label><label>Order <input type="number" min={0} max={LIMITS.order} step={1} required value={Number.isNaN(link.order)?'':link.order} onChange={e=>setLink({...link,order:e.target.valueAsNumber})}/></label><button type="submit" {...press(editingLink?'editLink:'+editingLink.id:'createLink','Save application')}/><button type="button" disabled={pending} onClick={resetLink}>Cancel</button></fieldset></form>}
 {editor==='link'&&editingLink&&icons?.available&&<LinkIconEditor key={editingLink.id} link={editingLink} icons={icons}/>}</div>}
 {!shown.length&&!foundPages.length&&<p className="gw-empty">{persistent&&!persistent.state.preferences&&(view==='favourites'||view==='recent')?(persistent.state.busy?'Loading saved shortcuts…':'These appear once they can be loaded.'):query.trim()||categoryFilter?(view==='all'&&!categoryFilter?'No matching applications or pages.':'No matching applications.'):view==='favourites'?'Pin applications to see them here.':view==='recent'?'Launch an application to see it here.':view==='entertainment'||view==='engineering'?'Create a category named '+(view==='entertainment'?'Entertainment':'Engineering')+' and add approved links when directory editing is available.':!directory.categories.length?'Add a category to get started.':'No applications yet. Select Manage to add one.'}</p>}
 {view==='recent'?visible.links.length>0&&<div className="gw-groups"><section className="gateway-category" style={groupStyles([{label:'',count:visible.links.length}],managing)[0]} aria-label="Recent launches"><ul>{visible.links.map((l,i)=>renderLink(l,i,true))}</ul></section></div>:<div className="gw-groups">{pageCount>0&&<section className="gateway-category" style={panels[0]}><header className="gw-category-heading"><h3>{PAGES}</h3></header><OwnPageTiles pages={foundPages}/></section>}{shown.map((c,at)=><section key={c.id} className="gateway-category" style={panels[at+(pageCount?1:0)]}><header className="gw-category-heading"><h3>{c.label}</h3><CategoryCount count={visibleLinks.get(c.id)?.length??0}/>{managing&&<div className="gateway-actions"><button type="button" disabled={pending||writeBlocked} onClick={()=>addLink(c.id)}>Add link</button><button type="button" disabled={pending||writeBlocked} onClick={()=>{setEditingLink(null);setEditingCategory(c);setCategory({label:c.label,order:c.order});setEditor('category')}}>Edit category</button><button disabled={pending||writeBlocked||directory.links.some(l=>l.categoryId===c.id)} onClick={()=>void run({kind:'deleteCategory',id:c.id,revision:c.revision},()=>{if(editingCategory?.id===c.id)resetCategory()})} {...press('deleteCategory:'+c.id,'Delete empty category')}/></div>}</header>
 {visibleLinks.has(c.id)?<ul>{visibleLinks.get(c.id)!.map((l,i)=>renderLink(l,i))}</ul>:<p>No applications in this category{query.trim()?' match your search':''}.</p>}</section>)}</div>}
 </section>
}
