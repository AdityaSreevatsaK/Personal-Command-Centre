import {decodeOutingsPage,decodeOutingStamp,OUTING_LIMITS,outingItem,outingPath,OUTINGS_PATH,type AnyOuting,type Outing,type OutingItem} from '../../../../../packages/shared-core/outings';
import {istDate} from '../../../../../packages/shared-core/recurrence';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {isSettled,steadyNow} from '../../core/settle-write';
import {dismissToast,showToast} from '../../core/toast-store';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createResilientRead,createStore,type ResilientRead,type Store} from '../workspace/resilient-read';
import {followingForm,formOf,isReadable,newForm,type OutingForm,type SavedOuting} from './outings-model';
export type OutingsView=Readonly<{available:boolean;items:readonly OutingItem[]}>;
// saved: done, and `undo` says whether it can be taken back. The toast says both. unconfirmed: it was
// sent and no answer came back, so only a check by its original key may follow. The others: not saved, and
// `undo` then means that an Undo failed and can be tried again.
export type OutingsNotice=Readonly<{phase:'idle'|'sending'|'saved'|'refused'|'full'|'changed'|'unconfirmed'|'checking';text:string;undo:boolean}>;
// revision: the saved version this was typed over, or null for a new outing. base: the form as
// it was opened. follows: opened by "Save and add another", so its date is the one before.
export type OutingDraft=Readonly<{id:string;revision:number|null;title:string;base:OutingForm;form:OutingForm;follows:boolean}>;
// Says once what a finished change was, so that the page can show it where it now belongs.
export type OutingDone=Readonly<{did:'saved'|'another'|'deleted'|'undone';id:string}>;
export type OutingsEditing=Readonly<{draft:OutingDraft|null;notice:OutingsNotice;done:OutingDone|null}>;
type Command=Readonly<{id:string;key:string;expected:number|null;content:AnyOuting|null;text:string;did:OutingDone['did'];
 // What Undo would bring back: the earlier content as it was saved, or null to delete what was added. Left out, there is no Undo.
 before?:AnyOuting|null;fromDraft:boolean}>;
export type Outings=Readonly<{reading:ResilientRead<OutingsView>;editing:Store<OutingsEditing>;
 add:()=>void;edit:(item:SavedOuting)=>void;change:(form:OutingForm)=>void;discard:()=>void;takeSaved:(item:SavedOuting)=>void;keepTyped:(item:OutingItem|null)=>void;
 save:(outing:Outing,another:boolean)=>void;remove:(item:SavedOuting)=>void;undo:()=>void;check:()=>void;dismiss:()=>void}>;
const WRITE_TIMEOUT=20000,MOST_PAGES=OUTING_LIMITS.records;
const quiet:OutingsNotice=Object.freeze({phase:'idle',text:'',undo:false});
const kept=' What you typed is still here.';
export const draftChanged=({base,form}:OutingDraft)=>JSON.stringify(base)!==JSON.stringify(form);
// One per session. Outings and typing live in this object, never in an address, so they survive moving between
// pages and end with the session. Only the saved outings are also copied to the device: see offline/outings-copy.ts.
export function createOutings(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,clock:()=>number=Date.now):Outings{
 const current=()=>session.canAccess(instanceKey,'notes'),today=()=>istDate(clock());
 const read=featureTransport(session,instanceKey,'notes',path=>path===OUTINGS_PATH||path.startsWith(OUTINGS_PATH+'?'),transport);
 async function page(after:string|null,until:string|null,signal:AbortSignal){
  const query=[...(after===null?[]:['cursor='+after]),...(until===null?[]:['until='+until])].join('&');
  const found=decodeOutingsPage(await readData(read,OUTINGS_PATH+(query&&'?'+query),signal),after,until);
  if(!found||signal.aborted||!current())throw new ReadError('failed');
  return found;
 }
 // Every outing after one id, up to another. A page that is full by its size ends early.
 async function rest(after:string,until:string|null,signal:AbortSignal):Promise<readonly OutingItem[]>{
  const items:OutingItem[]=[];let at:string|null=after;
  for(let n=0;n<MOST_PAGES;n++){
   if(at===null||at===until)return items;
   const found=await page(at,until,signal);if(!found.available)break;
   items.push(...found.items);at=found.nextCursor;
  }
  throw new ReadError('failed');
 }
 // The first page says where the others start, and those are read side by side.
 async function everything(signal:AbortSignal):Promise<OutingsView>{
  const first=await page(null,null,signal);if(!first.available)return {available:false,items:[]};
  const {nextCursor}=first;if(nextCursor===null)return {available:true,items:first.items};
  const starts=[nextCursor,...first.marks.filter(id=>id>nextCursor)];
  const others=await Promise.all(starts.map((after,i)=>rest(after,starts[i+1]??null,signal)));
  return {available:true,items:[...first.items,...others.flat()]};
 }
 const reading=createResilientRead<OutingsView>(async signal=>{
  const view=await everything(signal),mine=last;
  // Changed elsewhere meanwhile, so the Undo on offer would only be refused. One that brings a deleted outing back stays.
  if(view.available&&mine&&mine.expected!==null&&!view.items.some(item=>item.id===mine.id&&item.revision===mine.expected))dismissToast(offer);
  return view;
 },current);
 const editing=createStore<OutingsEditing>({draft:null,notice:quiet,done:null});
 let pending:Command|null=null,lostAt=0,last:Command|null=null,offer=0,held=false;
 const warn=(event:BeforeUnloadEvent)=>{if(current())event.preventDefault();};
 function set(change:Partial<OutingsEditing>){
  editing.set({...editing.getSnapshot(),...change});
  // Closing the tab is the one way to lose unsaved text, so the browser asks first.
  const {draft}=editing.getSnapshot(),hold=pending!==null||draft!==null&&draftChanged(draft);
  if(hold!==held&&typeof window!=='undefined'){held=hold;if(hold)window.addEventListener('beforeunload',warn);else window.removeEventListener('beforeunload',warn);}
 }
 const say=(phase:OutingsNotice['phase'],text:string,more:Partial<OutingsEditing>={},undo=false)=>set({...more,notice:{phase,text,undo}});
 const open=(id:string,revision:number|null,title:string,form:OutingForm,follows=false):OutingDraft=>({id,revision,title,base:form,form,follows});
 function saved(command:Command,revision:number){
  const {id,content,did,fromDraft}=command,view=reading.getSnapshot().data,{draft}=editing.getSnapshot();
  pending=null;
  // Only the latest change can be undone, and only over the version it made.
  last=command.before===undefined?null:{...(content===null?{id:crypto.randomUUID(),expected:null}:{id,expected:revision}),key:crypto.randomUUID(),content:command.before,text:'Undone.',did:'undone',fromDraft:false};
  if(view)reading.accept({...view,items:[...view.items.filter(item=>item.id!==id),...(content?[outingItem(id,revision,content)]:[])]});
  const next=!fromDraft?draft:did==='another'&&draft?open(crypto.randomUUID(),null,'',followingForm(draft.form),true):null;
  say('saved',command.text,{draft:next,done:{did,id}},last!==null);
  offer=showToast(command.text,last?{label:'Undo',run:undo}:undefined);
 }
 // Only `last` still holds what a failed Undo would bring back, so it is offered again. It keeps
 // its id and key, so the server applies it once even if an earlier try arrives after all.
 const isUndo=(command:Command)=>command.did==='undone';
 function failed(command:Command,phase:'refused'|'full'|'changed'){
  const undo=isUndo(command)&&phase!=='changed';
  pending=null;if(!undo)last=null;
  const text={refused:undo?'That was not undone. Try again.':'That was not saved. Try again.',full:'There is room for '+OUTING_LIMITS.records.toLocaleString('en-IN')+' outings, and all of it is used'+(undo?', so that was not undone.':'. Delete one, then save again.'),changed:'That outing was changed or deleted in another tab or on another device, so nothing was overwritten.'}[phase];
  say(phase,text+(command.fromDraft?kept:phase==='changed'?' The newer version is shown.':''),{},undo);
  if(phase==='changed')reading.load();
 }
 // The session check had no answer, so nothing was sent and an earlier Undo still holds.
 function unreached(command:Command){
  const undo=isUndo(command);pending=null;
  say('refused','The server could not be reached, so that was not '+(undo?'undone':command.content?'saved':'deleted')+'. Try again.'+(command.fromDraft?kept:'')+(last&&!undo?' The change before it can still be undone.':''),{},last!==null);
 }
 async function request(target:string,method:string,headers:Record<string,string>,body:unknown,onSend:()=>void):Promise<Response>{
  const signal=AbortSignal.timeout(WRITE_TIMEOUT);
  if(!await session.verifyFeature(instanceKey,'notes',signal)||signal.aborted)throw new ReadError('ended');
  const csrf=session.csrfFor(instanceKey);if(!csrf)throw new ReadError('ended');
  onSend();
  const r=await transport(target,{method,headers:{...headers,'X-CSRF-Token':csrf,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
  if(r.status===401||r.status===403)session.invalidate(instanceKey);
  return r;
 }
 const data=async(r:Response):Promise<unknown>=>{const x:unknown=await r.json();if(!object(x)||x.ok!==true||!Object.hasOwn(x,'data'))throw new ReadError('failed');return x.data;};
 async function send(command:Command){
  if(pending||!current())return;
  pending=command;dismissToast(offer);say('sending',command.content?'Saving…':'Deleting…',{done:null});let sent=false;
  const {id,key,expected,content}=command;
  try{
   const headers={'Idempotency-Key':key,...(expected===null?{}:{'If-Match':'"'+expected+'"'})};
   const r=await request(expected===null?OUTINGS_PATH:outingPath(id),expected===null?'POST':content?'PATCH':'DELETE',headers,expected===null?{id,content}:content?{content}:undefined,()=>{sent=true;});
   if(r.status===412)return failed(command,'changed');if(r.status===409)return failed(command,'full');if(r.status>=400&&r.status<500)return failed(command,'refused');
   const stamp=r.ok?decodeOutingStamp(await data(r)):null;
   if(stamp?.id!==id||stamp.revision!==(expected??0)+1)throw new ReadError('failed');
   if(current())saved(command,stamp.revision);
  }catch(error){if(sent){lostAt=steadyNow();await settle();}else if(noAnswer(error))unreached(command);else failed(command,'refused');}
 }
 // Asks whether the change that got no answer was saved, by its original key. Never sends it again.
 async function settle(){
  const command=pending;if(!command)return;
  // Known before the check: a write can still arrive while the answer is on its way back.
  const tooLate=isSettled(lostAt);say('checking','No answer came back. Checking whether it was saved…');
  try{
   const x=await data(await request(outingPath('reconcile'),'POST',{'Idempotency-Key':command.key},{id:command.id},()=>{}));
   if(!object(x)||!Object.hasOwn(x,'saved'))throw new ReadError('failed');
   if(x.saved!==null){
    const stamp=decodeOutingStamp(x.saved);if(stamp?.id!==command.id||stamp.revision!==(command.expected??0)+1)throw new ReadError('failed');
    return saved(command,stamp.revision);
   }
   // Only the latest change of an outing is kept under its key, so another device may have replaced it.
   if(tooLate){const undo=isUndo(command);pending=null;if(!undo)last=null;say('refused','That change was not found. Either it was not saved, or it was changed again elsewhere.'+(command.fromDraft?kept:''),{},undo);reading.load();return;}
   say('unconfirmed','No answer came back, and the last change is not saved yet. Check again shortly.');
  }catch{say('unconfirmed','No answer came back, so the last change may or may not be saved.');}
 }
 const command=(change:Omit<Command,'key'>)=>{void send({...change,key:crypto.randomUUID()});};
 function undo(){if(last)void send(last);}
 return Object.freeze({reading,undo,editing:Object.freeze({getSnapshot:editing.getSnapshot,subscribe:editing.subscribe}),
  add:()=>{if(!pending)set({draft:open(crypto.randomUUID(),null,'',newForm(today())),done:null});},
  edit:({id,revision,content}:SavedOuting)=>{if(!pending)set({draft:open(id,revision,content.title,formOf(content)),done:null});},
  change:(form:OutingForm)=>{const {draft}=editing.getSnapshot();if(draft&&!pending)set({draft:{...draft,form}});},
  discard:()=>{if(!pending)set({draft:null});},
  // After a change elsewhere, the person chooses which of the two versions goes on.
  takeSaved:({id,revision,content}:SavedOuting)=>{if(!pending)set({draft:open(id,revision,content.title,formOf(content))});},
  keepTyped:(item:OutingItem|null)=>{const {draft}=editing.getSnapshot();if(draft&&!pending)set({draft:{...draft,...(item?{revision:item.revision}:{id:crypto.randomUUID(),revision:null})}});},
  save(outing:Outing,another:boolean){
   const {draft}=editing.getSnapshot();if(!draft)return;
   const old=reading.getSnapshot().data?.items.find(item=>item.id===draft.id&&item.revision===draft.revision);
   command({id:draft.id,expected:draft.revision,content:outing,text:(draft.revision===null?'Added ':'Saved ')+outing.title+'.',did:another?'another':'saved',fromDraft:true,...(draft.revision===null?{before:null}:old&&isReadable(old)?{before:old.was??old.content}:{})});
  },
  remove:({id,revision,content,was}:SavedOuting)=>command({id,expected:revision,content:null,text:'Deleted '+content.title+'.',did:'deleted',before:was??content,fromDraft:false}),
  check:()=>{if(editing.getSnapshot().notice.phase==='unconfirmed')void settle();},
  dismiss:()=>{if(!pending){last=null;set({notice:quiet});}}
 });
}
