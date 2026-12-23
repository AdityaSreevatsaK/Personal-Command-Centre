import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {GatewayLauncher} from './GatewayLauncher';
import {PersistentGatewayLauncher} from './PersistentGatewayLauncher';
import {useLinkIcons} from './LinkIcons';
import type {IconPort} from './link-icons';
import type {Scope} from './persistent-shortcuts';
import type {DirectoryController,GatewayPort} from './directory-controller';
import {openGatewayViews,type Opening} from './gateway-host';
import type {PersistentShortcuts} from './persistent-shortcuts';

// Host supplies a verified session instance key and trusted adapter. No demo fallback.
export function ConnectedGateway({port,sessionKey,shortcutScope,first}:{port:GatewayPort;sessionKey:string;shortcutScope?:Scope|undefined;first:Opening['first']}){
 return <BoundGateway key={sessionKey} port={port} shortcutScope={shortcutScope} first={first}/>;
}
function BoundGateway({port,shortcutScope,first}:{port:GatewayPort;shortcutScope?:Scope|undefined;first:Opening['first']}){
 const [bound,setBound]=useState<{port:GatewayPort;scope:Scope|undefined;controller:DirectoryController;shortcuts:PersistentShortcuts|null}|null>(null);
 useEffect(()=>{const views=openGatewayViews(port,shortcutScope,first);setBound({port,scope:shortcutScope,...views});return views.dispose;},[port,shortcutScope,first]);
 if(!bound||bound.port!==port||bound.scope!==shortcutScope)return <section className="gateway" aria-label="Gateway workspace" aria-busy="true"><p className="gw-empty" role="status">Loading application directory…</p></section>;
 return <GatewayView controller={bound.controller} shortcuts={bound.shortcuts} iconPort={port.icons}/>;
}
function GatewayView({controller,shortcuts,iconPort}:{controller:DirectoryController;shortcuts:PersistentShortcuts|null;iconPort:IconPort|undefined}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const icons=useLinkIcons(iconPort);
 if(state.retired)return <section className="gateway" aria-label="Gateway workspace"><p className="gw-empty" role="alert">Application directory unavailable. Sign in again.</p></section>;
 // Refresh leads the page only after a failure or when the view is stale; otherwise it sits under Manage.
 const stale=!state.busy&&(state.status!=='ready'||state.writeBlocked||!!state.notice);
 const refresh=<button type="button" disabled={state.busy} onClick={()=>void controller.refresh()}>Refresh directory</button>;
 const tools=stale?null:refresh;
 return <section aria-label="Gateway workspace" className="gateway">
  {(stale||state.canReconcile)&&<div className="gateway-actions">{stale&&refresh}{state.canReconcile&&<button type="button" onClick={()=>void controller.reconcile()}>Check previous attempt</button>}</div>}
  {state.notice&&<p role="status">{state.notice}</p>}
  {state.writeBlocked&&state.status==='ready'&&!state.busy&&<p>Directory is read-only until write admission is verified.</p>}
  {/* Keep the persistent controller mounted across temporary directory failures. */}
  {shortcuts?<PersistentGatewayLauncher directory={state.directory} status={state.status} editorKey={state.resetVersion} directoryBusy={state.busy} writeBlocked={state.writeBlocked} mutate={controller.mutate} importReady={state.importReady} rollbackKey={state.rollbackKey} client={shortcuts} icons={icons} tools={tools}/>:<GatewayLauncher key={state.resetVersion} directory={state.directory} status={state.status} writeBlocked={state.writeBlocked} mutate={controller.mutate} importReady={state.importReady} rollbackKey={state.rollbackKey} icons={icons} tools={tools}/>}
 </section>;
}
