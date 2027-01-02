// Shared descriptive operation IDs, canonical paths and runtime wire contract.
// Existing REST paths remain supported. No alias adds new authority.
import {isUtcInstant} from './contracts';
import {CONTROLLER_OPERATIONS} from './controller-routes';
import {parseSeries} from './recurrence';
export const workspaceOperations=CONTROLLER_OPERATIONS;

type Item=Readonly<{id:string;kind:'task'|'goal';title:string;due:string|null;priority:'low'|'normal'|'high';status:'open'|'complete';deleted:boolean;milestones:readonly Readonly<{id:string;title:string;done:boolean}>[];repeat?:string}>;
export const DAILY_PRIORITIES_PATH=workspaceOperations.getDailyPriorities.path;
export const DAILY_PRIORITIES_LIMIT=4;
export const DAILY_PRIORITIES_HORIZON=7;
// Finished tasks stay on the homepage for the rest of the day, so more of them are listed.
export const DAILY_DONE_LIMIT=20;
// Which form of the reply a page can read. Without this header the first is sent, and the
// second adds revisions and the tasks finished today, for a tab opened before a release.
// The third lists every item due within the horizon instead of the first few. An older
// server answers with an earlier form, and this decoder still accepts all three.
export const DAILY_PRIORITIES_FORM='X-PCC-Daily-Priorities';
export type DailyForm=1|2|3;
export const dailyForm=(asked:string|null):DailyForm=>asked==='3'?3:asked==='2'?2:1;
// The most records the scan below accepts, so the third form never cuts a group short.
const DAILY_RECORDS_LIMIT=400;
// The most first steps a page accepts, from when only goals had them: the first ones due are kept.
const DAILY_STEPS_LIMIT=200;
const DAY=86400000,IST=330*60000;
type PriorityRecord=Pick<Item,'id'|'kind'|'title'|'due'|'priority'|'status'|'deleted'|'milestones'|'repeat'>&Readonly<{revision?:number;updatedAt?:string}>;
// The revision is what a tick may change: the server refuses it once the record has moved on.
export type DeadlinePriority=Readonly<{id:string;kind:'task'|'goal';title:string;due:string;priority:Item['priority'];repeat?:string;revision?:number}>;
export type DoneTask=Readonly<{id:string;kind:'task';title:string;due:string|null;priority:Item['priority'];revision:number;doneAt:string}>;
// The first unfinished milestone of a goal or of a task's checklist. The `goal` names are older than the second.
export type MilestonePriority=Readonly<{goalId:string;goalTitle:string;goalDue:string;milestoneId:string;title:string;remaining:number}>;
export type PriorityGroup<T>=Readonly<{total:number;items:readonly T[]}>;
export type DailyPriorities=Readonly<{mode:`daily-priorities-v${DailyForm}`;observedAt:string;horizonDays:7;overdue:PriorityGroup<DeadlinePriority>;today:PriorityGroup<DeadlinePriority>;upcoming:PriorityGroup<DeadlinePriority>;milestones:PriorityGroup<MilestonePriority>;
 // From the second form on: how many overdue items are from before today, and the tasks finished today.
 carried?:number;done?:PriorityGroup<DoneTask>}>;
const dateIndex=(ms:number)=>Math.floor((ms+IST)/DAY);
export const beforeToday=(due:string,now:number)=>dateIndex(Date.parse(due))<dateIndex(now);
// The current due-reminder view and homepage use the same IST day and
// strict instant comparison. Today excludes already-overdue items.
export function classifyDeadline(due:string,now:number):'overdue'|'today'|'upcoming'|'later'{
 const instant=Date.parse(due),offset=dateIndex(instant)-dateIndex(now);
 if(instant<now)return 'overdue';
 if(offset===0)return 'today';
 return offset<=DAILY_PRIORITIES_HORIZON?'upcoming':'later';
}
export const comparePriorities=(a:DeadlinePriority,b:DeadlinePriority)=>a.due<b.due?-1:a.due>b.due?1:a.priority!==b.priority?({high:0,normal:1,low:2}[a.priority]-{high:0,normal:1,low:2}[b.priority]):a.kind<b.kind?-1:a.kind>b.kind?1:a.id<b.id?-1:a.id>b.id?1:0;
const group=<T>(items:readonly T[],limit:number):PriorityGroup<T>=>({total:items.length,items:items.slice(0,limit)});
// Input is the existing canonical, complete bounded ordinary-record scan.
// No independent retention claim, new data source, write or scheduler.
export function projectDailyPriorities(items:readonly PriorityRecord[],now:number,form:DailyForm=1):DailyPriorities{
 const ticks=form>1,limit=form===3?DAILY_RECORDS_LIMIT:DAILY_PRIORITIES_LIMIT;
 if(!Number.isSafeInteger(now)||now<0||items.length>DAILY_RECORDS_LIMIT)throw Error('UNAVAILABLE');
 const overdue:DeadlinePriority[]=[],today:DeadlinePriority[]=[],upcoming:DeadlinePriority[]=[];
 const milestones:{record:DeadlinePriority;milestone:MilestonePriority}[]=[];
 const done:DoneTask[]=[];
 for(const item of items){
  if(ticks&&!revision(item.revision))throw Error('UNAVAILABLE');
  // No completion time is stored, so a finished task last changed today counts as finished today.
  if(ticks&&!item.deleted&&item.status==='complete'&&item.kind==='task'&&isUtcInstant(item.updatedAt)&&dateIndex(Date.parse(item.updatedAt))===dateIndex(now))done.push({id:item.id,kind:'task',title:item.title,due:item.due,priority:item.priority,revision:item.revision!,doneAt:item.updatedAt});
  if(item.deleted||item.status!=='open'||item.due===null)continue;
  if(!Number.isFinite(Date.parse(item.due)))throw Error('UNAVAILABLE');
  const bucket=classifyDeadline(item.due,now),record={id:item.id,kind:item.kind,title:item.title,due:item.due,priority:item.priority,...(item.repeat?{repeat:item.repeat}:{}),...(ticks?{revision:item.revision!}:{})};
  if(bucket==='overdue')overdue.push(record);else if(bucket==='today')today.push(record);else if(bucket==='upcoming')upcoming.push(record);
  // Milestones have no own dates: choose the first unfinished milestone
  // in stored order for each goal or task due within the next seven IST days,
  // including overdue ones. Never fabricate a milestone deadline.
  if(bucket!=='later'){
   const remaining=item.milestones.filter(m=>!m.done),next=remaining[0];
   if(next)milestones.push({record,milestone:{goalId:item.id,goalTitle:item.title,goalDue:item.due,milestoneId:next.id,title:next.title,remaining:remaining.length}});
  }
 }
 const latest=(a:DoneTask,b:DoneTask)=>a.doneAt>b.doneAt?-1:a.doneAt<b.doneAt?1:a.id<b.id?-1:1;
 return {mode:`daily-priorities-v${form}`,observedAt:new Date(now).toISOString(),horizonDays:7,overdue:group(overdue.sort(comparePriorities),limit),today:group(today.sort(comparePriorities),limit),upcoming:group(upcoming.sort(comparePriorities),limit),milestones:group(milestones.sort((a,b)=>comparePriorities(a.record,b.record)).slice(0,DAILY_STEPS_LIMIT).map(x=>x.milestone),limit),...(ticks?{carried:overdue.filter(x=>beforeToday(x.due,now)).length,done:group(done.sort(latest),DAILY_DONE_LIMIT)}:{})};
}

export function indiaDateKey(ms:number){return new Date(ms+330*60000).toISOString().slice(0,10);}
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const title=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
const count=(x:unknown,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=max;
const revision=(x:unknown):x is number=>count(x,Number.MAX_SAFE_INTEGER)&&x>0;
const keys=(x:Record<string,unknown>,names:readonly string[])=>Object.keys(x).length===names.length&&names.every(k=>Object.hasOwn(x,k));
function isPriorityGroup<T>(x:unknown,max:number,valid:(row:unknown)=>row is T,limit:number):x is PriorityGroup<T>{return record(x)&&keys(x,['total','items'])&&count(x.total,max)&&Array.isArray(x.items)&&x.items.length===Math.min(x.total,limit)&&x.items.every(valid);}
export function decodeDailyPriorities(x:unknown):DailyPriorities|null{
 if(!record(x))return null;
 const form=([1,2,3] as const).find(n=>x.mode===`daily-priorities-v${n}`);if(!form)return null;
 const ticks=form>1,limit=form===3?DAILY_RECORDS_LIMIT:DAILY_PRIORITIES_LIMIT;
 if(!keys(x,['mode','observedAt','horizonDays','overdue','today','upcoming','milestones',...(ticks?['carried','done']:[])])||!isUtcInstant(x.observedAt)||x.horizonDays!==DAILY_PRIORITIES_HORIZON)return null;
 const now=Date.parse(x.observedAt);
 const deadline=(bucket:'overdue'|'today'|'upcoming')=>(row:unknown):row is DeadlinePriority=>record(row)&&keys(row,['id','kind','title','due','priority',...(ticks?['revision']:[]),...(Object.hasOwn(row,'repeat')?['repeat']:[])])&&(!ticks||revision(row.revision))&&(!Object.hasOwn(row,'repeat')||row.kind==='task'&&parseSeries(row.repeat)!==null)&&opaque(row.id)&&(row.kind==='task'||row.kind==='goal')&&title(row.title)&&isUtcInstant(row.due)&&classifyDeadline(row.due,now)===bucket&&(row.priority==='high'||row.priority==='normal'||row.priority==='low');
 const finished=(row:unknown):row is DoneTask=>record(row)&&keys(row,['id','kind','title','due','priority','revision','doneAt'])&&opaque(row.id)&&row.kind==='task'&&title(row.title)&&(row.due===null||isUtcInstant(row.due))&&(row.priority==='high'||row.priority==='normal'||row.priority==='low')&&revision(row.revision)&&isUtcInstant(row.doneAt)&&dateIndex(Date.parse(row.doneAt))===dateIndex(now);
 const milestone=(row:unknown):row is MilestonePriority=>record(row)&&keys(row,['goalId','goalTitle','goalDue','milestoneId','title','remaining'])&&opaque(row.goalId)&&title(row.goalTitle)&&isUtcInstant(row.goalDue)&&classifyDeadline(row.goalDue,now)!=='later'&&opaque(row.milestoneId)&&title(row.title)&&count(row.remaining,50)&&row.remaining>0;
 if(!isPriorityGroup(x.overdue,400,deadline('overdue'),limit)||!isPriorityGroup(x.today,400,deadline('today'),limit)||!isPriorityGroup(x.upcoming,400,deadline('upcoming'),limit)||!isPriorityGroup(x.milestones,DAILY_STEPS_LIMIT,milestone,limit))return null;
 const {carried,done}=x;
 if(ticks&&(!count(carried,x.overdue.total)||!isPriorityGroup(done,400,finished,DAILY_DONE_LIMIT)))return null;
 const entries=[...x.overdue.items,...x.today.items,...x.upcoming.items,...(ticks?(done as PriorityGroup<DoneTask>).items:[])],identities=entries.map(r=>r.kind+':'+r.id);
 if(x.overdue.total+x.today.total+x.upcoming.total>400||new Set(identities).size!==identities.length||new Set(x.milestones.items.map(m=>m.goalId)).size!==x.milestones.items.length)return null;
 return {mode:`daily-priorities-v${form}`,observedAt:x.observedAt,horizonDays:7,overdue:x.overdue,today:x.today,upcoming:x.upcoming,milestones:x.milestones,...(ticks?{carried:carried as number,done:done as PriorityGroup<DoneTask>}:{})};
}
