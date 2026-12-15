import React,{useState,useSyncExternalStore,type ReactNode} from 'react';
import type {Preferences} from '../../../../api/src/core/home';
import './workspace.css';
export type WorkspaceModule=Readonly<{id:string;title:string;content:ReactNode}>;
export type PreferenceState=Readonly<{preferences:Preferences|null;pending:boolean;writeBlocked:boolean;notice:string}>;
// The authenticated host owns reading, expected-revision writes, uncertain outcomes,
// and immediate revocation. Layout never optimistically claims a preference save.
export interface PreferencesPort {
 subscribe(listener:()=>void):()=>void;
 getSnapshot():PreferenceState;
 change(next:Readonly<Omit<Preferences,'revision'>>,expectedRevision:number):void;
}
export function WorkspaceLayout({sessionKey,modules,preferences}:{sessionKey:string;modules:readonly WorkspaceModule[];preferences:PreferencesPort}){
 return <Workspace key={sessionKey} modules={modules} preferences={preferences}/>;
}
function Workspace({modules,preferences}:{modules:readonly WorkspaceModule[];preferences:PreferencesPort}){
 const state=useSyncExternalStore(preferences.subscribe,preferences.getSnapshot,preferences.getSnapshot);
 const [selected,setSelected]=useState(''),[collapsed,setCollapsed]=useState(false);
 const active=modules.find(m=>m.id===selected)??modules[0];
 const p=state.preferences;
 // Missing verified preferences is not a simulated session or access grant.
 if(!p)return <p role="status">{state.notice||(state.pending?'Loading workspace preferences…':'Workspace unavailable.')}</p>;
 return <div className="pcc-workspace" data-theme={p.theme} data-density={p.density} data-collapsed={collapsed}>
  <a href="#workspace-main" className="ws-skip">Skip to content</a>
  <aside className="ws-sidebar"><div className="ws-brand"><span aria-hidden="true" className="ws-mark">P</span><strong>Command Centre</strong></div><button type="button" aria-expanded={!collapsed} onClick={()=>setCollapsed(v=>!v)}>{collapsed?'Expand navigation':'Collapse navigation'}</button>
   <nav aria-label="Workspace navigation">{modules.map(m=><button key={m.id} type="button" aria-current={active?.id===m.id?'page':undefined} onClick={()=>setSelected(m.id)}>{m.title}</button>)}</nav>
  </aside>
  <div className="ws-body"><header className="ws-toolbar"><div><small>PERSONAL COMMAND CENTRE</small><h1>{active?.title??'Workspace'}</h1></div><div className="ws-controls">
   <button type="button" disabled={state.pending||state.writeBlocked} aria-pressed={p.theme==='dark'} onClick={()=>preferences.change({theme:p.theme==='light'?'dark':'light',density:p.density},p.revision)}>{p.theme==='light'?'Dark theme':'Light theme'}</button>
   <button type="button" disabled={state.pending||state.writeBlocked} aria-pressed={p.density==='compact'} onClick={()=>preferences.change({theme:p.theme,density:p.density==='compact'?'comfortable':'compact'},p.revision)}>{p.density==='compact'?'Comfortable density':'Compact density'}</button>
  </div></header><main id="workspace-main" className="ws-main" tabIndex={-1}>{state.notice&&<p role="status">{state.notice}</p>}{active?modules.map(m=><section key={m.id} hidden={active.id!==m.id} aria-label={m.title}>{m.content}</section>):<p>No modules are enabled.</p>}</main></div>
 </div>;
}
