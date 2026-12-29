import {projectDirectory,createViewAcceptance,type ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import type {Command,Directory,Failure} from '../../../../api/src/modules/gateway/domain';
import {noAnswer} from '../../core/scoped-read';
import {WriteRefused} from '../../core/scoped-write';
import {isSettled,onWake,pause,settleWrite,steadyNow} from '../../core/settle-write';
import {showToast} from '../../core/toast-store';
import type {IconWrite} from './link-icons';

// Trusted authenticated adapter boundary. Admission is advisory in this view;
// the server must atomically enforce the actual command, scope and durable gate.
export type GatewayMutation=Command|Readonly<{kind:'importPortable';expected:readonly Readonly<{id:string;revision:number}>[];portable:unknown}>|Readonly<{kind:'rollbackImport';originalKey:string}>;
export type DirectoryRead = Readonly<{scope:ViewScope;projection:unknown;writeAdmission:'clear'|'blocked';importReady?:true;rollbackKey?:string|null}>;
export type AttemptReply = Readonly<{attemptKey:string;outcome:'committed'|'not-applied';snapshot:DirectoryRead;code?:Failure;shortcuts?:unknown}>|Readonly<{attemptKey:string;outcome:'unresolved'|'unrecorded'|'unsent'|'refused'}>;
export interface GatewayPort {
 saveIcons?:IconWrite;
 currentScope():ViewScope|null;
 subscribeScope(listener:()=>void):()=>void; // synchronously signals verified revocation/replacement
 read(signal:AbortSignal):Promise<DirectoryRead>;
 submit(attemptKey:string,command:Readonly<GatewayMutation>,signal:AbortSignal):Promise<AttemptReply>;
 reconcile(attemptKey:string,signal:AbortSignal):Promise<AttemptReply>;
}
// UNSAVED: certainly not saved. UNAVAILABLE: not known, or not possible now, which the page itself says.
export type MutationResult={ok:true}|{ok:false;code:Failure|'UNSAVED'|'UNAVAILABLE'|'UNREACHED'|'UNAUTHENTICATED'};
export type DirectoryState=Readonly<{directory:Directory|null;status:'loading'|'ready'|'unavailable';busy:boolean;writeBlocked:boolean;canReconcile:boolean;retired:boolean;notice:string;resetVersion:number;importReady:boolean;rollbackKey:string|null;shortcutsIncluded:boolean}>;
const failures:readonly Failure[]=['INVALID_INPUT','FORBIDDEN','NOT_FOUND','CONFLICT','PRECONDITION_REQUIRED','PRECONDITION_FAILED','RATE_LIMITED'];
export const CHECKING='Checking whether your change was saved…',UNKNOWN='We could not find out whether your last change was saved.';
const UNLOADED='Your applications could not be loaded.',UNREFRESHED='Your applications could not be refreshed. Try again in a moment.',STALE='The server could not be reached, so your applications were not refreshed. Try again in a moment.',CLOSED='Changes cannot be saved right now. Your applications still open.',UNSAVED='Your last change was not saved. You can make it again.';
// Another save may just be finishing, so a closed directory is read again before anything is said.
const REOPEN=[1500,5000,15000] as const;
type Settled=Extract<AttemptReply,{outcome:'committed'|'not-applied'}>;
const unavailable=():MutationResult=>({ok:false,code:'UNAVAILABLE'});
function same(a:ViewScope|null,b:ViewScope|null):boolean{return !!a&&!!b&&a.ownerId===b.ownerId&&a.viewKey===b.viewKey&&a.authorityEpoch===b.authorityEpoch&&a.visibility==='approved'&&b.visibility==='approved';}
// The server names every refusal alike. The list that came with it shows whether another change was first.
function refusal(command:GatewayMutation,reply:Settled):MutationResult{
 const now=(reply.snapshot.projection as {categories:readonly {id:string;revision:number}[];links:readonly {id:string;revision:number}[]}),rows=new Map([...now.categories,...now.links].map(row=>[row.id,row.revision]));
 const seen=command.kind==='importPortable'?command.expected:'id' in command?[command]:[];
 const code=reply.code!=='CONFLICT'?reply.code:seen.some(row=>rows.has(row.id)&&rows.get(row.id)!==row.revision)||command.kind==='importPortable'&&seen.length!==rows.size?'PRECONDITION_FAILED':seen.some(row=>!rows.has(row.id))?'NOT_FOUND':'CONFLICT';
 return {ok:false,code:code&&failures.includes(code)?code:'UNSAVED'};
}

// `takeShortcuts` receives the saved shortcuts that came with a reply and says whether it now shows them.
// `recording` is the recent launch still being saved, if any. A save waits for it, as the server takes one at a time.
export function createDirectoryController(port:GatewayPort,newKey:()=>string=()=>crypto.randomUUID(),takeShortcuts:(shortcuts:unknown)=>boolean=()=>false,recording:()=>Promise<void>|null=()=>null){
 const view=createViewAcceptance();
 let scope:ViewScope|null=null;
 try{const initial=port.currentScope();if(initial)scope=Object.freeze({...initial});}catch{/* fail closed */}
 let binding=view.bind(scope,'blocked'),retired=!binding,busy=false,loading=!retired,notice='',resetVersion=0,importReady=false,rollbackKey:string|null=null,shortcutsIncluded=false;
 let uncertain:{key:string;ticket:symbol;lostAt:number}|null=null,stopWaiting=()=>{},reopening=false,active:AbortController|null=null,shown:unknown=null,unsubscribe:()=>void=()=>{};
 const listeners=new Set<()=>void>(),life=new AbortController();
 const derive=():DirectoryState=>{const v=view.view();return Object.freeze({directory:v.directory,status:v.directory?'ready':loading&&!retired?'loading':'unavailable',busy,writeBlocked:v.writeBlocked||busy||retired,canReconcile:!!uncertain&&!busy&&!retired,retired,notice,resetVersion,importReady:importReady&&!retired,rollbackKey:importReady&&!retired?rollbackKey:null,shortcutsIncluded:shortcutsIncluded&&!retired});};
 let snapshot=derive();
 function publish(){snapshot=derive();for(const listener of listeners)listener();}
 function retire(){if(retired)return;retired=true;life.abort();stopWaiting();active?.abort();active=null;busy=false;loading=false;uncertain=null;binding=null;importReady=false;rollbackKey=null;view.unmount();notice='Session changed or access ended.';publish();}
 function authorised(){if(retired)return false;try{if(same(scope,port.currentScope()))return true;}catch{/* unavailable authority */}retire();return false;}
 function start(){busy=true;notice='';const abort=new AbortController();active=abort;publish();return abort;}
 function current(abort:AbortController){return !retired&&active===abort&&!abort.signal.aborted&&authorised();}
 function finish(abort:AbortController){if(active!==abort)return;active=null;busy=false;loading=false;publish();}
 function validRead(r:DirectoryRead):boolean{return !!r&&same(scope,r.scope)&&(r.writeAdmission==='clear'||r.writeAdmission==='blocked')&&!!projectDirectory(scope,r.projection);}
 function acceptImport(r:DirectoryRead){importReady=r.importReady===true;rollbackKey=importReady&&typeof r.rollbackKey==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(r.rollbackKey)?r.rollbackKey:null;}
 // Taken in the same step as the directory, so a star never disappears between the two.
 function acceptShortcuts(shortcuts?:unknown){shortcutsIncluded=shortcuts!==undefined&&takeShortcuts(shortcuts);}
 function unknownMutation(ticket:symbol,key:string):number|null{if(!view.fail(ticket,scope,'UNAVAILABLE')){retire();return null;}const lostAt=steadyNow();uncertain={key,ticket,lostAt};return lostAt;}
 const usable=(reply:Settled)=>validRead(reply.snapshot)&&reply.snapshot.writeAdmission==='clear';
 // Without a record the save did not happen, once it is too late for it and nothing else is being saved.
 async function ask(key:string,settled:boolean,signal:AbortSignal):Promise<Settled|null>{
  const reply=await port.reconcile(key,signal);if(!reply||reply.attemptKey!==key)return null;
  if(reply.outcome==='committed'||reply.outcome==='not-applied')return usable(reply)?reply:null;
  if(reply.outcome!=='unrecorded'||!settled||signal.aborted)return null;
  const none:Settled={attemptKey:key,outcome:'not-applied',snapshot:await port.read(signal)};return usable(none)?none:null;
 }
 function resolve(reply:Settled|null):boolean{
  const captured=uncertain,ticket=reply&&captured&&binding&&reply.attemptKey===captured.key&&usable(reply)?view.begin(binding,'reconcile'):null;
  if(!reply||!captured||!ticket||!view.reconcile(ticket,scope,{receiptKey:captured.key,mutationTicket:captured.ticket,outcome:reply.outcome,writeAdmission:'clear'},reply.snapshot.projection))return false;
  uncertain=null;stopWaiting();notice='';shown=reply.snapshot.projection;acceptImport(reply.snapshot);acceptShortcuts(reply.shortcuts);
  return true;
 }
 // Said only after the checks have failed. Coming back to the page, or online, still asks once more.
 function giveUp(){notice=UNKNOWN;stopWaiting();stopWaiting=onWake(()=>{void reconcile();},steadyNow());}
 // The change was never sent, or was refused unread, or a refresh failed, so nothing is uncertain. The view is bound again to the list it already showed.
 function withdraw(admission:'clear'|'blocked'='clear'){
  view.bind(null);binding=view.bind(scope,admission);const ticket=binding&&view.begin(binding,'load');
  if(ticket)view.complete(ticket,scope,shown);shortcutsIncluded=true;
 }
 // `verified` is a read the host has already bracketed with session checks. It is still decoded here.
 async function refresh(verified?:DirectoryRead){
  if(!authorised()||busy)return;
  // Fresh directory is not evidence that an uncertain write did not occur.
  const before=view.view();binding=view.bind(scope,'blocked');if(!binding){retire();return;}
  const ticket=view.begin(binding,'load');if(!ticket)return;
  loading=true;const abort=start();
  try{if(!current(abort))return;const r=verified??await port.read(abort.signal);if(!current(abort))return;
   if(!validRead(r)){view.fail(ticket,scope,'UNAVAILABLE');notice=UNLOADED;return;}
   if(!view.complete(ticket,scope,r.projection)){notice=UNLOADED;return;}
   shown=r.projection;binding=view.bind(scope,r.writeAdmission);acceptImport(r);acceptShortcuts();
   notice=uncertain?UNKNOWN:'';if(r.writeAdmission==='blocked'&&!uncertain)void reopen();
  }catch(error){if(current(abort)){
   const unreached=noAnswer(error)||error instanceof WriteRefused;view.fail(ticket,scope,'UNAVAILABLE');
   // A failed read says nothing against the list on screen, and leaving it there keeps what is typed in the editor.
   // A refusal has ended the session by now, so it does not come here.
   if(before.directory&&!uncertain){withdraw(before.writeBlocked?'blocked':'clear');notice=unreached?STALE:UNREFRESHED;}
   else notice=unreached?'The server could not be reached, so your applications are not shown.':UNLOADED;}}
  finally{finish(abort);}
 }
 // Reads the list again without taking the one on screen away if that fails, or if a save made it newer.
 async function reread():Promise<boolean>{
  const from=shown;let r:DirectoryRead;try{r=await port.read(life.signal);}catch{return false;}
  if(retired||busy||shown!==from||uncertain||!validRead(r)||r.writeAdmission!=='clear')return false;
  await refresh(r);return true;
 }
 async function reopen(){
  if(reopening)return;reopening=true;
  try{for(const wait of REOPEN){await pause(wait,life.signal);if(retired||!view.view().writeBlocked||uncertain||await reread())return;}
   if(!retired&&!busy&&!uncertain&&view.view().directory&&view.view().writeBlocked){notice=CLOSED;publish();}
  }finally{reopening=false;}
 }
 async function mutate(command:GatewayMutation):Promise<MutationResult>{
  if(!authorised())return {ok:false,code:'UNAUTHENTICATED'};
  if(busy||uncertain||!binding||view.view().writeBlocked||((command.kind==='importPortable'||command.kind==='rollbackImport')&&!importReady))return unavailable();
  let key:string;try{key=newKey();}catch{return {ok:false,code:'UNSAVED'};}
  const captured=Object.freeze({...command});
  const ticket=view.begin(binding,'mutation',key);if(!ticket)return {ok:false,code:'UNSAVED'};
  const abort=start(),ended=():MutationResult=>({ok:false,code:'UNAUTHENTICATED'});
  try{
   const launch=recording();if(launch)await launch;if(!current(abort))return ended();
   const reply=await port.submit(key,captured,abort.signal).catch(()=>null);if(!current(abort))return ended();
   const mine=reply?.attemptKey===key?reply:null;
   if(mine?.outcome==='unsent'||mine?.outcome==='refused'){withdraw();return {ok:false,code:mine.outcome==='unsent'?'UNREACHED':'UNSAVED'};}
   if(mine?.outcome==='committed'&&validRead(mine.snapshot)&&view.complete(ticket,scope,mine.snapshot.projection)){
    shown=mine.snapshot.projection;binding=view.bind(scope,mine.snapshot.writeAdmission);acceptImport(mine.snapshot);acceptShortcuts(mine.shortcuts);
    if(mine.snapshot.writeAdmission==='blocked')void reopen();return {ok:true};
   }
   const lostAt=unknownMutation(ticket,key);if(lostAt===null)return ended();
   // A definite refusal is taken as it is. Anything else is looked up until it is known.
   let found=mine?.outcome==='not-applied'&&usable(mine)?mine:null;
   if(!found){notice=CHECKING;publish();found=await settleWrite(settled=>ask(key,settled,abort.signal),lostAt,abort.signal);if(!current(abort))return ended();}
   if(!found||!resolve(found)){giveUp();return unavailable();}
   return found.outcome==='committed'?{ok:true}:refusal(captured,found);
  }finally{finish(abort);}
 }
 // One more look at a save that could not be settled, by hand or on coming back.
 async function reconcile(){
  if(!authorised()||busy||!uncertain)return;
  const {key,lostAt}=uncertain,abort=start();notice=CHECKING;publish();
  try{const found=await ask(key,isSettled(lostAt),abort.signal).catch(()=>null);if(!current(abort))return;
   if(!found||!resolve(found))giveUp();
   else if(found.outcome==='committed'){resetVersion++;showToast('Saved.');}else notice=UNSAVED;
  }finally{finish(abort);}
 }
 if(!retired){try{unsubscribe=port.subscribeScope(()=>{authorised();});authorised();}catch{retire();}}
 return Object.freeze({getSnapshot:()=>snapshot,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},refresh,reread,mutate,reconcile,dispose:()=>{retire();try{unsubscribe();}finally{listeners.clear();}}});
}
export type DirectoryController=ReturnType<typeof createDirectoryController>;
