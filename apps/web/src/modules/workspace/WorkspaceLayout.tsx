import React,{useEffect,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {Preferences} from '../../../../api/src/core/home';
import './workspace.css';
export type WorkspaceModule=Readonly<{id:string;title:string;content:ReactNode}>;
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
 {id:'intelligence',title:'Briefing and calendar',description:'News, source coverage and important dates.'},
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
 const [selected,setSelected]=useState(''),[collapsed,setCollapsed]=useState(false),[visited,setVisited]=useState<ReadonlySet<string>>(()=>new Set());
 const open=(id:string)=>{setSelected(id);if(id)setVisited(previous=>previous.has(id)?previous:new Set([...previous,id]));};
 const active=modules.find(m=>m.id===selected);
 const p=state.preferences,visual=p??presentation,blocked=!p||state.pending||state.writeBlocked;
 const [palette,setPalette]=useState<Palette|null>(storedPalette),[requested,setRequested]=useState<Palette|null>(null);
 const appearance=palette&&baseTheme(palette)===visual.theme?palette:visual.theme;
 useEffect(()=>{if(requested&&p&&!state.pending){if(p.theme===baseTheme(requested)){setPalette(requested);rememberPalette(requested);}setRequested(null);}},[requested,p,state.pending]);
 const choose=(next:Palette)=>{if(!p||blocked)return;if(baseTheme(next)===p.theme){setPalette(next);rememberPalette(next);}else{setRequested(next);preferences.change({theme:baseTheme(next),density:p.density},p.revision);}};
 useEffect(()=>{const icon=document.getElementById('taiyou-favicon') as HTMLLinkElement|null;if(icon)icon.href='/assets/taiyou-favicon-transparent-'+visual.theme+'.svg';},[visual.theme]);
 // Defaults are presentation only: never construct a revision or write to storage.
 // The signed session and admitted module factories remain the sole access gate.
 return <div className="pcc-workspace" data-theme={appearance} data-density={visual.density} data-collapsed={collapsed} data-preferences={p?'verified':'unavailable'}>
  <a href="#workspace-main" className="ws-skip">Skip to content</a>
  <aside className="ws-sidebar"><div className="ws-brand"><img className="ws-mark" src={'/assets/taiyou-sun-'+visual.theme+'.webp'} alt="" width={40} height={40}/><div><strong>Taiyou Home</strong><small>PERSONAL COMMAND CENTRE</small></div></div><button type="button" aria-expanded={!collapsed} onClick={()=>setCollapsed(v=>!v)}>{collapsed?'Expand navigation':'Collapse navigation'}</button>
   <nav aria-label="Workspace navigation"><button type="button" aria-current={!active?'page':undefined} onClick={()=>open('')}>Overview</button>{modules.map(m=><button key={m.id} type="button" aria-current={active?.id===m.id?'page':undefined} onClick={()=>open(m.id)}>{m.title}</button>)}</nav>
  </aside>
  <div className="ws-body"><header className="ws-toolbar"><div><small>TAIYOU HOME / WORKSPACE</small><h1>{active?.title??'Overview'}</h1></div><div className="ws-controls">
   {refresh&&<button type="button" disabled={state.pending} onClick={refresh}>Refresh preferences</button>}
   <label className="ws-theme-picker"><span>Theme</span><select aria-label="Theme" value={appearance} disabled={blocked} onChange={e=>{const next=themes.find(t=>t===e.target.value);if(next)choose(next);}}>{themes.map(t=><option key={t} value={t}>{t[0]!.toUpperCase()+t.slice(1)}</option>)}</select></label>
   <button type="button" disabled={blocked} aria-pressed={visual.density==='compact'} onClick={()=>{if(p&&!blocked)preferences.change({theme:p.theme,density:p.density==='compact'?'comfortable':'compact'},p.revision)}}>{visual.density==='compact'?'Comfortable density':'Compact density'}</button>
   {signOut&&<button type="button" onClick={signOut}>Sign out</button>}
  </div></header><main id="workspace-main" className="ws-main" tabIndex={-1}>
   <p className="ws-notice" role="status">{p?(state.notice||'Saved preferences loaded.'):state.pending?'Loading saved preferences. Using temporary appearance.':(state.notice||'Preferences unavailable.')+' Using temporary appearance; settings cannot be saved.'}</p>
   {!active&&<section aria-label="Dashboard overview"><div className="ws-welcome"><small>✦ YOUR PRIVATE WORKSPACE</small><h2>Welcome to Taiyou Home</h2><p>Your plans, knowledge and daily life, brought together in one considered space.</p><span className="ws-status">{modules.length} available {modules.length===1?'module':'modules'}</span></div>
   <div className="ws-module-grid">{catalogue.map(item=>{const m=modules.find(x=>x.id===item.id);return <article key={item.id} className="ws-module-card"><small className="ws-status">{m?'Available':'Not connected'}</small><h3>{item.title}</h3><p>{item.description}</p>{m?<button type="button" onClick={()=>open(m.id)}>Open {m.title}</button>:<p className="ws-muted">No data loaded.</p>}</article>;})}</div>
   {modules.length===0&&<p className="ws-muted">Modules require separate verified access before records can be displayed or changed.</p>}</section>}
   {/* Keep command-bearing modules mounted; current read-only news and reminders
       load on open, so returning from productivity reads current deadlines. */}
   {modules.map(m=><section key={m.id} hidden={active?.id!==m.id} aria-label={m.title}>{active?.id===m.id||visited.has(m.id)&&!['intelligence','automation'].includes(m.id)?m.content:null}</section>)}
  </main><footer className="ws-footer">Created by ataiyou</footer></div>
 </div>;
}
