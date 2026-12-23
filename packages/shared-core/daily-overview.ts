// Shared descriptive operation IDs, canonical paths and runtime wire contract.
// Existing REST paths remain supported. No alias adds new authority.
import {isUtcInstant} from './contracts';
import {CONTROLLER_OPERATIONS} from './controller-routes';
export const workspaceOperations=CONTROLLER_OPERATIONS;

type Item=Readonly<{id:string;kind:'task'|'goal';title:string;due:string|null;priority:'low'|'normal'|'high';status:'open'|'complete';deleted:boolean;milestones:readonly Readonly<{id:string;title:string;done:boolean}>[]}>;
export const DAILY_PRIORITIES_PATH=workspaceOperations.getDailyPriorities.path;
export const DAILY_PRIORITIES_LIMIT=4;
export const DAILY_PRIORITIES_HORIZON=7;
const DAY=86400000,IST=330*60000;
type PriorityRecord=Pick<Item,'id'|'kind'|'title'|'due'|'priority'|'status'|'deleted'|'milestones'>&Readonly<{revision:number;category:string|null;updatedAt:string}>;
// The revision is what a tick on the homepage is allowed to change: the server
// refuses the write if the record has moved on since this summary.
export type DeadlinePriority=Readonly<{id:string;kind:'task'|'goal';title:string;due:string;priority:Item['priority'];revision:number}>;
export type DoneTask=Readonly<{id:string;title:string;due:string|null;revision:number}>;
export type GoalProgress=Readonly<{id:string;title:string;due:string|null;done:number;total:number}>;
export type Countdown=Readonly<{id:string;kind:'task'|'goal';title:string;due:string}>;
// An open task or goal in this category, with a date, is counted down to.
export const COUNTDOWN_CATEGORY='countdown';
export type MilestonePriority=Readonly<{goalId:string;goalTitle:string;goalDue:string;milestoneId:string;title:string;remaining:number}>;
export type PriorityGroup<T>=Readonly<{total:number;items:readonly T[]}>;
export type DailyPriorities=Readonly<{mode:'daily-priorities-v1';observedAt:string;horizonDays:7;overdue:PriorityGroup<DeadlinePriority>;today:PriorityGroup<DeadlinePriority>;upcoming:PriorityGroup<DeadlinePriority>;milestones:PriorityGroup<MilestonePriority>;done:PriorityGroup<DoneTask>;goals:PriorityGroup<GoalProgress>;countdowns:PriorityGroup<Countdown>}>;
const dateIndex=(ms:number)=>Math.floor((ms+IST)/DAY);
// The current due-reminder view and homepage use the same IST day and
// strict instant comparison. Today excludes already-overdue items.
export function classifyDeadline(due:string,now:number):'overdue'|'today'|'upcoming'|'later'{
 const instant=Date.parse(due),offset=dateIndex(instant)-dateIndex(now);
 if(instant<now)return 'overdue';
 if(offset===0)return 'today';
 return offset<=DAILY_PRIORITIES_HORIZON?'upcoming':'later';
}
const compare=(a:DeadlinePriority,b:DeadlinePriority)=>a.due<b.due?-1:a.due>b.due?1:a.priority!==b.priority?({high:0,normal:1,low:2}[a.priority]-{high:0,normal:1,low:2}[b.priority]):a.kind<b.kind?-1:a.kind>b.kind?1:a.id<b.id?-1:a.id>b.id?1:0;
// Undated records sort last.
const byDue=(a:Readonly<{due:string|null;id:string}>,b:Readonly<{due:string|null;id:string}>)=>{const x=a.due??'~',y=b.due??'~';return x<y?-1:x>y?1:a.id<b.id?-1:a.id>b.id?1:0;};
const group=<T>(items:readonly T[]):PriorityGroup<T>=>({total:items.length,items:items.slice(0,DAILY_PRIORITIES_LIMIT)});
// Input is the existing canonical, complete bounded ordinary-record scan.
// No independent retention claim, new data source, write or scheduler.
export function projectDailyPriorities(items:readonly PriorityRecord[],now:number):DailyPriorities{
 if(!Number.isSafeInteger(now)||now<0||items.length>400)throw Error('UNAVAILABLE');
 const overdue:DeadlinePriority[]=[],today:DeadlinePriority[]=[],upcoming:DeadlinePriority[]=[];
 const milestones:{record:DeadlinePriority;milestone:MilestonePriority}[]=[];
 const done:DoneTask[]=[],goals:GoalProgress[]=[],countdowns:Countdown[]=[];
 for(const item of items){
  if(item.deleted)continue;
  if(item.status!=='open'){
   // Records carry no completion time, so a finished task last changed today counts.
   if(item.kind==='task'&&isUtcInstant(item.updatedAt)&&dateIndex(Date.parse(item.updatedAt))===dateIndex(now))done.push({id:item.id,title:item.title,due:item.due,revision:item.revision});
   continue;
  }
  const countdown=typeof item.category==='string'&&item.category.trim().toLowerCase()===COUNTDOWN_CATEGORY;
  if(item.kind==='goal'&&!countdown)goals.push({id:item.id,title:item.title,due:item.due,done:item.milestones.filter(m=>m.done).length,total:item.milestones.length});
  if(item.due===null)continue;
  if(!Number.isFinite(Date.parse(item.due)))throw Error('UNAVAILABLE');
  if(countdown&&dateIndex(Date.parse(item.due))>=dateIndex(now))countdowns.push({id:item.id,kind:item.kind,title:item.title,due:item.due});
  const bucket=classifyDeadline(item.due,now),record={id:item.id,kind:item.kind,title:item.title,due:item.due,priority:item.priority,revision:item.revision};
  if(bucket==='overdue')overdue.push(record);else if(bucket==='today')today.push(record);else if(bucket==='upcoming')upcoming.push(record);
  // Milestones have no own dates: choose the first unfinished milestone
  // in stored order for each goal due within the next seven IST days,
  // including overdue goals. Never fabricate a milestone deadline.
  if(item.kind==='goal'&&bucket!=='later'){
   const remaining=item.milestones.filter(m=>!m.done),next=remaining[0];
   if(next)milestones.push({record,milestone:{goalId:item.id,goalTitle:item.title,goalDue:item.due,milestoneId:next.id,title:next.title,remaining:remaining.length}});
  }
 }
 return {mode:'daily-priorities-v1',observedAt:new Date(now).toISOString(),horizonDays:7,overdue:group(overdue.sort(compare)),today:group(today.sort(compare)),upcoming:group(upcoming.sort(compare)),milestones:group(milestones.sort((a,b)=>compare(a.record,b.record)).map(x=>x.milestone)),done:group(done.sort(byDue)),goals:group(goals.sort(byDue)),countdowns:group(countdowns.sort(byDue))};
}

export function indiaDateKey(ms:number){return new Date(ms+330*60000).toISOString().slice(0,10);}
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const title=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
const count=(x:unknown,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=max;
const keys=(x:Record<string,unknown>,names:readonly string[])=>Object.keys(x).length===names.length&&names.every(k=>Object.hasOwn(x,k));
function isPriorityGroup<T>(x:unknown,max:number,valid:(row:unknown)=>row is T):x is PriorityGroup<T>{return record(x)&&keys(x,['total','items'])&&count(x.total,max)&&Array.isArray(x.items)&&x.items.length===Math.min(x.total,DAILY_PRIORITIES_LIMIT)&&x.items.every(valid);}
export function decodeDailyPriorities(x:unknown):DailyPriorities|null{
 if(!record(x)||!keys(x,['mode','observedAt','horizonDays','overdue','today','upcoming','milestones','done','goals','countdowns'])||x.mode!=='daily-priorities-v1'||!isUtcInstant(x.observedAt)||x.horizonDays!==DAILY_PRIORITIES_HORIZON)return null;
 const now=Date.parse(x.observedAt);
 const deadline=(bucket:'overdue'|'today'|'upcoming')=>(row:unknown):row is DeadlinePriority=>record(row)&&keys(row,['id','kind','title','due','priority','revision'])&&revision(row.revision)&&opaque(row.id)&&(row.kind==='task'||row.kind==='goal')&&title(row.title)&&isUtcInstant(row.due)&&classifyDeadline(row.due,now)===bucket&&(row.priority==='high'||row.priority==='normal'||row.priority==='low');
 const revision=(v:unknown):v is number=>count(v,Number.MAX_SAFE_INTEGER)&&v>0,dated=(v:unknown):v is string|null=>v===null||isUtcInstant(v);
 const finished=(row:unknown):row is DoneTask=>record(row)&&keys(row,['id','title','due','revision'])&&opaque(row.id)&&title(row.title)&&dated(row.due)&&revision(row.revision);
 const goal=(row:unknown):row is GoalProgress=>record(row)&&keys(row,['id','title','due','done','total'])&&opaque(row.id)&&title(row.title)&&dated(row.due)&&count(row.total,50)&&count(row.done,row.total);
 const countdown=(row:unknown):row is Countdown=>record(row)&&keys(row,['id','kind','title','due'])&&opaque(row.id)&&(row.kind==='task'||row.kind==='goal')&&title(row.title)&&isUtcInstant(row.due)&&dateIndex(Date.parse(row.due))>=dateIndex(now);
 const milestone=(row:unknown):row is MilestonePriority=>record(row)&&keys(row,['goalId','goalTitle','goalDue','milestoneId','title','remaining'])&&opaque(row.goalId)&&title(row.goalTitle)&&isUtcInstant(row.goalDue)&&classifyDeadline(row.goalDue,now)!=='later'&&opaque(row.milestoneId)&&title(row.title)&&count(row.remaining,50)&&row.remaining>0;
 if(!isPriorityGroup(x.overdue,400,deadline('overdue'))||!isPriorityGroup(x.today,400,deadline('today'))||!isPriorityGroup(x.upcoming,400,deadline('upcoming'))||!isPriorityGroup(x.milestones,200,milestone)||!isPriorityGroup(x.done,400,finished)||!isPriorityGroup(x.goals,200,goal)||!isPriorityGroup(x.countdowns,400,countdown))return null;
 const entries=[...x.overdue.items,...x.today.items,...x.upcoming.items],identities=entries.map(r=>r.kind+':'+r.id);
 if(x.overdue.total+x.today.total+x.upcoming.total>400||new Set(identities).size!==identities.length||new Set(x.milestones.items.map(m=>m.goalId)).size!==x.milestones.items.length)return null;
 return {mode:x.mode,observedAt:x.observedAt,horizonDays:7,overdue:x.overdue,today:x.today,upcoming:x.upcoming,milestones:x.milestones,done:x.done,goals:x.goals,countdowns:x.countdowns};
}
