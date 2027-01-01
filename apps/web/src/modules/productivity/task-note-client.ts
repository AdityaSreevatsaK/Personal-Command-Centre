import {decodeLibraryStamp,decodeTaskNote,decodeTaskNoteIndex,taskNoteContent,taskNotePath} from '../../../../../packages/shared-core/private-library';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {showToast} from '../../core/toast-store';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createStore,type Store} from '../workspace/resilient-read';
type Version=Readonly<{revision:number|null;body:string}>;
// base: the stored text that was opened. body: what is typed. sent: the texts sent on
// top of `revision` without an answer. Such a save is later recognised as our own, and until then not called unsaved.
// newer: another device's text, shown beside ours and never written over unasked.
// save: refused was not saved; unreached was not sent, without a connection; unconfirmed was sent and no answer came back.
// added: typed together with its new item, which is saved already. Sending at first; waiting once that did not work.
export type OpenNote=Readonly<{title:string;added:null|'sending'|'waiting';read:'loading'|'failed'|'unavailable'|'unreadable'|'ready';revision:number|null;base:string;body:string;sent:readonly string[];newer:Version|null;save:null|'saving'|'refused'|'unreached'|'unconfirmed'|'changed'}>;
// available: whether notes are set up, or null until the server has said so.
export type TaskNotesState=Readonly<{available:boolean|null;noted:ReadonlySet<string>;open:ReadonlyMap<string,OpenNote>}>;
export type TaskNotes=Store<TaskNotesState>&Readonly<{refresh:()=>void;open:(id:string,title:string)=>void;add:(id:string,title:string,body:string)=>void;reload:(id:string)=>void;change:(id:string,body:string)=>void;save:(id:string)=>void;keepMine:(id:string)=>void;takeNewer:(id:string)=>void;close:(id:string)=>void;retire:()=>void}>;
const WRITE_TIMEOUT=20000,READ_TIMEOUT=20000;
export const unsaved=(note:OpenNote)=>note.read==='ready'&&(note.body!==note.base||note.save!==null);
export const noteContent=(body:string)=>taskNoteContent({body:body.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'')});
// One per session. Text lives only in this object, so it survives moving between
// tasks and pages and ends with the session. Notes belong to the Notes feature:
// nothing here can hold back a task change.
export function createTaskNotes(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):TaskNotes{
 const read=featureTransport(session,instanceKey,'notes',p=>p===taskNotePath()||p.startsWith(taskNotePath()+'/'),transport);
 const store=createStore<TaskNotesState>({available:null,noted:new Set(),open:new Map()}),get=(id:string)=>store.getSnapshot().open.get(id);
 let indexing:AbortController|null=null,held=false;
 const warn=(event:BeforeUnloadEvent)=>{if(session.canAccess(instanceKey,'notes'))event.preventDefault();};
 function put(id:string,note:OpenNote|null){
  const open=new Map(store.getSnapshot().open);if(note)open.set(id,note);else open.delete(id);
  store.set({...store.getSnapshot(),open});
  // Closing the tab would lose unsaved text, so the browser asks first.
  const hold=[...open.values()].some(unsaved);
  if(hold!==held&&typeof window!=='undefined'){held=hold;if(hold)window.addEventListener('beforeunload',warn);else window.removeEventListener('beforeunload',warn);}
 }
 const patch=(id:string,change:Partial<OpenNote>)=>{const note=get(id);if(note)put(id,{...note,...change});};
 function mark(id:string,body:string){
  const noted=new Set(store.getSnapshot().noted);if(body)noted.add(id);else noted.delete(id);store.set({...store.getSnapshot(),noted});
  // An index read that started earlier would undo this, so it starts again.
  if(indexing)refresh();
 }
 // Which tasks have a note: one request, ids only. Without it the marks are just absent.
 function refresh(){
  indexing?.abort();const mine=indexing=new AbortController();
  void readData(read,taskNotePath(),mine.signal).then(reply=>{const index=decodeTaskNoteIndex(reply);if(index&&indexing===mine)store.set({...store.getSnapshot(),available:index.available,noted:new Set(index.available?index.noted:[])});}).catch(()=>{}).finally(()=>{if(indexing===mine)indexing=null;});
 }
 async function stored(id:string):Promise<'unavailable'|'unreadable'|Version>{
  const reply=decodeTaskNote(await readData(read,taskNotePath(id),AbortSignal.timeout(READ_TIMEOUT)),id);
  if(!reply)throw new ReadError('failed');
  if(!reply.available)return 'unavailable';
  if(!reply.note)return {revision:null,body:''};
  return reply.note.content?{revision:reply.note.revision,body:reply.note.content.body}:'unreadable';
 }
 async function load(id:string){
  let change:Partial<OpenNote>;
  try{const found=await stored(id);change=typeof found==='string'?{read:found}:{read:'ready',revision:found.revision,base:found.body,body:found.body};}catch{change={read:'failed'};}
  if(get(id)?.read==='loading')patch(id,change);
 }
 function saved(id:string,revision:number,body:string){
  patch(id,{revision,base:body,body,sent:[],newer:null,save:null});if(get(id)?.added)put(id,null);mark(id,body);showToast('Note saved.');
 }
 async function send(id:string,revision:number|null,body:string):Promise<number|'refused'|'unreached'|'unconfirmed'|'changed'>{
  let sent=false;
  try{
   const signal=AbortSignal.timeout(WRITE_TIMEOUT);
   if(!await session.verifyFeature(instanceKey,'notes',signal)||signal.aborted)return 'refused';
   const csrf=session.csrfFor(instanceKey);if(!csrf)return 'refused';
   sent=true;
   const r=await transport(revision===null?taskNotePath():taskNotePath(id),{method:revision===null?'POST':'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':crypto.randomUUID(),...(revision===null?{}:{'If-Match':'"'+revision+'"'})},body:JSON.stringify(revision===null?{id,content:{body}}:{content:{body}}),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
   if(r.status===401||r.status===403)session.invalidate(instanceKey);
   if(r.status===412)return 'changed';
   if(r.status>=400&&r.status<500)return 'refused';
   const reply:unknown=r.ok?await r.json():null,stamp=object(reply)?decodeLibraryStamp(reply.data):null;
   return stamp?.id===id&&stamp.revision===(revision??0)+1?stamp.revision:'unconfirmed';
  }catch(error){return sent?'unconfirmed':noAnswer(error)?'unreached':'refused';}
 }
 // Sending again after a lost answer is safe: every save names the revision it
 // replaces, so if the first one arrived the second is refused as changed.
 async function save(id:string){
  const note=get(id);if(note?.read!=='ready'||note.save==='saving'||note.newer)return;
  const body=noteContent(note.body)?.body;if(body===undefined)return;
  patch(id,{save:'saving'});
  const result=await send(id,note.revision,body);
  if(typeof result==='number')return saved(id,result,body);
  // An earlier save of this text may still be stored, so a try that failed does not make it unsaved.
  const failed=(save:'refused'|'unreached')=>patch(id,{save:note.sent.includes(body)?'unconfirmed':save});
  if(result==='unconfirmed')return patch(id,{save:result,sent:[...note.sent,body]});
  if(result!=='changed')return failed(result);
  let found:Awaited<ReturnType<typeof stored>>;
  try{found=await stored(id);}catch{return patch(id,{save:'changed'});}
  if(typeof found==='string'||found.revision===null)return failed('refused');
  if(found.body===body)return saved(id,found.revision,body);
  if(note.sent.includes(found.body)){patch(id,{revision:found.revision,base:found.body,sent:[],save:null});return save(id);}
  patch(id,{save:'changed',sent:[],newer:found});
 }
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,refresh,
  open(id:string,title:string){if(get(id))return;put(id,{title,added:null,read:'loading',revision:null,base:'',body:'',sent:[],newer:null,save:null});void load(id);},
  // The note typed with an item that was just saved. Blank text asks the server nothing. Without an answer the note stays open here, like any other, and is sent again only when asked.
  add(id:string,title:string,typed:string){const body=typed.trim()?noteContent(typed)?.body:undefined;if(body===undefined)return;put(id,{title,added:'sending',read:'ready',revision:null,base:'',body,sent:[],newer:null,save:null});void save(id).then(()=>patch(id,{added:'waiting'}));},
  reload(id:string){if(get(id)?.read==='failed'||get(id)?.read==='unavailable'){patch(id,{read:'loading'});void load(id);}},
  change(id:string,body:string){const note=get(id);if(note?.read==='ready'&&note.save!=='saving')patch(id,{body,save:note.newer?note.save:null});},
  save:(id:string)=>{void save(id);},
  keepMine(id:string){const newer=get(id)?.newer;if(newer){patch(id,{revision:newer.revision,base:newer.body,newer:null,save:null});void save(id);}},
  takeNewer(id:string){const newer=get(id)?.newer;if(newer){patch(id,{...newer,added:null,base:newer.body,sent:[],newer:null,save:null});mark(id,newer.body);}},
  close(id:string){if(get(id)?.save!=='saving')put(id,null);},
  retire(){indexing?.abort();indexing=null;for(const [id,note] of store.getSnapshot().open)if(!unsaved(note))put(id,null);}
 });
}
