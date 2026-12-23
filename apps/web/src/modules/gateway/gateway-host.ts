// The Applications page's binding to the verified session, kept free of React.
import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import {projectDirectory,type ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import {shareQueued} from '../../core/share-queued';
import type {Directory} from '../../../../api/src/modules/gateway/domain';
import {featureTransport,readData,type FeatureSession} from '../workspace/feature-read';
import {createDirectoryController,type GatewayPort} from './directory-controller';
import {createPersistentShortcuts,type Scope} from './persistent-shortcuts';
import {bindShortcutScope} from './shortcut-scope';

const equal=(a:ViewScope,b:ViewScope)=>a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch&&a.visibility===b.visibility;

// The directory and the saved shortcuts load together, so their scope checks can share requests.
export function createGatewayHost(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch){
 const path=controllerPath('getApplicationScope'),read=featureTransport(session,instanceKey,'gateway',p=>p===path,transport);
 const current=shareQueued(async(signal):Promise<ViewScope>=>{
  const x=await readData(read,path,signal);
  if(!projectDirectory(x,{scope:x,complete:true,categories:[],links:[]})||signal.aborted)throw Error('UNAVAILABLE');
  return Object.freeze({...x as ViewScope});
 });
 function bind(scope:ViewScope){
  const directory={
   currentScope:()=>session.canAccess(instanceKey,'gateway')?scope:null,subscribeScope:session.subscribe,
   verifyCurrent:async(s:ViewScope,signal:AbortSignal)=>{try{if(equal(s,await current(signal)))return true;}catch{}if(!signal.aborted)session.invalidate(instanceKey);return false;},
   csrfFor:(s:ViewScope)=>equal(s,scope)&&session.canAccess(instanceKey,'gateway')?session.csrfFor(instanceKey):null,invalidate:()=>session.invalidate(instanceKey)
  };
  const shortcuts=session.canAccess(instanceKey,'gateway-shortcuts')?bindShortcutScope({
   ...directory,
   currentScope:()=>session.canAccess(instanceKey,'gateway-shortcuts')?directory.currentScope():null,
   // Both checks are required. Asked together, the two session checks become one request.
   // The directory check must be asked first: its session check then joins the queued one.
   verifyCurrent:async(s:ViewScope,signal:AbortSignal)=>(await Promise.all([directory.verifyCurrent(s,signal),session.verifyFeature(instanceKey,'gateway-shortcuts',signal)])).every(Boolean),
   csrfFor:()=>session.canAccess(instanceKey,'gateway-shortcuts')?session.csrfFor(instanceKey):null
  },scope):undefined;
  return {directory,shortcuts};
 }
 return Object.freeze({current,bind});
}

export function openGatewayViews(port:GatewayPort,shortcutScope:Scope|undefined,transport:typeof fetch=fetch){
 const controller=createDirectoryController(port),shortcuts=shortcutScope?createPersistentShortcuts(shortcutScope,transport):null;
 void controller.refresh();void shortcuts?.refresh();
 return {controller,shortcuts,dispose:()=>{controller.dispose();shortcuts?.dispose();}};
}

// The shortcuts read made on opening covers the first directory shown (directory null).
// Each later directory snapshot, or a recovery after a failure, reads them again.
export type ShortcutLoad=Readonly<{client:object;directory:Directory|null}>|null;
export const shortcutsCover=(last:ShortcutLoad,client:object,directory:Directory|null)=>last?.client===client&&(last.directory===null||last.directory===directory);
