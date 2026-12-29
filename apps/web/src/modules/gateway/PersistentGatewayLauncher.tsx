import React,{useEffect,useRef,useSyncExternalStore} from 'react';
import {GatewayLauncher} from './GatewayLauncher';
import {SaveMessage,takeFocus} from './SaveMessage';
import type {Command,PersistentShortcuts} from './persistent-shortcuts';
import {shortcutsCover,type ShortcutLoad} from './gateway-host';
import type {GatewayMutation,MutationResult} from './directory-controller';
import type {LinkIcons} from './LinkIcons';
import type {Directory} from '../../../../api/src/modules/gateway/domain';
// `quiet`: the page already says why nothing can be changed, and a second message would only repeat it.
type Props={quiet:boolean;directory:Directory|null;status:'loading'|'ready'|'unavailable';writeBlocked:boolean;mutate:(command:GatewayMutation)=>Promise<MutationResult>;client:PersistentShortcuts;editorKey:number;directoryBusy:boolean;shortcutsIncluded:boolean;importReady?:boolean|undefined;rollbackKey?:string|null|undefined;icons?:LinkIcons|undefined;tools?:React.ReactNode};
// Mount only for an explicitly enabled, current, reviewed scope/route. Never
// substitute session-only metadata if the persistent reader is unavailable.
// The caller creates the client and starts its first read alongside the directory.
export function PersistentGatewayLauncher({quiet,client,editorKey,directory,status,writeBlocked,directoryBusy,shortcutsIncluded,mutate,importReady,rollbackKey,icons,tools}:Props){
 const state=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
 const said=useRef<HTMLParagraphElement>(null);
 async function submit(command:Command){await client.submit(command);if(command.kind!=='launch'&&client.getSnapshot().notice)takeFocus(said.current);}
 const ready=status==='ready'&&directory!==null;
 // One verified shortcut refresh per accepted directory snapshot, unless its reply already
 // brought them. A directory mutation can advance the shared aggregate revision even if
 // links are unchanged.
 // Queue behind an in-flight shortcut operation; never clear a held receipt.
 const loaded=useRef<ShortcutLoad>({client,directory:null});
 const needsRefresh=ready&&!shortcutsCover(loaded.current,client,directory,shortcutsIncluded);
 useEffect(()=>{if(!ready){if(status==='unavailable')loaded.current=null;return;}if(!directory)return;if(!shortcutsCover(loaded.current,client,directory,shortcutsIncluded)){if(state.busy||directoryBusy)return;void client.refresh();}loaded.current={client,directory};},[client,status,ready,directory,state.busy,directoryBusy,shortcutsIncluded]);
 const idle=!state.busy&&!needsRefresh&&!directoryBusy;
 const failed=idle&&(!state.preferences||state.blocked);
 const refresh=<button type="button" disabled={!idle} onClick={()=>void client.refresh()}>Refresh saved shortcuts</button>;
 // Applications stay editable while shortcuts are only being re-read; a shortcut write still locks them.
 const launcher=<GatewayLauncher key={editorKey} directory={directory} status={status} writeBlocked={!ready||writeBlocked||state.saving} mutate={mutate} importReady={importReady} rollbackKey={rollbackKey} icons={icons} tools={ready&&!failed?<>{tools}{refresh}</>:tools} persistent={{state:{...state,blocked:state.blocked||needsRefresh||directoryBusy},submit}}/>;
 if(!ready)return launcher;
 const retry=!failed?null:state.canReconcile?<button type="button" onClick={()=>void client.reconcile()}>Check again</button>:<button type="button" onClick={()=>void client.refresh()}>Try again</button>;
 return <><SaveMessage said={said} text={quiet?'':state.notice} busy={!idle} action={retry}/>{launcher}</>;
}
