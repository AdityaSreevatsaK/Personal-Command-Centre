// The Workouts part of the owner-only Wellness records, in a table of its own (migration
// 0018), so that older code never meets a record it cannot read. The session guard, sealing,
// receipts and reconcile are those of wellness-records.ts and are passed in, not repeated.
import type {ApplicationContext} from './application';
import {sealedLength} from './private-records';
import type {OpenedRecord,Part,Plan,Refusal,Row} from './wellness-records';
import {exact,monthOf} from '../modules/health/wellness';
import {bySessionDate,decodeExercise,decodePlan,decodeSession,decodeStairs,nextVersions,validBuiltInId,validMonth,WORKOUT_LIMITS,type Exercise,type PlanContent,type PlannedDay,type Saved,type Session,type StairDay,type WorkoutBase,type WorkoutCommand,type WorkoutMonths} from '../modules/health/workouts';
export type WorkoutKind='workout-plan'|'workout-exercise'|'workout-session'|'workout-stairs';
export type WorkoutPort=Readonly<{
 select(c:ApplicationContext,parts:readonly Part[]):Promise<readonly (readonly Row[])[]>;
 profileRow(c:ApplicationContext,profile:string):Part;
 open(c:ApplicationContext,profile:string,kind:WorkoutKind,row:Row):Promise<OpenedRecord>;
 seal(c:ApplicationContext,profile:string,kind:WorkoutKind,id:string,revision:number,value:unknown):Promise<string>;
 unreadable():Error;
}>;
// The table's own limit on one sealed record (migration 0018).
export const MAX_SEALED_WORKOUT=65536;
// Keeps one read of twelve months bounded. Far above any real month.
export const MAX_MONTH_SESSIONS=100;
const PLAN_ID='plan',COLUMNS='SELECT id,month,revision,sealed FROM wellness_workout WHERE owner=? AND profile=? AND kind=?';
const MAX_ROWS=WORKOUT_LIMITS.months*(MAX_MONTH_SESSIONS+1);
const fits=(value:unknown)=>sealedLength(new TextEncoder().encode(JSON.stringify(value)).length)<=MAX_SEALED_WORKOUT;
// A built-in exercise uses the same id again after its edit was removed. This stays in the
// place of the edit and reads as absent, so that the revisions go on rising and an old copy
// never matches a newer edit.
const REMOVED={removed:true} as const;
const isRemoved=(v:unknown)=>exact(v,['removed'])&&v.removed===true;
// Plan versions repeat the same few days, so each different day is stored once and a
// version holds seven places in that list.
function packPlan({templates,week,versions}:PlanContent){
 const days:PlannedDay[]=[],places=new Map<string,number>();
 const place=(day:PlannedDay)=>{const key=JSON.stringify(day),known=places.get(key);if(known!==undefined)return known;places.set(key,days.length);return days.push(day)-1;};
 return {templates,week,versions:versions.map(version=>({from:version.from,week:version.week.map(place)})),days};
}
function unpackPlan(value:unknown):PlanContent|null{
 const stored=value as Partial<Record<string,unknown>>|null,{days,versions}=stored??{};
 if(!stored||Object.keys(stored).length!==4||!Array.isArray(days)||!Array.isArray(versions))return null;
 // A place that does not exist gives undefined, which the strict decoder refuses.
 return decodePlan({templates:stored.templates,week:stored.week,versions:versions.map((version:{from?:unknown;week?:unknown}|null)=>({from:version?.from,week:Array.isArray(version?.week)?version.week.map((at:number)=>days[at]):null}))});
}
const monthsBetween=(from:string,to:string)=>(Number(to.slice(0,4))-Number(from.slice(0,4)))*12+Number(to.slice(5))-Number(from.slice(5))+1;
export const validMonths=(from:string,to:string)=>validMonth(from)&&validMonth(to)&&monthsBetween(from,to)>=1&&monthsBetween(from,to)<=WORKOUT_LIMITS.months;
type Target=Readonly<{kind:WorkoutKind;id:string;month:string|null;limit:number|null}>;
function targetOf(x:WorkoutCommand):Target{
 switch(x.command){
  case 'save-workout-plan':return {kind:'workout-plan',id:PLAN_ID,month:null,limit:null};
  case 'save-workout-exercise':return {kind:'workout-exercise',id:x.id,month:null,limit:WORKOUT_LIMITS.exercises};
  case 'save-workout-session':return {kind:'workout-session',id:x.id,month:monthOf(x.data.date),limit:MAX_MONTH_SESSIONS};
  case 'save-workout-stairs':return {kind:'workout-stairs',id:monthOf(x.date),month:monthOf(x.date),limit:null};
  case 'delete-workout-exercise':return {kind:'workout-exercise',id:x.id,month:null,limit:null};
  case 'delete-workout-session':return {kind:'workout-session',id:x.id,month:null,limit:null};
 }
}
export function createWorkoutRecords({select,profileRow,open,seal,unreadable}:WorkoutPort){
 const rows=(c:ApplicationContext,profile:string,kind:WorkoutKind,where:string,args:Part['args']):Part=>({sql:COLUMNS+where,args:[c.principal.ownerId,profile,kind,...args]});
 async function openAs<T>(c:ApplicationContext,profile:string,kind:WorkoutKind,row:Row,decode:(value:unknown,id:string)=>T|null):Promise<Saved<T>>{
  const {id,revision,value}=await open(c,profile,kind,row),data=decode(value,id);
  if(data===null)throw unreadable();
  return {id,revision,data};
 }
 const openPlan=(c:ApplicationContext,profile:string,row:Row)=>openAs<PlanContent>(c,profile,'workout-plan',row,unpackPlan);
 // The month beside a record is not authenticated, so it must agree with what is sealed.
 const openStairs=(c:ApplicationContext,profile:string,row:Row)=>openAs<readonly StairDay[]>(c,profile,'workout-stairs',row,(value,id)=>row.month===id?decodeStairs(id,value):null);
 const openSession=(c:ApplicationContext,profile:string,row:Row)=>openAs<Session>(c,profile,'workout-session',row,value=>{const data=decodeSession(value);return data&&monthOf(data.date)===row.month?data:null;});
 // Null means that the profile does not exist.
 async function base(c:ApplicationContext,profile:string):Promise<WorkoutBase|null>{
  const [owned,plans,exercises]=await select(c,[profileRow(c,profile),rows(c,profile,'workout-plan',' AND id=?',[PLAN_ID]),rows(c,profile,'workout-exercise',' ORDER BY id LIMIT ?',[WORKOUT_LIMITS.exercises+1])]);
  if(owned!.length!==1)return null;
  if(exercises!.length>WORKOUT_LIMITS.exercises)throw unreadable();
  const plan=plans![0]?await openPlan(c,profile,plans![0]):null;
  const opened=await Promise.all(exercises!.map(row=>openAs<Exercise|typeof REMOVED>(c,profile,'workout-exercise',row,(value,id)=>validBuiltInId(id)&&isRemoved(value)?REMOVED:decodeExercise(value))));
  return {state:'ready',profileId:profile,plan:plan&&{revision:plan.revision,data:plan.data},exercises:opened.filter((x):x is Saved<Exercise>=>x.data!==REMOVED)};
 }
 async function months(c:ApplicationContext,profile:string,from:string,to:string):Promise<WorkoutMonths|null>{
  const within=(kind:WorkoutKind)=>rows(c,profile,kind,' AND month BETWEEN ? AND ? ORDER BY month,id LIMIT ?',[from,to,MAX_ROWS]);
  const [owned,sessions,stairs]=await select(c,[profileRow(c,profile),within('workout-session'),within('workout-stairs')]);
  if(owned!.length!==1)return null;
  if(sessions!.length===MAX_ROWS)throw unreadable();
  const opened=await Promise.all(sessions!.map(row=>openSession(c,profile,row)));
  return {profileId:profile,from,to,sessions:opened.sort(bySessionDate),stairs:(await Promise.all(stairs!.map(row=>openStairs(c,profile,row)))).map(({id,revision,data})=>({month:id,revision,days:data}))};
 }
 // What the record will hold, or the refusal when there is nothing to change.
 async function content(c:ApplicationContext,x:Exclude<WorkoutCommand,{command:`delete-${string}`}>,row:Row|undefined,today:string):Promise<Readonly<{value:unknown}>|Refusal>{
  if(x.command==='save-workout-plan'){
   const saved=row?(await openPlan(c,x.profileId,row)).data:null;
   let versions=nextVersions(saved,x.plan,today),value=packPlan({...x.plan,versions});
   // Long names and weeks that all differ can fill the record before sixty versions. The
   // oldest go first. The newest is the current plan and always stays.
   while(versions.length>1&&!fits(value)){versions=versions.slice(1);value=packPlan({...x.plan,versions});}
   return {value};
  }
  if(x.command!=='save-workout-stairs')return {value:x.data};
  const days=row?(await openStairs(c,x.profileId,row)).data:[],others=days.filter(day=>day.date!==x.date);
  if(x.climbs===0)return others.length===days.length?{refused:'NOT_FOUND'}:{value:{days:others}};
  return {value:{days:[...others,{date:x.date,climbs:x.climbs}].sort((a,b)=>a.date<b.date?-1:1)}};
 }
 // Refusals happen here, before anything is written. The caller checks the same conditions
 // again inside the write transaction, together with the session.
 async function plan(c:ApplicationContext,x:WorkoutCommand,today:string):Promise<Plan|Refusal>{
  const owner=c.principal.ownerId,profile=x.profileId,{kind,id,month,limit}=targetOf(x),key=[owner,profile,kind,id] as const;
  // Counts the other records, so one that already exists can always be edited.
  const room:Part|null=limit===null?null:{sql:'(SELECT COUNT(*) FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND month IS ? AND id<>?)<?',args:[owner,profile,kind,month,id,limit]};
  const [owned,found,free]=await select(c,[profileRow(c,profile),rows(c,profile,kind,' AND id=?',[id]),...(room?[{sql:'SELECT '+room.sql+' AS free',args:room.args}]:[])]);
  if(owned!.length!==1)return {refused:'NOT_FOUND'};
  const row=found![0],builtIn=kind==='workout-exercise'&&validBuiltInId(id),kept=row&&builtIn?await open(c,profile,kind,row):null;
  // The revision of a removed edit, which the browser never sees. Zero when there is none.
  const removed=kept&&isRemoved(kept.value)?kept.revision:0;
  if((!row||removed)&&x.expected>0)return {refused:'NOT_FOUND'};
  if(!removed&&(row?.revision??0)!==x.expected)return {refused:'PRECONDITION_FAILED'};
  if(free&&free[0]?.free!==1)return {refused:'CONFLICT'};
  const stored=removed||x.expected,next=stored+1,checks:readonly Part[]=[{sql:'COALESCE((SELECT revision FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND id=?),0)=?',args:[...key,stored]},...(room?[room]:[])];
  const store=async(value:unknown):Promise<Part>=>({sql:'INSERT INTO wellness_workout(owner,profile,kind,id,month,revision,sealed) VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,profile,kind,id) DO UPDATE SET month=excluded.month,revision=excluded.revision,sealed=excluded.sealed',args:[...key,month,next,await seal(c,profile,kind,id,next,value)]});
  if(x.command==='delete-workout-exercise'&&builtIn)return {checks,changes:[await store(REMOVED)]};
  if(x.command==='delete-workout-exercise'||x.command==='delete-workout-session')return {checks,changes:[{sql:'DELETE FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND id=?',args:key}]};
  const wanted=await content(c,x,row,today);if('refused' in wanted)return wanted;
  if(!fits(wanted.value))return {refused:'CONFLICT'};
  return {checks,changes:[await store(wanted.value)]};
 }
 return Object.freeze({base,months,plan});
}
