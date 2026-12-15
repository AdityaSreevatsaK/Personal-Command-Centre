// Preview only: reuse the published pure planner, never the real transport.
import {create,mutate,goalProgress,type Item,type Kind,type Priority,type Result,type Plan} from '../../../../api/src/modules/productivity/domain';

export type {Item,Kind,Priority};
export const DEMO_DAY='2026-12-15';
const context=Object.freeze({ownerScope:'preview-owner',recipientScope:'preview-recipient',now:DEMO_DAY+'T12:00:00.000Z'});
export type Form={title:string;day:string;priority:Priority;category:string};
export type Ref=Pick<Item,'id'|'revision'>;
export type Note=Readonly<{id:string;body:string}>;
export type Snapshot=Readonly<{items:readonly Item[];notes:readonly Note[]}>;
export type Feedback={ok:boolean;message:string};
export type Filter={kind:Kind;query:string;status:'all'|'open'|'complete'|'deleted';priority:'all'|Priority;category:string;sort:'due'|'priority'|'title'};
export const emptyForm=():Form=>({title:'',day:'',priority:'normal',category:''});
export const formFor=(i:Item):Form=>({title:i.title,day:i.due?.slice(0,10)??'',priority:i.priority,category:i.category??''});
const good=(message:string):Feedback=>({ok:true,message});
const bad=(message:string):Feedback=>({ok:false,message});
const errors:Record<string,string>={INVALID_INPUT:'Enter a valid title, date and category.',CONFLICT:'Nothing changed. Edit a field or choose another action.',PRECONDITION_FAILED:'This item changed. Open Edit again to use its latest version.',NOT_FOUND:'This item is no longer available.'};
const failure=(r:Extract<Result<Plan>,{ok:false}>):Feedback=>bad(errors[r.code]??'Change unavailable in this preview.');
const freezeItem=(i:Item):Item=>Object.freeze({...i,milestones:Object.freeze(i.milestones.map(m=>Object.freeze({...m})))});
const frozen=(items:readonly Item[],notes:readonly Note[]):Snapshot=>Object.freeze({items:Object.freeze([...items]),notes:Object.freeze([...notes])});
function fields(f:Form){
 // The preview displays calendar days, not real reminder instants. Midnight UTC
 // is a fixture-only canonical representation for the existing pure domain.
 return {title:f.title.trim(),due:f.day?f.day+'T00:00:00.000Z':null,priority:f.priority,category:f.category.trim()||null};
}
function seed():Snapshot{
 const items:Item[]=[];
 const add=(id:string,kind:Kind,title:string,day:string,priority:Priority,category:string,complete=false,milestones:readonly {id:string;title:string;done:boolean}[]=[]):void=>{
  const p=create(context,id,{kind,...fields({title,day,priority,category})});
  if(!p.ok)throw Error('Invalid preview fixture');
  let i=p.data.item;
  for(const m of milestones){const n=mutate(context,i,i.revision,{op:'milestone',...m},null);if(!n.ok)throw Error('Invalid milestone fixture');i=n.data.item;}
  if(complete){const n=mutate(context,i,i.revision,{op:'complete'},null);if(!n.ok)throw Error('Invalid completion fixture');i=n.data.item;}
  items.push(freezeItem(i));
 };
 add('task-1','task','Review the project brief','2026-12-14','high','Work');
 add('task-2','task','Plan next week','2026-12-15','normal','Planning');
 add('task-3','task','Organise reading list','2026-12-18','low','Personal');
 add('task-4','task','Clear the example inbox','2026-12-15','normal','Work',true);
 add('goal-1','goal','Build a consistent reading habit','2026-12-31','normal','Personal',false,[{id:'m-1',title:'Choose three books',done:true},{id:'m-2',title:'Set a reading routine',done:true},{id:'m-3',title:'Finish the first book',done:false}]);
 add('goal-2','goal','Complete a sample portfolio','2027-01-10','high','Work',false,[{id:'m-4',title:'Outline the project',done:true},{id:'m-5',title:'Prepare example screenshots',done:false},{id:'m-6',title:'Review the final draft',done:false}]);
 return frozen(items,[Object.freeze({id:'note-1',body:'Example idea: reserve a short weekly review to update goals and organise next actions.'})]);
}
export function selectItems(s:Snapshot,f:Filter):Item[]{
 const query=f.query.trim().toLowerCase(),rank={high:0,normal:1,low:2};
 return s.items.filter(i=>i.kind===f.kind&&(f.status==='deleted'?i.deleted:!i.deleted&&(f.status==='all'||i.status===f.status))&&(f.priority==='all'||i.priority===f.priority)&&(!f.category||i.category===f.category)&&(!query||[i.title,i.category??'',...i.milestones.map(m=>m.title)].some(v=>v.toLowerCase().includes(query)))).sort((a,b)=>{
  const byDue=(a.due??'9999').localeCompare(b.due??'9999'),byPriority=rank[a.priority]-rank[b.priority];
  return (f.sort==='due'?byDue||byPriority:f.sort==='priority'?byPriority||byDue:a.title.localeCompare(b.title))||a.id.localeCompare(b.id);
 });
}
export function summary(s:Snapshot){
 const active=s.items.filter(i=>!i.deleted),tasks=active.filter(i=>i.kind==='task'),goals=active.filter(i=>i.kind==='goal');
 return {open:tasks.filter(i=>i.status==='open').length,completed:tasks.filter(i=>i.status==='complete').length,due:tasks.filter(i=>i.status==='open'&&i.due&&i.due.slice(0,10)<=DEMO_DAY).length,goals:goals.filter(i=>i.status==='open').length};
}
export function progress(i:Item){const r=goalProgress(context,i);return r.ok?r.data:null;}
export function deadline(i:Item):string{
 if(!i.due)return 'No deadline';
 const day=i.due.slice(0,10);
 return i.status==='open'&&day<DEMO_DAY?'Overdue · '+day:i.status==='open'&&day===DEMO_DAY?'Due today · '+day:day;
}
export interface PreviewProductivityPort{
 getSnapshot:()=>Snapshot;
 subscribe:(fn:()=>void)=>()=>void;
 save:(kind:Kind,form:Form,ref?:Ref)=>Feedback;
 change:(ref:Ref,op:'complete'|'reopen'|'delete'|'restore')=>Feedback;
 milestone:(ref:Ref,m:{id:string;title:string;done:boolean})=>Feedback;
 addMilestone:(ref:Ref,title:string)=>Feedback;
 saveNote:(body:string,id?:string)=>Feedback;
 deleteNote:(id:string)=>Feedback;
 reset:()=>Feedback;
}
export function createPreviewStore():PreviewProductivityPort{
 let state=seed(),serial=100;
 const listeners=new Set<()=>void>();
 const publish=(s:Snapshot)=>{state=s;for(const fn of listeners)fn();};
 const id=(prefix:string)=>prefix+'-'+(++serial);
 const apply=(ref:Ref,command:unknown,message:string):Feedback=>{
  const item=state.items.find(i=>i.id===ref.id);
  const r=mutate(context,item??null,ref.revision,command,null);
  if(!r.ok)return failure(r);
  publish(frozen(state.items.map(i=>i.id===ref.id?freezeItem(r.data.item):i),state.notes));return good(message);
 };
 return {
  getSnapshot:()=>state,
  subscribe:fn=>{listeners.add(fn);return()=>{listeners.delete(fn);};},
  save:(kind,form,ref)=>{
   if(ref){const item=state.items.find(i=>i.id===ref.id);if(item?.kind!==kind)return bad('Choose the correct item type.');return apply(ref,{op:'edit',...fields(form)},'Changes saved.');}
   if(state.items.length>=100)return bad('Preview item limit reached. Reset sample data to start again.');
   const r=create(context,id(kind),{kind,...fields(form)});
   if(!r.ok)return failure(r);
   publish(frozen([...state.items,freezeItem(r.data.item)],state.notes));return good(kind==='task'?'Task created.':'Goal created.');
  },
  change:(ref,op)=>apply(ref,{op},({complete:'Marked complete.',reopen:'Reopened.',delete:'Moved to trash. Restore it from Trash.',restore:'Item restored.'})[op]),
  milestone:(ref,m)=>apply(ref,{op:'milestone',...m},'Milestone updated.'),
  addMilestone:(ref,title)=>apply(ref,{op:'milestone',id:id('milestone'),title,done:false},'Milestone added.'),
  saveNote:(body,idToEdit)=>{
   const text=body.trim();if(!text||text.length>1000)return bad('Enter a note of 1–1,000 characters.');
   if(idToEdit&&!state.notes.some(n=>n.id===idToEdit))return bad('Note not found.');
   if(!idToEdit&&state.notes.length>=50)return bad('Preview note limit reached.');
   const n=Object.freeze({id:idToEdit??id('note'),body:text});
   publish(frozen(state.items,idToEdit?state.notes.map(v=>v.id===idToEdit?n:v):[n,...state.notes]));return good(idToEdit?'Note updated.':'Note captured.');
  },
  deleteNote:(noteId)=>{if(!state.notes.some(n=>n.id===noteId))return bad('Note not found.');publish(frozen(state.items,state.notes.filter(n=>n.id!==noteId)));return good('Note removed from this demo.');},
  reset:()=>{serial=100;publish(seed());return good('Sample workspace reset.');}
 };
}
