// The Applications page's binding to the verified session, kept free of React.
import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import {projectDirectory,type ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import {shareQueued} from '../../core/share-queued';
import type {Directory} from '../../../../api/src/modules/gateway/domain';
import {createScopedReadTransport,noAnswer,ReadError,timedOut} from '../../core/scoped-read';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createDirectoryController,type DirectoryRead,type GatewayPort} from './directory-controller';
import {readReply} from './transport';
import {createPersistentShortcuts,type Scope} from './persistent-shortcuts';
import {bindShortcutScope} from './shortcut-scope';

// The first answer for the page. `first` is null when each part must be read separately.
export type Opening=Readonly<{scope:ViewScope;first:Readonly<{directory:DirectoryRead;shortcuts:unknown}>|null}>;
const equal=(a:ViewScope,b:ViewScope)=>a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch&&a.visibility===b.visibility;

// The directory and the saved shortcuts load together, so their scope checks can share requests.
export function createGatewayHost(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch){
 const path=controllerPath('getApplicationScope'),read=featureTransport(session,instanceKey,'gateway',p=>p===path,transport);
 async function readScope(from:typeof fetch,signal:AbortSignal):Promise<ViewScope>{
  const x=await readData(from,path,signal);
  if(!projectDirectory(x,{scope:x,complete:true,categories:[],links:[]})||signal.aborted)throw Error('UNAVAILABLE');
  return Object.freeze({...x as ViewScope});
 }
 // The same scope read for checks that ask the session at the same time, so it only confirms locally that
 // the session is still held. It is never used on its own.
 const confirm=createScopedReadTransport({verify:async()=>session.canAccess(instanceKey,'gateway'),invalidate:()=>session.invalidate(instanceKey)},p=>p===path,transport);
 const confirmed=shareQueued(signal=>readScope(confirm,signal));
 // One session check, one read of everything the page shows, one session check.
 // The scope is part of the answer, so the lists always belong to the scope they are bound to.
 async function open(signal:AbortSignal):Promise<Opening>{
  if(session.canAccess(instanceKey,'gateway-shortcuts')){
   const all=controllerPath('getApplications');let absent=false;
   const combined=featureTransport(session,instanceKey,'gateway',p=>p===all,async(input,init)=>{const r=await transport(input,init);absent=r.status===404;return r;});
   try{
    const x=await readData(combined,all,signal);
    if(!object(x)||Object.keys(x).length!==2||!object(x.directory)||!Object.hasOwn(x,'shortcuts'))throw Error('UNAVAILABLE');
    const directory=readReply(x.directory.scope as ViewScope,x.directory);
    if(!directory||signal.aborted||!session.canAccess(instanceKey,'gateway-shortcuts'))throw Error('UNAVAILABLE');
    return Object.freeze({scope:directory.scope,first:Object.freeze({directory,shortcuts:x.shortcuts})});
   }catch(error){
    // Only a server without this route is asked another way. A refusal or failure is final.
    if(!absent||signal.aborted)throw error;
   }
  }
  return Object.freeze({scope:await readScope(read,signal),first:null});
 }
 function bind(scope:ViewScope){
  const directory={
   currentScope:()=>session.canAccess(instanceKey,'gateway')?scope:null,subscribeScope:session.subscribe,
   // Both are asked now, together, and both must agree. Neither answer is older than this call, so a check
   // made after a write is evidence from after that write.
   // An answer that does not agree is final, whatever became of the other. No answer only fails this check.
   verifyCurrent:async(s:ViewScope,signal:AbortSignal)=>{
    const answers=await Promise.allSettled([session.verifyFeature(instanceKey,'gateway',signal),confirmed(signal).then(found=>equal(s,found))]);
    if(answers.every(x=>x.status==='fulfilled'&&x.value))return true;
    const late=timedOut(signal),lost=(error:unknown)=>noAnswer(error)||late&&!(error instanceof ReadError);
    if(answers.every(x=>x.status==='fulfilled'?x.value:lost(x.reason)))throw new ReadError('unreached');
    // Once the workspace has closed, a failed check is no refusal.
    if((late||!signal.aborted)&&session.canAccess(instanceKey,'gateway'))session.invalidate(instanceKey);return false;
   },
   csrfFor:(s:ViewScope)=>equal(s,scope)&&session.canAccess(instanceKey,'gateway')?session.csrfFor(instanceKey):null,invalidate:()=>session.invalidate(instanceKey)
  };
  const shortcuts=session.canAccess(instanceKey,'gateway-shortcuts')?bindShortcutScope({
   ...directory,
   currentScope:()=>session.canAccess(instanceKey,'gateway-shortcuts')?directory.currentScope():null,
   // Both checks are required. Asked together, the two session checks become one request.
   verifyCurrent:async(s:ViewScope,signal:AbortSignal)=>(await Promise.all([directory.verifyCurrent(s,signal),session.verifyFeature(instanceKey,'gateway-shortcuts',signal)])).every(Boolean),
   csrfFor:()=>session.canAccess(instanceKey,'gateway-shortcuts')?session.csrfFor(instanceKey):null
  },scope):undefined;
  return {directory,shortcuts};
 }
 return Object.freeze({open,bind});
}

// `first` is shown once, on opening. Every later read or write makes its own checks and requests.
export function openGatewayViews(port:GatewayPort,shortcutScope:Scope|undefined,first:Opening['first']=null,transport:typeof fetch=fetch){
 const shortcuts=shortcutScope?createPersistentShortcuts(shortcutScope,transport,undefined,()=>void controller.reread()):null;
 const controller=createDirectoryController(port,undefined,x=>shortcuts?.adopt(x)??false,()=>shortcuts?.recording()??null);
 void controller.refresh(first?.directory);void shortcuts?.refresh(first?.shortcuts);
 return {controller,shortcuts,dispose:()=>{controller.dispose();shortcuts?.dispose();}};
}

// The shortcuts read made on opening covers the first directory shown (directory null).
// A later directory snapshot that brought its shortcuts along (`included`) needs no read of its own.
// Any other, or a recovery after a failure, reads them again.
export type ShortcutLoad=Readonly<{client:object;directory:Directory|null}>|null;
export const shortcutsCover=(last:ShortcutLoad,client:object,directory:Directory|null,included=false)=>included||last?.client===client&&(last.directory===null||last.directory===directory);
