import React,{useEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {Preferences} from '../../../../api/src/core/home';
import './workspace.css';
export type WorkspaceModule=Readonly<{id:string;title:string;content:ReactNode;secondary?:Readonly<{id:string;title:string;content:ReactNode}>}>;
export type PreferenceState=Readonly<{preferences:Preferences|null;pending:boolean;writeBlocked:boolean;notice:string}>;
export interface PreferencesPort {
 subscribe(listener:()=>void):()=>void;
 getSnapshot():PreferenceState;
 change(next:Readonly<Omit<Preferences,'revision'>>,expectedRevision:number):void;
}
const presentation=Object.freeze({theme:'dark' as const,density:'comfortable' as const});
const themes=['light','sepia','dark','midnight','ocean','plum','night','sage'] as const;
type Palette=typeof themes[number];
const paletteKey='pcc.appearance.palette.v1';
const baseTheme=(theme:Palette):'light'|'dark'=>['light','sepia','ocean','sage'].includes(theme)?'light':'dark';
function storedPalette():Palette|null{try{const value=localStorage.getItem(paletteKey);return themes.find(t=>t===value)??null;}catch{return null;}}
function rememberPalette(value:Palette){try{localStorage.setItem(paletteKey,value);}catch{/* appearance only */}}

const catalogue=Object.freeze([
 {id:'intelligence',title:'News',description:'Latest attributed headlines from your sources.'},
 {id:'calendar',title:'Calendar & festivals',description:'Reviewed regional dates and public holidays.'},
 {id:'productivity',title:'Tasks and goals',description:'Plans, progress, notes and journal.'},
 {id:'gateway',title:'Applications',description:'Your links and entertainment library gateway.'},
 {id:'health',title:'Health and analytics',description:'Activity and personal health tracking.'},
 {id:'finance',title:'Finance and deadlines',description:'Bills, subscriptions and financial records.'},
 {id:'automation',title:'Notifications',description:'Reminders and scheduled updates.'}
]);
type Props={sessionKey:string;modules:readonly WorkspaceModule[];preferences:PreferencesPort;refresh?:()=>void;signOut?:()=>void};
export function WorkspaceLayout({sessionKey,...props}:Props){return <Workspace key={sessionKey} {...props}/>;}
function Workspace({modules,preferences,refresh,signOut}:Omit<Props,'sessionKey'>){
 const state=useSyncExternalStore(preferences.subscribe,preferences.getSnapshot,preferences.getSnapshot);
 const [selected,setSelected]=useState(''),[menuOpen,setMenuOpen]=useState(false),[visited,setVisited]=useState<ReadonlySet<string>>(()=>new Set());
 const dialog=useRef<HTMLDialogElement>(null),toggle=useRef<HTMLButtonElement>(null);
 const pages=modules.flatMap(m=>m.secondary?[m,m.secondary]:[m]);
 const open=(id:string)=>{if(id&&!pages.some(m=>m.id===id))return;setSelected(id);if(id)setVisited(previous=>previous.has(id)?previous:new Set([...previous,id]));dialog.current?.close();};
 const showMenu=()=>{if(dialog.current&&!dialog.current.open){dialog.current.showModal();setMenuOpen(true);}};
 const active=pages.find(m=>m.id===selected);
 const p=state.preferences,visual=p??presentation,blocked=!p||state.pending||state.writeBlocked;
 const [palette,setPalette]=useState<Palette|null>(storedPalette),[requested,setRequested]=useState<Palette|null>(null);
 const appearance=palette&&baseTheme(palette)===visual.theme?palette:visual.theme;
 useEffect(()=>{if(requested&&p&&!state.pending){if(p.theme===baseTheme(requested)){setPalette(requested);rememberPalette(requested);}setRequested(null);}},[requested,p,state.pending]);
 const choose=(next:Palette)=>{if(!p||blocked)return;if(baseTheme(next)===p.theme){setPalette(next);rememberPalette(next);}else{setRequested(next);preferences.change({theme:baseTheme(next),density:p.density},p.revision);}};
 useEffect(()=>{const icon=document.getElementById('taiyou-favicon') as HTMLLinkElement|null;if(icon)icon.href='/assets/taiyou-favicon-transparent-'+visual.theme+'.svg';},[visual.theme]);
 // Defaults are presentation only: never construct a revision or write to storage.
 // The signed session and admitted module factories remain the sole access gate.
 return <div className="pcc-workspace" data-theme={appearance} data-density={visual.density} data-preferences={p?'verified':'unavailable'}>
  <a href="#workspace-main" className="ws-skip">Skip to content</a>
  <div className="ws-body"><header className="ws-toolbar"><div className="ws-header-start"><button ref={toggle} className="ws-menu-toggle" type="button" aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={showMenu}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button><button type="button" className="ws-brand" aria-label="Taiyou Home, return to Overview" onClick={()=>open('')}><img className="ws-mark" src={'/assets/taiyou-sun-'+visual.theme+'.webp'} alt="" width={32} height={32}/><strong>Taiyou Home</strong></button><h1>{active?.title??'Overview'}</h1></div><div className="ws-controls">
   {refresh&&<button type="button" disabled={state.pending} onClick={refresh}>Refresh preferences</button>}
   <label className="ws-theme-picker"><span>Theme</span><select aria-label="Theme" value={appearance} disabled={blocked} onChange={e=>{const next=themes.find(t=>t===e.target.value);if(next)choose(next);}}>{themes.map(t=><option key={t} value={t}>{t[0]!.toUpperCase()+t.slice(1)}</option>)}</select></label>
   <button type="button" disabled={blocked} aria-pressed={visual.density==='compact'} onClick={()=>{if(p&&!blocked)preferences.change({theme:p.theme,density:p.density==='compact'?'comfortable':'compact'},p.revision)}}>{visual.density==='compact'?'Comfortable density':'Compact density'}</button>
   {signOut&&<button type="button" onClick={signOut}>Sign out</button>}
  </div></header>
  <dialog ref={dialog} className="ws-navigation" aria-labelledby="ws-nav-title" onClose={()=>{setMenuOpen(false);toggle.current?.focus();}} onClick={e=>{if(e.target===e.currentTarget)e.currentTarget.close();}}><div className="ws-nav-inner"><div className="ws-nav-title"><strong id="ws-nav-title">Taiyou Home</strong><button type="button" aria-label="Close navigation" onClick={()=>dialog.current?.close()}>×</button></div><nav aria-label="Workspace navigation"><button type="button" aria-current={!active?'page':undefined} onClick={()=>open('')}>Overview</button>{pages.map(m=><button key={m.id} type="button" aria-current={active?.id===m.id?'page':undefined} onClick={()=>open(m.id)}>{m.title}</button>)}</nav></div></dialog>
  <main id="workspace-main" className="ws-main" tabIndex={-1}>
   {!p&&<p className="ws-notice" role="status">{state.pending?'Loading saved preferences…':(state.notice||'Preferences unavailable.')+' Temporary appearance only.'}</p>}
   {!active&&<section aria-label="Dashboard overview"><div className="ws-module-grid">{catalogue.map(item=>{const m=pages.find(x=>x.id===item.id);return <article key={item.id} className="ws-module-card"><h3>{item.title}</h3><p>{item.description}</p>{m?<button type="button" onClick={()=>open(m.id)}>Open {m.title}</button>:<p className="ws-muted">Not connected</p>}</article>;})}</div></section>}
   {/* Keep command-bearing modules mounted; current read-only news and reminders
       load on open, so returning from productivity reads current deadlines. */}
   {pages.map(m=><section key={m.id} hidden={active?.id!==m.id} aria-label={m.title}>{active?.id===m.id||visited.has(m.id)&&!['intelligence','calendar','automation'].includes(m.id)?m.content:null}</section>)}
  </main><footer className="ws-footer collection-footer"><span>Taiyou Home</span><span>Private workspace</span></footer></div>
 </div>;
}
