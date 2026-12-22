import React from 'react';
import {createRoot} from 'react-dom/client';
import {ConnectedWorkspace} from './modules/workspace/SessionGate';
import {createSessionClient} from './modules/workspace/session-client';
import {createLiveModuleFactories} from './modules/workspace/LiveModules';
const session=createSessionClient(),moduleFactories=createLiveModuleFactories(session,undefined,true);
const root=document.getElementById('root');if(!root)throw Error('Missing app root');
createRoot(root).render(<React.StrictMode><ConnectedWorkspace session={session} moduleFactories={moduleFactories} allowSignIn/></React.StrictMode>);
