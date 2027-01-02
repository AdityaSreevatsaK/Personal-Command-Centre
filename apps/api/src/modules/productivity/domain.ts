import { isUtcInstant, occurrenceKey, type DeliveryState, type ErrorCode, type OccurrenceIdentity } from '../../../../../packages/shared-core/contracts';
import { nextDue, parseSeries, ruleOf, seriesFor } from '../../../../../packages/shared-core/recurrence';

export type Kind = 'task' | 'goal';
export type Priority = 'low' | 'normal' | 'high';
export type Milestone = Readonly<{id:string; title:string; done:boolean}>;
export type Item = Readonly<{ownerScope:string; id:string; kind:Kind; title:string; due:string|null; priority:Priority; category:string|null; status:'open'|'complete'; deleted:boolean; revision:number; createdAt:string; updatedAt:string; generation:number|null; milestones:readonly Milestone[]; repeat?:string}>;
// Only an open task with a due date repeats; the key is absent otherwise.
export const validRepeat=(r:Readonly<Record<string,unknown>>):boolean=>!Object.hasOwn(r,'repeat')||r.kind==='task'&&r.status==='open'&&r.due!==null&&parseSeries(r.repeat)!==null;
export type Occurrence = Readonly<{identity:OccurrenceIdentity; scheduledForUtc:string; sourceRevision:number; state:DeliveryState}>;
export type Intent = Readonly<{identity:OccurrenceIdentity; scheduledForUtc:string; sourceRevision:number; safeTitle:string}>;
export type Effect = Readonly<{key:string; action:'cancel_pending'|'invalidate_claim'|'revalidate'; expectedState:DeliveryState; expectedSourceRevision:number}>;
export type Plan = Readonly<{item:Item; expectedRevision:number|null; event:{type:string; sourceId:string; sourceRevision:number; occurredAtUtc:string; safeLabel:string}; effects:readonly Effect[]; intent:Intent|null}>;
export type Result<T> = {ok:true;data:T}|{ok:false;code:ErrorCode};
export type Context = Readonly<{ownerScope:string; recipientScope:string; now:string}>; // server-derived only
const bad = (code:ErrorCode):Result<never> => ({ok:false,code});
const ok = <T>(data:T):Result<T> => ({ok:true,data});
const id = (v:unknown):v is string => typeof v==='string' && v.length>=1 && v.length<=128 && !/[^A-Za-z0-9_-]/.test(v);
const str = (v:unknown,max:number):v is string => typeof v==='string' && v.trim().length>0 && v.length<=max && !/[\x00-\x1f\x7f]/.test(v);
const due = (v:unknown):v is string|null => v===null||isUtcInstant(v);
const priority = (v:unknown):v is Priority => v==='low'||v==='normal'||v==='high';
const category = (v:unknown):v is string|null => v===null||str(v,64);
const kind = (v:unknown):v is Kind => v==='task'||v==='goal';
const integer = (v:unknown):v is number => typeof v==='number'&&Number.isSafeInteger(v)&&v>=1;
const fields = (o:Record<string,unknown>, names:string[]) => Object.keys(o).length===names.length&&names.every(k=>Object.hasOwn(o,k));
const object = (x:unknown):x is Record<string,unknown> => x!==null&&typeof x==='object'&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
// The checklist of a new item, in one key order so that a digest of it does not depend on the
// order sent. Null when it breaks a rule of the `milestone` command, or is already ticked.
export function newChecklist(v:unknown):Milestone[]|null {
 if(!Array.isArray(v)||v.length>50)return null;
 const list:Milestone[]=[];
 for(const m of v){if(!object(m)||!fields(m,['id','title','done'])||!id(m.id)||!str(m.title,200)||m.done!==false)return null;list.push({id:m.id,title:m.title.trim(),done:false});}
 return new Set(list.map(m=>m.id)).size===list.length?list:null;
}
const validContext = (c:Context) => id(c.ownerScope)&&id(c.recipientScope)&&isUtcInstant(c.now);
function identity(c:Context,item:Item,generation:number):OccurrenceIdentity {
 return {ownerScope:c.ownerScope,recipientScope:c.recipientScope,domain:'productivity',type:item.kind,sourceId:item.id,ruleId:item.kind==='task'?'task.due':'goal.due',logicalOccurrenceId:'due',generation,channel:'in_app'};
}
function verifyOccurrence(c:Context,item:Item,occ:Occurrence|null):boolean {
 if(item.generation===null)return occ===null;
 if(!occ||!Number.isSafeInteger(item.generation)||item.generation<0||!isUtcInstant(occ.scheduledForUtc)||!integer(occ.sourceRevision)||occ.sourceRevision>item.revision||!['pending','claimed','accepted','delivered','failed','cancelled','uncertain'].includes(occ.state))return false;
 try{return occurrenceKey(occ.identity)===occurrenceKey(identity(c,item,item.generation))}catch{return false}
}
function effectsFor(item:Item,occ:Occurrence|null,reissue:boolean):Effect[] {
 if(!occ||!['pending','claimed'].includes(occ.state))return [];
 const obsolete=reissue||item.deleted||item.status!=='open'||item.due!==occ.scheduledForUtc;
 const action=obsolete?(occ.state==='pending'?'cancel_pending':'invalidate_claim'):'revalidate';
 return [{key:occurrenceKey(occ.identity),action,expectedState:occ.state,expectedSourceRevision:occ.sourceRevision}];
}
function makePlan(item:Item,expected:number|null,eventType:string,effects:Effect[],intent:Intent|null):Result<Plan>{
 return ok({item,expectedRevision:expected,event:{type:eventType,sourceId:item.id,sourceRevision:item.revision,occurredAtUtc:item.updatedAt,safeLabel:'Productivity item updated'},effects,intent});
}
// Pure mutation planner. Caller must authenticate and atomically CAS source, effects, event,
// receipt and epoch in the shared transaction; no scheduler or provider effect in this module.
export function create(c:Context,sourceId:string,command:unknown):Result<Plan>{
 if(!validContext(c)||!id(sourceId)||!object(command))return bad('INVALID_INPUT');
 const {repeat=null,milestones:requested=[],...base}=command,milestones=newChecklist(requested);
 if(!milestones||!fields(base,['kind','title','due','priority','category'])||!kind(command.kind)||!str(command.title,200)||!due(command.due)||!priority(command.priority)||!category(command.category))return bad('INVALID_INPUT');
 const item:Item={ownerScope:c.ownerScope,id:sourceId,kind:command.kind,title:command.title.trim(),due:command.due,priority:command.priority,category:command.category?.trim()??null,status:'open',deleted:false,revision:1,createdAt:c.now,updatedAt:c.now,generation:null,milestones};
 if(repeat===null)return makePlan(item,null,'create',[],null);
 const series=item.kind==='task'&&item.due!==null?seriesFor(repeat,item.due):null;
 return series?makePlan({...item,repeat:series},null,'create',[],null):bad('INVALID_INPUT');
}
// An absent repeat keeps the current schedule; null stops it.
function withRepeat(item:Item,current:Item,requested:unknown):Item|null {
 const {repeat:_previous,...plain}=item;
 const rule=requested===undefined?current.repeat&&ruleOf(current.repeat):requested;
 if(rule===undefined||rule===null)return plain;
 const series=item.kind==='task'&&item.status==='open'&&item.due!==null?seriesFor(rule,item.due,current):null;
 return series?{...plain,repeat:series}:null;
}
// Completing a repeating task moves the same record to its next date, so one
// revision check covers both and nothing can be created twice. It completes for
// good only once the schedule has ended. The next date starts with an unticked checklist;
// an item that stays completed keeps its ticks.
function completed(item:Item,now:string):Item {
 const {repeat,...plain}=item;
 const next=repeat&&item.due?nextDue(repeat,item.due,Date.parse(now)):null;
 return next?{...item,due:next,milestones:item.milestones.map(m=>({...m,done:false}))}:{...plain,status:'complete'};
}
export function mutate(c:Context,current:Item|null,expected:number|null,command:unknown,occ:Occurrence|null):Result<Plan>{
 if(!validContext(c))return bad('INVALID_INPUT');
 if(!current||current.ownerScope!==c.ownerScope)return bad('NOT_FOUND');
 if(expected===null)return bad('PRECONDITION_REQUIRED');
 if(!integer(expected))return bad('INVALID_INPUT');
 if(expected!==current.revision)return bad('PRECONDITION_FAILED');
 if(!integer(current.revision)||current.revision===Number.MAX_SAFE_INTEGER||!isUtcInstant(current.updatedAt)||c.now<current.updatedAt||!verifyOccurrence(c,current,occ))return bad('UNAVAILABLE');
 if(!object(command)||typeof command.op!=='string')return bad('INVALID_INPUT');
 if(current.deleted&&command.op!=='restore')return bad('NOT_FOUND');
 let item:Item={...current,revision:current.revision+1,updatedAt:c.now};let intent:Intent|null=null;
 switch(command.op){
  case 'edit': {
   const {repeat,...base}=command;
   if(!fields(base,['op','title','due','priority','category'])||!str(command.title,200)||!due(command.due)||!priority(command.priority)||!category(command.category))return bad('INVALID_INPUT');
   const next=withRepeat({...item,title:command.title.trim(),due:command.due,priority:command.priority,category:command.category?.trim()??null},current,repeat);
   if(!next)return bad('INVALID_INPUT');item=next;
   if(item.title===current.title&&item.due===current.due&&item.priority===current.priority&&item.category===current.category&&item.repeat===current.repeat)return bad('CONFLICT');break;
  }
  case 'complete':case 'reopen':
   if(!fields(command,['op']))return bad('INVALID_INPUT');
   if(current.status===(command.op==='complete'?'complete':'open'))return bad('CONFLICT');
   item=command.op==='complete'?completed(item,c.now):{...item,status:'open'};break;
  case 'delete':case 'restore':
   if(!fields(command,['op']))return bad('INVALID_INPUT');
   if(current.deleted===(command.op==='delete'))return bad('CONFLICT');
   item={...item,deleted:command.op==='delete'};break;
  case 'milestone': {
   if(!fields(command,['op','id','title','done'])||!id(command.id)||!str(command.title,200)||typeof command.done!=='boolean')return bad('INVALID_INPUT');
   const existing=current.milestones.find(m=>m.id===command.id);
   if(existing&&existing.title===command.title.trim()&&existing.done===command.done)return bad('CONFLICT');
   if(!existing&&current.milestones.length>=50)return bad('INVALID_INPUT');
   const next:Milestone={id:command.id,title:command.title.trim(),done:command.done};
   item={...item,milestones:existing?current.milestones.map(m=>m.id===next.id?next:m):[...current.milestones,next]};break;
  }
  case 'milestone-remove': {
   if(!fields(command,['op','id'])||!id(command.id))return bad('INVALID_INPUT');
   if(!current.milestones.some(m=>m.id===command.id))return bad('NOT_FOUND');
   item={...item,milestones:current.milestones.filter(m=>m.id!==command.id)};break;
  }
  case 'arm': {
   if(!fields(command,['op','confirmDuplicateRisk'])||typeof command.confirmDuplicateRisk!=='boolean'||current.status!=='open'||!current.due||current.due<c.now)return bad('INVALID_INPUT');
   // A claimed generation must settle or be reconciled before explicit reissue.
   if(occ?.state==='claimed')return bad('CONFLICT');
   // Conservative: every reissue requires explicit acknowledgement, even if last generation is cancelled.
   if(current.generation!==null&&!command.confirmDuplicateRisk)return bad('CONFLICT');
   const generation=current.generation===null?0:current.generation+1;
   if(!Number.isSafeInteger(generation))return bad('UNAVAILABLE');
   item={...item,generation};intent={identity:identity(c,item,generation),scheduledForUtc:current.due,sourceRevision:item.revision,safeTitle:'A scheduled item needs attention'};break;
  }
  default:return bad('INVALID_INPUT');
 }
 return makePlan(item,expected,command.op,effectsFor(item,occ,intent!==null),intent);
}
// Called at dispatch revalidation; caller owns fence and transport state/ack policy.
export function eligible(c:Context,item:Item|null,occ:Occurrence):boolean {
 return validContext(c)&&!!item&&item.ownerScope===c.ownerScope&&!item.deleted&&item.status==='open'&&verifyOccurrence(c,item,occ)&&item.due===occ.scheduledForUtc&&item.revision===occ.sourceRevision&&occ.scheduledForUtc<=c.now&&(occ.state==='pending'||occ.state==='claimed');
}
export function agenda(c:Context,items:readonly Item[],from:string,to:string,limit:number):Result<readonly {id:string;kind:Kind;due:string;revision:number;safeLabel:string}[]>{
 if(!validContext(c)||!isUtcInstant(from)||!isUtcInstant(to)||from>=to||Date.parse(to)-Date.parse(from)>31*86400000||!integer(limit)||limit>100||items.length>100)return bad('INVALID_INPUT');
 return ok(items.filter((r):r is Item&{due:string}=>r.ownerScope===c.ownerScope&&!r.deleted&&r.status==='open'&&isUtcInstant(r.due)&&r.due>=from&&r.due<to).sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:a.id<b.id?-1:a.id>b.id?1:a.kind<b.kind?-1:a.kind>b.kind?1:0).slice(0,limit).map(r=>({id:r.id,kind:r.kind,due:r.due,revision:r.revision,safeLabel:'Upcoming item'})));
}
export function goalProgress(c:Context,item:Item|null):Result<{methodology:'equal-count-v0';completed:number;total:number;percent:number|null}>{
 if(!validContext(c))return bad('INVALID_INPUT');
 if(!item||item.ownerScope!==c.ownerScope||item.deleted)return bad('NOT_FOUND');
 const total=item.milestones.length,completed=item.milestones.filter(m=>m.done).length;
 return ok({methodology:'equal-count-v0',completed,total,percent:total?100*completed/total:null});
}
