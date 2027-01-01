import {decodeOutingsPage,decodeOutingStamp,OUTING_LIMITS,outingItem,outingPath,OUTINGS_PATH,type AnyOuting,type Outing,type OutingItem} from '../../../../../packages/shared-core/outings';
import {istDate} from '../../../../../packages/shared-core/recurrence';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {isSettled,steadyNow} from '../../core/settle-write';
import {dismissToast,showToast} from '../../core/toast-store';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createResilientRead,createStore,type ResilientRead,type Store} from '../workspace/resilient-read';
import {createSender,type WaitingPort} from '../../offline/outings-sender';
import {insisted,unsent,withWaiting,type ShownOuting,type Waiting} from '../../offline/outings-waiting';
import {followingForm,formOf,isReadable,newForm,type OutingForm,type SavedOuting} from './outings-model';
// since: how many events that call for a new read had happened when this one was started.
export type OutingsView=Readonly<{available:boolean;items:readonly OutingItem[];since?:number}>;
// saved: done, and `undo` says whether it can be taken back. The toast says both. unconfirmed: it was
// sent and no answer came back, so only a check by its original key may follow. The others: not saved, and
// `undo` then means that an Undo failed and can be tried again.
export type OutingsNotice=Readonly<{phase:'idle'|'sending'|'saved'|'refused'|'full'|'changed'|'unconfirmed'|'checking';text:string;undo:boolean}>;
// revision: the saved version this was typed over, or null for a new outing. base: the form as
// it was opened. follows: opened by "Save and add another", so its date is the one before.
// over: the key of the waiting change it was typed over, if that was not sent yet.
export type OutingDraft=Readonly<{id:string;revision:number|null;over:string|null;title:string;base:OutingForm;form:OutingForm;follows:boolean}>;
// Says once what a finished change was, so that the page can show it where it now belongs.
export type OutingDone=Readonly<{did:'saved'|'another'|'deleted'|'undone';id:string}>;
export type OutingsEditing=Readonly<{draft:OutingDraft|null;notice:OutingsNotice;done:OutingDone|null}>;
type Command=Readonly<{id:string;key:string;expected:number|null;over:string|null;content:AnyOuting|null;text:string;did:OutingDone['did'];
 // What Undo would bring back: the earlier content as it was saved, or null to delete what was added. Left out, there is no Undo.
 before?:AnyOuting|null;fromDraft:boolean}>;
export type Outings=Readonly<{reading:ResilientRead<OutingsView>;editing:Store<OutingsEditing>;
 add:()=>void;edit:(item:SavedOuting)=>void;change:(form:OutingForm)=>void;discard:()=>void;takeSaved:(item:SavedOuting)=>void;keepTyped:(item:ShownOuting|null)=>void;
 save:(outing:Outing,another:boolean)=>void;remove:(item:SavedOuting)=>void;undo:()=>void;check:()=>void;dismiss:()=>void;
 // keeps: changes made without a connection can wait on this device. waiting: those that do.
 // leaving: those that another tab has sent or dropped. They are shown as they were until the saved outings are read again.
 // canChoose: the saved version on screen was read after the refusal of this change.
 keeps:boolean;waiting:Store<readonly Waiting[]>;leaving:Store<readonly Waiting[]>;canChoose:(change:Waiting)=>boolean;decide:(change:Waiting,how:Decision)=>void;dispose:()=>void}>;
// saved: drop the waiting change. mine: it goes on top of the version of elsewhere. again: send it once more. back: undo a delete.
export type Decision='saved'|'mine'|'again'|'back';
// away: there is no server to send to now, so a change goes straight to the device.
// saved: where the outings come from when there is no session to read them with.
export type Device=Readonly<{port:WaitingPort;away:()=>boolean;saved?:()=>Promise<readonly OutingItem[]|null>}>;
const WRITE_TIMEOUT=20000,MOST_PAGES=OUTING_LIMITS.records;
const quiet:OutingsNotice=Object.freeze({phase:'idle',text:'',undo:false});
const kept=' What you typed is still here.';
// The version on screen is no longer the one this was typed over.
export const isOutdated=({revision,over}:OutingDraft,saved:ShownOuting|null)=>over!==(saved?.waiting??null)||over===null&&revision!==(saved?.revision??null);
export const draftChanged=({base,form}:OutingDraft)=>JSON.stringify(base)!==JSON.stringify(form);
// One per session. Outings and typing live in this object, never in an address, so they survive moving between
// pages and end with the session. Only the saved outings are also copied to the device: see offline/outings-copy.ts.
export function createOutings(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,clock:()=>number=Date.now,device?:Device):Outings{
 const port=device?.port,away=()=>device?.away()??false;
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
 // needs: the refused and the leaving changes, by key, each with its place in the count of such events.
 let events=0;const needs=new Map<string,number>(),readAfter=(key:string)=>(reading.getSnapshot().data?.since??0)>=(needs.get(key)??Infinity);
 const reading=createResilientRead<OutingsView>(async signal=>{
  const since=events,view={...await everything(signal),since},mine=last;
  // Changed elsewhere meanwhile, so the Undo on offer would only be refused. One that brings a deleted outing back stays.
  if(view.available&&mine&&mine.expected!==null&&!view.items.some(item=>item.id===mine.id&&item.revision===mine.expected))dismissToast(offer);
  return view;
 },current);
 const waiting=createStore<readonly Waiting[]>([]),leaving=createStore<readonly Waiting[]>([]);
 const editing=createStore<OutingsEditing>({draft:null,notice:quiet,done:null});
 let pending:Command|null=null,lostAt=0,lostAtWall=0,last:Command|null=null,offer=0,held=false;
 const warn=(event:BeforeUnloadEvent)=>{if(current())event.preventDefault();};
 function set(change:Partial<OutingsEditing>){
  editing.set({...editing.getSnapshot(),...change});
  // Closing the tab is the one way to lose unsaved text, so the browser asks first.
  const {draft}=editing.getSnapshot(),hold=pending!==null||draft!==null&&draftChanged(draft);
  if(hold!==held&&typeof window!=='undefined'){held=hold;if(hold)window.addEventListener('beforeunload',warn);else window.removeEventListener('beforeunload',warn);}
 }
 const say=(phase:OutingsNotice['phase'],text:string,more:Partial<OutingsEditing>={},undo=false)=>set({...more,notice:{phase,text,undo}});
 const open=(id:string,revision:number|null,title:string,form:OutingForm,follows=false,over:string|null=null):OutingDraft=>({id,revision,over,title,base:form,form,follows});
 const nextDraft=({fromDraft,did}:Command)=>{const {draft}=editing.getSnapshot();return !fromDraft?draft:did==='another'&&draft?open(crypto.randomUUID(),null,'',followingForm(draft.form),true):null;};
 const place=(id:string,revision:number,content:AnyOuting|null)=>{const view=reading.getSnapshot().data;if(view)reading.accept({...view,items:[...view.items.filter(item=>item.id!==id),...(content?[outingItem(id,revision,content)]:[])]});};
 function saved(command:Command,revision:number){
  const {id,content,did}=command;
  pending=null;
  // Only the latest change can be undone, and only over the version it made.
  last=command.before===undefined?null:{over:null,...(content===null?{id:crypto.randomUUID(),expected:null}:{id,expected:revision}),key:crypto.randomUUID(),content:command.before,text:'Undone.',did:'undone',fromDraft:false};
  // Putting it into the list ends a read that is under way, also one that a choice waits for.
  place(id,revision,content);if([...needs.keys()].some(key=>!readAfter(key)))reload();
  say('saved',command.text,{draft:nextDraft(command),done:{did,id}},last!==null);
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
  if(phase==='changed'&&!away())reading.load();
 }
 function reload(){
  if(device?.saved){const since=events;void device.saved().then(items=>{if(items)reading.accept({available:true,items,since});},()=>{});}
  else if(!away()&&current())reading.load();
 }
 // Only the newest list counts. known: changes that the sender was told of.
 let listed=0;const known=new Set<string>();
 // This tab knows what became of it, so there is nothing to look into.
 const forget=(key:string)=>{listed++;waiting.set(waiting.getSnapshot().filter(w=>w.key!==key));};
 async function look(){
  if(!port)return;
  const turn=++listed,found=await port.list().catch(()=>null);if(!found||turn!==listed)return;
  // Another tab has sent or dropped these. Which of the two, and with what result, only the saved outings can say.
  const ids=new Set(found.map(w=>w.id)),gone=waiting.getSnapshot().filter(w=>!ids.has(w.id)),going=[...leaving.getSnapshot().filter(w=>!ids.has(w.id)),...gone];
  // To choose between two versions, the saved one has to be read after the refusal.
  const stopped=found.filter(w=>w.stop==='changed'),due=[...gone,...stopped.filter(w=>!needs.has(w.key))];
  const still=new Set([...going,...stopped].map(w=>w.key));for(const key of [...needs.keys()])if(!still.has(key))needs.delete(key);
  if(due.length){events++;for(const w of due)needs.set(w.key,events);}
  leaving.set(going);waiting.set(found);if(due.length)reload();
  // Also one that another tab has just added.
  const unsent=found.some(w=>w.stop===null&&!known.has(w.key));for(const w of found)known.add(w.key);if(unsent)void sender?.flush();
 }
 // The change waits on the device from here on, and is sent as soon as that is possible.
 async function keep(command:Command,lostAtMs?:number){
  const {id,key,expected,content,over}=command,state=await port!.hold({id,key,base:expected,content,over,...(lostAtMs===undefined?{}:{lostAtMs})}).catch(()=>'closed' as const);
  if(state!=='held'){
   if(lostAtMs!==undefined)return say('unconfirmed','No answer came back, so the last change may or may not be saved.');
   if(state==='changed')return failed(command,'changed');
   pending=null;return say('refused','That could not be sent, and this device could not keep it either. Try again.'+(command.fromDraft?kept:''),{},last!==null);
  }
  // Deleted again before it was ever sent: nothing waits any more.
  if(content===null&&waiting.getSnapshot().some(w=>w.key===over&&w.base===null))forget(over!);
  await look();pending=null;last=null;const text=command.text+' Waiting to be sent.';
  say('saved',text,{draft:nextDraft(command),done:{did:command.did,id}});showToast(text);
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
 const write=({id,key,expected,content}:Pick<Command,'id'|'key'|'expected'|'content'>,onSend:()=>void)=>request(expected===null?OUTINGS_PATH:outingPath(id),expected===null?'POST':content?'PATCH':'DELETE',{'Idempotency-Key':key,...(expected===null?{}:{'If-Match':'"'+expected+'"'})},expected===null?{id,content}:content?{content}:undefined,onSend);
 // The saved stamp of the change with this key, or null when the server has none.
 async function find(id:string,key:string):Promise<unknown>{
  const x=await data(await request(outingPath('reconcile'),'POST',{'Idempotency-Key':key},{id},()=>{}));
  if(!object(x)||!Object.hasOwn(x,'saved'))throw new ReadError('failed');return x.saved;
 }
 async function send(command:Command){
  if(pending||!current())return;
  pending=command;dismissToast(offer);say('sending',command.content?'Saving…':'Deleting…',{done:null});let sent=false;
  // One outing has one way out: what is typed over a waiting change goes the same way.
  if(port&&(command.over!==null||away()))return keep(command);
  const {id,expected,content}=command;let lostAtMs=0;
  try{
   const r=await write(command,()=>{sent=true;lostAtMs=clock();});
   // The session is over. The change is kept for the next one.
   if(port&&r.status===401)return keep(command,lostAtMs);
   if(r.status===412)return failed(command,'changed');if(r.status===409)return failed(command,'full');if(r.status>=400&&r.status<500)return failed(command,'refused');
   const stamp=r.ok?decodeOutingStamp(await data(r)):null;
   if(stamp?.id!==id||stamp.revision!==(expected??0)+1)throw new ReadError('failed');
   if(current())saved(command,stamp.revision);
  }catch(error){if(sent){lostAt=steadyNow();lostAtWall=lostAtMs;await settle();}else if(port&&(noAnswer(error)||!current()))await keep(command);else if(noAnswer(error))unreached(command);else failed(command,'refused');}
 }
 // Asks whether the change that got no answer was saved, by its original key. Never sends it again.
 async function settle(){
  const command=pending;if(!command)return;
  // Known before the check: a write can still arrive while the answer is on its way back.
  const tooLate=isSettled(lostAt);say('checking','No answer came back. Checking whether it was saved…');
  try{
   const found=await find(command.id,command.key);
   if(found!==null){
    const stamp=decodeOutingStamp(found);if(stamp?.id!==command.id||stamp.revision!==(command.expected??0)+1)throw new ReadError('failed');
    return saved(command,stamp.revision);
   }
   // Only the latest change of an outing is kept under its key, so another device may have replaced it.
   if(tooLate){const undo=isUndo(command);pending=null;if(!undo)last=null;say('refused','That change was not found. Either it was not saved, or it was changed again elsewhere.'+(command.fromDraft?kept:''),{},undo);reading.load();return;}
   say('unconfirmed','No answer came back, and the last change is not saved yet. Check again shortly.');
  }catch{if(port)await keep(command,lostAtWall);else say('unconfirmed','No answer came back, so the last change may or may not be saved.');}
 }
 const sender=port?createSender({port,clock,current,ready:()=>current()&&!away(),write:w=>write({...w,expected:w.base},()=>{}),find,data,
  async exists(id){const {available,items}=await everything(AbortSignal.timeout(WRITE_TIMEOUT));if(!available)throw new ReadError('failed');return items.some(item=>item.id===id);},
  sent({id,key,content},revision){
   forget(key);place(id,revision,content);
   const {draft}=editing.getSnapshot();if(draft?.over===key)set({draft:{...draft,over:null,revision}});
   void look();
  },
  after(){void look().then(reload);}
 }):null;
 // A delete that was refused because the outing is gone already has nothing left to do.
 const unread=reading.subscribe(()=>{
  if(leaving.getSnapshot().some(w=>readAfter(w.key)))leaving.set(leaving.getSnapshot().filter(w=>!readAfter(w.key)));
  const {data:view,pending:busy,failure}=reading.getSnapshot();if(!port||!view?.available||busy||failure||away())return;
  const done=waiting.getSnapshot().filter(w=>w.stop==='changed'&&w.content===null&&readAfter(w.key)&&!view.items.some(item=>item.id===w.id));
  if(done.length)void Promise.all(done.map(w=>port.alter(w.id,now=>now.key===w.key?null:undefined).then(next=>{if(next===null)forget(w.key);}))).then(look,()=>{});
 });
 async function decide({id,key,prior,stop}:Waiting,how:Decision){
  // Without the version of elsewhere, "mine" would take a changed outing for a deleted one and add it twice.
  if(!port||stop==='changed'&&!readAfter(key))return;
  const item=reading.getSnapshot().data?.items.find(x=>x.id===id)??null;
  const next=how==='back'&&prior?await port.hold({id,key:crypto.randomUUID(),base:null,content:prior,over:key}).then(state=>state==='held'?null:undefined,()=>undefined)
   :await port.alter(id,w=>w.key!==key?undefined:how==='mine'?insisted(w,item,crypto.randomUUID(),crypto.randomUUID()):how==='again'?{...w,stop:null}:unsent(w)?null:undefined).catch(()=>undefined);
  if(next===undefined)say('refused','That could not be done, because the change was sent or replaced meanwhile. Look at the outing again.');
  else if(next===null||next.id!==id)forget(key);
  await look();void sender?.flush();
 }
 const unwatch=port?.watch(()=>void look());
 void look();
 const command=(change:Omit<Command,'key'>)=>{void send({...change,key:crypto.randomUUID()});};
 function undo(){if(last)void send(last);}
 return Object.freeze({reading,undo,editing:Object.freeze({getSnapshot:editing.getSnapshot,subscribe:editing.subscribe}),
  add:()=>{if(!pending)set({draft:open(crypto.randomUUID(),null,'',newForm(today())),done:null});},
  edit:({id,revision,content,waiting:over}:SavedOuting)=>{if(!pending)set({draft:open(id,revision,content.title,formOf(content),false,over??null),done:null});},
  change:(form:OutingForm)=>{const {draft}=editing.getSnapshot();if(draft&&!pending)set({draft:{...draft,form}});},
  discard:()=>{if(!pending)set({draft:null});},
  // After a change elsewhere, the person chooses which of the two versions goes on.
  takeSaved:({id,revision,content,waiting:over}:SavedOuting)=>{if(!pending)set({draft:open(id,revision,content.title,formOf(content),false,over??null)});},
  keepTyped:(item:ShownOuting|null)=>{
   const {draft}=editing.getSnapshot();if(!draft||pending)return;
   // Only a new read can say that it is really gone. With a new id before that, it could be entered twice.
   if(!item&&[...waiting.getSnapshot(),...leaving.getSnapshot()].some(w=>w.id===draft.id&&needs.has(w.key)&&!readAfter(w.key)))return say('refused','The saved outings are being read again. Try again in a moment.'+kept);
   set({draft:{...draft,...(item?{revision:item.revision,over:item.waiting??null}:{id:crypto.randomUUID(),revision:null,over:null})}});
  },
  save(outing:Outing,another:boolean){
   const {draft}=editing.getSnapshot();if(!draft)return;
   const old=reading.getSnapshot().data?.items.find(item=>item.id===draft.id&&item.revision===draft.revision);
   command({id:draft.id,expected:draft.revision,over:draft.over,content:outing,text:(draft.revision===null?'Added ':'Saved ')+outing.title+'.',did:another?'another':'saved',fromDraft:true,...(draft.revision===null?{before:null}:old&&isReadable(old)?{before:old.was??old.content}:{})});
  },
  remove:({id,revision,content,was,waiting:over}:SavedOuting)=>command({id,expected:revision,over:over??null,content:null,text:'Deleted '+content.title+'.',did:'deleted',before:was??content,fromDraft:false}),
  check:()=>{if(editing.getSnapshot().notice.phase==='unconfirmed')void settle();},
  dismiss:()=>{if(!pending){last=null;set({notice:quiet});}},
  keeps:port!==undefined,waiting:Object.freeze({getSnapshot:waiting.getSnapshot,subscribe:waiting.subscribe}),leaving:Object.freeze({getSnapshot:leaving.getSnapshot,subscribe:leaving.subscribe}),canChoose:({key}:Waiting)=>readAfter(key),decide:(change:Waiting,how:Decision)=>{void decide(change,how);},
  dispose:()=>{listed++;unwatch?.();unread();sender?.stop();}
 });
}
