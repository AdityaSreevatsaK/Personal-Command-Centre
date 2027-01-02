// The Workouts part of the owner-only Wellness records, in tables of its own (migration
// 0018), so that older code never meets a record it cannot read. The session guard, sealing,
// receipts and reconcile are those of wellness-records.ts and are passed in, not repeated.
import type {ApplicationContext} from './application';
import {MAX_STEP_RECORD_BYTES,MAX_WORKOUT_RECORD_BYTES,sealedLength} from './private-records';
import type {OpenedRecord,Part,Plan,Refusal,Row} from './wellness-records';
import {monthOf} from '../modules/health/wellness';
import {decodePictures,PICTURE_LIMITS,type Pictures,type ReadPictures} from '../modules/health/workout-pictures';
import {bySessionDate,decodeExercise,decodePlan,decodeStairs,nameKey,nextVersions,planExerciseImport,planImportFrom,validExerciseId,validMonth,waitingFile,waitingImport,WORKOUT_LIMITS,type Exercise,type PlanContent,type PlanInput,type PlannedDay,type Saved,type Session,type StairDay,type WaitingPictures,type WorkoutBase,type WorkoutCommand,type WorkoutMonths} from '../modules/health/workouts';
import {changesImportFrom,isChangesFile,readChangesFile,stepWithChanges,withChanges,type ChangesCommand} from '../modules/health/workout-changes';
import {decodeAmounts,decodeLoggedSteps,decodeTimes,loggedSteps,NO_AMOUNTS,ownAmounts,plainPlan,plainSession,timesOf,withAmounts,withLoggedSteps,withTimes,type PlanAmounts} from '../modules/health/workout-amounts';
import {dailyImportFrom,decodeDaily,isDailyFile,markDaily,packDaily,readDailyFile,type Daily,type DailyCommand,type ReadDaily} from '../modules/health/workout-daily';
import {isNamesFile,namesImportFrom,readNamesFile,stepWithNames,withNames,type NamesCommand} from '../modules/health/workout-names';
import {decodeStep,EMPTY_STEP,fitsStep,isSpareFile,raisedStep,readSpareFile,readStepOf,rested,restoredStep,spareImportFrom,withSpares,type ReadStep,type StepCommand,type WorkoutStep} from '../modules/health/workout-step';
export type WorkoutKind='workout-plan'|'workout-exercise'|'workout-session'|'workout-stairs'|'workout-picture'|'workout-step'|'workout-daily'|'workout-amounts'|'workout-times';
export type WorkoutPort=Readonly<{
 select(c:ApplicationContext,parts:readonly Part[]):Promise<readonly (readonly Row[])[]>;
 profileRow(c:ApplicationContext,profile:string):Part;
 open(c:ApplicationContext,profile:string,kind:WorkoutKind,row:Row):Promise<OpenedRecord>;
 seal(c:ApplicationContext,profile:string,kind:WorkoutKind,id:string,revision:number,value:unknown):Promise<string>;
 unreadable():Error;
}>;
// The largest sealed record that is stored. The table allows more (migration 0018), so this can
// be raised without rebuilding it.
export const MAX_SEALED_WORKOUT=sealedLength(MAX_WORKOUT_RECORD_BYTES);
// Keeps one read bounded. Far above any real month.
export const MAX_MONTH_SESSIONS=100;
const PLAN_ID='plan',STEP_ID='step',DAILY_ID='daily',COLUMNS='SELECT id,month,revision,sealed FROM wellness_workout WHERE owner=? AND profile=? AND kind=?';
const MAX_ROWS=WORKOUT_LIMITS.months*(MAX_MONTH_SESSIONS+1);
const bytesOf=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length;
const fits=(value:unknown)=>sealedLength(bytesOf(value))<=MAX_SEALED_WORKOUT;
// What an earlier release cannot read in a plan or a workout is taken out first, and stored in a record beside it (workout-amounts.ts).
const plainStep=(step:WorkoutStep):WorkoutStep=>step.back?{...step,back:{...step.back,plan:plainPlan(step.back.plan)}}:step;
// Plan versions repeat the same few days, so each different day is stored once and a
// version holds seven places in that list.
function packPlan(plan:PlanContent){
 const {templates,week,buildUp,versions}=plainPlan(plan);
 const days:PlannedDay[]=[],places=new Map<string,number>();
 const place=(day:PlannedDay)=>{const key=JSON.stringify(day),known=places.get(key);if(known!==undefined)return known;places.set(key,days.length);return days.push(day)-1;};
 return {templates,week,buildUp,versions:versions.map(version=>({from:version.from,week:version.week.map(place)})),days};
}
function unpackPlan(value:unknown):Record<keyof PlanContent,unknown>|null{
 const stored=value as Partial<Record<string,unknown>>|null,{days,versions}=stored??{};
 if(!stored||Object.keys(stored).length!==5||!Array.isArray(days)||!Array.isArray(versions))return null;
 // A place that does not exist gives undefined, which the strict decoder refuses, here or in the browser.
 return {templates:stored.templates,week:stored.week,buildUp:stored.buildUp,versions:versions.map((version:{from?:unknown;week?:unknown}|null)=>({from:version?.from,week:Array.isArray(version?.week)?version.week.map((at:number)=>days[at]):null}))};
}
const monthsBetween=(from:string,to:string)=>(Number(to.slice(0,4))-Number(from.slice(0,4)))*12+Number(to.slice(5))-Number(from.slice(5))+1;
export const validMonths=(from:string,to:string)=>validMonth(from)&&validMonth(to)&&monthsBetween(from,to)>=1&&monthsBetween(from,to)<=WORKOUT_LIMITS.months;
type Target=Readonly<{kind:WorkoutKind;id:string;month:string|null;limit:number|null}>;
type ImportCommand=Exclude<Extract<WorkoutCommand,{command:`import-${string}`}>,StepCommand|DailyCommand|NamesCommand|ChangesCommand>;
type DropCommand=Extract<WorkoutCommand,{command:'delete-waiting-plan'}>;
type PictureCommand=Extract<WorkoutCommand,{command:'take-waiting-pictures'}>;
// Every other command is about one record.
type RecordCommand=Exclude<WorkoutCommand,ImportCommand|DropCommand|PictureCommand|StepCommand|DailyCommand|NamesCommand|ChangesCommand>;
const STEP_COMMANDS:readonly string[]=['raise-workout-plan','restore-workout-plan','rest-workout-step','save-workout-refused','import-waiting-spares'] satisfies readonly StepCommand['command'][];
const isStep=(x:WorkoutCommand):x is StepCommand=>STEP_COMMANDS.includes(x.command);
const isDaily=(x:WorkoutCommand):x is DailyCommand=>x.command==='save-workout-daily'||x.command==='import-waiting-daily';
// What the spare exercises that wait bring to these exercises, or where the file is wrong.
function spareImport(saved:readonly Saved<Exercise>[],raw:unknown,newId:()=>string){const file=readSpareFile(raw);return 'wrong' in file?file:spareImportFrom(saved,file,newId);}
// The same for the workout for every day that waits.
function dailyImport(saved:readonly Saved<Exercise>[],plan:PlanInput|null,raw:unknown,newId:()=>string){const file=readDailyFile(raw);return 'wrong' in file?file:dailyImportFrom(saved,plan,file,newId);}
// The same for the new names that wait.
function namesImport(plan:PlanInput,raw:unknown){const file=readNamesFile(raw);return 'wrong' in file?file:namesImportFrom(plan,file);}
// The same for the changes to exercises that wait.
function changesImport(saved:readonly Saved<Exercise>[],raw:unknown,newId:()=>string,plans:readonly PlanInput[]){const file=readChangesFile(raw);return 'wrong' in file?file:changesImportFrom(saved,file,newId,plans);}
function targetOf(x:RecordCommand):Target{
 switch(x.command){
  case 'save-workout-plan':return {kind:'workout-plan',id:PLAN_ID,month:null,limit:null};
  case 'save-workout-exercise':return {kind:'workout-exercise',id:x.id,month:null,limit:WORKOUT_LIMITS.exercises};
  case 'save-workout-session':case 'complete-workout-session':return {kind:'workout-session',id:x.id,month:monthOf(x.data.date),limit:MAX_MONTH_SESSIONS};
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
 // Only this server can seal a record, and it decodes the content first. The browser decodes every
 // answer in full with the same functions, so a read here checks only what it uses itself and what
 // ties a record to its row. That saves close to half of its time, which the free Workers plan
 // limits to 10 ms. Whatever goes into a write is decoded in full.
 // `numbers` are the own numbers of the plan, in the record beside it.
 const openAmounts=async(c:ApplicationContext,profile:string,row:Row|undefined):Promise<PlanAmounts>=>row?(await openAs<PlanAmounts>(c,profile,'workout-amounts',row,decodeAmounts)).data:NO_AMOUNTS;
 const openPlan=(c:ApplicationContext,profile:string,row:Row,numbers:PlanAmounts)=>openAs<PlanContent>(c,profile,'workout-plan',row,value=>{const plan=decodePlan(unpackPlan(value));return plan&&withAmounts(plan,numbers.plan);});
 const readPlan=(c:ApplicationContext,profile:string,row:Row,numbers:PlanAmounts)=>openAs(c,profile,'workout-plan',row,value=>{const plan=unpackPlan(value) as PlanContent|null;return plan&&withAmounts(plan,numbers.plan);});
 const withBack=(step:WorkoutStep,{back}:PlanAmounts):WorkoutStep=>step.back?{...step,back:{...step.back,plan:withAmounts(step.back.plan,back)}}:step;
 const openStep=async(c:ApplicationContext,profile:string,row:Row|undefined,numbers:PlanAmounts):Promise<WorkoutStep>=>row?withBack((await openAs<WorkoutStep>(c,profile,'workout-step',row,decodeStep)).data,numbers):EMPTY_STEP;
 const sealStep=(c:ApplicationContext,profile:string,revision:number,step:WorkoutStep)=>seal(c,profile,'workout-step',STEP_ID,revision,plainStep(step));
 const amountsRow=(c:ApplicationContext,profile:string):Part=>rows(c,profile,'workout-amounts',' AND id=?',[PLAN_ID]);
 const openDaily=async(c:ApplicationContext,profile:string,row:Row|undefined):Promise<Daily>=>row?(await openAs<Daily>(c,profile,'workout-daily',row,decodeDaily)).data:[];
 const readDaily=async(c:ApplicationContext,profile:string,row:Row):Promise<ReadDaily>=>({revision:row.revision as number,spans:await openDaily(c,profile,row)});
 // The browser never gets the earlier plan, only which workouts of `plan` differ from it.
 async function readStep(c:ApplicationContext,profile:string,row:Row,plan:PlanInput|null,numbers:PlanAmounts):Promise<ReadStep>{
  const {revision,data}=await openAs<WorkoutStep>(c,profile,'workout-step',row,value=>Array.isArray((value as Partial<WorkoutStep>|null)?.spares)?value as WorkoutStep:null);
  return readStepOf(revision,withBack(data,numbers),plan);
 }
 // The month beside a record is not authenticated, so it must agree with what is sealed.
 const openStairs=(c:ApplicationContext,profile:string,row:Row)=>openAs<readonly StairDay[]>(c,profile,'workout-stairs',row,(value,id)=>row.month===id?decodeStairs(id,value):null);
 const readSession=(c:ApplicationContext,profile:string,row:Row)=>openAs<Session>(c,profile,'workout-session',row,value=>{const data=value as Partial<Session>|null;return typeof data?.date==='string'&&monthOf(data.date)===row.month&&(data.templateId===null||typeof data.templateId==='string')?data as Session:null;});
 const exerciseRows=(c:ApplicationContext,profile:string)=>rows(c,profile,'workout-exercise',' ORDER BY id LIMIT ?',[WORKOUT_LIMITS.exercises+1]);
 function openExercises(c:ApplicationContext,profile:string,found:readonly Row[],decode:(value:unknown)=>Exercise|null=decodeExercise):Promise<readonly Saved<Exercise>[]>{
  if(found.length>WORKOUT_LIMITS.exercises)throw unreadable();
  return Promise.all(found.map(row=>openAs<Exercise>(c,profile,'workout-exercise',row,(value,id)=>validExerciseId(id)?decode(value):null)));
 }
 // The profile, and beside it the plan that waits for it. Without one, this costs one look at a key.
 const waitingRow=(c:ApplicationContext,profile:string):Part=>({sql:'SELECT p.id,w.id AS waiting,w.file FROM wellness_profile p LEFT JOIN wellness_workout_waiting w ON w.owner=p.owner AND w.profile=p.id AND length(CAST(w.file AS BLOB))=w.bytes WHERE p.owner=? AND p.id=?',args:[c.principal.ownerId,profile]});
 // Ids, revisions and names only. No picture is read from the disk or opened for the page data.
 const pictureLists=(c:ApplicationContext,profile:string):readonly Part[]=>[
  {sql:'SELECT id,revision FROM wellness_workout WHERE owner=? AND profile=? AND kind=? ORDER BY id LIMIT ?',args:[c.principal.ownerId,profile,'workout-picture',WORKOUT_LIMITS.exercises]},
  {sql:'SELECT id,name FROM wellness_workout_waiting_picture WHERE owner=? AND profile=? AND ready=1 ORDER BY name LIMIT ?',args:[c.principal.ownerId,profile,WORKOUT_LIMITS.exercises]}
 ];
 // Pictures wait under a name. One that no exercise has, or two have, stays where it is.
 function matched(saved:readonly Saved<Exercise>[],left:readonly Row[]):readonly WaitingPictures[]{
  if(!left.length)return [];
  const ids=new Map<string,string|null>();for(const {id,data} of saved){const key=nameKey(data.name);ids.set(key,ids.has(key)?null:id);}
  return left.flatMap(({id,name})=>{const exerciseId=ids.get(String(name));return exerciseId?[{id:id as string,exerciseId}]:[];});
 }
 // Null means that the profile does not exist.
 async function base(c:ApplicationContext,profile:string):Promise<WorkoutBase|null>{
  const [owned,plans,exercises,steps,dailies,own,pictures,left]=await select(c,[waitingRow(c,profile),rows(c,profile,'workout-plan',' AND id=?',[PLAN_ID]),exerciseRows(c,profile),rows(c,profile,'workout-step',' AND id=?',[STEP_ID]),rows(c,profile,'workout-daily',' AND id=?',[DAILY_ID]),amountsRow(c,profile),...pictureLists(c,profile)]);
  if(owned!.length!==1)return null;
  // The names of the exercises decide what a waiting file brings, so they are then decoded.
  const {waiting,file}=owned![0]!,waits=typeof waiting==='string',numbers=await openAmounts(c,profile,own![0]),plan=plans![0]?await readPlan(c,profile,plans![0],numbers):null,saved=await openExercises(c,profile,exercises!,waits?decodeExercise:value=>value as Exercise);
  // A read never writes, so it only says what kind of file waits, and where it is wrong.
  const raw=waits?waitingFile(String(file)):null,newId=()=>crypto.randomUUID();
  // New names and changes to exercises wait without a word until there is a plan.
  const [name,made]=!waits||!plan&&(isNamesFile(raw)||isChangesFile(raw))?[null,null]:plan&&isNamesFile(raw)?['waitingNames',namesImport(plan.data,raw)] as const:isChangesFile(raw)?['waitingChanges',changesImport(saved,raw,newId,plan?[plan.data]:[])] as const:isSpareFile(raw)?['waitingSpares',spareImport(saved,raw,newId)] as const:isDailyFile(raw)?['waitingDaily',dailyImport(saved,plan&&plan.data,raw,newId)] as const:['waiting',waitingImport(saved,raw,newId)] as const;
  const waitingPictures=matched(saved,left!);
  return {state:'ready',profileId:profile,plan:plan&&{revision:plan.revision,data:plan.data},exercises:saved,...(made?{[name]:{id:waiting as string,wrong:'wrong' in made?made.wrong:null}}:{}),...(steps![0]?{step:await readStep(c,profile,steps![0],plan&&plan.data,numbers)}:{}),...(dailies![0]?{daily:await readDaily(c,profile,dailies![0])}:{}),
   ...(pictures!.length?{pictures:pictures!.map(({id,revision})=>({exerciseId:id as string,revision:revision as number}))}:{}),...(waitingPictures.length?{waitingPictures}:{})};
 }
 // Null means that the profile or the pictures do not exist. The browser decodes them in full.
 async function pictures(c:ApplicationContext,profile:string,exerciseId:string):Promise<ReadPictures|null>{
  const [owned,found]=await select(c,[profileRow(c,profile),rows(c,profile,'workout-picture',' AND id=?',[exerciseId])]);
  if(owned!.length!==1||!found![0])return null;
  const {revision,data}=await openAs<Pictures>(c,profile,'workout-picture',found![0],value=>Array.isArray((value as Partial<Pictures>|null)?.frames)?value as Pictures:null);
  return {profileId:profile,exerciseId,revision,frames:data.frames};
 }
 async function months(c:ApplicationContext,profile:string,from:string,to:string):Promise<WorkoutMonths|null>{
  const within=(kind:WorkoutKind)=>rows(c,profile,kind,' AND month BETWEEN ? AND ? ORDER BY month,id LIMIT ?',[from,to,MAX_ROWS]);
  const [owned,sessions,stairs,numbers,timed]=await select(c,[profileRow(c,profile),within('workout-session'),within('workout-stairs'),within('workout-amounts'),within('workout-times')]);
  if(owned!.length!==1)return null;
  if(sessions!.length===MAX_ROWS)throw unreadable();
  const own=new Map((await Promise.all(numbers!.map(row=>openAs(c,profile,'workout-amounts',row,decodeLoggedSteps)))).map(({id,data})=>[id,data])),ends=new Map((await Promise.all(timed!.map(row=>openAs(c,profile,'workout-times',row,decodeTimes)))).map(({id,data})=>[id,data]));
  const opened=(await Promise.all(sessions!.map(row=>readSession(c,profile,row)))).map((entry):Saved<Session>=>{const steps=own.get(entry.id),times=ends.get(entry.id),data=steps?withLoggedSteps(entry.data,steps):entry.data;return {...entry,data:times?withTimes(data,times):data};});
  return {profileId:profile,from,to,sessions:opened.sort(bySessionDate),stairs:(await Promise.all(stairs!.map(row=>openStairs(c,profile,row)))).map(({id,revision,data})=>({month:id,revision,days:data}))};
 }
 // The stored plan after a save, with the versions that the saved one makes necessary.
 function planValue(saved:PlanContent|null,input:PlanInput,today:string){
  let versions=nextVersions(saved,input,today),value=packPlan({...input,versions});
  // Long names and weeks that all differ can fill the record before sixty versions. The
  // oldest go first. The newest is the current plan and always stays.
  while(versions.length>1&&!fits(value)){versions=versions.slice(1);value=packPlan({...input,versions});}
  return value;
 }
 const savedPlan=async(c:ApplicationContext,profile:string,row:Row|undefined,own:Row|undefined)=>row?(await openPlan(c,profile,row,await openAmounts(c,profile,own))).data:null;
 // What the record will hold, or the refusal when there is nothing to change.
 async function content(c:ApplicationContext,x:Exclude<RecordCommand,{command:`delete-${string}`}>,row:Row|undefined,today:string):Promise<Readonly<{value:unknown}>|Refusal>{
  // The own numbers of the saved plan say nothing about its versions.
  if(x.command==='save-workout-plan')return {value:planValue(await savedPlan(c,x.profileId,row,undefined),x.plan,today)};
  if(x.command!=='save-workout-stairs')return {value:'circuits' in x.data?plainSession(x.data):x.data};
  const days=row?(await openStairs(c,x.profileId,row)).data:[],others=days.filter(day=>day.date!==x.date);
  if(x.climbs===0)return others.length===days.length?{refused:'NOT_FOUND'}:{value:{days:others}};
  return {value:{days:[...others,{date:x.date,climbs:x.climbs}].sort((a,b)=>a.date<b.date?-1:1)}};
 }
 const atRevision=(key:Part['args'],expected:number):Part=>({sql:'COALESCE((SELECT revision FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND id=?),0)=?',args:[...key,expected]});
 const store=(key:Part['args'],month:string|null,revision:number,sealed:string):Part=>({sql:'INSERT INTO wellness_workout(owner,profile,kind,id,month,revision,sealed) VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,profile,kind,id) DO UPDATE SET month=excluded.month,revision=excluded.revision,sealed=excluded.sealed',args:[...key,month,revision,sealed]});
 // The record beside a plan or a workout, to be stored in the same transaction and at the revision of that one. Without a
 // number there is none. An earlier release never touches it, so it may be older than the plan.
 async function beside(c:ApplicationContext,profile:string,id:string,month:string|null,revision:number,value:unknown,kind:'workout-amounts'|'workout-times'='workout-amounts'):Promise<readonly Part[]>{
  const key=[c.principal.ownerId,profile,kind,id];
  return [value?store(key,month,revision,await seal(c,profile,kind,id,revision,value)):{sql:'DELETE FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND id=?',args:key}];
 }
 // `back` is the earlier plan of the step record, and null once it is no way back to this plan.
 function besidePlan(c:ApplicationContext,profile:string,revision:number,plan:PlanInput,back:PlanInput|null=null):Promise<readonly Part[]>{
  const value:PlanAmounts={plan:ownAmounts(plan),back:back?ownAmounts(back):[]};return beside(c,profile,PLAN_ID,null,revision,value.plan.length+value.back.length?value:null);
 }
 // Holds only while these are all records of that kind and month, each as it was read here.
 const sameList=(key:Part['args'],month:string|null,saved:readonly Saved<unknown>[]):Part=>({sql:"COALESCE((SELECT group_concat(id||':'||revision,' ') FROM (SELECT id,revision FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND month IS ? ORDER BY id)),'')=?",args:[...key,month,saved.map(({id,revision})=>id+':'+revision).join(' ')]});
 // Holds only while that very file waits for that very profile, so it is stored or refused once.
 function dropWaiting(c:ApplicationContext,{profileId,id}:Readonly<{profileId:string;id:string}>,table:'wellness_workout_waiting'|'wellness_workout_waiting_picture'='wellness_workout_waiting'):Plan{
  const from='FROM '+table+' WHERE owner=? AND profile=? AND id=?',args=[c.principal.ownerId,profileId,id];
  return {checks:[{sql:'EXISTS(SELECT 1 '+from+')',args}],changes:[{sql:'DELETE '+from,args}]};
 }
 // Adds these exercises in one statement, only while the list is exactly the one that was read here.
 async function addAll(c:ApplicationContext,profile:string,saved:readonly Saved<Exercise>[],add:readonly Readonly<{id:string;data:Exercise}>[]):Promise<{checks:Part[];changes:Part[]}>{
  const key=[c.principal.ownerId,profile,'workout-exercise'] as const,sealed=await Promise.all(add.map(async({id,data})=>[id,await seal(c,profile,'workout-exercise',id,1,data)] as const));
  return {checks:[sameList(key,null,saved)],changes:add.length?[{sql:"INSERT INTO wellness_workout(owner,profile,kind,id,month,revision,sealed) SELECT ?,?,?,json_extract(value,'$[0]'),NULL,1,json_extract(value,'$[1]') FROM json_each(?)",args:[...key,JSON.stringify(sealed)]}]:[]};
 }
 // Adds the exercises whose names are not in the list yet, in one statement, and with them the
 // plan of the file. The names are sealed, so the write holds only while the list is exactly
 // the one that was read here, and the plan still the one that the person agreed to replace.
 async function importFile(c:ApplicationContext,x:ImportCommand,today:string):Promise<Plan|Refusal>{
  const {profileId:profile}=x,planKey=[c.principal.ownerId,profile,'workout-plan',PLAN_ID] as const,withPlan=x.command!=='import-workout-exercises',waits=x.command==='import-waiting-plan';
  const [owned,found,plans]=await select(c,[waits?waitingRow(c,profile):profileRow(c,profile),exerciseRows(c,profile),...(withPlan?[rows(c,profile,'workout-plan',' AND id=?',[PLAN_ID])]:[])]);
  if(owned!.length!==1)return {refused:'NOT_FOUND'};
  const row=plans?.[0];
  if(waits&&owned![0]!.waiting!==x.id)return {refused:'NOT_FOUND'};
  if(withPlan&&(row?.revision??0)!==x.expected)return {refused:row?'PRECONDITION_FAILED':'NOT_FOUND'};
  const saved=await openExercises(c,profile,found!),newId=()=>crypto.randomUUID();
  const made=x.command==='import-waiting-plan'?waitingImport(saved,waitingFile(String(owned![0]!.file)),newId):x.command==='import-workout-plan'?planImportFrom(saved,x,newId):null;if(made&&'wrong' in made)return {refused:'INVALID_INPUT',fault:made.wrong};
  const fresh=x.command==='import-workout-exercises'?planExerciseImport(saved.map(({data})=>data),x.rows):null;
  const add=made?.add??fresh!.add.map(data=>({id:newId(),data})),skipped=(made??fresh!).skipped.length;
  if(saved.length+add.length>WORKOUT_LIMITS.exercises)return {refused:'CONFLICT'};
  const {checks,changes}=await addAll(c,profile,saved,add);
  if(withPlan&&made){
   const next=x.expected+1,value=planValue(await savedPlan(c,profile,row,undefined),made.plan,today);if(!fits(value))return {refused:'CONFLICT'};
   checks.push(atRevision(planKey,x.expected));changes.push(store(planKey,null,next,await seal(c,profile,'workout-plan',PLAN_ID,next,value)),...await besidePlan(c,profile,next,made.plan));
  }
  if(waits){const drop=dropWaiting(c,x);checks.push(...drop.checks);changes.push(...drop.changes);}
  return {checks,changes,imported:{added:add.length,duplicates:skipped,conflicts:0}};
 }
 // Counts the other records, so one that already exists can always be edited.
 const roomFor=([owner,profile,kind,id]:readonly [string,string,WorkoutKind,string],month:string|null,limit:number):Part=>({sql:'(SELECT COUNT(*) FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND month IS ? AND id<>?)<?',args:[owner,profile,kind,month,id,limit]});
 // Stores the pictures of one exercise and removes their readable copy. One exercise a request keeps the
 // computing time low, and only that exercise is opened, to see that it still has the name they wait under.
 async function takePictures(c:ApplicationContext,x:PictureCommand):Promise<Plan|Refusal>{
  const owner=c.principal.ownerId,profile=x.profileId,exerciseKey=[owner,profile,'workout-exercise',x.exerciseId] as const,key=[owner,profile,'workout-picture',x.exerciseId] as const,room=roomFor(key,null,PICTURE_LIMITS.exercises);
  const [owned,left,exercises,saved,free]=await select(c,[profileRow(c,profile),{sql:'SELECT name,file FROM wellness_workout_waiting_picture WHERE owner=? AND profile=? AND id=? AND ready=1',args:[owner,profile,x.id]},
   rows(c,profile,'workout-exercise',' AND id=?',[x.exerciseId]),{sql:'SELECT revision FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND id=?',args:key},{sql:'SELECT '+room.sql+' AS free',args:room.args}]);
  const waiting=left![0],row=exercises![0];
  if(owned!.length!==1||!waiting||!row)return {refused:'NOT_FOUND'};
  const exercise=await openAs<Exercise>(c,profile,'workout-exercise',row,decodeExercise);
  if(nameKey(exercise.data.name)!==waiting.name)return {refused:'NOT_FOUND'};
  if((saved![0]?.revision??0)!==x.expected)return {refused:'PRECONDITION_FAILED'};
  if(free![0]?.free!==1)return {refused:'CONFLICT'};
  let found:Pictures|null=null;try{found=decodePictures(JSON.parse(String(waiting.file)));}catch{/* refused below */}
  if(!found)return {refused:'INVALID_INPUT'};
  const next=x.expected+1,drop=dropWaiting(c,x,'wellness_workout_waiting_picture');
  return {checks:[atRevision(exerciseKey,exercise.revision),atRevision(key,x.expected),room,...drop.checks],changes:[store(key,null,next,await seal(c,profile,'workout-picture',x.exerciseId,next,found)),...drop.changes]};
 }
 // Everything that changes the step record: alone, together with the plan, or together with the spare exercises that wait.
 // Either all of it is stored or nothing, and only while every record is still the one that was read here.
 async function changeStep(c:ApplicationContext,x:StepCommand,today:string):Promise<Plan|Refusal>{
  const owner=c.principal.ownerId,profile=x.profileId,key=[owner,profile,'workout-step',STEP_ID] as const,planKey=[owner,profile,'workout-plan',PLAN_ID] as const,waits=x.command==='import-waiting-spares',withPlan=x.command==='raise-workout-plan'||x.command==='restore-workout-plan';
  const [owned,steps,own,others]=await select(c,[waits?waitingRow(c,profile):profileRow(c,profile),rows(c,profile,'workout-step',' AND id=?',[STEP_ID]),amountsRow(c,profile),...(withPlan?[rows(c,profile,'workout-plan',' AND id=?',[PLAN_ID])]:waits?[exerciseRows(c,profile)]:[])]);
  if(owned!.length!==1||waits&&owned![0]!.waiting!==x.id)return {refused:'NOT_FOUND'};
  const held=steps![0],revision=held?.revision as number|undefined??0;
  if(!waits&&revision!==(withPlan?x.stepExpected:x.expected))return {refused:held?'PRECONDITION_FAILED':'NOT_FOUND'};
  const numbers=await openAmounts(c,profile,own![0]),step=await openStep(c,profile,held,numbers),checks:Part[]=[atRevision(key,revision)],changes:Part[]=[];
  // Seals the record as the last thing, once it is known.
  const finish=async(next:WorkoutStep,imported?:Plan['imported']):Promise<Plan|Refusal>=>!fitsStep(next)||bytesOf(next)>MAX_STEP_RECORD_BYTES?{refused:'CONFLICT'}
   :{checks,changes:[...changes,store(key,null,revision+1,await sealStep(c,profile,revision+1,next))],...(imported?{imported}:{})};
  if(waits){
   const saved=await openExercises(c,profile,others!),made=spareImport(saved,waitingFile(String(owned![0]!.file)),()=>crypto.randomUUID());if('wrong' in made)return {refused:'INVALID_INPUT',fault:made.wrong};
   for(const {checks:more,changes:all} of [await addAll(c,profile,saved,made.add),dropWaiting(c,x)]){checks.push(...more);changes.push(...all);}
   return finish(withSpares(step,made,today),{added:made.add.length,duplicates:made.skipped.length,conflicts:0});
  }
  if(x.command==='rest-workout-step')return finish(rested(step,x.why,today));
  if(x.command==='save-workout-refused')return finish({...step,refused:x.refused});
  const row=others![0];if(!row)return {refused:'NOT_FOUND'};
  if(row.revision!==x.expected)return {refused:'PRECONDITION_FAILED'};
  const {back}=step,raises=x.command==='raise-workout-plan';
  // A plan that was changed after the step is not the one that the way back belongs to.
  if(!raises&&back?.planRevision!==x.expected)return {refused:'PRECONDITION_FAILED'};
  const saved=(await openPlan(c,profile,row,numbers)).data,next=x.expected+1,wanted=raises?x.plan:back!.plan,value=planValue(saved,wanted,today);if(!fits(value))return {refused:'CONFLICT'};
  checks.push(atRevision(planKey,x.expected));changes.push(store(planKey,null,next,await seal(c,profile,'workout-plan',PLAN_ID,next,value)),...await besidePlan(c,profile,next,wanted,raises?saved:null));
  return finish(raises?raisedStep(step,x.refused,saved,next,today):restoredStep(step,today));
 }
 // The mark for every day: by itself, or together with the exercises and the workout that wait. Either all of it is stored
 // or nothing, and only while every record is still the one that was read here.
 async function changeDaily(c:ApplicationContext,x:DailyCommand,today:string):Promise<Plan|Refusal>{
  const owner=c.principal.ownerId,profile=x.profileId,key=[owner,profile,'workout-daily',DAILY_ID] as const,planKey=[owner,profile,'workout-plan',PLAN_ID] as const,waits=x.command==='import-waiting-daily';
  const [owned,dailies,plans,own,exercises]=await select(c,[waits?waitingRow(c,profile):profileRow(c,profile),rows(c,profile,'workout-daily',' AND id=?',[DAILY_ID]),rows(c,profile,'workout-plan',' AND id=?',[PLAN_ID]),amountsRow(c,profile),...(waits?[exerciseRows(c,profile)]:[])]);
  if(owned!.length!==1||waits&&owned![0]!.waiting!==x.id)return {refused:'NOT_FOUND'};
  const held=dailies![0],revision=held?.revision as number|undefined??0,row=plans![0],planRevision=row?.revision as number|undefined??0;
  if(!waits&&revision!==x.expected)return {refused:held?'PRECONDITION_FAILED':'NOT_FOUND'};
  const spans=await openDaily(c,profile,held),checks:Part[]=[atRevision(key,revision)],changes:Part[]=[];
  const finish=async(next:Daily,imported?:Plan['imported']):Promise<Plan>=>({checks,changes:[...changes,store(key,null,revision+1,await seal(c,profile,'workout-daily',DAILY_ID,revision+1,packDaily(next)))],...(imported?{imported}:{})});
  if(!waits&&!x.mark)return finish(markDaily(spans,null,today));
  const plan=await savedPlan(c,profile,row,own![0]);checks.push(atRevision(planKey,planRevision));
  // Deleted on another device since the page was read.
  if(!waits)return plan?.templates.some(({id})=>id===x.mark!.templateId)?finish(markDaily(spans,x.mark,today)):{refused:'PRECONDITION_FAILED'};
  const saved=await openExercises(c,profile,exercises!),made=dailyImport(saved,plan,waitingFile(String(owned![0]!.file)),()=>crypto.randomUUID());if('wrong' in made)return {refused:'INVALID_INPUT',fault:made.wrong};
  if(made.plan){
   const value=planValue(plan,made.plan,today);if(!fits(value))return {refused:'CONFLICT'};
   changes.push(store(planKey,null,planRevision+1,await seal(c,profile,'workout-plan',PLAN_ID,planRevision+1,value)),...await besidePlan(c,profile,planRevision+1,made.plan));
  }
  for(const {checks:more,changes:all} of [await addAll(c,profile,saved,made.add),dropWaiting(c,x)]){checks.push(...more);changes.push(...all);}
  return finish(markDaily(spans,made.mark,today),{added:made.add.length,duplicates:made.skipped.length,conflicts:0});
 }
 // The names that wait: the plan with them, its way back if there is one, and the readable copy gone. Either all of it is
 // stored or nothing, and only while every record is still the one that was read here.
 async function changeNames(c:ApplicationContext,x:NamesCommand,today:string):Promise<Plan|Refusal>{
  const owner=c.principal.ownerId,profile=x.profileId,planKey=[owner,profile,'workout-plan',PLAN_ID] as const,stepKey=[owner,profile,'workout-step',STEP_ID] as const;
  const [owned,plans,steps,own]=await select(c,[waitingRow(c,profile),rows(c,profile,'workout-plan',' AND id=?',[PLAN_ID]),rows(c,profile,'workout-step',' AND id=?',[STEP_ID]),amountsRow(c,profile)]),row=plans![0],held=steps![0];
  if(owned!.length!==1||owned![0]!.waiting!==x.id||!row)return {refused:'NOT_FOUND'};
  const numbers=await openAmounts(c,profile,own![0]),{revision,data:plan}=await openPlan(c,profile,row,numbers),names=namesImport(plan,waitingFile(String(owned![0]!.file)));if('wrong' in names)return {refused:'INVALID_INPUT',fault:names.wrong};
  const drop=dropWaiting(c,x),checks=[atRevision(planKey,revision),...drop.checks],changes=[...drop.changes];
  if(!names.named.size)return {checks,changes};
  const input=withNames(plan,names),value=planValue(plan,input,today);if(!fits(value))return {refused:'CONFLICT'};
  const step=stepWithNames(await openStep(c,profile,held,numbers),names,revision);
  changes.push(store(planKey,null,revision+1,await seal(c,profile,'workout-plan',PLAN_ID,revision+1,value)),...await besidePlan(c,profile,revision+1,input,step?.back?.plan));
  if(!held||!step)return {checks,changes};
  if(bytesOf(step)>MAX_STEP_RECORD_BYTES)return {refused:'CONFLICT'};
  const stepRevision=held.revision as number;checks.push(atRevision(stepKey,stepRevision));
  changes.push(store(stepKey,null,stepRevision+1,await sealStep(c,profile,stepRevision+1,step)));
  return {checks,changes};
 }
 // The changes to exercises that wait: the exercises, the plan, the step record beside it, and the readable copy gone.
 // Either all of it is stored or nothing, and only while every record is still the one that was read here.
 async function changeExercises(c:ApplicationContext,x:ChangesCommand,today:string):Promise<Plan|Refusal>{
  const owner=c.principal.ownerId,profile=x.profileId,planKey=[owner,profile,'workout-plan',PLAN_ID] as const,stepKey=[owner,profile,'workout-step',STEP_ID] as const;
  const [owned,plans,steps,exercises,own]=await select(c,[waitingRow(c,profile),rows(c,profile,'workout-plan',' AND id=?',[PLAN_ID]),rows(c,profile,'workout-step',' AND id=?',[STEP_ID]),exerciseRows(c,profile),amountsRow(c,profile)]),row=plans![0],held=steps![0];
  if(owned!.length!==1||owned![0]!.waiting!==x.id||!row)return {refused:'NOT_FOUND'};
  const numbers=await openAmounts(c,profile,own![0]),saved=await openExercises(c,profile,exercises!),{revision,data:plan}=await openPlan(c,profile,row,numbers),before=await openStep(c,profile,held,numbers),{back}=before;
  const made=changesImport(saved,waitingFile(String(owned![0]!.file)),()=>crypto.randomUUID(),back?.planRevision===revision?[plan,back.plan]:[plan]);if('wrong' in made)return {refused:'INVALID_INPUT',fault:made.wrong};
  const stepRevision=held?.revision as number|undefined??0,added=await addAll(c,profile,saved,made.add),drop=dropWaiting(c,x);
  const checks=[atRevision(planKey,revision),atRevision(stepKey,stepRevision),...added.checks,...drop.checks],changes=[...added.changes,...drop.changes];
  for(const {id,revision:now,data} of saved){
   const name=made.renamed.get(id);if(name===undefined)continue;
   changes.push(store([owner,profile,'workout-exercise',id],null,now+1,await seal(c,profile,'workout-exercise',id,now+1,{...data,name})));
  }
  // What the file leaves as it was keeps its revision.
  const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b),input=withChanges(plan,made),next=same(input.templates,plan.templates)?revision:revision+1;
  if(next>revision){
   const value=planValue(plan,input,today);if(!fits(value))return {refused:'CONFLICT'};
   changes.push(store(planKey,null,next,await seal(c,profile,'workout-plan',PLAN_ID,next,value)));
  }
  const step=stepWithChanges(before,made,plan,revision,next,today);
  if(next>revision||!same(step,before))changes.push(...await besidePlan(c,profile,next,input,step.back?.planRevision===next?step.back.plan:null));
  if(!held||same(step,before))return {checks,changes};
  if(!fitsStep(step)||bytesOf(step)>MAX_STEP_RECORD_BYTES)return {refused:'CONFLICT'};
  changes.push(store(stepKey,null,stepRevision+1,await sealStep(c,profile,stepRevision+1,step)));
  return {checks,changes};
 }
 // Refusals happen here, before anything is written. The caller checks the same conditions
 // again inside the write transaction, together with the session.
 async function plan(c:ApplicationContext,x:WorkoutCommand,today:string):Promise<Plan|Refusal>{
  if(x.command==='import-workout-exercises'||x.command==='import-workout-plan'||x.command==='import-waiting-plan')return importFile(c,x,today);
  if(x.command==='delete-waiting-plan'){
   const [owned]=await select(c,[waitingRow(c,x.profileId)]);
   return owned![0]?.waiting===x.id?dropWaiting(c,x):{refused:'NOT_FOUND'};
  }
  if(x.command==='take-waiting-pictures')return takePictures(c,x);
  if(isStep(x))return changeStep(c,x,today);
  if(isDaily(x))return changeDaily(c,x,today);
  if(x.command==='import-waiting-names')return changeNames(c,x,today);
  if(x.command==='import-waiting-changes')return changeExercises(c,x,today);
  const owner=c.principal.ownerId,profile=x.profileId,{kind,id,month,limit}=targetOf(x),key=[owner,profile,kind,id] as const;
  const room=limit===null?null:roomFor(key,month,limit);
  const once=x.command==='complete-workout-session';
  const [owned,found,free,others]=await select(c,[profileRow(c,profile),rows(c,profile,kind,' AND id=?',[id]),...(room?[{sql:'SELECT '+room.sql+' AS free',args:room.args}]:[]),...(once?[rows(c,profile,kind,' AND month=? ORDER BY id LIMIT ?',[month,MAX_MONTH_SESSIONS])]:[])]);
  if(owned!.length!==1)return {refused:'NOT_FOUND'};
  const row=found![0];
  if(!row&&x.expected>0)return {refused:'NOT_FOUND'};
  if((row?.revision??0)!==x.expected)return {refused:'PRECONDITION_FAILED'};
  if(free&&free[0]?.free!==1)return {refused:'CONFLICT'};
  const next=x.expected+1,checks:Part[]=[atRevision(key,x.expected),...(room?[room]:[])];
  if(once){
   // The date and the planned workout are sealed, so the month is opened here, and the write holds only
   // while the month is still that one. Any other save may add a second workout to a day.
   const held=await Promise.all(others!.map(row=>readSession(c,profile,row)));
   if(held.some(({data})=>data.date===x.data.date&&data.templateId===x.data.templateId))return {refused:'PRECONDITION_FAILED'};
   checks.push(sameList([owner,profile,kind],month,held));
  }
  // The pictures of an exercise go with it, and the steps and the finish time of a workout.
  if(x.command==='delete-workout-exercise'||x.command==='delete-workout-session')return {checks,changes:[kind,...(kind==='workout-exercise'?['workout-picture']:['workout-amounts','workout-times'])].map(each=>({sql:'DELETE FROM wellness_workout WHERE owner=? AND profile=? AND kind=? AND id=?',args:[owner,profile,each,id]}))};
  const wanted=await content(c,x,row,today);if('refused' in wanted)return wanted;
  if(!fits(wanted.value))return {refused:'CONFLICT'};
  const own=x.command==='save-workout-plan'?await besidePlan(c,profile,next,x.plan):x.command==='save-workout-session'||x.command==='complete-workout-session'?[...await beside(c,profile,id,month,next,(items=>items.length?{items}:null)(loggedSteps(x.data))),...await beside(c,profile,id,month,next,timesOf(x.data),'workout-times')]:[];
  return {checks,changes:[store(key,month,next,await seal(c,profile,kind,id,next,wanted.value)),...own]};
 }
 return Object.freeze({base,months,pictures,plan});
}
