import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {GatewayLauncher} from './GatewayLauncher';
import {createPersistentShortcuts,type PersistentShortcuts,type Scope} from './persistent-shortcuts';
import type {GatewayMutation} from './directory-controller';
import type {Directory,Failure} from '../../../../api/src/modules/gateway/domain';
type Props={directory:Directory|null;status:'loading'|'ready'|'unavailable';writeBlocked:boolean;mutate:(command:GatewayMutation)=>Promise<{ok:true}|{ok:false;code:Failure|'UNAVAILABLE'|'UNAUTHENTICATED'}>;scope:Scope;editorKey:number;importReady?:boolean|undefined;rollbackKey?:string|null|undefined};
// Mount only for an explicitly enabled, current, reviewed scope/route. Never
// substitute session-only metadata if the persistent reader is unavailable.
export function PersistentGatewayLauncher({scope,...props}:Props){
 const [bound,setBound]=useState<{scope:Scope;client:PersistentShortcuts}|null>(null);
 useEffect(()=>{const client=createPersistentShortcuts(scope);setBound({scope,client});return()=>client.dispose();},[scope]);
 if(!bound||bound.scope!==scope)return <p role="status">Loading saved application shortcuts…</p>;
 return <BoundLauncher {...props} client={bound.client}/>;
}
function BoundLauncher({client,editorKey,directory,status,writeBlocked,mutate,importReady,rollbackKey}:Omit<Props,'scope'>&{client:PersistentShortcuts}){
 const state=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
 const ready=status==='ready'&&directory!==null;
 // Read again when the directory returns; refresh never clears a held receipt.
 useEffect(()=>{if(ready)void client.refresh();},[client,ready,directory]);
 const launcher=<GatewayLauncher key={editorKey} directory={directory} status={status} writeBlocked={!ready||writeBlocked} mutate={mutate} importReady={importReady} rollbackKey={rollbackKey} persistent={{state,submit:client.submit}}/>;
 if(!ready)return launcher;
 return <><div className="gateway-actions"><button type="button" disabled={state.busy} onClick={()=>void client.refresh()}>Refresh saved shortcuts</button>{state.canReconcile&&<button type="button" disabled={state.busy} onClick={()=>void client.reconcile()}>Check shortcut save receipt</button>}</div>{state.notice&&<p role="status">{state.notice}</p>}{launcher}</>;
}
