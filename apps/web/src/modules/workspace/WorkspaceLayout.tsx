import React,{useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {Preferences} from '../../../../api/src/core/home';
import {skyStyle,type SkyStyle} from './sky-model';
import {DailyOverview,type DailyOverviewPort,type Destination} from './DailyOverview';
import {dayClosed} from './evening-close';
import {HomeIcon} from './HomeIcon';
import {Toasts} from '../../core/Toasts';
import {SeasonalSnow,SeasonalSnowChoice} from '../snow/SeasonalSnow';
import {byName} from '../../core/by-name';
import {useToday} from '../../core/use-today';
import {useDismiss} from '../../core/use-dismiss';
import {useWorthSaying} from '../../core/use-worth-saying';
import {PageBar,useHistoryDepth} from './PageBar';
import type {HomeShortcuts} from './home-shortcuts';
import type {TaskActions} from '../productivity/task-actions';
import type {QuickAdd} from '../productivity/quick-add';
import type {PublicNews} from './public-news';
import type {Bills} from '../bills/bills-client';
import {festivalImage} from '../intelligence/festival-images';
import type {Festival} from '../intelligence/public-intelligence-model';
import {WeatherCard} from '../weather/WeatherCard';
import {createWeatherClient,type WeatherClient} from '../weather/weather-client';
import {createCalendarClient} from '../calendar/calendar-client';
import {workspaceHref,resolveWorkspaceRoute,plainWorkspaceClick,type RouteFocus} from './workspace-navigation';
import {LOCATION_EVENT,RouteFocusContext,navigate} from './route-focus';
import {isAppPath} from '../../../../../packages/shared-core/app-paths';
import {WeatherPage} from '../weather/WeatherCard';
import {CreditsPage} from './CreditsPage';
import {ComputerAccess,SignOut} from './ComputerAccess';
import type {ComputerAccess as Access} from './computer-access';
import {FindBox} from './FindBox';
import {PhoneBar} from './PhoneBar';
import {PAGE_WORDS,type FindMode,type FindPage} from './finder';
import {useAddedToast} from '../productivity/QuickAddStatus';
import {DueCards,DueNoticesContext,useDue,useDueNotices} from '../productivity/DueNotices';
import {OwnPagesContext} from '../gateway/own-pages';
import type {SectionIconName} from './section-art';
import './workspace.css';
import './workspace-home.css';
import './home-sky.css';
import './workspace-screens.css';
import './hover-lift.css';
// An unlisted page has an address but is reached from its own section, not from the menu.
export type WorkspacePage=Readonly<{id:string;title:string;content:ReactNode;unlisted?:boolean}>;
export type WorkspaceModule=WorkspacePage&Readonly<{secondary?:WorkspacePage;additional?:readonly WorkspacePage[];briefing?:PublicNews;quickAdd?:QuickAdd;tasks?:TaskActions;shortcuts?:HomeShortcuts;bills?:Bills}>;
export type PreferenceState=Readonly<{preferences:Preferences|null;pending:boolean;writeBlocked:boolean;notice:string}>;
export interface PreferencesPort {subscribe(listener:()=>void):()=>void;getSnapshot():PreferenceState;change(next:Readonly<Omit<Preferences,'revision'>>,expectedRevision:number):void;}
const presentation=Object.freeze({theme:'dark' as const,density:'comfortable' as const});
const themes=['light','sepia','midnight','ocean','plum','night'] as const;
type Palette=typeof themes[number];type Density=Preferences['density'];
const paletteKey='pcc.appearance.palette.v1';
const baseTheme=(theme:Palette):'light'|'dark'=>['light','sepia','ocean'].includes(theme)?'light':'dark';
// The synced value is only a light or dark base, so each base needs a palette of its own.
const defaultPalette=(base:'light'|'dark'):Palette=>base==='dark'?'midnight':'light';
// The palette last on screen, so the next load starts in it before preferences have been read.
const shownKey='pcc.appearance.shown.v1';
// Devices may still hold the removed Dark or Sage theme; each maps to its closest remaining palette.
function readPalette(key:string):Palette|null{try{const value=localStorage.getItem(key);if(value==='dark')return 'midnight';if(value==='sage')return 'sepia';return themes.find(theme=>theme===value)??null;}catch{return null;}}
function rememberPalette(value:Palette,key=paletteKey){try{localStorage.setItem(key,value);}catch{/* appearance only */}}
const storedPalette=()=>readPalette(paletteKey);
export const startingPalette=()=>readPalette(shownKey)??storedPalette();
// The density last on screen, for the same reason. The synced preference stays the authority.
const densityKey='pcc.appearance.density.v1';
function storedDensity():Density{try{return localStorage.getItem(densityKey)==='compact'?'compact':presentation.density;}catch{return presentation.density;}}
function rememberDensity(value:Density){try{localStorage.setItem(densityKey,value);}catch{/* appearance only */}}
const skyKey='pcc.appearance.sky.v1';
function storedSky():SkyStyle{try{return skyStyle(localStorage.getItem(skyKey));}catch{return 'living';}}
function rememberSky(value:SkyStyle){try{localStorage.setItem(skyKey,value);}catch{/* appearance only */}}
const catalogue:readonly (Destination&Readonly<{icon:SectionIconName}>)[]=[
 {id:'intelligence',title:'News',description:'Your latest briefings',icon:'news'},
 {id:'calendar',title:'Festivals',description:'Festivals and public holidays',icon:'festivals'},
 {id:'google-calendar',title:'Calendar',description:'Your Google Calendar events',icon:'calendar'},
 {id:'productivity',title:'Planner',description:'Tasks and goals',icon:'planner'},
 {id:'notes',title:'Notes',description:'Your private notes',icon:'notes'},
 {id:'prompts',title:'Prompt Library',description:'Reusable private prompts',icon:'prompts'},
 {id:'bills',title:'Bills',description:'Bills and renewals',icon:'finance'},
 {id:'expenses',title:'Expenses',description:'What you spend, by month',icon:'expenses'},
 {id:'outings',title:'Outings',description:'Days out and trips',icon:'outings'},
 {id:'health',title:'Wellness',description:'Personal health workspace',icon:'wellness'},
 {id:'learning',title:'Learning corner',description:'Interview questions and answers',icon:'learning'},
 {id:'gateway',title:'Applications',description:'Your personal gateway',icon:'applications'},
 {id:'finance',title:'Finance',description:'Bills and deadlines',icon:'finance'},
 {id:'automation',title:'Notifications',description:'Verified reminders',icon:'notifications'}
];
// Reached from the homepage and footer, not listed in the menu. Always available.
const standalone=(weather:WeatherClient):readonly WorkspacePage[]=>[{id:'weather',title:'Weather',content:<WeatherPage client={weather}/>},{id:'credits',title:'Credits',unlisted:true,content:<CreditsPage/>}];
// These pages reload when opened again, so a hidden one is not kept. The doctor visit page
// also forgets the name and questions typed into it.
const discarded=['intelligence','calendar','google-calendar','automation','notes','prompts','github','weather','credits','health-doctor'];
const address=()=>({pathname:window.location.pathname,hash:window.location.hash});
const menuIcon=(id:string):SectionIconName=>id==='github'?'openitems':id==='health-workouts'?'workouts':catalogue.find(item=>item.id===(['health-medical','health-entries','health-setup','health-doctor'].includes(id)?'health':id))?.icon??'applications';
// The short name wherever a page is linked to. Its own heading and tab title may be longer.
const navName=(id:string,title:string)=>catalogue.find(item=>item.id===id)?.title??title;
const ENTERTAINMENT='https://taiyous-shared-core.pages.dev/';
function findPage({id,title}:Readonly<{id:string;title:string}>,icon=menuIcon(id)):FindPage{
 const known=catalogue.find(item=>item.id===id);
 return {id,title:navName(id,title),icon,href:workspaceHref(id)!,words:[title,known?.description,PAGE_WORDS[id]].filter(Boolean).join(' ')};
}
const festivalPicture=(festival:Festival):string|null=>festivalImage(festival.id)?.src??null;
type Props={access?:Access|undefined;remembered?:boolean;displayName?:string|undefined;sessionKey:string;modules:readonly WorkspaceModule[];preferences:PreferencesPort;dailyOverview?:DailyOverviewPort|undefined;homeBriefing?:PublicNews|undefined;quickAdd?:QuickAdd|undefined;shortcuts?:HomeShortcuts|undefined;refresh?:()=>void;signOut?:()=>void};
export function WorkspaceLayout({sessionKey,...props}:Props){return <Workspace key={sessionKey} {...props}/>;}
function Workspace({modules,preferences,dailyOverview,homeBriefing,quickAdd,shortcuts,refresh,signOut,displayName,access,remembered=false}:Omit<Props,'sessionKey'>){
 const state=useSyncExternalStore(preferences.subscribe,preferences.getSnapshot,preferences.getSnapshot);
 const [weather]=useState(()=>createWeatherClient()),[location,setLocation]=useState(address),[menuOpen,setMenuOpen]=useState(false),[settingsOpen,setSettingsOpen]=useState(false);
 const navigation=useRef<HTMLDialogElement>(null),settings=useRef<HTMLDialogElement>(null),menuButton=useRef<HTMLButtonElement>(null),settingsButton=useRef<HTMLButtonElement>(null),main=useRef<HTMLElement>(null);
 const pages=modules.flatMap(module=>[module,...(module.secondary?[module.secondary]:[]),...(module.additional??[])]).filter(page=>page.id!==''&&workspaceHref(page.id)!==null);
 const views=[...pages,...standalone(weather)];
 const route=resolveWorkspaceRoute(location,views.map(page=>page.id)),selected=route.id;
 const [visited,setVisited]=useState<ReadonlySet<string>>(()=>new Set(selected?[selected]:[]));
 const lastSelected=useRef(selected),focusAfterMenuClose=useRef(false);
 // A hidden page keeps the view it was left on, so leaving it does not reload it.
 const pageFocus=useRef(new Map<string,RouteFocus|null>());
 if(selected)pageFocus.current.set(selected,route.focus??null);
 const destinations=catalogue.filter(item=>pages.some(page=>page.id===item.id));
 const currentScreen=()=>resolveWorkspaceRoute(address(),views.map(page=>page.id)).id;
 // A workout being logged and practising are screens of their own, so Back leads to the page around them.
 useHistoryDepth(()=>{const {id,focus}=resolveWorkspaceRoute(address(),views.map(page=>page.id));return focus?.view==='profile'&&focus.tab==='log'?id+'/log':focus?.view==='practice'?id+'/practice':id;});
 useEffect(()=>{const sync=()=>setLocation(previous=>{const next=address();return next.pathname===previous.pathname&&next.hash===previous.hash?previous:next;});const events=['popstate','hashchange',LOCATION_EVENT];for(const name of events)window.addEventListener(name,sync);sync();return()=>{for(const name of events)window.removeEventListener(name,sync);};},[]);
 useEffect(()=>{if(route.replace&&window.location.pathname===location.pathname&&window.location.hash===location.hash)navigate(route.href,true);},[location,route.href,route.replace]);
 // Retain visited ordinary planner/receipt state. History navigation
 // (including back/forward) selects only currently admitted page IDs.
 useLayoutEffect(()=>{if(selected)setVisited(previous=>previous.has(selected)?previous:new Set([...previous,selected]));if(lastSelected.current===selected)return;lastSelected.current=selected;if(navigation.current?.open){focusAfterMenuClose.current=true;navigation.current.close();}else main.current?.focus({preventScroll:true});},[selected]);
 const active=views.find(page=>page.id===selected);
 const pageTitle=active?.id==='productivity'?'Tasks and Goals':active?.title??'Home Page';
 useEffect(()=>{document.title='TH - '+pageTitle;return()=>{document.title='Taiyou Home';};},[pageTitle]);
 // Anchors keep real addresses, so modified clicks and context menus stay native.
 // A plain click on an app address changes the view without reloading the page.
 const follow=(event:React.MouseEvent)=>{
  if(!plainWorkspaceClick(event.nativeEvent)||!(event.target instanceof Element))return;
  const link=event.target.closest('a');
  if(!link?.hasAttribute('href')||link.target||link.origin!==window.location.origin||link.search||link.hash||!isAppPath(link.pathname))return;
  event.preventDefault();navigate(link.pathname);
  if(currentScreen()!==selected)window.scrollTo(0,0);
 };
 // An already selected destination only closes the menu on a plain click.
 const closeCurrent=(id:string,event:React.MouseEvent<HTMLAnchorElement>)=>{if(selected===id&&plainWorkspaceClick(event))navigation.current?.close();};
 const menuLink=(page:WorkspacePage)=><a key={page.id} href={workspaceHref(page.id)!} aria-current={active?.id===page.id?'page':undefined} onClick={event=>closeCurrent(page.id,event)}><HomeIcon name={menuIcon(page.id)}/>{navName(page.id,page.title)}</a>;
 // In order of the names shown, so a new page finds its own place. Entertainment is a site of its own.
 const menu=[...pages.filter(page=>!page.unlisted).map(page=>({name:navName(page.id,page.title),link:menuLink(page)})),{name:'Entertainment',link:<a key="entertainment" href={ENTERTAINMENT} rel="noreferrer" referrerPolicy="no-referrer"><HomeIcon name="entertainment"/>Entertainment</a>}].sort((a,b)=>byName(a.name,b.name));
 // Focus goes back to whichever button opened it, in the header, the page bar or the phone bar.
 const menuOpener=useRef<Element|null>(null);
 const showMenu=()=>{if(navigation.current&&!navigation.current.open){menuOpener.current=document.activeElement;navigation.current.showModal();setMenuOpen(true);}};
 const saved=state.preferences,visual=saved??{...presentation,density:storedDensity()},blocked=!saved||state.pending||state.writeBlocked;
 // The bar pushes the whole page down, so a slow read is mentioned late and a failed one at once.
 const showNotice=useWorthSaying(saved!==null,!state.pending,10000);
 const [sky,setSky]=useState<SkyStyle>(storedSky),[calendar]=useState(()=>createCalendarClient());
 const [palette,setPalette]=useState<Palette|null>(storedPalette),[preview,setPreview]=useState<{palette:Palette;density:Density}|null>(null),[requested,setRequested]=useState<{palette:Palette;density:Density;revision:number}|null>(null);
 // The palette is a device choice, so it still applies when saved preferences cannot be read.
 const committedPalette=!saved?startingPalette()??palette??defaultPalette(visual.theme):palette&&baseTheme(palette)===visual.theme?palette:defaultPalette(visual.theme);
 const appearance=preview?.palette??requested?.palette??committedPalette,density=preview?.density??requested?.density??visual.density;
 const commitLocal=(next:Palette)=>{setPalette(next);rememberPalette(next);rememberPalette(next,shownKey);};
 useEffect(()=>{if(saved)rememberPalette(committedPalette,shownKey);},[saved,committedPalette]);
 useEffect(()=>{if(saved)rememberDensity(saved.density);},[saved]);
 useEffect(()=>{if(requested&&!state.pending){if(saved&&saved.theme===baseTheme(requested.palette)&&saved.density===requested.density&&(saved.revision===requested.revision||saved.revision===requested.revision+1))commitLocal(requested.palette);setRequested(null);setPreview(null);}},[requested,saved,state.pending]);
 const showSettings=()=>{if(settings.current?.open){settings.current.close();return;}if(settings.current){setPreview(null);settings.current.show();setSettingsOpen(true);}};
 const choose=(next:{palette:Palette;density:Density})=>{if(state.pending)return;if(!saved){commitLocal(next.palette);setPreview(null);settings.current?.close();return;}if(blocked||requested)return;setPreview(null);if(baseTheme(next.palette)===saved.theme&&next.density===saved.density){commitLocal(next.palette);settings.current?.close();return;}setRequested({...next,revision:saved.revision});preferences.change({theme:baseTheme(next.palette),density:next.density},saved.revision);settings.current?.close();};
 const today=useToday(),[finding,setFinding]=useState<FindMode|null>(null);
 useAddedToast(quickAdd,now=>{const evening=dailyOverview?.evening?.getSnapshot();return evening!==undefined&&dayClosed(evening.memory,now);});
 const findable:readonly FindPage[]=[findPage({id:'',title:'Overview'},'overview'),...pages.map(page=>findPage(page)),findPage({id:'weather',title:'Weather'},'weather'),findPage({id:'credits',title:'Credits'},'credits'),{id:'entertainment',title:'Entertainment',icon:'entertainment',href:ENTERTAINMENT,words:'films music'}];
 // What the menu offers, and Weather, in the menu's order. The Applications page shows these first.
 const ownPages=findable.filter(page=>page.id!=='gateway'&&views.some(view=>view.id===page.id&&!view.unlisted)).sort((a,b)=>byName(a.title,b.title));
 const due=useDueNotices(dailyOverview,dailyOverview?.tasks,!active),dueNow=useDue(due),dueCount=dueNow.cards.length;
 useDismiss(()=>settings.current?.open===true,()=>[settings.current,settingsButton.current],()=>settings.current?.close());
 useEffect(()=>{const icon=document.getElementById('taiyou-favicon') as HTMLLinkElement|null;if(icon)icon.href='/assets/taiyou-favicon-transparent-'+baseTheme(appearance)+'.svg';},[appearance]);
 return <div className="pcc-workspace" onClick={follow} data-theme={appearance} data-density={density} data-preferences={saved?'verified':'unavailable'}>
  <a href="#workspace-main" className="ws-skip" onClick={event=>{if(plainWorkspaceClick(event)){event.preventDefault();main.current?.focus();main.current?.scrollIntoView({block:'start'});}}}>Skip to content</a>
  <div className="ws-body"><header className="ws-toolbar"><div className="ws-header-start"><a href={workspaceHref('')!} className="ws-brand" aria-label="Taiyou Home, return to Overview"><img className="ws-mark" src={'/assets/taiyou-sun-'+baseTheme(appearance)+'.webp'} alt="" width={32} height={32}/><strong>Taiyou Home</strong></a>{!active&&<h1>Overview</h1>}</div><div className="ws-controls">
   <button type="button" className="ws-search" aria-haspopup="dialog" aria-keyshortcuts="Control+K" onClick={()=>setFinding('find')}><HomeIcon name="search"/><span>{quickAdd?'Find or add anything':'Find anything'}</span><kbd aria-hidden="true">Ctrl K</kbd></button>
   {destinations.some(item=>item.id==='automation')&&<a href={workspaceHref('automation')!} className="ws-icon-button ws-bell" aria-label={dueCount?'Notifications, '+dueCount+' due':'Notifications'} aria-current={active?.id==='automation'?'page':undefined}><HomeIcon name="bell"/>{dueCount>0&&<span className="ws-bell-count" aria-hidden="true">{dueCount}</span>}</a>}
   <button ref={settingsButton} type="button" className="ws-icon-button" aria-label="Appearance and settings" aria-haspopup="dialog" aria-expanded={settingsOpen} onClick={showSettings}><HomeIcon name="settings"/></button>
   <button ref={menuButton} type="button" className="ws-menu-toggle" aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={showMenu}><HomeIcon name="menu"/></button>
  </div></header>
  <dialog ref={navigation} className="ws-navigation" aria-labelledby="ws-nav-title" onClose={()=>{setMenuOpen(false);if(focusAfterMenuClose.current){focusAfterMenuClose.current=false;main.current?.focus({preventScroll:true});}else{const at=menuOpener.current;(at instanceof HTMLElement&&at!==document.body?at:menuButton.current)?.focus();}}} onClick={event=>{if(event.target===event.currentTarget)event.currentTarget.close();}}><div className="ws-nav-inner"><div className="ws-nav-title"><strong id="ws-nav-title"><span className="ws-nav-wide">Taiyou Home</span><span className="ws-nav-phone">More</span></strong><button type="button" aria-label="Close navigation" onClick={()=>navigation.current?.close()}><HomeIcon name="close"/></button></div><nav aria-label="Workspace navigation"><a href={workspaceHref('')!} aria-current={!active?'page':undefined} onClick={event=>closeCurrent('',event)}><HomeIcon name="overview"/>Overview</a>{menu.map(({link})=>link)}</nav></div></dialog>
  <dialog ref={settings} className="ws-settings" aria-labelledby="ws-settings-title" onClose={()=>{if(settings.current?.open)return;/* Reopened before this late event. */setSettingsOpen(false);setPreview(null);const at=document.activeElement;if(!at||at===document.body||settings.current?.contains(at))settingsButton.current?.focus();}}><div className="ws-settings-heading"><h2 id="ws-settings-title">Make it yours</h2><button type="button" aria-label="Close settings" onClick={()=>settings.current?.close()}><HomeIcon name="close"/></button></div><p>Hover or focus to preview. Select a theme or density to save it.</p>
   <fieldset disabled={state.pending||!!saved&&blocked}><legend>Theme preview</legend><div className="ws-palette-grid">{themes.map(theme=><button key={theme} type="button" className={'ws-palette-option theme-'+theme} aria-label={'Choose '+theme} aria-pressed={appearance===theme} onPointerEnter={()=>setPreview({palette:theme,density:visual.density})} onPointerLeave={()=>setPreview(null)} onFocus={()=>setPreview({palette:theme,density:visual.density})} onBlur={()=>setPreview(null)} onClick={()=>choose({palette:theme,density:visual.density})}><span className="ws-palette-sample" aria-hidden="true"/>{theme[0]!.toUpperCase()+theme.slice(1)}</button>)}</div></fieldset>
   <fieldset disabled={blocked}><legend>Layout density</legend><div className="ws-density-options">{(['comfortable','compact'] as const).map(option=><button key={option} type="button" aria-pressed={density===option} onPointerEnter={()=>setPreview({palette:committedPalette,density:option})} onPointerLeave={()=>setPreview(null)} onFocus={()=>setPreview({palette:committedPalette,density:option})} onBlur={()=>setPreview(null)} onClick={()=>choose({palette:committedPalette,density:option})}>{option==='comfortable'?'Comfortable density':'Compact density'}</button>)}</div></fieldset>
   <fieldset><legend>Homepage banner</legend><div className="ws-density-options">{(['living','still','calm'] as const).map(option=><button key={option} type="button" aria-pressed={sky===option} onClick={()=>{setSky(option);rememberSky(option);}}>{{living:'Living sky',still:'Still',calm:'Calm'}[option]}</button>)}</div></fieldset>
   <SeasonalSnowChoice/>
   <p role="status">{state.pending?'Checking saved preferences…':!saved?'Saved preferences could not be read. A theme you pick is kept on this device only.':state.notice||'Palette variants and the homepage banner are saved on this device. Base theme and density are synced.'}</p>
   {access&&<ComputerAccess access={access} open={settingsOpen}/>}
   <div className="ws-settings-actions">{refresh&&<button type="button" disabled={state.pending} onClick={()=>{setPreview(null);refresh();}}>Reload saved settings</button>}{signOut&&<SignOut remembered={remembered} signOut={signOut}/>}</div>
  </dialog>
  <main ref={main} id="workspace-main" className="ws-main" tabIndex={-1}>
   {showNotice&&<p className="ws-notice" role="status">{state.pending?'Loading saved preferences…':(state.notice||'Preferences unavailable.')+' Temporary appearance only.'}</p>}
   {active&&<PageBar id={active.id} title={active.title}/>}
   {!active&&<DailyOverview displayName={displayName} port={dailyOverview} briefing={homeBriefing} quickAdd={quickAdd} shortcuts={shortcuts} weather={dailyOverview||homeBriefing?<WeatherCard client={weather}/>:undefined} forecast={weather} festivalImage={festivalPicture} calendar={dailyOverview||homeBriefing?calendar:undefined} sky={sky} destinations={destinations} more={showMenu} menuOpen={menuOpen} bills={modules.find(module=>module.bills)?.bills}/>}
   {views.map(page=><section key={page.id} hidden={active?.id!==page.id} aria-label={page.title}>{active?.id===page.id||visited.has(page.id)&&!discarded.includes(page.id)?<RouteFocusContext.Provider value={{focus:pageFocus.current.get(page.id)??null,active:active?.id===page.id}}><OwnPagesContext.Provider value={ownPages}><DueNoticesContext.Provider value={due}>{page.content}</DueNoticesContext.Provider></OwnPagesContext.Provider></RouteFocusContext.Provider>:null}</section>)}
  </main><footer className="ws-footer collection-footer"><span>© {today.slice(0,4)} Taiyou Home · Created by Taiyou</span><a href={workspaceHref('credits')!}>Credits</a></footer></div>
  <SeasonalSnow/>
  <PhoneBar here={selected} planner={destinations.some(item=>item.id==='productivity')} menuOpen={menuOpen} find={()=>setFinding('find')} add={quickAdd&&(()=>setFinding('add'))} more={showMenu}/>
  <FindBox mode={finding} open={setFinding} close={()=>setFinding(null)} here={selected} pages={findable} quickAdd={quickAdd} priorities={dailyOverview} shortcuts={shortcuts} news={homeBriefing} calendar={pages.some(page=>page.id==='google-calendar')?calendar:undefined}/>
  <Toasts waiting={dueCount>0} first={due?leave=><DueCards notices={due} tasks={dailyOverview?.tasks} home={!active} leave={leave}/>:undefined}/>
 </div>;
}
