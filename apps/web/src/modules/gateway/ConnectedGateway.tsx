import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {GatewayLauncher} from './GatewayLauncher';
import {PersistentGatewayLauncher} from './PersistentGatewayLauncher';
import {SaveMessage,takeFocus} from './SaveMessage';
import {useLinkIcons} from './LinkIcons';
import type {LinkIconStore} from './link-icons';
import type {ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import type {Scope} from './persistent-shortcuts';
import type {DirectoryController,GatewayMutation,GatewayPort} from './directory-controller';
import {openGatewayViews,type Opening} from './gateway-host';
import type {PersistentShortcuts} from './persistent-shortcuts';

// Host supplies a verified session instance key and trusted adapter. No demo fallback.
type Icons=Readonly<{store:LinkIconStore;scope:ViewScope}>;
export function ConnectedGateway({port,sessionKey,shortcutScope,first,icons}:{port:GatewayPort;sessionKey:string;shortcutScope?:Scope|undefined;first:Opening['first'];icons:Icons}){
 return <BoundGateway key={sessionKey} port={port} shortcutScope={shortcutScope} first={first} icons={icons}/>;
}
function BoundGateway({port,shortcutScope,first,icons}:{port:GatewayPort;shortcutScope?:Scope|undefined;first:Opening['first'];icons:Icons}){
 const [bound,setBound]=useState<{port:GatewayPort;scope:Scope|undefined;controller:DirectoryController;shortcuts:PersistentShortcuts|null}|null>(null);
 useEffect(()=>{const views=openGatewayViews(port,shortcutScope,first);setBound({port,scope:shortcutScope,...views});return views.dispose;},[port,shortcutScope,first]);
 if(!bound||bound.port!==port||bound.scope!==shortcutScope)return <section className="gateway" aria-label="Gateway workspace" aria-busy="true"><p className="gw-empty" role="status">Loading application directory…</p></section>;
 return <GatewayView controller={bound.controller} shortcuts={bound.shortcuts} source={icons} saveIcons={port.saveIcons}/>;
}
function GatewayView({controller,shortcuts,source,saveIcons}:{controller:DirectoryController;shortcuts:PersistentShortcuts|null;source:Icons;saveIcons:GatewayPort['saveIcons']}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const icons=useLinkIcons(source.store,source.scope,state.status==='ready',saveIcons);
 const said=useRef<HTMLParagraphElement>(null);
 // The editor leaves this one result to the message above it.
 async function mutate(command:GatewayMutation){const result=await controller.mutate(command);if(!result.ok&&result.code==='UNAVAILABLE')takeFocus(said.current);return result;}
 if(state.retired)return <section className="gateway" aria-label="Gateway workspace"><p className="gw-empty" role="alert">Application directory unavailable. Sign in again.</p></section>;
 // While changes are locked there is one message, with at most one button. Refresh sits under Manage otherwise.
 const retry=state.canReconcile?<button type="button" onClick={()=>void controller.reconcile()}>Check again</button>:!state.busy&&state.writeBlocked?<button type="button" onClick={()=>void controller.refresh()}>Try again</button>:null;
 const tools=state.notice&&state.writeBlocked?null:<button type="button" disabled={state.busy} onClick={()=>void controller.refresh()}>Refresh directory</button>;
 return <section aria-label="Gateway workspace" className="gateway">
  <SaveMessage said={said} text={state.notice} missing={state.status==='unavailable'} busy={state.busy} action={retry}/>
  {/* Keep the persistent controller mounted across temporary directory failures. */}
  {shortcuts?<PersistentGatewayLauncher quiet={state.writeBlocked&&(!!state.notice||!state.busy)} directory={state.directory} status={state.status} editorKey={state.resetVersion} directoryBusy={state.busy} shortcutsIncluded={state.shortcutsIncluded} writeBlocked={state.writeBlocked} mutate={mutate} importReady={state.importReady} rollbackKey={state.rollbackKey} client={shortcuts} icons={icons} tools={tools}/>:<GatewayLauncher key={state.resetVersion} directory={state.directory} status={state.status} writeBlocked={state.writeBlocked} mutate={mutate} importReady={state.importReady} rollbackKey={state.rollbackKey} icons={icons} tools={tools}/>}
 </section>;
}
