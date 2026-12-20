// TEST-ONLY browser entry. Never imported by main.tsx or the hosted release.
// Fixed public synthetic material, nonextractable CryptoKey, no real data.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {ConnectedWorkspace} from './modules/workspace/SessionGate';
import {createSessionClient} from './modules/workspace/session-client';
import {createLiveModuleFactories} from './modules/workspace/LiveModules';
import type {NotesDeviceHost} from './modules/productivity/NotesHost';
import type {ClientScope} from './modules/productivity/notes-client';
const session=createSessionClient(),listeners=new Set<()=>void>();
let locked=false;
const key=crypto.subtle.importKey('raw',new Uint8Array(32).fill(173),{name:'AES-GCM'},false,['encrypt','decrypt']);
const current=(s:ClientScope)=>!locked&&s.ownerScope==='synthetic-owner'&&session.canAccess(s.instanceKey,'productivity');
const authority:NotesDeviceHost={
 async open(instanceKey,signal){const scope=Object.freeze({ownerScope:'synthetic-owner',instanceKey});if(signal.aborted||!current(scope))return null;const k=await key;if(signal.aborted||!current(scope))return null;
  const approved=Object.freeze({keyRef:'synthetic-key',key:k});
  return {scope,keys:{write:async s=>current(s)?approved:null,read:async(s,ref)=>current(s)&&ref===approved.keyRef?approved:null}};
 },
 current,verify:async(s,signal)=>!signal.aborted&&current(s),
 subscribe(listener){listeners.add(listener);return ()=>{listeners.delete(listener);};}
};
const root=document.getElementById('root');if(!root)throw Error('Missing root');
const moduleFactories=createLiveModuleFactories(session,authority);
createRoot(root).render(<React.StrictMode><button type="button" onClick={()=>{locked=true;for(const f of listeners)f();}}>Lock synthetic notes device</button><ConnectedWorkspace session={session} moduleFactories={moduleFactories}/></React.StrictMode>);
