// Owner-only Wellness records on the primary database. Content is sealed by the
// private record box before it is stored. Nothing here logs a value, an id or a key.
import type {ApplicationContext,ModuleHandler} from './application';
import type {AdmissionDatabase} from './productivity-admission';
import type {PrivateRecordBox,PrivateRecordKind} from './private-records';
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import {HTTP_STATUS,type ErrorCode} from '../../../../packages/shared-core/contracts';
import {opaque} from '../modules/health/domain';
import {commandBytes,decodeCommand,decodeMedical,decodeMonth,decodeProfileContent,encodeProfileContent,monthOf,planImport,NO_TARGETS,wellnessToday,withTargets,withDay,withoutDay,MAX_MEDICAL_RECORDS,MAX_MONTHS,WELLNESS_PATH,type Ailment,type ImportCounts,type MedicalData,type MedicalKind,type MedicalRecord,type Medicine,type WellnessCommand,type WellnessDay,type WellnessProfile} from '../modules/health/wellness';
import {decodeWorkoutCommand,importFault,type FileFault} from '../modules/health/workouts';
import {decodeChangesCommand} from '../modules/health/workout-changes';
import {decodeDailyCommand} from '../modules/health/workout-daily';
import {decodeNamesCommand} from '../modules/health/workout-names';
import {decodeStepCommand} from '../modules/health/workout-step';
import {createWorkoutRecords,validMonths,type WorkoutKind} from './workout-records';
type Value=string|number|null;
export type Part=Readonly<{sql:string;args:readonly Value[]}>;
type RecordKind='health-day'|MedicalKind|WorkoutKind;
export type Row=Record<string,unknown>;
export type OpenedRecord=Readonly<{id:string;revision:number;value:unknown}>;
export type Plan=Readonly<{checks:readonly Part[];changes:readonly Part[];imported?:ImportCounts}>;
// The fault says where an imported file is wrong, never what it holds.
export type Refusal=Readonly<{refused:ErrorCode;fault?:FileFault}>;
const RECEIPT_DAYS=30;
// The table's own limit on one sealed record (migration 0012).
export const MAX_SEALED_RECORD=16384;
// Fixed, non-sensitive codes for the signed-in owner's network log.
type ReadRefusal='NOT_SET_UP'|'NOT_ADMITTED'|'RECORD_UNREADABLE'|'STORAGE_ERROR';
class Refused extends Error{
 readonly reason:ReadRefusal;
 constructor(reason:ReadRefusal){super('UNAVAILABLE');this.reason=reason;}
}
const missing=(error:unknown,table:string)=>error instanceof Error&&error.message.includes('no such table: '+table);
const why=(error:unknown):ReadRefusal=>error instanceof Refused?error.reason:missing(error,'wellness_')?'NOT_SET_UP':'STORAGE_ERROR';
const tagged=(reason:ReadRefusal|undefined):HeadersInit=>reason?{'X-PCC-Reason':reason}:{};
const fail=(code:ErrorCode,id:string,reason?:ReadRefusal,fault?:FileFault|null)=>Response.json({ok:false,error:{code,correlationId:id,...fault}},{status:HTTP_STATUS[code],headers:tagged(reason)});
const ok=(data:unknown,reason?:ReadRefusal)=>Response.json({ok:true,data},{headers:tagged(reason)});
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const unavailable=()=>Error('UNAVAILABLE'),unreadable=()=>new Refused('RECORD_UNREADABLE');
async function readBody(r:Request):Promise<unknown>{
 if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw Error('body');
 const reader=r.body.getReader(),chunks:Uint8Array[]=[],most=commandBytes('save-workout-plan');let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>most){void reader.cancel().catch(()=>{});throw Error('limit');}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 const body:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 // Only a workout plan and a workout may be as large as that.
 if(size>commandBytes((body as {command?:unknown}|null)?.command))throw Error('limit');
 return body;
}
// The days whose steps a command sets.
const stepDays=(x:WellnessCommand):readonly string[]=>x.command==='save-day'?x.day.steps===null?[]:[x.day.date]:x.command==='import-days'?x.rows.filter(row=>row.metric==='steps').map(row=>row.date):[];
// `stepsSaved` is told which days got steps, after they are stored. The save stands whatever it does.
export function createWellnessRecords(db:AdmissionDatabase,box:PrivateRecordBox,clock:()=>number=Date.now,stepsSaved?:(dates:readonly string[])=>Promise<void>):Readonly<{read:ModuleHandler;mutate:ModuleHandler;reconcile:ModuleHandler}>{
 const session=(c:ApplicationContext)=>canonicalProductivityGuard(c,c.scopeExpiresAtMs);
 // Every read proves the live session in the same transaction as its rows.
 async function select(c:ApplicationContext,parts:readonly Part[]):Promise<readonly (readonly Row[])[]>{
  const guard=session(c),all:readonly Part[]=[{sql:'SELECT 1 AS live WHERE '+guard.sql,args:guard.args},...parts];
  const results=await db.batch(all.map(part=>db.prepare(part.sql).bind(...part.args)));
  if(results.length!==all.length||results.some(r=>r.success!==true||!Array.isArray(r.results)))throw unavailable();
  if(results[0]!.results!.length!==1)throw new Refused('NOT_ADMITTED');
  return results.slice(1).map(r=>r.results as Row[]);
 }
 // The profile is part of the authenticated id, so a record sealed for one profile
 // can never be opened as the other's, even if its row were copied.
 const scope=(c:ApplicationContext,kind:PrivateRecordKind,id:string,rev:number)=>({owner:c.principal.ownerId,kind,id,revision:rev});
 const recordScope=(c:ApplicationContext,profile:string,kind:RecordKind,id:string,rev:number)=>scope(c,kind,profile+'_'+id,rev);
 async function openProfile(c:ApplicationContext,row:Row):Promise<WellnessProfile>{
  const {id,slot,sealed}=row;if(!opaque(id)||slot!==1&&slot!==2||!revision(row.revision)||typeof sealed!=='string')throw unreadable();
  const content=decodeProfileContent(await box.open(scope(c,'health-profile',id,row.revision),sealed));
  if(!content)throw unreadable();
  return {id,slot,revision:row.revision,...content};
 }
 async function openRecord(c:ApplicationContext,profile:string,kind:RecordKind,row:Row):Promise<OpenedRecord>{
  if(typeof row.id!=='string'||!revision(row.revision)||typeof row.sealed!=='string')throw unreadable();
  const value=await box.open(recordScope(c,profile,kind,row.id,row.revision),row.sealed);if(value===null)throw unreadable();
  return {id:row.id,revision:row.revision,value};
 }
 async function openMonth(c:ApplicationContext,profile:string,row:Row){
  const {id,revision:rev,value}=await openRecord(c,profile,'health-day',row),days=decodeMonth(id,value);if(!days)throw unreadable();
  return {month:id,revision:rev,days};
 }
 const profileRow=(c:ApplicationContext,id:string):Part=>({sql:'SELECT id,slot,revision FROM wellness_profile WHERE owner=? AND id=?',args:[c.principal.ownerId,id]});
 const recordRows=(c:ApplicationContext,profile:string,kind:RecordKind,limit:number):Part=>({sql:'SELECT id,revision,sealed FROM wellness_record WHERE owner=? AND profile=? AND kind=? ORDER BY id LIMIT ?',args:[c.principal.ownerId,profile,kind,limit]});
 const recordRow=(c:ApplicationContext,profile:string,kind:RecordKind,id:string):Part=>({sql:'SELECT id,revision,sealed FROM wellness_record WHERE owner=? AND profile=? AND kind=? AND id=?',args:[c.principal.ownerId,profile,kind,id]});
 const workouts=createWorkoutRecords({select,profileRow,open:openRecord,seal:(c,profile,kind,id,rev,value)=>box.seal(recordScope(c,profile,kind,id,rev),value),unreadable});
 async function readWorkouts(c:ApplicationContext,id:string,profile:string,range:readonly [string,string]|null){
  if(range&&!validMonths(...range))return fail('INVALID_INPUT',id);
  try{
   const found=range?await workouts.months(c,profile,...range):await workouts.base(c,profile);
   return found?ok(found):fail('NOT_FOUND',id);
  }catch(error){
   // Only this one table missing means that Workouts is not set up. The rest of Wellness still works.
   return !range&&missing(error,'wellness_workout')?ok({state:'unavailable'},'NOT_SET_UP'):fail('UNAVAILABLE',id,why(error));
  }
 }
 async function readPictures(c:ApplicationContext,id:string,profile:string,exerciseId:string){
  try{const found=await workouts.pictures(c,profile,exerciseId);return found?ok(found):fail('NOT_FOUND',id);}catch(error){return fail('UNAVAILABLE',id,why(error));}
 }
 const read:ModuleHandler=async(r,c,id)=>{
  const url=new URL(r.url);if(url.search)return fail('INVALID_INPUT',id);
  if(url.pathname===WELLNESS_PATH){
   // Only missing tables mean not set up. Every other failure is a failed read,
   // and neither ever looks empty.
   try{
    const [rows]=await select(c,[{sql:'SELECT id,slot,revision,sealed FROM wellness_profile WHERE owner=? ORDER BY slot LIMIT 3',args:[c.principal.ownerId]}]);
    if(!rows||rows.length>2)throw unavailable();
    return ok({state:'ready',profiles:await Promise.all(rows.map(row=>openProfile(c,row)))});
   }catch(error){const reason=why(error);return reason==='NOT_SET_UP'?ok({state:'unavailable'},reason):fail('UNAVAILABLE',id,reason);}
  }
  const path=url.pathname.startsWith(WELLNESS_PATH)?url.pathname.slice(WELLNESS_PATH.length):'',workout=/^\/([A-Za-z0-9_-]{1,60})\/workouts(?:\/(\d{4}-\d{2})_(\d{4}-\d{2}))?$/.exec(path);
  if(workout)return readWorkouts(c,id,workout[1]!,workout[2]&&workout[3]?[workout[2],workout[3]]:null);
  const pictures=/^\/([A-Za-z0-9_-]{1,60})\/workouts\/pictures\/([0-9a-f-]{36})$/.exec(path);if(pictures)return readPictures(c,id,pictures[1]!,pictures[2]!);
  const match=/^\/([A-Za-z0-9_-]{1,60})\/(days|medical)$/.exec(path);
  if(!match)return fail('NOT_FOUND',id);
  const profile=match[1]!;
  try{
   if(match[2]==='days'){
    const [owned,rows]=await select(c,[profileRow(c,profile),recordRows(c,profile,'health-day',MAX_MONTHS+1)]);
    if(owned!.length!==1)return fail('NOT_FOUND',id);if(rows!.length>MAX_MONTHS)throw unreadable();
    const months=await Promise.all(rows!.map(row=>openMonth(c,profile,row)));
    return ok({profileId:profile,revisions:Object.fromEntries(months.map(m=>[m.month,m.revision])),days:months.flatMap(m=>m.days)});
   }
   const [owned,ailments,medicines]=await select(c,[profileRow(c,profile),recordRows(c,profile,'health-condition',MAX_MEDICAL_RECORDS+1),recordRows(c,profile,'health-medicine',MAX_MEDICAL_RECORDS+1)]);
   if(owned!.length!==1)return fail('NOT_FOUND',id);
   const open=async<T extends MedicalData>(kind:MedicalKind,rows:readonly Row[]):Promise<readonly MedicalRecord<T>[]>=>{
    if(rows.length>MAX_MEDICAL_RECORDS)throw unreadable();
    return Promise.all(rows.map(async row=>{const x=await openRecord(c,profile,kind,row),data=decodeMedical(kind,x.value);if(!data)throw unreadable();return {id:x.id,revision:x.revision,data:data as T};}));
   };
   return ok({profileId:profile,ailments:await open<Ailment>('health-condition',ailments!),medicines:await open<Medicine>('health-medicine',medicines!)});
  }catch(error){return fail('UNAVAILABLE',id,why(error));}
 };
 // Refusals happen here, before anything is written. The same conditions are then
 // checked again inside the write transaction, in case something changed in between.
 async function plan(c:ApplicationContext,x:WellnessCommand):Promise<Plan|Refusal>{
  const owner=c.principal.ownerId;
  if(x.command==='save-profile'||x.command==='save-targets'){
   const id=x.profileId??crypto.randomUUID(),next=x.expected+1,[rows]=await select(c,[{sql:'SELECT id,slot,revision,sealed FROM wellness_profile WHERE owner=?',args:[owner]}]);
   const current=rows!.find(row=>row.id===id);
   if(x.command==='save-targets'&&!current)return {refused:'NOT_FOUND'};
   if(x.command==='save-profile'&&x.profileId===null?rows!.some(row=>row.slot===x.slot):!current||current.revision!==x.expected||x.command==='save-profile'&&current.slot!==x.slot)return {refused:'PRECONDITION_FAILED'};
   // A rename keeps the saved targets and ranges; saving targets keeps the name and position.
   const saved=current?await openProfile(c,current):null;
   const slot=x.command==='save-profile'?x.slot:saved!.slot;
   const content=encodeProfileContent(x.command==='save-profile'?{...(saved??NO_TARGETS),name:x.name}:withTargets(saved!,x));
   const sealed=await box.seal(scope(c,'health-profile',id,next),content);
   return {checks:[{sql:'COALESCE((SELECT revision FROM wellness_profile WHERE owner=? AND id=?),0)=?',args:[owner,id,x.expected]}],
    changes:[{sql:'INSERT INTO wellness_profile(owner,id,slot,revision,sealed) VALUES(?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET revision=excluded.revision,sealed=excluded.sealed',args:[owner,id,slot,next,sealed]}]};
  }
  const profile=x.profileId;
  const unchanged=(kind:RecordKind,id:string,expected:number):Part=>({sql:'COALESCE((SELECT revision FROM wellness_record WHERE owner=? AND profile=? AND kind=? AND id=?),0)=?',args:[owner,profile,kind,id,expected]});
  const store=(kind:RecordKind,id:string,next:number,sealed:string):Part=>({sql:'INSERT INTO wellness_record(owner,profile,kind,id,revision,sealed) VALUES(?,?,?,?,?,?) ON CONFLICT(owner,profile,kind,id) DO UPDATE SET revision=excluded.revision,sealed=excluded.sealed',args:[owner,profile,kind,id,next,sealed]});
  const seal=(kind:RecordKind,id:string,next:number,value:unknown)=>box.seal(recordScope(c,profile,kind,id,next),value);
  if(x.command==='save-medical'||x.command==='delete-medical'){
   const id=x.id??crypto.randomUUID(),[owned,rows]=await select(c,[profileRow(c,profile),recordRow(c,profile,x.kind,id)]);
   if(owned!.length!==1)return {refused:'NOT_FOUND'};
   if((rows![0]?.revision??0)!==x.expected)return {refused:'PRECONDITION_FAILED'};
   const checks=[unchanged(x.kind,id,x.expected)];
   if(x.command==='delete-medical')return {checks,changes:[{sql:'DELETE FROM wellness_record WHERE owner=? AND profile=? AND kind=? AND id=?',args:[owner,profile,x.kind,id]}]};
   if(x.expected===0)checks.push({sql:'(SELECT COUNT(*) FROM wellness_record WHERE owner=? AND profile=? AND kind=?)<?',args:[owner,profile,x.kind,MAX_MEDICAL_RECORDS]});
   return {checks,changes:[store(x.kind,id,x.expected+1,await seal(x.kind,id,x.expected+1,x.data))]};
  }
  const wanted=x.command==='import-days'?[...new Set(x.rows.map(row=>monthOf(row.date)))]:[monthOf(x.command==='save-day'?x.day.date:x.date)];
  const [owned,...found]=await select(c,[profileRow(c,profile),...wanted.map(month=>recordRow(c,profile,'health-day',month))]);
  if(owned!.length!==1)return {refused:'NOT_FOUND'};
  const checks:Part[]=[],changes:Part[]=[],counts={added:0,duplicates:0,conflicts:0};
  for(const [index,month] of wanted.entries()){
   const row=found[index]![0],saved=row?await openMonth(c,profile,row):{revision:0,days:[] as readonly WellnessDay[]};
   let days:readonly WellnessDay[];
   if(x.command==='import-days'){
    const merged=planImport(saved.days,x.rows.filter(r=>monthOf(r.date)===month));days=merged.days;
    counts.added+=merged.add.length;counts.duplicates+=merged.duplicates;counts.conflicts+=merged.conflicts.length;
    if(merged.add.length===0)continue;
   }else{
    if(saved.revision!==x.expected)return {refused:'PRECONDITION_FAILED'};
    if(x.command==='delete-day'&&!saved.days.some(day=>day.date===x.date))return {refused:'NOT_FOUND'};
    days=x.command==='save-day'?withDay(saved.days,x.day,x.log):withoutDay(saved.days,x.date);
   }
   const next=saved.revision+1,sealed=await seal('health-day',month,next,{days});
   // A full month is refused by name. A delete always fits.
   if(sealed.length>MAX_SEALED_RECORD)return {refused:'CONFLICT'};
   checks.push(unchanged('health-day',month,saved.revision));changes.push(store('health-day',month,next,sealed));
  }
  return {checks,changes,...(x.command==='import-days'?{imported:counts}:{})};
 }
 const keyOf=(r:Request)=>{const key=r.headers.get('Idempotency-Key');return opaque(key)?key:null;};
 const receipt=(c:ApplicationContext,key:string,state:'saved'|'void',checks:readonly Part[],tail=''):Part=>{
  const guard=session(c),all=[guard,...checks];
  return {sql:'INSERT INTO wellness_receipt(owner,write_key,state,ok,created_at_ms) VALUES(?,?,?,CASE WHEN '+all.map(x=>x.sql).join(' AND ')+' THEN 1 ELSE 0 END,?)'+tail,args:[c.principal.ownerId,key,state,...all.flatMap(x=>x.args),clock()]};
 };
 // A request can be delivered twice. The second then meets the change of the first and
 // would be refused, although this very write was saved. The receipt does not hold the counts
 // of an import, so that answer leaves them out.
 async function savedBefore(c:ApplicationContext,key:string):Promise<boolean>{
  const [found]=await select(c,[{sql:"SELECT state FROM wellness_receipt WHERE owner=? AND write_key=? AND state='saved'",args:[c.principal.ownerId,key]}]);
  return found!.length===1;
 }
 // A refusal status means nothing was written. Any other failure leaves the outcome
 // unknown here, and the browser asks about its original key instead of resending.
 const mutate:ModuleHandler=async(r,c,id)=>{
  const url=new URL(r.url),key=keyOf(r);
  if(url.pathname!==WELLNESS_PATH||r.method!=='PUT')return fail('NOT_FOUND',id);
  if(url.search||!key)return fail('INVALID_INPUT',id);
  let prepare:(()=>Promise<Plan|Refusal>)|null=null,steps:readonly string[]=[],fault:FileFault|null=null;
  try{
   const body=await readBody(r),now=clock(),today=wellnessToday(now),command=decodeCommand(body,today),workout=command?null:decodeWorkoutCommand(body,today,now)??decodeStepCommand(body)??decodeDailyCommand(body)??decodeNamesCommand(body)??decodeChangesCommand(body);
   prepare=command?()=>plan(c,command):workout?()=>workouts.plan(c,workout,today):null;
   if(command)steps=stepDays(command);
   if(!prepare)fault=importFault(body);
  }catch{/* refused below */}
  if(!prepare)return fail('INVALID_INPUT',id,undefined,fault);
  try{
   const next=await prepare();if('refused' in next)return await savedBefore(c,key)?ok({saved:true}):fail(next.refused,id,undefined,next.fault);
   const parts:readonly Part[]=[receipt(c,key,'saved',next.checks),...next.changes,{sql:'DELETE FROM wellness_receipt WHERE owner=? AND created_at_ms<?',args:[c.principal.ownerId,clock()-RECEIPT_DAYS*86400000]}];
   const results=await db.batch(parts.map(part=>db.prepare(part.sql).bind(...part.args)));
   if(results.length!==parts.length||results.some(x=>x.success!==true))throw unavailable();
   if(stepsSaved&&steps.length)try{await stepsSaved(steps);}catch{/* the daily check ticks it off */}
   return ok({saved:true,...(next.imported?{imported:next.imported}:{})});
  }catch{return fail('UNAVAILABLE',id);}
 };
 // Settles one unconfirmed write by its original key. If no receipt exists, the key
 // is closed first, so the answer stays true even if the original arrives late.
 const reconcile:ModuleHandler=async(r,c,id)=>{
  const url=new URL(r.url),key=keyOf(r);
  if(url.pathname!==WELLNESS_PATH+'/reconcile')return fail('NOT_FOUND',id);
  if(url.search||!key)return fail('INVALID_INPUT',id);
  try{
   const close=receipt(c,key,'void',[],' ON CONFLICT(owner,write_key) DO NOTHING');
   const results=await db.batch([db.prepare(close.sql).bind(...close.args),db.prepare('SELECT state FROM wellness_receipt WHERE owner=? AND write_key=?').bind(c.principal.ownerId,key)]);
   const state=(results[1]?.results?.[0] as Row|undefined)?.state;
   if(results.length!==2||results.some(x=>x.success!==true)||state!=='saved'&&state!=='void')throw unavailable();
   return ok({saved:state==='saved'});
  }catch{return fail('UNAVAILABLE',id);}
 };
 return Object.freeze({read,mutate,reconcile});
}
