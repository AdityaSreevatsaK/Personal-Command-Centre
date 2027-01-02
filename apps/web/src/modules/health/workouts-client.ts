// Browser side of the owner-only Workouts records. Values live in memory only: never in storage,
// a URL, a log or the homepage.
import {opaque,revision} from '../../../../api/src/modules/health/domain';
import {commandBytes,exact,monthOf,WELLNESS_PATH} from '../../../../api/src/modules/health/wellness';
import {bySessionDate,decodeExercise,decodePlan,decodeSession,decodeStairs,doneSets,validExerciseId,validMonth,WORKOUT_LIMITS,type Exercise,type PictureStamp,type Saved,type Session,type StairDay,type WaitingPictures,type WaitingPlan,type WorkoutBase,type WorkoutCommand,type WorkoutMonths} from '../../../../api/src/modules/health/workouts';
import {loggedSteps,plainSession} from '../../../../api/src/modules/health/workout-amounts';
import {dailyMark,decodeReadDaily,isExtra,usualMinutesOn} from '../../../../api/src/modules/health/workout-daily';
import {nameNow} from '../../../../api/src/modules/health/workout-names';
import {decodeReadStep} from '../../../../api/src/modules/health/workout-step';
import {featureTransport,readData,type FeatureSession} from '../workspace/feature-read';
import {createStore,type Store} from '../workspace/resilient-read';
import {setUnsaved} from '../../core/unsaved-work';
import {createWellnessSend,decodeReceipt,type WellnessClient} from './wellness-client';
import {finishedWork} from './workout-course';
import type {Burnt} from './day-energy';
import {restated,withEnergy,workoutDays,type Body,type Usual} from './workout-energy';
import {withPlainTexts} from './workout-model';
import {createPictures,type PicturesClient} from './workout-pictures';
import {createKeeper,type Answer,type Keeper,type KeeperPort,type Version} from './workout-keeper';
import type {Timer} from './workout-timer';
const invalid=()=>Error('UNAVAILABLE');
const array=(v:unknown,max:number):readonly unknown[]=>{if(!Array.isArray(v)||v.length>max)throw invalid();return v;};
function record<T>(v:unknown,decode:(data:unknown)=>T|null):Saved<T>{
 if(!exact(v,['id','revision','data'])||!opaque(v.id)||!revision(v.revision))throw invalid();
 const data=decode(v.data);if(!data)throw invalid();
 return {id:v.id,revision:v.revision,data};
}
// Only the place and the field of the format, as the server names them. Never what the file says.
function decodeWaiting(v:unknown):WaitingPlan{
 const short=(x:unknown):x is string=>typeof x==='string'&&x.length<=60;
 if(!exact(v,['id','wrong'])||!opaque(v.id)||v.wrong!==null&&!(exact(v.wrong,['place','field'])&&short(v.wrong.place)&&v.wrong.place&&short(v.wrong.field)))throw invalid();
 return {id:v.id,wrong:v.wrong as WaitingPlan['wrong']};
}
const decodeStamp=(v:unknown):PictureStamp=>{if(!exact(v,['exerciseId','revision'])||!validExerciseId(v.exerciseId)||!revision(v.revision))throw invalid();return {exerciseId:v.exerciseId,revision:v.revision};};
const decodeLeft=(v:unknown):WaitingPictures=>{if(!exact(v,['id','exerciseId'])||!opaque(v.id)||!validExerciseId(v.exerciseId))throw invalid();return {id:v.id,exerciseId:v.exerciseId};};
// Records that name another profile are refused, so they can never be shown here.
export function decodeBase(v:unknown,profileId:string):WorkoutBase{
 if(exact(v,['state'])&&v.state==='unavailable')return {state:'unavailable'};
 const has=(key:string)=>!!v&&typeof v==='object'&&Object.hasOwn(v,key),waits=has('waiting');
 if(!exact(v,['state','profileId','plan','exercises',...['waiting','waitingSpares','waitingDaily','waitingNames','waitingChanges','step','daily','pictures','waitingPictures'].filter(has)])||v.state!=='ready'||v.profileId!==profileId)throw invalid();
 const exercises=array(v.exercises,WORKOUT_LIMITS.exercises).map(raw=>record<Exercise>(raw,decodeExercise));
 const step=has('step')?decodeReadStep(v.step):null;if(has('step')&&!step)throw invalid();
 const daily=has('daily')?decodeReadDaily(v.daily):null;if(has('daily')&&!daily)throw invalid();
 // Each stands there only when there is one.
 const more={...(waits?{waiting:decodeWaiting(v.waiting)}:{}),...(has('waitingSpares')?{waitingSpares:decodeWaiting(v.waitingSpares)}:{}),...(has('waitingDaily')?{waitingDaily:decodeWaiting(v.waitingDaily)}:{}),...(has('waitingNames')?{waitingNames:decodeWaiting(v.waitingNames)}:{}),...(has('waitingChanges')?{waitingChanges:decodeWaiting(v.waitingChanges)}:{}),...(step?{step}:{}),...(daily?{daily}:{}),...(has('pictures')?{pictures:array(v.pictures,WORKOUT_LIMITS.exercises).map(decodeStamp)}:{}),...(has('waitingPictures')?{waitingPictures:array(v.waitingPictures,WORKOUT_LIMITS.exercises).map(decodeLeft)}:{})};
 if(v.plan===null)return {state:'ready',profileId,plan:null,exercises,...more};
 if(!exact(v.plan,['revision','data'])||!revision(v.plan.revision))throw invalid();
 const data=decodePlan(v.plan.data);if(!data)throw invalid();
 return {state:'ready',profileId,plan:{revision:v.plan.revision,data},exercises,...more};
}
export function decodeMonths(v:unknown,profileId:string,from:string,to:string):WorkoutMonths{
 if(!exact(v,['profileId','from','to','sessions','stairs'])||v.profileId!==profileId||v.from!==from||v.to!==to)throw invalid();
 const inside=(month:string)=>month>=from&&month<=to;
 const sessions=array(v.sessions,10000).map(raw=>record<Session>(raw,decodeSession));
 const stairs=array(v.stairs,WORKOUT_LIMITS.months).map(raw=>{if(!exact(raw,['month','revision','days'])||!validMonth(raw.month)||!revision(raw.revision))throw invalid();const days=decodeStairs(raw.month,{days:raw.days});if(!days||!inside(raw.month))throw invalid();return {month:raw.month,revision:raw.revision,days};});
 if(sessions.some(({data})=>!inside(monthOf(data.date)))||new Set(sessions.map(({id})=>id)).size!==sessions.length)throw invalid();
 return {profileId,from,to,sessions,stairs};
}
export function shiftMonth(month:string,by:number):string{const at=new Date(month+'-01T00:00:00Z');at.setUTCMonth(at.getUTCMonth()+by);return at.toISOString().slice(0,7);}
// With `auto` a workout is saved in the background, as while it is logged. Otherwise only when asked.
// `id` is the record's, and a new one once a workout deleted elsewhere is put back. `opening` stays the same.
// The name and date never change either, and are still known when the workout itself is being deleted.
export type SessionKeeper=Keeper<Session>&Readonly<{id:string;opening:string;profileId:string;auto:boolean;name:string;date:string}>;
// `at` orders a read against the saves of this page: what was saved after it began is newer.
export type MonthsRead=WorkoutMonths&Readonly<{at:number}>;
export type WorkoutsRead=Extract<WorkoutBase,{state:'unavailable'}>|Extract<WorkoutBase,{state:'ready'}>&Readonly<{months:MonthsRead}>;
// Two views of one profile each keep their own read. The one that began last knows more, as long as
// it covers the same months.
export function newestRead(own:WorkoutsRead|null,latest:WorkoutsRead|null,from:string,to:string):WorkoutsRead|null{
 if(!own)return latest;
 return own.state==='ready'&&latest?.state==='ready'&&latest.months.at>own.months.at&&latest.months.from<=from&&latest.months.to>=to?latest:own;
}
export type Opened=Readonly<{keeper:SessionKeeper;finish:boolean}>;
// A logged workout whose end or deletion is stored, so there is nothing left to log.
export function isOver(keeper:SessionKeeper):boolean{const {phase,data,stored}=keeper.getSnapshot();return keeper.auto&&phase==='idle'&&!keeper.unsaved()&&(data===null||stored.data?.status==='finished');}
// A workout marked complete that was not stored, because the same one of that day was stored already.
export function isNeedless(keeper:SessionKeeper):boolean{const {phase,data,refusal}=keeper.getSnapshot();return phase==='idle'&&data===null&&refusal===412;}
export type WorkoutsClient=Store<number>&Readonly<{
 // Whether it serves the view with this key. After the time limit without an answer it waits with what is not saved,
 // and serves the next view if that has the very same session. Otherwise it is empty for good.
 serves(instanceKey:string):boolean;
 // The pictures of the exercises, which are read one exercise at a time and kept in memory only.
 pictures:PicturesClient;
 // Also stores spare exercises, a workout for every day, new names and changes to exercises that wait, and a plan that waits for a profile without one, and then shows them as if
 // they had always been there.
 load(profileId:string,from:string,to:string,signal:AbortSignal):Promise<WorkoutsRead>;
 // The newest read of a profile, so another view of it can show something at once.
 latest(profileId:string):WorkoutsRead|null;
 // The workout that is being logged or corrected. `finish` opens it on its last step.
 open(profileId:string,start:Saved<Session>|Session,auto:boolean,finish?:boolean):SessionKeeper;
 // Saves one correction of a stored workout without opening it. Not for one with changes that are not saved yet.
 correct(profileId:string,entry:Saved<Session>,fix:(session:Session)=>Session):void;
 // Stores a workout that was marked complete, without opening it. When the same planned workout of that day
 // is stored already, this one is dropped, and `latest` then holds the one that exists.
 complete(profileId:string,session:Session):SessionKeeper;
 opened(profileId:string):Opened|null;
 // Opens a workout again that was left with unsaved changes, also one that is being deleted.
 reopen(keeper:SessionKeeper):void;
 // The id of the workout this tab was logging last, also after a reload.
 lastLogged():string|null;
 close():void;
 // A saved workout to show first in the history.
 show(id:string|null):void;
 shown():string|null;
 // The climbs of one day outside a workout.
 stairs(profileId:string,date:string,read:MonthsRead):Keeper<number>;
 // Days with climbs that are not saved yet.
 unsavedStairs(profileId:string):readonly StairKeeper[];
 // What the person weighed on a day, as the page knows it from Wellness, for the calories of a workout that ends.
 // Null when there is no weight for that day. Kept in memory, and never sent.
 weigh(profileId:string,bodyOn:(date:string)=>Body|null):void;
 // Undefined while nobody has said it.
 body(profileId:string,date:string):Body|null|undefined;
 // The day on which a person said that something hurts. Kept in memory, so that the page goes on resting when it could not be stored.
 hurt(profileId:string,date:string):void;
 hurtOn(profileId:string):string|null;
 // What was read, with everything that has been saved since. This is what every list and total shows, so finished workouts
 // have their calories by the current method here, and each has the name that the plan gives its workout now, or the one it was
 // logged under when the plan has it no more. `open` still starts from what is stored.
 current(read:MonthsRead):MonthsRead;
 // Reads what `burnt` needs of the months from one to another. It joins a read that is under way and asks only for months
 // that no read of this workspace held yet. False when workouts are not set up.
 history(profileId:string,from:string,to:string,signal:AbortSignal):Promise<boolean>;
 // Every workout of those months as it is shown, oldest first, or null while one of the months is missing.
 past(profileId:string,from:string,to:string):readonly Saved<Session>[]|null;
 // The days with finished workouts in those months, or null in the same way. The workout for every day has the name that the
 // plan gives it now, or the one it was logged under when the plan has it no more.
 burnt(profileId:string,from:string,to:string):Burnt|null;
 // Closes a workout that is to be deleted. One that still has changes waiting is also deleted here, after
 // them and in the same order. False when it has none.
 discard(id:string):boolean;
 // To be called just before `client` sends the deletion of a workout. Until the answer is known it is being
 // deleted, and once it is stored, no older list shows it again.
 follow(id:string,client:Pick<WellnessClient,'getSnapshot'|'subscribe'>):void;
 deleting(id:string):boolean;
 // Whether the workout that is held open was ended or deleted on another device, as this newer read shows,
 // and nothing in it still has to be saved here.
 endedElsewhere(read:MonthsRead):boolean;
 // Workouts that were started and hold no set to save yet. Leaving one keeps it here, so that it can go on.
 begun(profileId:string):readonly SessionKeeper[];
 // The circuit of an opened workout, by its `opening`: as it runs, and paused once the workout is left.
 circuit(opening:string):Timer|null;
 keepCircuit(opening:string,timer:Timer|null):void;
 // Workouts of a profile with changes that are not saved yet.
 unsaved(profileId:string):readonly SessionKeeper[];
 anyUnsaved():boolean;
 retry():void;
}>;
// Beside the read of the plan and the exercises, which goes out at the same time.
const MONTHS_AT_ONCE=3;
// Workouts came with this month, so none before it is ever asked for.
const FIRST_MONTH='2026-12';
const LOST='A workout is not saved yet.';
// Only the random id of the workout being logged, in this tab only. It says nothing about the workout.
const LOGGING='pcc.workouts.logging.v1';
function rememberLogged(id:string|null):void{try{if(id===null)sessionStorage.removeItem(LOGGING);else sessionStorage.setItem(LOGGING,id);}catch{/* a reload then goes on with the newest open one */}}
export type StairKeeper=Keeper<number>&Readonly<{profileId:string;date:string}>;
// `first` is what it held when it was opened.
type Held<K>={keeper:K;at:number;stored:unknown;first:unknown};
// A workout is stored once it holds a confirmed set, or a record of discomfort.
export const worthStoring=(session:Session)=>session.items.some(item=>item.discomfort.length>0||doneSets(item).length>0);
const isBegun=(keeper:SessionKeeper)=>{const {data,stored}=keeper.getSnapshot();return keeper.auto&&stored.revision===0&&data!==null&&!keeper.unsaved();};
// The server refuses a start in its future, so the device's clock is wrong and says nothing of use.
// An earlier release, put back while this page was open, refuses the finish time and the steps of climbs, and would lose the
// workout with them. The finish goes first, because the start may be right without it.
const mended=({finishedAtMs,...session}:Session,status:number):Session|null=>status!==400?null:finishedAtMs!==undefined?session:session.startedAtMs!==null?{...session,startedAtMs:null}:loggedSteps(session).length?plainSession(session):null;
export function createWorkoutsClient(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,online:()=>boolean=()=>navigator.onLine,delays?:readonly number[]):WorkoutsClient{
 const store=createStore(0),known=new Map<string,WorkoutsRead>();let clock=0,opened:Opened|null=null,shown:string|null=null,held=false;
 // The view it belongs to: null once its session is over.
 let key:string|null=instanceKey;
 const reader=(view:string)=>featureTransport(session,view,'health',path=>path.startsWith(WELLNESS_PATH+'/')&&/^\/[A-Za-z0-9_-]{1,128}\/workouts(?:\/\d{4}-\d{2}_\d{4}-\d{2}|\/pictures\/[0-9a-f-]{36})?$/.test(path.slice(WELLNESS_PATH.length)),transport);
 let read=reader(instanceKey);
 // Without asking for the scope first: a check without an answer starts the time after which the workspace
 // closes, and with it the workout on the screen. The server still checks the session and its token.
 const sender=(view:string)=>createWellnessSend(session,view,transport,false);
 let send=sender(instanceKey);
 const sessions=new Map<string,Held<SessionKeeper>>(),replaced=new Map<string,number>(),leaving=new Set<string>(),climbs=new Map<string,Held<StairKeeper>>(),circuits=new Map<string,Timer>(),bodies=new Map<string,(date:string)=>Body|null>(),hurting=new Map<string,string>();
 const body=(profileId:string,date:string)=>bodies.get(profileId)?.(date);
 const usual=(profileId:string,session:Session):Usual=>{const read=known.get(profileId);return read?.state==='ready'?usualMinutesOn(read.daily?.spans??[],session):undefined;};
 const get=(profileId:string,suffix:string,signal:AbortSignal)=>readData(read,WELLNESS_PATH+'/'+profileId+'/workouts'+suffix,signal);
 // A few at a time, and no more after one that failed.
 async function inTurn(all:readonly string[],one:(item:string,place:number)=>Promise<void>):Promise<void>{
  let next=0,failed=false;
  const go=async()=>{while(!failed&&next<all.length){const place=next++;try{await one(all[place]!,place);}catch(error){failed=true;throw error;}}};
  await Promise.all(Array.from({length:MONTHS_AT_ONCE},go));
 }
 // One that cannot be read fails the whole read, so that a missing month never looks empty.
 async function months(profileId:string,from:string,to:string,signal:AbortSignal):Promise<MonthsRead>{
  const starts:string[]=[],all:WorkoutMonths[]=[],at=++clock;
  for(let start=from;start<=to;start=shiftMonth(start,WORKOUT_LIMITS.months))starts.push(start);
  await inTurn(starts,async(first,place)=>{
   const last=shiftMonth(first,WORKOUT_LIMITS.months-1),end=last<to?last:to;
   all[place]=decodeMonths(await get(profileId,'/'+first+'_'+end,signal),profileId,first,end);
  });
  return {profileId,from,to,at,sessions:all.flatMap(part=>part.sessions),stairs:all.flatMap(part=>part.stairs)};
 }
 // Stores what waits with one ordinary command, because a read never writes. The page and the card
 // share it. Whatever comes of it, the next read tells: a lost reply is checked under its own key, and
 // the server stores the file of this id only once.
 const taking=new Map<string,Promise<void>>();
 function take(command:Extract<WorkoutCommand,{command:'import-waiting-plan'|'import-waiting-spares'|'import-waiting-daily'|'import-waiting-names'|'import-waiting-changes'}>):Promise<void>{
  const {id}=command,going=taking.get(id);if(going)return going;
  const run=(async()=>{const key=crypto.randomUUID();if(await put(command,key)==='unknown')await check(key);})().finally(()=>taking.delete(id));
  taking.set(id,run);return run;
 }
 // The newest read that holds a month, by profile and month, and the read of a profile that is under way.
 const kept=new Map<string,MonthsRead>(),loading=new Map<string,Promise<WorkoutsRead>>();
 const monthsFrom=(from:string,to:string)=>{const all:string[]=[];for(let month=from<FIRST_MONTH?FIRST_MONTH:from;month<=to;month=shiftMonth(month,1))all.push(month);return all;};
 function keep(found:MonthsRead):void{for(const month of monthsFrom(found.from,found.to)){const name=found.profileId+' '+month;if((kept.get(name)?.at??0)<found.at)kept.set(name,found);}}
 function load(profileId:string,from:string,to:string,signal:AbortSignal):Promise<WorkoutsRead>{
  const run=loadAll(profileId,from,to,signal).finally(()=>{if(loading.get(profileId)===run)loading.delete(profileId);});
  loading.set(profileId,run);return run;
 }
 async function history(profileId:string,from:string,to:string,signal:AbortSignal):Promise<boolean>{
  const {state}=await (loading.get(profileId)??known.get(profileId)??load(profileId,to,to,signal));if(state!=='ready')return false;
  const missing=monthsFrom(from,to).filter(month=>!kept.has(profileId+' '+month));
  if(missing.length){await inTurn(missing,async month=>keep(await months(profileId,month,month,signal)));changed();}
  return true;
 }
 async function loadAll(profileId:string,from:string,to:string,signal:AbortSignal):Promise<WorkoutsRead>{
  const once=async()=>decodeBase(await get(profileId,'',signal),profileId);
  const base=async()=>{
   const found=await once();if(found.state!=='ready')return found;
   // Spare exercises and a workout for every day only add to what is there, so they are stored whether there is a plan or not.
   const {plan,waiting,waitingSpares:spares,waitingDaily:daily,waitingNames:names,waitingChanges:changes}=found;
   if(spares&&!spares.wrong)await take({command:'import-waiting-spares',profileId,id:spares.id});
   else if(daily&&!daily.wrong)await take({command:'import-waiting-daily',profileId,id:daily.id});
   // These are only reported when there is a plan.
   else if(names&&!names.wrong)await take({command:'import-waiting-names',profileId,id:names.id});
   else if(changes&&!changes.wrong)await take({command:'import-waiting-changes',profileId,id:changes.id});
   else if(!plan&&waiting&&!waiting.wrong)await take({command:'import-waiting-plan',profileId,id:waiting.id,expected:0});
   else return found;
   return once();
  };
  // The months can only be read once the storage is known to be set up.
  const ready=known.get(profileId)?.state==='ready',[found,early]=await Promise.all([base(),ready?months(profileId,from,to,signal):null]);
  const read:WorkoutsRead=found.state==='unavailable'?found:{...found,months:early??await months(profileId,from,to,signal)};
  known.set(profileId,read);if(read.state==='ready')keep(read.months);if(found.state==='ready')pictures.learn(profileId,found);
  changed();
  return read;
 }
 async function put(command:WorkoutCommand,key:string):Promise<Answer>{
  const body=JSON.stringify(command);let sent=false;
  if(!online())return 'unsent';
  if(new TextEncoder().encode(body).length>commandBytes(command.command))return {refused:409};
  try{
   const {status,data}=await send(WELLNESS_PATH,'PUT',key,()=>{sent=true;},body);
   if([400,404,409,412].includes(status))return {refused:status};
   decodeReceipt(data);return 'saved';
  }catch{return sent?'unknown':'unsent';}
 }
 async function check(key:string):Promise<boolean|null>{
  if(!online())return null;
  try{const {data}=await send(WELLNESS_PATH+'/reconcile','POST',key,()=>{});return exact(data,['saved'])&&typeof data.saved==='boolean'?data.saved:null;}catch{return null;}
 }
 const active=()=>key!==null&&session.canAccess(key,'health'),tries=delays?{delays}:{};
 const pictures=createPictures({put,check,active,read:(profileId,exerciseId,signal)=>get(profileId,'/pictures/'+exerciseId,signal)});
 const newest=async<T>(profileId:string,date:string,find:(found:WorkoutMonths)=>Version<T>)=>find(await months(profileId,monthOf(date),monthOf(date),AbortSignal.timeout(20000)));
 function hold<T,K extends Keeper<T>>(map:Map<string,Held<K>>,name:string,build:(onChange:()=>void)=>K,at=++clock):K{
  const keeper=build(()=>{const {stored}=held.keeper.getSnapshot();if(stored!==held.stored){held.stored=stored;held.at=++clock;}changed();});
  const held:Held<K>={keeper,at,stored:keeper.getSnapshot().stored,first:keeper.getSnapshot().data};
  map.set(name,held);return keeper;
 }
 const anyUnsaved=()=>[...sessions.values(),...climbs.values()].some(({keeper})=>keeper.unsaved());
 // Entered, but not a set yet, so nothing of it is sent: swaps and notes before the first set, and a circuit
 // that runs, or whose finished work is not logged yet.
 function onlyHere({keeper,first}:Held<SessionKeeper>):boolean{
  const {data}=keeper.getSnapshot(),timer=circuits.get(keeper.opening);if(data?.status!=='open')return false;
  return isBegun(keeper)&&data!==first||!!timer&&!timer.logged&&(!timer.ended||finishedWork(timer.course,timer.kept,timer.missed).length>0);
 }
 const wouldLose=()=>anyUnsaved()||[...sessions.values()].some(onlyHere);
 // Closing the tab or signing out would lose all of this, so both ask first. The event that signing out makes is for typed text
 // only (`SessionGate.tsx`): it names a workout by itself.
 const warn=(event:BeforeUnloadEvent)=>{active();if(event.isTrusted&&wouldLose())event.preventDefault();};
 function changed(){
  store.set(store.getSnapshot()+1);mark();
 }
 function mark(){
  const hold=key!==null&&wouldLose();if(hold===held)return;held=hold;
  setUnsaved(LOST,hold);
  if(typeof window!=='undefined')window[hold?'addEventListener':'removeEventListener']('beforeunload',warn);
 }
 // The workspace closed, but no answer said that the session is over. Only a workout with something that the server does not have yet stays, in this memory and
 // out of sight. Nothing is sent, because every request needs an open view.
 function wait(){
  const waits=(keeper:SessionKeeper)=>keeper.unsaved()||[...sessions.values()].some(held=>held.keeper===keeper&&onlyHere(held));
  if(opened){const {data,stored}=opened.keeper.getSnapshot();if(!waits(opened.keeper)&&data===stored.data)opened=null;}
  for(const [id,{keeper}] of sessions)if(!waits(keeper)&&keeper!==opened?.keeper)sessions.delete(id);
  for(const [name,{keeper}] of climbs)if(!keeper.unsaved())climbs.delete(name);
  known.clear();kept.clear();leaving.clear();bodies.clear();shown=null;
 }
 // Its session is over, so its unsaved work is gone too, and the next session never starts with it.
 function end(){stop();key=null;opened=null;shown=null;sessions.clear();climbs.clear();circuits.clear();known.clear();kept.clear();leaving.clear();bodies.clear();hurting.clear();}
 function retry(){for(const {keeper} of [...sessions.values(),...climbs.values()])keeper.retry();}
 // Follows the view. The next one is served only if the server confirmed the very same session for it.
 function follow(){
  if(active()||key===null)return;
  // Never held, unlike an unsaved workout: the server has them, so the next view reads them again.
  pictures.client.release();
  const {lapsedKey,status,instanceKey:next}=session.getSnapshot();
  if(lapsedKey!==key)end();
  else if(status!=='ready'||next===null)wait();
  else{key=next;read=reader(next);send=sender(next);retry();}
  mark();
 }
 // The page has to show the workout that is there, so it is read before this one is dropped. Without an
 // answer the save is simply tried again later.
 async function needless(profileId:string,date:string):Promise<Answer>{
  const now=known.get(profileId),{from,to}=now?.state==='ready'?now.months:{from:monthOf(date),to:monthOf(date)};
  return load(profileId,from,to,AbortSignal.timeout(20000)).then(():Answer=>'needless',():Answer=>'unsent');
 }
 function sessionKeeper(profileId:string,start:Saved<Session>|Session,auto:boolean,once=false):SessionKeeper{
  // The calories that were worked out again and the present name are only for showing: it starts from what is stored, so nothing has changed yet.
  const saved='revision' in start?{...start,data:asStored.get(start.data)??start.data}:null,data=saved?saved.data:start as Session,opening=saved?.id??crypto.randomUUID(),old=sessions.get(opening)?.keeper;
  if(old?.unsaved())return old;
  let id=opening,existed=false;
  // A deleted workout never comes back under its old id: an old copy of it could then match again.
  const renew=()=>{const held=sessions.get(id);sessions.delete(id);replaced.set(id,++clock);id=crypto.randomUUID();existed=false;if(held)sessions.set(id,held);if(auto&&opened?.keeper.opening===opening)rememberLogged(id);};
  const port:KeeperPort<Session>={check,active,
   async put(next,expected,key){
    if(expected>0)existed=true;else if(next&&existed)renew();
    // Once it was changed by hand it is saved like any other.
    if(once&&expected===0&&next===data){const answer=await put({command:'complete-workout-session',profileId,id,data:next,expected},key);return typeof answer==='object'&&answer.refused===412?needless(profileId,data.date):answer;}
    return put(next?{command:'save-workout-session',profileId,id,data:next,expected}:{command:'delete-workout-session',profileId,id,expected},key);
   },
   newest:()=>newest<Session>(profileId,data.date,found=>{const now=found.sessions.find(x=>x.id===id);return {revision:now?.revision??0,data:now?.data??null};})};
  return hold<Session,SessionKeeper>(sessions,id,onChange=>{
   const own=createKeeper<Session>(port,{...tries,onChange,stored:{revision:saved?.revision??0,data:saved?.data??null},data,auto,ready:worthStoring,mend:mended});
   // Every end and every correction comes through here, so the calories always belong to what is saved, and no
   // text can be there that the server refuses.
   // Those of an end that still waits to be saved count too, because the weight is forgotten when the workspace closes.
   const change=(next:Session|null,pause?:number)=>{const {data:now,stored}=own.getSnapshot();own.change(next&&next!==stored.data?withEnergy(withPlainTexts(next),body(profileId,next.date),now?.energy?now:stored.data,usual(profileId,next)):next,pause);};
   return Object.freeze({...own,change,get id(){return id;},opening,profileId,auto,name:data.name,date:data.date});
  });
 }
 // By a workout as it is shown, the one that is stored.
 const asStored=new WeakMap<Session,Session>();
 function asShown(entry:Saved<Session>,profileId:string):Saved<Session>{
  const read=known.get(profileId),name=read?.state==='ready'&&nameNow(read.plan?.data,entry.data.templateId)||entry.data.name,counted=restated(entry.data,body(profileId,entry.data.date),usual(profileId,entry.data)),data=name===counted.name?counted:{...counted,name};if(data===entry.data)return entry;
  asStored.set(data,entry.data);return {...entry,data};
 }
 function current(found:MonthsRead):MonthsRead{
  const later=[...sessions.values()].filter(({keeper,at})=>keeper.profileId===found.profileId&&at>found.at).map(({keeper})=>({id:keeper.id,...keeper.getSnapshot().stored})),newer=new Set(later.map(x=>x.id));
  const since=later.flatMap(({id,revision:saved,data})=>data&&monthOf(data.date)>=found.from&&monthOf(data.date)<=found.to?[{id,revision:saved,data}]:[]);
  const stairs=new Map(found.stairs.map(x=>[x.month,x]));
  for(const {keeper,at} of climbs.values()){
   const {date}=keeper,month=monthOf(date),{revision:saved,data}=keeper.getSnapshot().stored,read=stairs.get(month);
   if(keeper.profileId!==found.profileId||at<=found.at||month<found.from||month>found.to||!read&&!data)continue;
   const others=read?.days.filter(day=>day.date!==date)??[];
   stairs.set(month,{month,revision:Math.max(saved,read?.revision??0),days:data?[...others,{date,climbs:data}].sort((a,b)=>a.date<b.date?-1:1):others});
  }
  return {...found,stairs:[...stairs.values()].sort((a,b)=>a.month<b.month?-1:1),sessions:[...found.sessions.filter(x=>!newer.has(x.id)&&(replaced.get(x.id)??0)<=found.at),...since].map(entry=>asShown(entry,found.profileId)).sort(bySessionDate)};
 }
 function past(profileId:string,from:string,to:string):readonly Saved<Session>[]|null{
  const reads=new Map<MonthsRead,Set<string>>();if(known.get(profileId)?.state!=='ready')return null;
  for(const month of monthsFrom(from,to)){const read=kept.get(profileId+' '+month);if(!read)return null;reads.set(read,(reads.get(read)??new Set()).add(month));}
  return [...reads].flatMap(([read,own])=>current(read).sessions.filter(({data})=>own.has(monthOf(data.date)))).sort(bySessionDate);
 }
 function burnt(profileId:string,from:string,to:string):Burnt|null{
  const found=past(profileId,from,to),base=known.get(profileId);if(!found||base?.state!=='ready')return null;
  const plan=base.plan?.data??null,spans=base.daily?.spans??[],mark=dailyMark(spans);
  return {days:workoutDays(found,date=>body(profileId,date),session=>isExtra(spans,plan,session)?session.name:null,session=>usual(profileId,session)),marked:mark&&nameNow(plan,mark.templateId)};
 }
 const stop=session.subscribe(follow);
 const show=(next:Opened|null)=>{opened=next;rememberLogged(next?.keeper.auto?next.keeper.id:null);changed();};
 return Object.freeze({serves:(view:string)=>key===view,getSnapshot:store.getSnapshot,subscribe:store.subscribe,pictures:pictures.client,load,latest:(profileId:string)=>known.get(profileId)??null,
  open(profileId:string,start:Saved<Session>|Session,auto:boolean,finish=false){const keeper=sessionKeeper(profileId,start,auto);show({keeper,finish});return keeper;},
  complete(profileId:string,session:Session){const keeper=sessionKeeper(profileId,withEnergy(session,body(profileId,session.date),null,usual(profileId,session)),true,true);keeper.save();return keeper;},
  correct(profileId:string,entry:Saved<Session>,fix:(session:Session)=>Session){const keeper=sessionKeeper(profileId,entry,false),{data}=keeper.getSnapshot();if(keeper.unsaved()||!data)return;keeper.change(fix(data));keeper.save();},
  reopen(keeper:SessionKeeper){show({keeper,finish:false});},
  lastLogged(){try{return sessionStorage.getItem(LOGGING);}catch{return null;}},
  opened:(profileId:string)=>opened?.keeper.profileId===profileId?opened:null,
  close(){if(opened)circuits.delete(opened.keeper.opening);show(null);},
  show(id:string|null){shown=id;},shown:()=>shown,
  stairs(profileId:string,date:string,found:MonthsRead){
   const of=({stairs}:WorkoutMonths):Version<number>=>{const month=stairs.find(x=>x.month===monthOf(date));return {revision:month?.revision??0,data:month?.days.find(day=>day.date===date)?.climbs??0};};
   const name=profileId+' '+date,old=climbs.get(name);if(old&&(old.keeper.unsaved()||old.at>=found.at))return old.keeper;
   const port:KeeperPort<number>={check,active,put:(total,expected,key)=>put({command:'save-workout-stairs',profileId,date,climbs:total??0,expected},key),newest:()=>newest<number>(profileId,date,of)},stored=of(found);
   return hold<number,StairKeeper>(climbs,name,onChange=>Object.freeze({...createKeeper<number>(port,{...tries,onChange,stored,data:stored.data,auto:true}),profileId,date}),found.at);
  },
  weigh(profileId:string,bodyOn:(date:string)=>Body|null){if(!active())return;bodies.set(profileId,bodyOn);changed();},hurt(profileId:string,date:string){if(!active())return;hurting.set(profileId,date);changed();},hurtOn:(profileId:string)=>hurting.get(profileId)??null,body,current,history,past,burnt,
  begun:(profileId:string)=>[...sessions.values()].map(({keeper})=>keeper).filter(x=>x.profileId===profileId&&isBegun(x)),
  circuit:(opening:string)=>circuits.get(opening)??null,
  keepCircuit(opening:string,timer:Timer|null){if(key===null)return;if(timer)circuits.set(opening,timer);else circuits.delete(opening);mark();},
  unsaved:(profileId:string)=>[...sessions.values()].map(({keeper})=>keeper).filter(x=>x.profileId===profileId&&x.unsaved()),
  unsavedStairs:(profileId:string)=>[...climbs.values()].map(({keeper})=>keeper).filter(x=>x.profileId===profileId&&x.unsaved()),
  discard(id:string){
   if(opened?.keeper.id===id)show(null);
   const keeper=sessions.get(id)?.keeper;if(!keeper?.unsaved())return false;
   keeper.change(null);keeper.save();keeper.retry();return true;
  },
  follow(id:string,client:Pick<WellnessClient,'getSnapshot'|'subscribe'>){
   const settled=()=>['idle','refused'].includes(client.getSnapshot().write.phase);
   // Another change is still under way, so nothing is sent.
   if(!settled()||leaving.has(id))return;
   leaving.add(id);changed();
   const stop=client.subscribe(()=>{
    if(!settled())return;stop();leaving.delete(id);
    if(client.getSnapshot().write.phase==='idle'){replaced.set(id,++clock);if(!sessions.get(id)?.keeper.unsaved())sessions.delete(id);}
    changed();
   });
  },
  deleting:(id:string)=>leaving.has(id),
  endedElsewhere(found:MonthsRead){
   const held=opened&&sessions.get(opened.keeper.id);if(!held)return false;
   const {keeper,at}=held,month=monthOf(keeper.date),now=found.sessions.find(x=>x.id===keeper.id);
   return keeper.auto&&keeper.profileId===found.profileId&&month>=found.from&&month<=found.to&&at<found.at&&!keeper.unsaved()&&keeper.getSnapshot().stored.revision>0&&now?.data.status!=='open';
  },
  anyUnsaved,retry
 });
}
