import React,{useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {Preferences} from '../../../../api/src/core/home';
import {skyStyle,type SkyStyle} from './sky-model';
import {DailyOverview,type DailyOverviewPort,type Destination} from './DailyOverview';
import {HomeIcon} from './HomeIcon';
import type {HomeShortcuts} from './home-shortcuts';
import type {PublicNews} from './public-news';
import {festivalImage} from '../intelligence/festival-images';
import type {Festival} from '../intelligence/public-intelligence-model';
import {createWeatherClient} from '../weather/weather-client';
import type {TaskActions} from '../productivity/task-actions';
import {TaskToast} from './BoardCards';
import {CommandPalette,type PaletteMode} from './CommandPalette';
import type {PaletteCommand} from './home-board';
import {firstShortcuts} from './home-shortcuts';
import {indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import {quickAddCommand,type QuickAdd} from '../productivity/quick-add';
import {workspaceHref,resolveWorkspaceRoute,plainWorkspaceClick} from './workspace-navigation';
import './workspace.css';
import './workspace-home.css';
import './workspace-screens.css';
import './home-board.css';
export type WorkspacePage=Readonly<{id:string;title:string;content:ReactNode}>;
export type WorkspaceModule=WorkspacePage&Readonly<{secondary?:WorkspacePage;additional?:readonly WorkspacePage[];briefing?:PublicNews;quickAdd?:QuickAdd;taskActions?:TaskActions;shortcuts?:HomeShortcuts}>;
export type PreferenceState=Readonly<{preferences:Preferences|null;pending:boolean;writeBlocked:boolean;notice:string}>;
export interface PreferencesPort {subscribe(listener:()=>void):()=>void;getSnapshot():PreferenceState;change(next:Readonly<Omit<Preferences,'revision'>>,expectedRevision:number):void;}
const presentation=Object.freeze({theme:'dark' as const,density:'comfortable' as const});
const themes=['light','sepia','dark','midnight','ocean','plum','night','sage'] as const;
type Palette=typeof themes[number];type Density=Preferences['density'];
const paletteKey='pcc.appearance.palette.v1';
const baseTheme=(theme:Palette):'light'|'dark'=>['light','sepia','ocean','sage'].includes(theme)?'light':'dark';
function storedPalette():Palette|null{try{const value=localStorage.getItem(paletteKey);return themes.find(theme=>theme===value)??null;}catch{return null;}}
function rememberPalette(value:Palette){try{localStorage.setItem(paletteKey,value);}catch{/* appearance only */}}
const skyKey='pcc.appearance.sky.v1';
function storedSky():SkyStyle{try{return skyStyle(localStorage.getItem(skyKey));}catch{return 'living';}}
function rememberSky(value:SkyStyle){try{localStorage.setItem(skyKey,value);}catch{/* appearance only */}}
const catalogue:readonly Destination[]=[
 {id:'intelligence',title:'News',description:'Your latest briefings',icon:'news'},
 {id:'calendar',title:'Festivals',description:'Dates to remember',icon:'calendar'},
 {id:'productivity',title:'Planner',description:'Tasks and goals',icon:'planner'},
 {id:'notes',title:'Notes',description:'Your private notes',icon:'notes'},
 {id:'prompts',title:'Prompt Library',description:'Reusable private prompts',icon:'prompts'},
 {id:'health',title:'Wellness',description:'Personal health workspace',icon:'wellness'},
 {id:'gateway',title:'Applications',description:'Your personal gateway',icon:'applications'},
 {id:'finance',title:'Finance',description:'Bills and deadlines',icon:'finance'},
 {id:'automation',title:'Notifications',description:'Verified reminders',icon:'bell'}
];
const createWeather=()=>createWeatherClient();
const festivalPicture=(festival:Festival):string|null=>festivalImage(festival.id)?.src??null;
type Props={displayName?:string|undefined;sessionKey:string;modules:readonly WorkspaceModule[];preferences:PreferencesPort;dailyOverview?:DailyOverviewPort|undefined;homeBriefing?:PublicNews|undefined;quickAdd?:QuickAdd|undefined;taskActions?:TaskActions|undefined;shortcuts?:HomeShortcuts|undefined;refresh?:()=>void;signOut?:()=>void};
export function WorkspaceLayout({sessionKey,...props}:Props){return <Workspace key={sessionKey} {...props}/>;}
function Workspace({modules,preferences,dailyOverview,homeBriefing,quickAdd,taskActions,shortcuts,refresh,signOut,displayName}:Omit<Props,'sessionKey'>){
 const state=useSyncExternalStore(preferences.subscribe,preferences.getSnapshot,preferences.getSnapshot);
 const [hash,setHash]=useState(()=>window.location.hash),[menuOpen,setMenuOpen]=useState(false),[settingsOpen,setSettingsOpen]=useState(false);
 const navigation=useRef<HTMLDialogElement>(null),settings=useRef<HTMLDialogElement>(null),menuButton=useRef<HTMLButtonElement>(null),settingsButton=useRef<HTMLButtonElement>(null),main=useRef<HTMLElement>(null);
 const pages=modules.flatMap(module=>[module,...(module.secondary?[module.secondary]:[]),...(module.additional??[])]).filter(page=>page.id!==''&&workspaceHref(page.id)!==null);
 const route=resolveWorkspaceRoute(hash,pages.map(page=>page.id)),selected=route.id;
 const [visited,setVisited]=useState<ReadonlySet<string>>(()=>new Set(selected?[selected]:[]));
 const lastSelected=useRef(selected),focusAfterMenuClose=useRef(false);
 const destinations=catalogue.filter(item=>pages.some(page=>page.id===item.id));
 useEffect(()=>{const sync=()=>setHash(window.location.hash);window.addEventListener('hashchange',sync);sync();return()=>window.removeEventListener('hashchange',sync);},[]);
 useEffect(()=>{if(route.replace&&window.location.hash===hash){window.history.replaceState(null,'',route.href);setHash(window.location.hash);}},[hash,route.href,route.replace]);
 // Retain visited ordinary planner/receipt state. Native hash navigation
 // (including back/forward) selects only currently admitted page IDs.
 useLayoutEffect(()=>{if(selected)setVisited(previous=>previous.has(selected)?previous:new Set([...previous,selected]));if(lastSelected.current===selected)return;lastSelected.current=selected;if(navigation.current?.open){focusAfterMenuClose.current=true;navigation.current.close();}else main.current?.focus({preventScroll:true});},[selected]);
 const active=pages.find(page=>page.id===selected);
 const pageTitle=active?.id==='productivity'?'Tasks and Goals':active?.title??'Home Page';
 useEffect(()=>{document.title='TH - '+pageTitle;return()=>{document.title='Taiyou Home';};},[pageTitle]);
 // Native anchors handle route changes, modified clicks and context menus.
 // An already selected destination only closes the menu on a plain click.
 const closeCurrent=(id:string,event:React.MouseEvent<HTMLAnchorElement>)=>{if(selected===id&&plainWorkspaceClick(event))navigation.current?.close();};
 // Phones open the drawer from the bottom bar, so focus returns to whichever control did.
 const menuOpener=useRef<HTMLElement|null>(null);
 const showMenu=()=>{if(navigation.current&&!navigation.current.open){menuOpener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;navigation.current.showModal();setMenuOpen(true);}};
 // A homepage tick changes the saved records, so the summary is read again.
 const seenChange=useRef(taskActions?.getSnapshot().changed??0);
 useEffect(()=>{if(!taskActions||!dailyOverview)return;return taskActions.subscribe(()=>{const {changed}=taskActions.getSnapshot();if(changed===seenChange.current)return;seenChange.current=changed;dailyOverview.load();});},[taskActions,dailyOverview]);
 const [paletteMode,setPaletteMode]=useState<PaletteMode|null>(null);
 useEffect(()=>{const open=(event:KeyboardEvent)=>{if(!(event.ctrlKey||event.metaKey)||event.altKey||event.key.toLowerCase()!=='k')return;event.preventDefault();setPaletteMode(mode=>mode===null?'search':null);};document.addEventListener('keydown',open);return()=>document.removeEventListener('keydown',open);},[]);
 const goTo=(id:string)=>{window.location.hash=new URL(workspaceHref(id)!,window.location.href).hash;};
 // Waits for the homepage to draw when the palette was used on another page.
 const showSection=(id:string)=>{goTo('');setTimeout(()=>document.getElementById(id)?.scrollIntoView({block:'start'}),60);};
 const paletteCommands=():readonly PaletteCommand[]=>{
  const reading=dailyOverview?.getSnapshot(),data=reading&&!reading.pending&&!reading.failure&&reading.data&&indiaDateKey(Date.parse(reading.data.observedAt))===indiaDateKey(Date.now())?reading.data:null;
  const tickable=taskActions&&['idle','refused'].includes(taskActions.getSnapshot().phase)?[...(data?.overdue.items??[]),...(data?.today.items??[])].filter(item=>item.kind==='task'):[];
  const sections:readonly (readonly [string,string])[]=dailyOverview?[['home-tasks',"Today's tasks"],['home-goals','Goals'],['home-countdowns','Countdowns'],['home-sun','Sun, moon and year']]:[];
  const directory=shortcuts?.getSnapshot().data;
  return [
   ...tickable.map(item=>({key:'tick:'+item.id,label:item.title,kind:'Task · tick off',run:()=>taskActions!.tick(item,true)})),
   {key:'page:',label:'Overview',kind:'Go to',run:()=>goTo('')},
   ...pages.map(page=>({key:'page:'+page.id,label:page.title,kind:'Go to',run:()=>goTo(page.id)})),
   ...sections.map(([id,label])=>({key:id,label,kind:'Jump to',run:()=>showSection(id)})),
   ...(data?.countdowns.items??[]).map(item=>({key:'countdown:'+item.id,label:item.title,kind:'Countdown',run:()=>showSection('home-countdowns')})),
   ...(directory?firstShortcuts(directory,directory.links.length):[]).map(link=>({key:'link:'+link.id,label:link.label,kind:'Open application',run:()=>{window.open(link.url,'_blank','noopener,noreferrer');}}))
  ];
 };
 const paletteAdd=quickAdd?(title:string):PaletteCommand|null=>{const form=quickAddCommand(title,'today','',Date.now()),{phase}=quickAdd.getSnapshot();return form&&(phase==='idle'||phase==='refused')?{key:'add',label:'Add task “'+form.title+'”',kind:'Due today',run:()=>{showSection('home-tasks');quickAdd.submit(form);}}:null;}:null;
 const saved=state.preferences,visual=saved??presentation,blocked=!saved||state.pending||state.writeBlocked;
 const [sky,setSky]=useState<SkyStyle>(storedSky);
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
  <a href="#workspace-main" className="ws-skip" onClick={event=>{if(plainWorkspaceClick(event)){event.preventDefault();main.current?.focus();main.current?.scrollIntoView({block:'start'});}}}>Skip to content</a>
  <div className="ws-body"><header className="ws-toolbar"><div className="ws-header-start"><a href={workspaceHref('')!} className="ws-brand" aria-label="Taiyou Home, return to Overview"><img className="ws-mark" src={'/assets/taiyou-sun-'+baseTheme(appearance)+'.webp'} alt="" width={32} height={32}/><strong>Taiyou Home</strong></a><h1>{active?.title??'Overview'}</h1></div><div className="ws-controls">
   <button type="button" className="ws-search" aria-label="Search or add, Ctrl K" aria-haspopup="dialog" onClick={()=>setPaletteMode('search')}><HomeIcon name="search"/><span>Search or add</span><kbd>Ctrl K</kbd></button>
   {destinations.some(item=>item.id==='automation')&&<a href={workspaceHref('automation')!} className="ws-icon-button" aria-label="Notifications" aria-current={active?.id==='automation'?'page':undefined}><HomeIcon name="bell"/></a>}
   <button ref={settingsButton} type="button" className="ws-icon-button" aria-label="Appearance and settings" aria-haspopup="dialog" aria-expanded={settingsOpen} onClick={showSettings}><HomeIcon name="settings"/></button>
   <button ref={menuButton} type="button" className="ws-menu-toggle" aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={showMenu}><HomeIcon name="menu"/></button>
  </div></header>
  <dialog ref={navigation} className="ws-navigation" aria-labelledby="ws-nav-title" onClose={()=>{setMenuOpen(false);if(focusAfterMenuClose.current){focusAfterMenuClose.current=false;main.current?.focus({preventScroll:true});}else(menuOpener.current??menuButton.current)?.focus();}} onClick={event=>{if(event.target===event.currentTarget)event.currentTarget.close();}}><div className="ws-nav-inner"><div className="ws-nav-title"><strong id="ws-nav-title">Taiyou Home</strong><button type="button" aria-label="Close navigation" onClick={()=>navigation.current?.close()}><HomeIcon name="close"/></button></div><nav aria-label="Workspace navigation"><a href={workspaceHref('')!} aria-current={!active?'page':undefined} onClick={event=>closeCurrent('',event)}>Overview</a>{pages.map(page=><a key={page.id} href={workspaceHref(page.id)!} aria-current={active?.id===page.id?'page':undefined} onClick={event=>closeCurrent(page.id,event)}>{page.title}</a>)}</nav></div></dialog>
  <dialog ref={settings} className="ws-settings" aria-labelledby="ws-settings-title" onClose={()=>{setSettingsOpen(false);setPreview(null);settingsButton.current?.focus();}}><div className="ws-settings-heading"><h2 id="ws-settings-title">Make it yours</h2><button type="button" aria-label="Close settings" onClick={()=>settings.current?.close()}><HomeIcon name="close"/></button></div><p>Hover or focus to preview. Select a theme or density to save it.</p>
   <fieldset disabled={blocked}><legend>Theme preview</legend><div className="ws-palette-grid">{themes.map(theme=><button key={theme} type="button" className={'ws-palette-option theme-'+theme} aria-label={'Choose '+theme} aria-pressed={appearance===theme} onPointerEnter={()=>setPreview({palette:theme,density:visual.density})} onPointerLeave={()=>setPreview(null)} onFocus={()=>setPreview({palette:theme,density:visual.density})} onBlur={()=>setPreview(null)} onClick={()=>choose({palette:theme,density:visual.density})}><span className="ws-palette-sample" aria-hidden="true"/>{theme[0]!.toUpperCase()+theme.slice(1)}</button>)}</div></fieldset>
   <fieldset disabled={blocked}><legend>Layout density</legend><div className="ws-density-options">{(['comfortable','compact'] as const).map(option=><button key={option} type="button" aria-pressed={density===option} onPointerEnter={()=>setPreview({palette:committedPalette,density:option})} onPointerLeave={()=>setPreview(null)} onFocus={()=>setPreview({palette:committedPalette,density:option})} onBlur={()=>setPreview(null)} onClick={()=>choose({palette:committedPalette,density:option})}>{option==='comfortable'?'Comfortable density':'Compact density'}</button>)}</div></fieldset>
   <fieldset><legend>Homepage banner</legend><div className="ws-density-options">{(['living','calm'] as const).map(option=><button key={option} type="button" aria-pressed={sky===option} onClick={()=>{setSky(option);rememberSky(option);}}>{option==='living'?'Living sky':'Calm'}</button>)}</div><p className="ws-credits">Dawn photo: Alice Donovan Rouse. Day and dusk photo: OLDSKOOL. Night photo: Nathan Anderson. All CC0 1.0, edited. Moon: NASA’s Scientific Visualization Studio.</p></fieldset>
   <p role="status">{state.pending?'Checking saved preferences…':state.notice||'Palette variants and the homepage banner are saved on this device. Base theme and density are synced.'}</p>
   <div className="ws-settings-actions">{refresh&&<button type="button" disabled={state.pending} onClick={()=>{setPreview(null);refresh();}}>Reload saved settings</button>}{signOut&&<button type="button" onClick={signOut}>Sign out</button>}</div>
  </dialog>
  <main ref={main} id="workspace-main" className="ws-main" tabIndex={-1}>
   {!saved&&<p className="ws-notice" role="status">{state.pending?'Loading saved preferences…':(state.notice||'Preferences unavailable.')+' Temporary appearance only.'}</p>}
   {!active&&<DailyOverview displayName={displayName} port={dailyOverview} briefing={homeBriefing} quickAdd={quickAdd} taskActions={taskActions} shortcuts={shortcuts} weather={dailyOverview||homeBriefing?createWeather:undefined} festivalImage={festivalPicture} sky={sky} destinations={destinations}/>}
   {pages.map(page=><section key={page.id} hidden={active?.id!==page.id} aria-label={page.title}>{active?.id===page.id||visited.has(page.id)&&!['intelligence','calendar','automation','notes','prompts'].includes(page.id)?page.content:null}</section>)}
  </main><footer className="ws-footer collection-footer"><span>© {new Intl.DateTimeFormat("en-GB",{year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date())} Taiyou Home · Created by Taiyou</span></footer></div>
  <nav className="ws-bottom" aria-label="Main"><a href={workspaceHref('')!} aria-current={!active?'page':undefined}><HomeIcon name="home"/>Home</a>{destinations.some(item=>item.id==='productivity')&&<a href={workspaceHref('productivity')!} aria-current={active?.id==='productivity'?'page':undefined}><HomeIcon name="planner"/>Planner</a>}{quickAdd&&<button type="button" onClick={()=>setPaletteMode('add')}><HomeIcon name="plus"/>Add</button>}{destinations.some(item=>item.id==='intelligence')&&<a href={workspaceHref('intelligence')!} aria-current={active?.id==='intelligence'?'page':undefined}><HomeIcon name="news"/>News</a>}<button type="button" aria-haspopup="dialog" onClick={showMenu}><HomeIcon name="menu"/>More</button></nav>
  <CommandPalette mode={paletteMode} commands={paletteCommands} add={paletteAdd} close={()=>setPaletteMode(null)}/>
  {taskActions&&<TaskToast actions={taskActions}/>}
 </div>;
}
