import {decodeLearningPage,decodeLearningStamp,LEARNING_LIMITS,learningPath,LEARNING_PATH,type Learning,type LearningItem} from '../../../../../packages/shared-core/learning';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {isSettled,steadyNow} from '../../core/settle-write';
import {showToast} from '../../core/toast-store';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createResilientRead,createStore,type ResilientRead,type Store} from '../workspace/resilient-read';
import {readList,type ListEntry} from './learning-list';
import {formOf,isReadable,newForm,noRoom,questions,topicsOf,type LearningForm,type SavedQuestion} from './learning-model';
export type LearningView=Readonly<{available:boolean;items:readonly LearningItem[]}>;
// unconfirmed: it was sent and no answer came back, so only a check by its original key may follow.
// refused, full and changed: not saved.
export type LearningNotice=Readonly<{phase:'sending'|'refused'|'full'|'changed'|'unconfirmed'|'checking';text:string}>;
// revision: the saved version this was typed over, or null for a new question. base: the form as it was opened.
export type LearningDraft=Readonly<{id:string;revision:number|null;checked:string|null;added:number;base:LearningForm;form:LearningForm}>;
// "Add many". entries: the list as last previewed, or null while it is typed. batch: what is being added. Its
// ids and keys stay the same however often it is sent, so nothing can be added twice.
type Waiting=Readonly<{id:string;key:string;entry:ListEntry;content:Learning}>;
export type Batch=Readonly<{total:number;waiting:readonly Waiting[];running:boolean}>;
export type LearningList=Readonly<{text:string;entries:readonly ListEntry[]|null;batch:Batch|null}>;
// Says once what a finished change was, so that the page can show it.
export type LearningDone=Readonly<{did:'saved'|'another'|'deleted'|'added';id:string|null}>;
export type LearningEditing=Readonly<{draft:LearningDraft|null;list:LearningList|null;notice:LearningNotice|null;done:LearningDone|null}>;
type Command=Readonly<{id:string;key:string;expected:number|null;content:Learning|null;did:'saved'|'another'|'deleted'}>;
export type LearningClient=Readonly<{reading:ResilientRead<LearningView>;editing:Store<LearningEditing>;
 add:(topic:string)=>void;edit:(item:SavedQuestion)=>void;change:(form:LearningForm)=>void;discard:()=>void;takeSaved:(item:SavedQuestion)=>void;keepTyped:(item:LearningItem|null)=>void;
 save:(content:Learning,another:boolean)=>void;remove:(item:SavedQuestion)=>void;check:()=>void;dismiss:()=>void;
 openList:()=>void;typeList:(text:string)=>void;previewList:()=>void;addList:(chosen:readonly ListEntry[])=>void;resumeList:()=>void;stopList:()=>void;closeList:()=>void}>;
const WRITE_TIMEOUT=20000,SIDE_BY_SIDE=4;
const kept=' What you typed is still here.';
export const draftChanged=({base,form}:LearningDraft)=>JSON.stringify(base)!==JSON.stringify(form);
// One per session. Questions and typing live only in this object, never in browser storage or an address, so
// they survive moving between pages and end with the session.
export function createLearning(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,clock:()=>number=Date.now):LearningClient{
 const current=()=>session.canAccess(instanceKey,'notes');
 const read=featureTransport(session,instanceKey,'notes',path=>path===LEARNING_PATH||path.startsWith(LEARNING_PATH+'?'),transport);
 async function page(after:string|null,until:string|null,signal:AbortSignal){
  const query=[...(after===null?[]:['cursor='+after]),...(until===null?[]:['until='+until])].join('&');
  const found=decodeLearningPage(await readData(read,LEARNING_PATH+(query&&'?'+query),signal),after,until);
  if(!found||signal.aborted||!current())throw new ReadError('failed');
  return found;
 }
 // Every question after one id, up to another. A page that is full by its size ends early.
 async function rest(after:string,until:string|null,signal:AbortSignal):Promise<readonly LearningItem[]>{
  const items:LearningItem[]=[];let at:string|null=after;
  for(let n=0;n<LEARNING_LIMITS.records;n++){
   if(at===null||at===until)return items;
   const found=await page(at,until,signal);if(!found.available)break;
   items.push(...found.items);at=found.nextCursor;
  }
  throw new ReadError('failed');
 }
 // The first page says where the others start, and those are read side by side.
 const reading=createResilientRead<LearningView>(async signal=>{
  const first=await page(null,null,signal);if(!first.available)return {available:false,items:[]};
  const {nextCursor}=first;if(nextCursor===null)return {available:true,items:first.items};
  const starts=[nextCursor,...first.marks.filter(id=>id>nextCursor)];
  const others=await Promise.all(starts.map((after,i)=>rest(after,starts[i+1]??null,signal)));
  return {available:true,items:[...first.items,...others.flat()]};
 },current);
 const editing=createStore<LearningEditing>({draft:null,list:null,notice:null,done:null});
 const state=editing.getSnapshot,items=()=>reading.getSnapshot().data?.items??[];
 let pending:Command|null=null,lostAt=0,held=false;
 const warn=(event:BeforeUnloadEvent)=>{if(current())event.preventDefault();};
 function set(change:Partial<LearningEditing>){
  editing.set({...state(),...change});
  // Closing the tab is the one way to lose unsaved text, so the browser asks first.
  const {draft,list}=state(),hold=pending!==null||draft!==null&&draftChanged(draft)||list!==null&&list.text.trim()!=='';
  if(hold!==held&&typeof window!=='undefined'){held=hold;if(hold)window.addEventListener('beforeunload',warn);else window.removeEventListener('beforeunload',warn);}
 }
 const say=(phase:LearningNotice['phase'],text:string,more:Partial<LearningEditing>={})=>set({...more,notice:{phase,text}});
 const accept=(gone:ReadonlySet<string>,more:readonly LearningItem[])=>{const {data}=reading.getSnapshot();if(data)reading.accept({...data,items:[...data.items.filter(({id})=>!gone.has(id)),...more]});};
 const open=({id,revision,content}:SavedQuestion):LearningDraft=>{const form=formOf(content);return {id,revision,checked:content.checked,added:content.added,base:form,form};};
 const blank=(topic:string):LearningDraft=>{const form=newForm(topic);return {id:crypto.randomUUID(),revision:null,checked:null,added:clock(),base:form,form};};
 const free=()=>{const {list}=state();return pending===null&&!list?.batch;};
 function saved({id,content,did}:Command,revision:number){
  pending=null;accept(new Set([id]),content?[{id,revision,content}]:[]);
  set({notice:null,done:{did,id},...(did==='deleted'?{}:{draft:did==='another'?blank(content!.topic):null})});
  showToast(did==='deleted'?'Deleted.':'Saved.');
 }
 function failed(command:Command,phase:'refused'|'full'|'changed',text:string){
  pending=null;say(phase,text+(command.content?kept:phase==='changed'?' The newer version is shown.':''));
  if(phase==='changed')reading.load();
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
 const full='There is room for '+questions(LEARNING_LIMITS.records)+', and all of it is used. Delete one, then save again.';
 async function send(command:Command){
  if(!free()||!current())return;
  const {id,key,expected,content}=command,crowded=content&&noRoom(items(),[content],id);
  if(crowded)return say('full',crowded+kept);
  pending=command;say('sending',content?'Saving…':'Deleting…',{done:null});let sent=false;
  try{
   const headers={'Idempotency-Key':key,...(expected===null?{}:{'If-Match':'"'+expected+'"'})};
   const r=await request(expected===null?LEARNING_PATH:learningPath(id),expected===null?'POST':content?'PATCH':'DELETE',headers,expected===null?{id,content}:content?{content}:undefined,()=>{sent=true;});
   if(r.status===412)return failed(command,'changed','That question was changed or deleted in another tab or on another device, so nothing was overwritten.');
   if(r.status===409)return failed(command,'full',full);
   if(r.status>=400&&r.status<500)return failed(command,'refused',content?'That was not saved. Try again.':'That was not deleted. Try again.');
   const stamp=r.ok?decodeLearningStamp(await data(r)):null;
   if(stamp?.id!==id||stamp.revision!==(expected??0)+1)throw new ReadError('failed');
   if(current())saved(command,stamp.revision);
  }catch(error){if(sent){lostAt=steadyNow();await settle();}else failed(command,'refused',noAnswer(error)?'The server could not be reached, so that was not '+(content?'saved':'deleted')+'. Try again.':'That was not '+(content?'saved':'deleted')+'. Try again.');}
 }
 // Asks whether the change that got no answer was saved, by its original key. Never sends it again.
 async function settle(){
  const command=pending;if(!command)return;
  // Known before the check: a write can still arrive while the answer is on its way back.
  const tooLate=isSettled(lostAt);say('checking','No answer came back. Checking whether it was saved…');
  try{
   const x=await data(await request(learningPath('reconcile'),'POST',{'Idempotency-Key':command.key},{id:command.id},()=>{}));
   if(!object(x)||!Object.hasOwn(x,'saved'))throw new ReadError('failed');
   if(x.saved!==null){
    const stamp=decodeLearningStamp(x.saved);if(stamp?.id!==command.id||stamp.revision!==(command.expected??0)+1)throw new ReadError('failed');
    return saved(command,stamp.revision);
   }
   // Only the latest change of a question is kept under its key, so another device may have replaced it.
   if(tooLate){failed(command,'refused','That change was not found. Either it was not saved, or it was changed again elsewhere.');reading.load();return;}
   say('unconfirmed','No answer came back, and the last change is not saved yet. Check again shortly.');
  }catch{say('unconfirmed','No answer came back, so the last change may or may not be saved.');}
 }
 // Sends what is waiting, a few side by side, and stops at the first that fails. The server answers a question
 // that it already has under the same id and key as saved, so sending the rest again never adds one twice.
 async function run(){
  const {list}=state();if(!list?.batch||list.batch.running||!current())return;
  const {total,waiting}=list.batch,done=new Map<string,LearningItem>(),queue=[...waiting];let problem:LearningNotice|null=null,reload=false;
  const show=(running:boolean)=>{const now=state().list;return now&&{...now,batch:{total,waiting:waiting.filter(({id})=>!done.has(id)),running}};};
  const progress=()=>say('sending','Adding '+(total-waiting.length+done.size)+' of '+questions(total)+'…',{list:show(true),done:null});
  progress();
  const worker=async()=>{
   for(let next=queue.shift();next&&!problem;next=queue.shift()){
    const {id,key,content}=next;let sent=false;
    try{
     const r=await request(LEARNING_PATH,'POST',{'Idempotency-Key':key},{id,content},()=>{sent=true;});
     if(r.status===409){problem??={phase:'full',text:full.replace('save again','add the rest')};return;}
     // Ids are random, so one that is in use was added by an earlier try and has been changed since.
     if(r.status===412)reload=true;
     else if(r.status>=400&&r.status<500){problem??={phase:'refused',text:'The server refused one of them.'};return;}
     else{const stamp=r.ok?decodeLearningStamp(await data(r)):null;if(stamp?.id!==id||stamp.revision!==1)throw new ReadError('failed');}
     done.set(id,{id,revision:1,content});if(!problem)progress();
    }catch(error){problem??={phase:'refused',text:sent?'No answer came back for some of them.':noAnswer(error)?'The server could not be reached.':'Adding stopped.'};return;}
   }
  };
  await Promise.all(Array.from({length:SIDE_BY_SIDE},worker));
  if(!current())return;
  accept(new Set(done.keys()),[...done.values()]);if(reload)reading.load();
  if(problem){const {phase,text}=problem as LearningNotice,left=show(false)!;say(phase,text+' Added '+(total-left.batch!.waiting.length)+' of '+questions(total)+'. The rest is still here, and adding it again never adds one twice.',{list:left});return;}
  // Entries with a problem stay, so that they can be corrected.
  const wrong=(list.entries??[]).filter(({content})=>!content);
  set({notice:null,list:wrong.length?{text:joined(wrong),entries:null,batch:null}:null,done:{did:'added',id:null}});
  if(wrong.length)previewList();
  showToast('Added '+questions(total)+'.');
 }
 const joined=(entries:readonly ListEntry[])=>entries.map(({raw})=>raw).join('\n===\n');
 function previewList(){
  const {list}=state();if(!list||list.batch)return;
  const readable=items().filter(isReadable);
  set({list:{...list,entries:readList(list.text,readable.map(({content})=>content),topicsOf(readable),clock())}});
 }
 function addList(chosen:readonly ListEntry[]){
  const {list}=state();if(!list?.entries||!free())return;
  const waiting=chosen.flatMap(entry=>entry.content?[{id:crypto.randomUUID(),key:crypto.randomUUID(),entry,content:entry.content}]:[]);if(!waiting.length)return;
  const crowded=noRoom(items(),waiting.map(({content})=>content));if(crowded)return say('full',crowded);
  set({list:{...list,batch:{total:waiting.length,waiting,running:false}}});void run();
 }
 const idle=(change:Partial<LearningEditing>)=>{if(free())set({notice:null,done:null,...change});};
 return Object.freeze({reading,editing:Object.freeze({getSnapshot:state,subscribe:editing.subscribe}),
  add:(topic:string)=>idle({draft:blank(topic)}),
  edit:(item:SavedQuestion)=>idle({draft:open(item)}),
  change:(form:LearningForm)=>{const {draft}=state();if(draft&&free())set({draft:{...draft,form}});},
  discard:()=>idle({draft:null}),
  // After a change elsewhere, the person chooses which of the two versions goes on.
  takeSaved:(item:SavedQuestion)=>idle({draft:open(item)}),
  keepTyped:(item:LearningItem|null)=>{const {draft}=state();if(draft)idle({draft:{...draft,...(item?{revision:item.revision}:{id:crypto.randomUUID(),revision:null})}});},
  save(content:Learning,another:boolean){const {draft}=state();if(draft)void send({id:draft.id,key:crypto.randomUUID(),expected:draft.revision,content,did:another?'another':'saved'});},
  remove:({id,revision}:SavedQuestion)=>{void send({id,key:crypto.randomUUID(),expected:revision,content:null,did:'deleted'});},
  check:()=>{if(state().notice?.phase==='unconfirmed')void settle();},
  dismiss:()=>{if(pending===null)set({notice:null});},
  openList:()=>idle({list:{text:'',entries:null,batch:null}}),
  typeList:(text:string)=>{if(state().list&&free())set({list:{text,entries:null,batch:null},notice:null});},
  previewList,addList,resumeList:()=>{void run();},
  // Back to the text of what was not added. One whose answer was lost may have been saved after all: the list
  // is read again, so that the next preview points it out.
  stopList:()=>{const {list}=state();if(!list?.batch||list.batch.running)return;const wrong=(list.entries??[]).filter(({content})=>!content);set({notice:null,list:{text:joined([...list.batch.waiting.map(({entry})=>entry),...wrong]),entries:null,batch:null}});reading.load();},
  closeList:()=>idle({list:null})
 });
}
