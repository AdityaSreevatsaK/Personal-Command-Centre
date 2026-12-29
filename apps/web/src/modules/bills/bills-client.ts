import {BILL_COUNTS_PATH,BILL_LIMITS,BILLS_PATH,billCounts,billsDocument,decodeBillCounts,decodeBills,documentBytes,holdsCardNumber,type BillCounts,type BillsDocument,type BillsReply} from '../../../../../packages/shared-core/bills';
import {istDate} from '../../../../../packages/shared-core/recurrence';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {isSettled,steadyNow} from '../../core/settle-write';
import {dismissToast,showToast} from '../../core/toast-store';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createResilientRead,createStore,type ResilientRead,type Store} from '../workspace/resilient-read';
import {emptyBills} from './bills-model';
// saved: done, and `undo` says whether it can be taken back. The toast says both. unconfirmed: it was sent
// and no answer came back, so only a check may follow. refused, full and changed: not saved;
// `undo` then means that an Undo failed and can be tried again.
export type BillsNotice=Readonly<{phase:'idle'|'sending'|'saved'|'refused'|'full'|'changed'|'unconfirmed'|'checking';text:string;undo:boolean}>;
export type Bills=Readonly<{reading:ResilientRead<BillsReply>;counts:ResilientRead<BillCounts|'unavailable'>;notice:Store<BillsNotice>;
 // True once the change is known to be saved.
 change:(edit:(doc:BillsDocument)=>BillsDocument,say:(doc:BillsDocument)=>string)=>Promise<boolean>;undo:()=>Promise<boolean>;check:()=>void;dismiss:()=>void;today:()=>string}>;
type Pending=Readonly<{expected:number|null;before:BillsDocument;after:BillsDocument;text:string;undo:boolean;done:(saved:boolean)=>void}>;
const WRITE_TIMEOUT=20000,quiet:BillsNotice=Object.freeze({phase:'idle',text:'',undo:false});
const elsewhere='Your bills were changed in another tab or device, so nothing was overwritten. The newer version is shown.';
// Null when a saved document cannot be opened with the current key.
export const openBills=(reply:Extract<BillsReply,{available:true}>,today:string)=>reply.content??(reply.revision===null?emptyBills(today):null);
// The unused finance page and Bills would be two places for one thing, so a menu never has both.
export const withoutOldFinance=<T extends Readonly<{id:string;additional?:readonly Readonly<{id:string}>[]}>>(modules:readonly T[]):readonly T[]=>modules.some(m=>m.additional?.some(page=>page.id==='bills'))?modules.filter(m=>m.id!=='finance'):modules;
// One per session. Bills live only in this object, never in browser storage, and end with it.
export function createBills(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,clock:()=>number=Date.now):Bills{
 const current=()=>session.canAccess(instanceKey,'notes'),today=()=>istDate(clock());
 const read=featureTransport(session,instanceKey,'notes',path=>path===BILLS_PATH||path===BILL_COUNTS_PATH,transport);
 // The homepage line is an extra: a failed read is not repeated and shows nothing.
 const counts=createResilientRead<BillCounts|'unavailable'>(async signal=>{const found=decodeBillCounts(await readData(read,BILL_COUNTS_PATH,signal));if(!found||!current())throw new ReadError('failed');return found;},current,[]);
 const fetchBills=async(signal:AbortSignal)=>{const reply=decodeBills(await readData(read,BILLS_PATH,signal));if(!reply||signal.aborted||!current())throw new ReadError('failed');
  // Changed elsewhere meanwhile, so the Undo on offer would only be refused.
  if(reply.available&&last&&reply.revision!==last.revision)dismissToast(offer);
  return reply;
 };
 const reading=createResilientRead<BillsReply>(fetchBills,current);
 const notice=createStore<BillsNotice>(quiet),say=(phase:BillsNotice['phase'],text:string,undo=false)=>notice.set({phase,text,undo});
 let pending:Pending|null=null,lostAt=0,last:Readonly<{revision:number;before:BillsDocument}>|null=null,offer=0;
 function show(reply:BillsReply){
  reading.accept(reply);
  const doc=reply.available?openBills(reply,today()):null;if(doc)counts.accept(billCounts(doc,today()));
 }
 function saved(command:Pending,revision:number){
  pending=null;show({available:true,revision,content:command.after});
  last=command.undo?{revision,before:command.before}:null;say('saved',command.text,command.undo);
  offer=showToast(command.text,command.undo?{label:'Undo',run:()=>void undo()}:undefined);command.done(true);
 }
 // A failed Undo is offered again, since only `last` still holds the earlier version. It cannot apply twice: it names the revision it replaces.
 function failed(command:Pending,phase:'refused'|'full'|'changed',text:string){pending=null;if(command.undo||phase==='changed')last=null;say(phase,text,last!==null);command.done(false);}
 async function send({expected,after}:Pending):Promise<number|'refused'|'full'|'changed'|'lost'|'unreached'>{
  let sent=false;const lose=()=>{lostAt=steadyNow();return 'lost' as const;};
  try{
   const signal=AbortSignal.timeout(WRITE_TIMEOUT);
   if(!await session.verifyFeature(instanceKey,'notes',signal)||signal.aborted)return 'refused';
   const csrf=session.csrfFor(instanceKey);if(!csrf)return 'refused';
   sent=true;
   const r=await transport(BILLS_PATH,{method:expected===null?'POST':'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':crypto.randomUUID(),...(expected===null?{}:{'If-Match':'"'+expected+'"'})},body:JSON.stringify({content:after}),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
   if(r.status===401||r.status===403)session.invalidate(instanceKey);
   if(r.status===412)return 'changed';if(r.status===409)return 'full';if(r.status>=400&&r.status<500)return 'refused';
   const reply:unknown=r.ok?await r.json():null,revision=object(reply)&&object(reply.data)?reply.data.revision:null;
   return revision===(expected??0)+1?revision:lose();
  }catch(error){return sent?lose():noAnswer(error)?'unreached':'refused';}
 }
 // Reads what is stored and compares it with what was sent.
 async function settle(command:Pending,lost:boolean){
  // Known before the read: a write can still arrive while a read is on its way back.
  const tooLate=isSettled(lostAt);let reply:BillsReply;
  try{reply=await fetchBills(AbortSignal.timeout(WRITE_TIMEOUT));}
  catch{if(pending!==command)return;if(lost)return say('unconfirmed','No answer came back, so the last change may or may not be saved.');reading.load();return failed(command,'changed',elsewhere);}
  if(pending!==command)return;
  const revision=reply.available?reply.revision:null;
  if(reply.available&&revision!==null&&revision!==command.expected&&JSON.stringify(reply.content)===JSON.stringify(command.after))return saved(command,revision);
  if(lost&&revision===command.expected&&!tooLate)return say('unconfirmed','No answer came back, and the last change is not saved yet. Check again shortly.');
  show(reply);
  if(revision===command.expected)failed(command,'refused','That was not saved. Try again.');else failed(command,'changed',elsewhere);
 }
 async function write(edit:(doc:BillsDocument)=>BillsDocument,text:(doc:BillsDocument)=>string,undo:boolean):Promise<boolean>{
  const view=reading.getSnapshot().data;if(pending||!current()||!view?.available)return false;
  const before=openBills(view,today());if(!before)return false;
  let after:BillsDocument|null=null;try{after=billsDocument(edit(before));}catch{/* refused below */}
  if(!after||holdsCardNumber(after)){say('refused','That can’t be saved. Check the details and try again.');return false;}
  const full='There is no room left for this change, so it was not saved. Delete a bill you no longer need, or shorten some notes.';
  if(documentBytes(after)>BILL_LIMITS.documentBytes){say('full',full);return false;}
  const next=after;
  return new Promise<boolean>(done=>{
   const command:Pending={expected:view.revision,before,after:next,text:text(next),undo,done};pending=command;dismissToast(offer);say('sending','Saving…');
   void send(command).then(result=>{
    if(pending!==command)return;
    if(typeof result==='number')return saved(command,result);
    if(result==='full')return failed(command,'full',full);
    if(result==='refused')return failed(command,'refused','That was not saved. Try again.');
    // The session check had no answer, so nothing was sent and an earlier Undo still holds.
    if(result==='unreached'){
     pending=null;say('refused','The server could not be reached, so that was not '+(command.undo?'saved. Try again.'+(last?' The change before it can still be undone.':''):'undone. Try again.'),last!==null);
     return command.done(false);
    }
    return settle(command,result==='lost');
   });
  });
 }
 // The earlier version is saved again as a new revision, and only over the change it belongs to.
 async function undo():Promise<boolean>{
  const mine=last,view=reading.getSnapshot().data;if(pending||!mine)return false;
  if(!view?.available||view.revision!==mine.revision){last=null;say('changed',elsewhere);return false;}
  return write(()=>mine.before,()=>'Undone.',false);
 }
 return Object.freeze({reading,counts,today,undo,notice:Object.freeze({getSnapshot:notice.getSnapshot,subscribe:notice.subscribe}),
  change:(edit:(doc:BillsDocument)=>BillsDocument,text:(doc:BillsDocument)=>string)=>write(edit,text,true),
  check(){const command=pending;if(!command||notice.getSnapshot().phase!=='unconfirmed')return;say('checking','Checking…');void settle(command,true);},
  dismiss(){if(!pending){last=null;notice.set(quiet);}}
 });
}
