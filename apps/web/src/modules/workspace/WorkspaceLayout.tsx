import React,{useEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {Preferences} from '../../../../api/src/core/home';
import {DailyOverview,HomeIcon,type DailyOverviewPort,type Destination} from './DailyOverview';
import './workspace.css';
import './workspace-home.css';
export type WorkspaceModule=Readonly<{id:string;title:string;content:ReactNode;secondary?:Readonly<{id:string;title:string;content:ReactNode}>;additional?:readonly Readonly<{id:string;title:string;content:ReactNode}>[]}>;
export type PreferenceState=Readonly<{preferences:Preferences|null;pending:boolean;writeBlocked:boolean;notice:string}>;
export interface PreferencesPort {subscribe(listener:()=>void):()=>void;getSnapshot():PreferenceState;change(next:Readonly<Omit<Preferences,'revision'>>,expectedRevision:number):void;}
const presentation=Object.freeze({theme:'dark' as const,density:'comfortable' as const});
const themes=['light','sepia','dark','midnight','ocean','plum','night','sage'] as const;
type Palette=typeof themes[number];type Density=Preferences['density'];
const paletteKey='pcc.appearance.palette.v1';
const baseTheme=(theme:Palette):'light'|'dark'=>['light','sepia','ocean','sage'].includes(theme)?'light':'dark';
function storedPalette():Palette|null{try{const value=localStorage.getItem(paletteKey);return themes.find(theme=>theme===value)??null;}catch{return null;}}
function rememberPalette(value:Palette){try{localStorage.setItem(paletteKey,value);}catch{/* appearance only */}}
const catalogue:readonly Destination[]=[
 {id:'intelligence',title:'News',description:'Your latest briefings',icon:'news'},
 {id:'calendar',title:'Festivals',description:'Dates to remember',icon:'calendar'},
 {id:'productivity',title:'Planner',description:'Tasks and goals',icon:'planner'},
 {id:'documents',title:'Notes',description:'Encrypted personal notes',icon:'planner'},
 {id:'prompts',title:'Prompt Library',description:'Encrypted reusable prompts',icon:'planner'},
 {id:'health',title:'Wellness',description:'Personal health workspace',icon:'wellness'},
 {id:'gateway',title:'Applications',description:'Your personal gateway',icon:'applications'},
 {id:'finance',title:'Finance',description:'Bills and deadlines',icon:'finance'},
 {id:'automation',title:'Notifications',description:'Verified reminders',icon:'bell'}
];
type Props={displayName?:string|undefined;sessionKey:string;modules:readonly WorkspaceModule[];preferences:PreferencesPort;dailyOverview?:DailyOverviewPort|undefined;refresh?:()=>void;signOut?:()=>void};
export function WorkspaceLayout({sessionKey,...props}:Props){return <Workspace key={sessionKey} {...props}/>;}
function Workspace({modules,preferences,dailyOverview,refresh,signOut,displayName}:Omit<Props,'sessionKey'>){
 const state=useSyncExternalStore(preferences.subscribe,preferences.getSnapshot,preferences.getSnapshot);
 const [selected,setSelected]=useState(''),[menuOpen,setMenuOpen]=useState(false),[settingsOpen,setSettingsOpen]=useState(false),[visited,setVisited]=useState<ReadonlySet<string>>(()=>new Set());
 const navigation=useRef<HTMLDialogElement>(null),settings=useRef<HTMLDialogElement>(null),menuButton=useRef<HTMLButtonElement>(null),settingsButton=useRef<HTMLButtonElement>(null);
 const pages=modules.flatMap(module=>[module,...(module.secondary?[module.secondary]:[]),...(module.additional??[])]);
 const destinations=catalogue.filter(item=>pages.some(page=>page.id===item.id));
 const active=pages.find(page=>page.id===selected);
 const pageTitle=active?.id==='productivity'?'Tasks and Goals':active?.title??'Home Page';
 useEffect(()=>{document.title='TH - '+pageTitle;return()=>{document.title='Taiyou Home';};},[pageTitle]);
 const open=(id:string)=>{if(id&&!pages.some(page=>page.id===id))return;setSelected(id);if(id)setVisited(previous=>previous.has(id)?previous:new Set([...previous,id]));navigation.current?.close();};
 const showMenu=()=>{if(navigation.current&&!navigation.current.open){navigation.current.showModal();setMenuOpen(true);}};
 const saved=state.preferences,visual=saved??presentation,blocked=!saved||state.pending||state.writeBlocked;
 const [palette,setPalette]=useState<Palette|null>(storedPalette),[preview,setPreview]=useState<{palette:Palette;density:Density}|null>(null),[requested,setRequested]=useState<{palette:Palette;density:Density;revision:number}|null>(null);
 const committedPalette=palette&&baseTheme(palette)===visual.theme?palette:visual.theme;
 const appearance=preview?.palette??requested?.palette??committedPalette,density=preview?.density??requested?.density??visual.density;
 const commitLocal=(next:Palette)=>{setPalette(next);rememberPalette(next);};
 useEffect(()=>{if(requested&&!state.pending){if(saved&&saved.theme===baseTheme(requested.palette)&&saved.density===requested.density&&(saved.revision===requested.revision||saved.revision===requested.revision+1))commitLocal(requested.palette);setRequested(null);setPreview(null);}},[requested,saved,state.pending]);
 const showSettings=()=>{if(settings.current?.open){settings.current.close();return;}if(settings.current){setPreview(null);settings.current.show();setSettingsOpen(true);}};
 const choose=(next:{palette:Palette;density:Density})=>{if(!saved||blocked||requested)return;setPreview(null);if(baseTheme(next.palette)===saved.theme&&next.density===saved.density){commitLocal(next.palette);settings.current?.close();return;}setRequested({...next,revision:saved.revision});preferences.change({theme:baseTheme(next.palette),density:next.density},saved.revision);settings.current?.close();};
 useEffect(()=>{if(!settingsOpen)return;const dismiss=(event:PointerEvent)=>{const node=event.target;if(node instanceof Node&&!settings.current?.contains(node)&&!settingsButton.current?.contains(node))settings.current?.close();};const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();settings.current?.close();}};document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',escape);};},[settingsOpen]);
 useEffect(()=>{const icon=document.getElementById('taiyou-favicon') as HTMLLinkElement|null;if(icon)icon.href='/assets/taiyou-favicon-transparent-'+baseTheme(appearance)+'.svg';},[appearance]);
 return <div className="pcc-workspace" data-theme={appearance} data-density={density} data-preferences={saved?'verified':'unavailable'}>
  <a href="#workspace-main" className="ws-skip">Skip to content</a>
  <div className="ws-body"><header className="ws-toolbar"><div className="ws-header-start"><button type="button" className="ws-brand" aria-label="Taiyou Home, return to Overview" onClick={()=>open('')}><img className="ws-mark" src={'/assets/taiyou-sun-'+baseTheme(appearance)+'.webp'} alt="" width={32} height={32}/><strong>Taiyou Home</strong></button><h1>{active?.title??'Overview'}</h1></div><div className="ws-controls">
   {destinations.some(item=>item.id==='automation')&&<button type="button" className="ws-icon-button" aria-label="Notifications" onClick={()=>open('automation')}><HomeIcon name="bell"/></button>}
   <button ref={settingsButton} type="button" className="ws-icon-button" aria-label="Appearance and settings" aria-haspopup="dialog" aria-expanded={settingsOpen} onClick={showSettings}><HomeIcon name="settings"/></button>
   <button ref={menuButton} type="button" className="ws-menu-toggle" aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={showMenu}><HomeIcon name="menu"/></button>
  </div></header>
  <dialog ref={navigation} className="ws-navigation" aria-labelledby="ws-nav-title" onClose={()=>{setMenuOpen(false);menuButton.current?.focus();}} onClick={event=>{if(event.target===event.currentTarget)event.currentTarget.close();}}><div className="ws-nav-inner"><div className="ws-nav-title"><strong id="ws-nav-title">Taiyou Home</strong><button type="button" aria-label="Close navigation" onClick={()=>navigation.current?.close()}><HomeIcon name="close"/></button></div><nav aria-label="Workspace navigation"><button type="button" aria-current={!active?'page':undefined} onClick={()=>open('')}>Overview</button>{pages.map(page=><button key={page.id} type="button" aria-current={active?.id===page.id?'page':undefined} onClick={()=>open(page.id)}>{page.title}</button>)}</nav></div></dialog>
  <dialog ref={settings} className="ws-settings" aria-labelledby="ws-settings-title" onClose={()=>{setSettingsOpen(false);setPreview(null);settingsButton.current?.focus();}}><div className="ws-settings-heading"><h2 id="ws-settings-title">Make it yours</h2><button type="button" aria-label="Close settings" onClick={()=>settings.current?.close()}><HomeIcon name="close"/></button></div><p>Hover or focus to preview. Select a theme or density to save it.</p>
   <fieldset disabled={blocked}><legend>Theme preview</legend><div className="ws-palette-grid">{themes.map(theme=><button key={theme} type="button" className={'ws-palette-option theme-'+theme} aria-label={'Choose '+theme} aria-pressed={appearance===theme} onPointerEnter={()=>setPreview({palette:theme,density:visual.density})} onPointerLeave={()=>setPreview(null)} onFocus={()=>setPreview({palette:theme,density:visual.density})} onBlur={()=>setPreview(null)} onClick={()=>choose({palette:theme,density:visual.density})}><span className="ws-palette-sample" aria-hidden="true"/>{theme[0]!.toUpperCase()+theme.slice(1)}</button>)}</div></fieldset>
   <fieldset disabled={blocked}><legend>Layout density</legend><div className="ws-density-options">{(['comfortable','compact'] as const).map(option=><button key={option} type="button" aria-pressed={density===option} onPointerEnter={()=>setPreview({palette:committedPalette,density:option})} onPointerLeave={()=>setPreview(null)} onFocus={()=>setPreview({palette:committedPalette,density:option})} onBlur={()=>setPreview(null)} onClick={()=>choose({palette:committedPalette,density:option})}>{option==='comfortable'?'Comfortable density':'Compact density'}</button>)}</div></fieldset>
   <p role="status">{state.pending?'Checking saved preferences…':state.notice||'Palette variants are saved on this device. Base theme and density are synced.'}</p>
   <div className="ws-settings-actions">{refresh&&<button type="button" disabled={state.pending} onClick={()=>{setPreview(null);refresh();}}>Reload saved settings</button>}{signOut&&<button type="button" onClick={signOut}>Sign out</button>}</div>
  </dialog>
  <main id="workspace-main" className="ws-main" tabIndex={-1}>
   {!saved&&<p className="ws-notice" role="status">{state.pending?'Loading saved preferences…':(state.notice||'Preferences unavailable.')+' Temporary appearance only.'}</p>}
   {!active&&<DailyOverview displayName={displayName} port={dailyOverview} destinations={destinations} onNavigate={open}/>}
   {pages.map(page=><section key={page.id} hidden={active?.id!==page.id} aria-label={page.title}>{active?.id===page.id||visited.has(page.id)&&!['intelligence','calendar','automation','documents','prompts','health','task-notes','productivity','sensitive-admin'].includes(page.id)?page.content:null}</section>)}
  </main><footer className="ws-footer collection-footer"><span>© {new Intl.DateTimeFormat("en-GB",{year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date())} Taiyou Home · Created by Taiyou</span></footer></div>
 </div>;
}
