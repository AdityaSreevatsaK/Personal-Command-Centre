import {decodeLibraryPage,decodeLibraryStamp,libraryContent,libraryPath,type LibraryContent,type LibraryItem,type LibraryKind,type LibraryPage,type LibraryStamp} from '../../../../../packages/shared-core/private-library';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createResilientRead,createStore,type ResilientRead,type Store} from '../workspace/resilient-read';
import {showToast} from '../../core/toast-store';
export type LibraryView=Readonly<{available:boolean;items:readonly LibraryItem[]}>;
export type OpenItem=LibraryItem&Readonly<{content:LibraryContent}>;
// What is typed. Tags stay as text until they are saved.
export type DraftFields=Readonly<{title:string;body:string;tags:string;pinned:boolean}>;
export type Draft=Readonly<{id:string;revision:number|null;base:DraftFields;fields:DraftFields}>;
type Operation='save'|'pin'|'delete';
// refused: not saved, or (after a check) possibly saved and since replaced.
// unreached: not sent, because the server could not be reached.
// changed: another edit came first. unconfirmed: it was sent and no answer came
// back, so only a check by its original key may follow.
export type LibraryWrite=Readonly<{operation:Operation;phase:'sending'|'refused'|'unreached'|'changed'|'full'|'unconfirmed'|'checking';title:string;checked:boolean}>;
export type LibraryEditing=Readonly<{openId:string|null;draft:Draft|null;write:LibraryWrite|null}>;
type Command=Readonly<{operation:Operation;id:string;key:string;expected:number|null;content:LibraryContent|null;title:string}>;
export type Library=Readonly<{kind:LibraryKind;reading:ResilientRead<LibraryView>;editing:Store<LibraryEditing>;open:(id:string|null)=>void;create:()=>void;edit:(item:OpenItem)=>void;change:(fields:Partial<DraftFields>)=>void;discard:()=>void;save:()=>void;saveAsNew:()=>void;pin:(item:OpenItem)=>void;remove:(item:OpenItem)=>void;check:()=>void}>;
const WRITE_TIMEOUT=20000,MAX_PAGES=100;
// The server does not begin a write whose first check took over ten seconds, and
// gives up on it eight seconds after that check. Once this has passed, a check
// that finds nothing means the write will not happen later. It may still have
// been saved and then replaced: only the latest write key is kept.
export const SETTLED_MS=30000;
const blank:DraftFields=Object.freeze({title:'',body:'',tags:'',pinned:false});
export const untitled=(kind:LibraryKind)=>kind==='note'?'Untitled note':'Untitled prompt';
export const draftDirty=({base,fields}:Draft)=>base.title!==fields.title||base.body!==fields.body||base.tags!==fields.tags||base.pinned!==fields.pinned;
export const isOpen=(item:LibraryItem):item is OpenItem=>item.content!==null;
export function draftContent(fields:DraftFields):LibraryContent|null{
 const tags:string[]=[];
 for(const raw of fields.tags.split(',')){const tag=raw.replace(/\s+/g,' ').trim();if(tag&&!tags.some(t=>t.toLowerCase()===tag.toLowerCase()))tags.push(tag);}
 return libraryContent({title:fields.title.replace(/[\x00-\x1f\x7f]+/g,' ').trim(),body:fields.body.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,''),tags,pinned:fields.pinned});
}
// Search runs here, on text already decrypted for this signed-in page.
export function findItems(items:readonly LibraryItem[],query:string,tag:string|null):readonly OpenItem[]{
 const words=query.toLowerCase().split(/\s+/).filter(Boolean);
 return items.filter(isOpen).filter(({content})=>{
  if(tag!==null&&!content.tags.includes(tag))return false;
  const text=[content.title,content.body,...content.tags].join('\n').toLowerCase();return words.every(word=>text.includes(word));
 }).sort((a,b)=>Number(b.content.pinned)-Number(a.content.pinned)||(a.updatedAt<b.updatedAt?1:a.updatedAt>b.updatedAt?-1:a.id<b.id?-1:1));
}
export function allTags(items:readonly LibraryItem[]):readonly string[]{
 const counts=new Map<string,number>();for(const {content} of items)for(const tag of content?.tags??[])counts.set(tag,(counts.get(tag)??0)+1);
 return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([tag])=>tag);
}
// One per session and page. Text and drafts live only in this object, so they
// survive moving between pages and end with the session. Nothing is stored.
export function createLibrary(session:FeatureSession,instanceKey:string,kind:LibraryKind,transport:typeof fetch=fetch,clock:()=>number=Date.now):Library{
 const path=libraryPath(kind),current=()=>session.canAccess(instanceKey,'notes');
 const read=featureTransport(session,instanceKey,'notes',p=>p===path||p.startsWith(path+'?cursor='),transport);
 const reading=createResilientRead<LibraryView>(async signal=>{
  const items:LibraryItem[]=[];let after:string|null=null;
  for(let n=0;n<MAX_PAGES;n++){
   const page:LibraryPage|null=decodeLibraryPage(await readData(read,path+(after===null?'':'?cursor='+after),signal),after);
   if(!page||signal.aborted||!current())throw new ReadError('failed');
   if(!page.available)return {available:false,items:[]};
   items.push(...page.items);after=page.nextCursor;if(after===null)return {available:true,items};
  }
  throw new ReadError('failed');
 },current);
 const editing=createStore<LibraryEditing>({openId:null,draft:null,write:null});
 let pending:(Command&{sentAt:number})|null=null,held=false;
 const warn=(event:BeforeUnloadEvent)=>{if(current())event.preventDefault();};
 function set(change:Partial<LibraryEditing>){
  editing.set({...editing.getSnapshot(),...change});
  // Closing the tab is the one way to lose unsaved text, so the browser asks first.
  const {draft}=editing.getSnapshot(),hold=pending!==null||draft!==null&&draftDirty(draft);
  if(hold!==held&&typeof window!=='undefined'){held=hold;if(hold)window.addEventListener('beforeunload',warn);else window.removeEventListener('beforeunload',warn);}
 }
 const busy=()=>pending!==null;
 const phase=(command:Command,next:LibraryWrite['phase'],checked=false)=>set({write:{operation:command.operation,phase:next,title:command.title,checked}});
 function saved({operation,id,content}:Command,stamp:LibraryStamp){
  pending=null;
  const view=reading.getSnapshot().data;
  if(view)reading.accept({...view,items:[...view.items.filter(item=>item.id!==id),...(content?[{...stamp,content}]:[])]});
  set({write:null,...(operation==='save'?{draft:null,openId:id}:operation==='delete'?{openId:null}:{})});
  showToast(operation==='delete'?'Deleted.':'Saved.');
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
  if(busy()||!current())return;
  pending={...command,sentAt:clock()};phase(command,'sending');let sent=false;
  const {id,key,expected,content}=command,end=(next:'refused'|'unreached'|'changed'|'full')=>{pending=null;phase(command,next);if(next==='changed')reading.load();};
  try{
   const headers={'Idempotency-Key':key,...(expected===null?{}:{'If-Match':'"'+expected+'"'})};
   const r=await request(expected===null?path:libraryPath(kind,id),expected===null?'POST':content?'PATCH':'DELETE',headers,expected===null?{id,content}:content?{content}:undefined,()=>{sent=true;pending={...command,sentAt:clock()};});
   if(r.status===412)return end('changed');if(r.status===409)return end('full');if(r.status>=400&&r.status<500)return end('refused');
   const stamp=r.ok?decodeLibraryStamp(await data(r)):null;
   if(stamp?.id!==id||stamp.revision!==(expected??0)+1)throw new ReadError('failed');
   if(current())saved(command,stamp);
  }catch(error){if(sent)phase(command,'unconfirmed');else end(noAnswer(error)?'unreached':'refused');}
 }
 async function check(){
  const command=pending;if(!command||editing.getSnapshot().write?.phase!=='unconfirmed')return;
  // Known before the check: a write can still arrive while the answer is on its way back.
  const tooLate=clock()-command.sentAt>=SETTLED_MS;phase(command,'checking');
  try{
   const x=await data(await request(libraryPath(kind,'reconcile'),'POST',{'Idempotency-Key':command.key},{id:command.id},()=>{}));
   if(!object(x)||!Object.hasOwn(x,'saved'))throw new ReadError('failed');
   const stamp=x.saved===null?null:decodeLibraryStamp(x.saved);
   if(stamp?.id===command.id&&stamp.revision===(command.expected??0)+1)return saved(command,stamp);
   if(x.saved!==null)throw new ReadError('failed');
   if(tooLate){pending=null;phase(command,'refused',true);return;}
  }catch{/* still unconfirmed */}
  phase(command,'unconfirmed',true);
 }
 const start=(draft:Draft)=>{if(!busy())set({draft,write:null});};
 const name=(content:LibraryContent)=>content.title||untitled(kind);
 function save(){
  const {draft}=editing.getSnapshot(),content=draft&&draftContent(draft.fields);if(!draft||!content)return;
  void send({operation:'save',id:draft.id,key:crypto.randomUUID(),expected:draft.revision,content,title:name(content)});
 }
 const act=(operation:'pin'|'delete',item:OpenItem)=>{if(editing.getSnapshot().draft)return;void send({operation,id:item.id,key:crypto.randomUUID(),expected:item.revision,content:operation==='pin'?{...item.content,pinned:!item.content.pinned}:null,title:name(item.content)});};
 return Object.freeze({kind,reading,editing:Object.freeze({getSnapshot:editing.getSnapshot,subscribe:editing.subscribe}),save,
  open:(openId:string|null)=>{if(!editing.getSnapshot().draft)set({openId,...(busy()?{}:{write:null})});},
  create:()=>start({id:crypto.randomUUID(),revision:null,base:blank,fields:blank}),
  edit:({id,revision,content}:OpenItem)=>{const fields={...content,tags:content.tags.join(', ')};start({id,revision,base:fields,fields});},
  change:(fields:Partial<DraftFields>)=>{const {draft}=editing.getSnapshot();if(draft&&!busy())set({draft:{...draft,fields:{...draft.fields,...fields}}});},
  discard:()=>{if(!busy())set({draft:null,write:null});},
  // After a conflict the typed text can be kept beside the newer version.
  saveAsNew:()=>{const {draft}=editing.getSnapshot();if(!draft||busy())return;set({draft:{...draft,id:crypto.randomUUID(),revision:null}});save();},
  pin:(item:OpenItem)=>act('pin',item),remove:(item:OpenItem)=>act('delete',item),check:()=>{void check();}
 });
}
