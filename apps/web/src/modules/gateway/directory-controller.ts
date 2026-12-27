import {projectDirectory,createViewAcceptance,type ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import type {Command,Directory,Failure} from '../../../../api/src/modules/gateway/domain';
import {noAnswer} from '../../core/scoped-read';
import {WriteRefused} from '../../core/scoped-write';
import {showToast} from '../../core/toast-store';
import type {IconWrite} from './link-icons';

// Trusted authenticated adapter boundary. Admission is advisory in this view;
// the server must atomically enforce the actual command, scope and durable gate.
export type GatewayMutation=Command|Readonly<{kind:'importPortable';expected:readonly Readonly<{id:string;revision:number}>[];portable:unknown}>|Readonly<{kind:'rollbackImport';originalKey:string}>;
export type DirectoryRead = Readonly<{scope:ViewScope;projection:unknown;writeAdmission:'clear'|'blocked';importReady?:true;rollbackKey?:string|null}>;
export type AttemptReply = Readonly<{attemptKey:string;outcome:'committed'|'not-applied';snapshot:DirectoryRead;code?:Failure;shortcuts?:unknown}>|Readonly<{attemptKey:string;outcome:'unresolved'}>|Readonly<{attemptKey:string;outcome:'unsent'}>;
export interface GatewayPort {
 saveIcons?:IconWrite;
 currentScope():ViewScope|null;
 subscribeScope(listener:()=>void):()=>void; // synchronously signals verified revocation/replacement
 read(signal:AbortSignal):Promise<DirectoryRead>;
 submit(attemptKey:string,command:Readonly<GatewayMutation>,signal:AbortSignal):Promise<AttemptReply>;
 reconcile(attemptKey:string,signal:AbortSignal):Promise<AttemptReply>;
}
export type MutationResult={ok:true}|{ok:false;code:Failure|'UNAVAILABLE'|'UNREACHED'|'UNAUTHENTICATED'};
export type DirectoryState=Readonly<{directory:Directory|null;status:'loading'|'ready'|'unavailable';busy:boolean;writeBlocked:boolean;canReconcile:boolean;retired:boolean;notice:string;resetVersion:number;importReady:boolean;rollbackKey:string|null;shortcutsIncluded:boolean}>;
const failures:readonly Failure[]=['INVALID_INPUT','FORBIDDEN','NOT_FOUND','CONFLICT','PRECONDITION_REQUIRED','PRECONDITION_FAILED','RATE_LIMITED'];
const unavailable=():MutationResult=>({ok:false,code:'UNAVAILABLE'});
function same(a:ViewScope|null,b:ViewScope|null):boolean{return !!a&&!!b&&a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch&&a.visibility==='approved'&&b.visibility==='approved';}

// `takeShortcuts` receives the saved shortcuts that came with a reply and says whether it now shows them.
export function createDirectoryController(port:GatewayPort,newKey:()=>string=()=>crypto.randomUUID(),takeShortcuts:(shortcuts:unknown)=>boolean=()=>false){
 const view=createViewAcceptance();
 let scope:ViewScope|null=null;
 try{const initial=port.currentScope();if(initial)scope=Object.freeze({...initial});}catch{/* fail closed */}
 let binding=view.bind(scope,'blocked'),retired=!binding,busy=false,loading=!retired,notice='',resetVersion=0,importReady=false,rollbackKey:string|null=null,shortcutsIncluded=false;
 let uncertain:{key:string;ticket:symbol}|null=null,active:AbortController|null=null,shown:unknown=null,unsubscribe:()=>void=()=>{};
 const listeners=new Set<()=>void>();
 const derive=():DirectoryState=>{const v=view.view();return Object.freeze({directory:v.directory,status:v.directory?'ready':loading&&!retired?'loading':'unavailable',busy,writeBlocked:v.writeBlocked||busy||retired,canReconcile:!!uncertain&&!busy&&!retired,retired,notice,resetVersion,importReady:importReady&&!retired,rollbackKey:importReady&&!retired?rollbackKey:null,shortcutsIncluded:shortcutsIncluded&&!retired});};
 let snapshot=derive();
 function publish(){snapshot=derive();for(const listener of listeners)listener();}
 function retire(){if(retired)return;retired=true;active?.abort();active=null;busy=false;loading=false;uncertain=null;binding=null;importReady=false;rollbackKey=null;view.unmount();notice='Session changed or access ended.';publish();}
 function authorised(){if(retired)return false;try{if(same(scope,port.currentScope()))return true;}catch{/* unavailable authority */}retire();return false;}
 function start(){busy=true;notice='';const abort=new AbortController();active=abort;publish();return abort;}
 function current(abort:AbortController){return !retired&&active===abort&&!abort.signal.aborted&&authorised();}
 function finish(abort:AbortController){if(active!==abort)return;active=null;busy=false;loading=false;publish();}
 function validRead(r:DirectoryRead):boolean{return !!r&&same(scope,r.scope)&&(r.writeAdmission==='clear'||r.writeAdmission==='blocked')&&!!projectDirectory(scope,r.projection);}
 function acceptImport(r:DirectoryRead){importReady=r.importReady===true;rollbackKey=importReady&&typeof r.rollbackKey==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(r.rollbackKey)?r.rollbackKey:null;}
 // Taken in the same step as the directory, so a star never disappears between the two.
 function acceptShortcuts(shortcuts?:unknown){shortcutsIncluded=shortcuts!==undefined&&takeShortcuts(shortcuts);}
 function unknownMutation(ticket:symbol,key:string){if(!view.fail(ticket,scope,'UNAVAILABLE')){retire();return;}uncertain={key,ticket};notice='Outcome uncertain. Check the saved attempt before another write.';}
 function resolve(ticket:symbol,reply:AttemptReply):boolean{
  const captured=uncertain;
  if(!captured||!reply||reply.attemptKey!==captured.key||reply.outcome==='unresolved'||reply.outcome==='unsent'||(reply.outcome!=='committed'&&reply.outcome!=='not-applied')||!validRead(reply.snapshot)||reply.snapshot.writeAdmission!=='clear')return false;
  if(!view.reconcile(ticket,scope,{receiptKey:captured.key,mutationTicket:captured.ticket,outcome:reply.outcome,writeAdmission:'clear'},reply.snapshot.projection))return false;
  uncertain=null;shown=reply.snapshot.projection;acceptImport(reply.snapshot);acceptShortcuts(reply.shortcuts);
  if(reply.outcome==='committed'){resetVersion++;notice='';showToast('Saved. Previous attempt confirmed.');}else notice='Previous attempt confirmed not applied. Review your draft before saving.';
  return true;
 }
 // The change was never sent, so nothing is uncertain. The view is bound again to the list it already showed.
 function withdraw(){
  view.bind(null);binding=view.bind(scope,'clear');const ticket=binding&&view.begin(binding,'load');
  if(ticket)view.complete(ticket,scope,shown);shortcutsIncluded=true;
 }
 // `verified` is a read the host has already bracketed with session checks. It is still decoded here.
 async function refresh(verified?:DirectoryRead){
  if(!authorised()||busy)return;
  // Fresh directory is not evidence that an uncertain write did not occur.
  binding=view.bind(scope,'blocked');if(!binding){retire();return;}
  const ticket=view.begin(binding,'load');if(!ticket)return;
  loading=true;const abort=start();
  try{if(!current(abort))return;const r=verified??await port.read(abort.signal);if(!current(abort))return;
   if(!validRead(r)){view.fail(ticket,scope,'UNAVAILABLE');notice='Directory unavailable.';return;}
   if(!view.complete(ticket,scope,r.projection)){notice='Directory unavailable.';return;}
   shown=r.projection;binding=view.bind(scope,r.writeAdmission);acceptImport(r);acceptShortcuts();
   notice=uncertain?'Outcome uncertain. Check the saved attempt.':r.writeAdmission==='blocked'?'Writes blocked by durable admission.':'';
  }catch(error){if(current(abort)){view.fail(ticket,scope,'UNAVAILABLE');notice=noAnswer(error)||error instanceof WriteRefused?'The server could not be reached, so your applications are not shown.':'Directory unavailable.';}}
  finally{finish(abort);}
 }
 async function mutate(command:GatewayMutation):Promise<MutationResult>{
  if(!authorised())return {ok:false,code:'UNAUTHENTICATED'};
  if(busy||uncertain||!binding||view.view().writeBlocked||((command.kind==='importPortable'||command.kind==='rollbackImport')&&!importReady))return unavailable();
  let key:string;try{key=newKey();}catch{return unavailable();}
  const captured=Object.freeze({...command});
  const ticket=view.begin(binding,'mutation',key);if(!ticket)return unavailable();
  const abort=start();
  try{if(!current(abort))return {ok:false,code:'UNAUTHENTICATED'};const reply=await port.submit(key,captured,abort.signal);if(!current(abort))return {ok:false,code:'UNAUTHENTICATED'};
   if(reply&&reply.attemptKey===key&&reply.outcome==='unsent'){withdraw();return {ok:false,code:'UNREACHED'};}
   if(reply&&reply.attemptKey===key&&reply.outcome==='committed'&&validRead(reply.snapshot)){
    if(view.complete(ticket,scope,reply.snapshot.projection)){shown=reply.snapshot.projection;binding=view.bind(scope,reply.snapshot.writeAdmission);acceptImport(reply.snapshot);acceptShortcuts(reply.shortcuts);return {ok:true};}
   }
   unknownMutation(ticket,key);
   // A trusted definitive no-effect reply can be consumed without a second request.
   if(reply&&reply.attemptKey===key&&reply.outcome==='not-applied'&&binding){
    const check=view.begin(binding,'reconcile');
    if(check){if(resolve(check,reply))return {ok:false,code:reply.code&&failures.includes(reply.code)?reply.code:'UNAVAILABLE'};view.fail(check,scope,'UNAVAILABLE');}
   }
   return unavailable();
  }catch{if(current(abort))unknownMutation(ticket,key);return unavailable();}
  finally{finish(abort);}
 }
 async function reconcile(){
  if(!authorised()||busy||!uncertain||!binding)return;
  const key=uncertain.key,ticket=view.begin(binding,'reconcile');if(!ticket)return;
  const abort=start();
  try{if(!current(abort))return;const reply=await port.reconcile(key,abort.signal);if(!current(abort))return;
   if(!resolve(ticket,reply)){view.fail(ticket,scope,'UNAVAILABLE');notice='Attempt not yet resolved. Writes remain blocked.';}
  }catch{if(current(abort)){view.fail(ticket,scope,'UNAVAILABLE');notice='Attempt not yet resolved. Writes remain blocked.';}}
  finally{finish(abort);}
 }
 if(!retired){try{unsubscribe=port.subscribeScope(()=>{authorised();});authorised();}catch{retire();}}
 return Object.freeze({getSnapshot:()=>snapshot,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},refresh,mutate,reconcile,dispose:()=>{retire();try{unsubscribe();}finally{listeners.clear();}}});
}
export type DirectoryController=ReturnType<typeof createDirectoryController>;
