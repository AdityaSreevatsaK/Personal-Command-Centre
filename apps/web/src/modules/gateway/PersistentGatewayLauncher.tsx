import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {GatewayLauncher} from './GatewayLauncher';
import {createPersistentShortcuts,type PersistentShortcuts,type Scope} from './persistent-shortcuts';
import type {GatewayMutation} from './directory-controller';
import type {LinkIcons} from './LinkIcons';
import type {Directory,Failure} from '../../../../api/src/modules/gateway/domain';
type Props={directory:Directory|null;status:'loading'|'ready'|'unavailable';writeBlocked:boolean;mutate:(command:GatewayMutation)=>Promise<{ok:true}|{ok:false;code:Failure|'UNAVAILABLE'|'UNAUTHENTICATED'}>;scope:Scope;editorKey:number;directoryBusy:boolean;importReady?:boolean|undefined;rollbackKey?:string|null|undefined;icons?:LinkIcons|undefined;tools?:React.ReactNode};
// Mount only for an explicitly enabled, current, reviewed scope/route. Never
// substitute session-only metadata if the persistent reader is unavailable.
export function PersistentGatewayLauncher({scope,...props}:Props){
 const [bound,setBound]=useState<{scope:Scope;client:PersistentShortcuts}|null>(null);
 useEffect(()=>{const client=createPersistentShortcuts(scope);setBound({scope,client});return()=>client.dispose();},[scope]);
 if(!bound||bound.scope!==scope)return <p role="status">Loading saved application shortcuts…</p>;
 return <BoundLauncher {...props} client={bound.client}/>;
}
function BoundLauncher({client,editorKey,directory,status,writeBlocked,directoryBusy,mutate,importReady,rollbackKey,icons,tools}:Omit<Props,'scope'>&{client:PersistentShortcuts}){
 const state=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
 const ready=status==='ready'&&directory!==null;
 // One verified shortcut refresh per accepted directory snapshot. A directory
 // mutation can advance the shared aggregate revision even if links are unchanged.
 // Queue behind an in-flight shortcut operation; never clear a held receipt.
 const loaded=useRef<{client:PersistentShortcuts;directory:Directory}|null>(null);
 const needsRefresh=ready&&(loaded.current?.client!==client||loaded.current?.directory!==directory);
 useEffect(()=>{if(!ready){loaded.current=null;return;}if(!directory||state.busy||directoryBusy||loaded.current?.client===client&&loaded.current.directory===directory)return;loaded.current={client,directory};void client.refresh();},[client,ready,directory,state.busy,directoryBusy]);
 const idle=!state.busy&&!needsRefresh&&!directoryBusy;
 const stale=idle&&(!state.preferences||state.blocked||!!state.notice);
 const refresh=<button type="button" disabled={!idle} onClick={()=>void client.refresh()}>Refresh saved shortcuts</button>;
 const launcher=<GatewayLauncher key={editorKey} directory={directory} status={status} writeBlocked={!ready||writeBlocked||state.busy} mutate={mutate} importReady={importReady} rollbackKey={rollbackKey} icons={icons} tools={ready&&!stale?<>{tools}{refresh}</>:tools} persistent={{state:{...state,blocked:state.blocked||needsRefresh||directoryBusy},submit:client.submit}}/>;
 if(!ready)return launcher;
 const receipt=idle&&state.canReconcile;
 return <>{(stale||receipt)&&<div className="gateway-actions">{stale&&refresh}{receipt&&<button type="button" onClick={()=>void client.reconcile()}>Check shortcut save receipt</button>}</div>}{state.notice&&<p role="status">{state.notice}</p>}{launcher}</>;
}
