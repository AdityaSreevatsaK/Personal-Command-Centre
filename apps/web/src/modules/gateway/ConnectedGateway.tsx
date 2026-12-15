import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {GatewayLauncher} from './GatewayLauncher';
import {createDirectoryController,type DirectoryController,type GatewayPort} from './directory-controller';

// Host supplies a verified session instance key and trusted adapter. No demo fallback.
export function ConnectedGateway({port,sessionKey}:{port:GatewayPort;sessionKey:string}){
 return <BoundGateway key={sessionKey} port={port}/>;
}
function BoundGateway({port}:{port:GatewayPort}){
 const [bound,setBound]=useState<{port:GatewayPort;controller:DirectoryController}|null>(null);
 useEffect(()=>{const controller=createDirectoryController(port);setBound({port,controller});void controller.refresh();return()=>controller.dispose();},[port]);
 if(!bound||bound.port!==port)return <p role="status">Loading application directory…</p>;
 return <GatewayView controller={bound.controller}/>;
}
function GatewayView({controller}:{controller:DirectoryController}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 if(state.retired)return <p role="alert">Application directory unavailable. Sign in again.</p>;
 return <section aria-label="Gateway workspace" className="gateway">
  <div className="gateway-actions"><button type="button" disabled={state.busy} onClick={()=>void controller.refresh()}>Refresh directory</button>{state.canReconcile&&<button type="button" onClick={()=>void controller.reconcile()}>Check previous attempt</button>}</div>
  {state.notice&&<p role="status">{state.notice}</p>}
  {state.writeBlocked&&state.status==='ready'&&!state.busy&&<p>Directory is read-only until write admission is verified.</p>}
  <GatewayLauncher key={state.resetVersion} directory={state.directory} status={state.status} writeBlocked={state.writeBlocked} mutate={controller.mutate}/>
 </section>;
}
