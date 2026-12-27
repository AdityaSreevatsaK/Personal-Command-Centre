// Browser side of the owner-only Workouts records. Values live in memory only: never in storage,
// a URL, a log or the homepage.
import {opaque,revision} from '../../../../api/src/modules/health/domain';
import {exact,monthOf,MAX_COMMAND_BYTES,WELLNESS_PATH} from '../../../../api/src/modules/health/wellness';
import {bySessionDate,decodeExercise,decodePlan,decodeSession,decodeStairs,doneSets,validMonth,WORKOUT_LIMITS,type Exercise,type Saved,type Session,type StairDay,type WorkoutBase,type WorkoutCommand,type WorkoutMonths} from '../../../../api/src/modules/health/workouts';
import {featureTransport,readData,type FeatureSession} from '../workspace/feature-read';
import {createStore,type Store} from '../workspace/resilient-read';
import {unsavedWork} from '../../core/unsaved-work';
import {createWellnessSend,decodeReceipt} from './wellness-client';
import {createKeeper,type Answer,type Keeper,type KeeperPort,type Version} from './workout-keeper';
const invalid=()=>Error('UNAVAILABLE');
const array=(v:unknown,max:number):readonly unknown[]=>{if(!Array.isArray(v)||v.length>max)throw invalid();return v;};
function record<T>(v:unknown,decode:(data:unknown)=>T|null):Saved<T>{
 if(!exact(v,['id','revision','data'])||!opaque(v.id)||!revision(v.revision))throw invalid();
 const data=decode(v.data);if(!data)throw invalid();
 return {id:v.id,revision:v.revision,data};
}
// Records that name another profile are refused, so they can never be shown here.
export function decodeBase(v:unknown,profileId:string):WorkoutBase{
 if(exact(v,['state'])&&v.state==='unavailable')return {state:'unavailable'};
 if(!exact(v,['state','profileId','plan','exercises'])||v.state!=='ready'||v.profileId!==profileId)throw invalid();
 const exercises=array(v.exercises,WORKOUT_LIMITS.exercises).map(raw=>record<Exercise>(raw,decodeExercise));
 if(v.plan===null)return {state:'ready',profileId,plan:null,exercises};
 if(!exact(v.plan,['revision','data'])||!revision(v.plan.revision))throw invalid();
 const data=decodePlan(v.plan.data);if(!data)throw invalid();
 return {state:'ready',profileId,plan:{revision:v.plan.revision,data},exercises};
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
export type WorkoutsClient=Store<number>&Readonly<{
 load(profileId:string,from:string,to:string,signal:AbortSignal):Promise<WorkoutsRead>;
 // The newest read of a profile, so another view of it can show something at once.
 latest(profileId:string):WorkoutsRead|null;
 // The workout that is being logged or corrected. `finish` opens it on its last step.
 open(profileId:string,start:Saved<Session>|Session,auto:boolean,finish?:boolean):SessionKeeper;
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
 // What was read, with everything that has been saved since.
 current(read:MonthsRead):MonthsRead;
 // Closes a workout that is to be deleted. One that still has changes waiting is also deleted here, after
 // them and in the same order. False when it has none.
 discard(id:string):boolean;
 // Workouts of a profile with changes that are not saved yet.
 unsaved(profileId:string):readonly SessionKeeper[];
 anyUnsaved():boolean;
 retry():void;
}>;
const LOST='A workout is not saved yet.';
// Only the random id of the workout being logged, in this tab only. It says nothing about the workout.
const LOGGING='pcc.workouts.logging.v1';
function rememberLogged(id:string|null):void{try{if(id===null)sessionStorage.removeItem(LOGGING);else sessionStorage.setItem(LOGGING,id);}catch{/* a reload then goes on with the newest open one */}}
type StairKeeper=Keeper<number>&Readonly<{profileId:string;date:string}>;
type Held<K>={keeper:K;at:number;stored:unknown};
// A workout is stored once it holds a confirmed set, or a record of discomfort.
export const worthStoring=(session:Session)=>session.items.some(item=>item.discomfort.length>0||doneSets(item).length>0);
// The server refuses a start in its future, so the device's clock is wrong and says nothing of use.
const withoutClock=(session:Session,status:number):Session|null=>status===400&&session.startedAtMs!==null?{...session,startedAtMs:null}:null;
export function createWorkoutsClient(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,online:()=>boolean=()=>navigator.onLine,delays?:readonly number[]):WorkoutsClient{
 const store=createStore(0),known=new Map<string,WorkoutsRead>();let clock=0,opened:Opened|null=null,shown:string|null=null,held=false;
 const read=featureTransport(session,instanceKey,'health',path=>path.startsWith(WELLNESS_PATH+'/')&&/^\/[A-Za-z0-9_-]{1,128}\/workouts(?:\/\d{4}-\d{2}_\d{4}-\d{2})?$/.test(path.slice(WELLNESS_PATH.length)),transport);
 // Asking for the scope first would end the whole session, and with it the workout on the screen,
 // whenever the connection drops for a moment. The server still checks the session and its token.
 const send=createWellnessSend(session,instanceKey,transport,false);
 const sessions=new Map<string,Held<SessionKeeper>>(),replaced=new Map<string,number>(),climbs=new Map<string,Held<StairKeeper>>();
 const get=(profileId:string,suffix:string,signal:AbortSignal)=>readData(read,WELLNESS_PATH+'/'+profileId+'/workouts'+suffix,signal);
 async function months(profileId:string,from:string,to:string,signal:AbortSignal):Promise<MonthsRead>{
  const parts:Promise<WorkoutMonths>[]=[],at=++clock;
  for(let start=from;start<=to;start=shiftMonth(start,WORKOUT_LIMITS.months)){
   const last=shiftMonth(start,WORKOUT_LIMITS.months-1),end=last<to?last:to,first=start;
   parts.push(get(profileId,'/'+first+'_'+end,signal).then(found=>decodeMonths(found,profileId,first,end)));
  }
  const all=await Promise.all(parts);
  return {profileId,from,to,at,sessions:all.flatMap(part=>part.sessions),stairs:all.flatMap(part=>part.stairs)};
 }
 async function load(profileId:string,from:string,to:string,signal:AbortSignal):Promise<WorkoutsRead>{
  const base=async()=>decodeBase(await get(profileId,'',signal),profileId);
  // The months can only be read once the storage is known to be set up.
  const ready=known.get(profileId)?.state==='ready',[found,early]=await Promise.all([base(),ready?months(profileId,from,to,signal):null]);
  const read:WorkoutsRead=found.state==='unavailable'?found:{...found,months:early??await months(profileId,from,to,signal)};
  known.set(profileId,read);return read;
 }
 async function put(command:WorkoutCommand,key:string):Promise<Answer>{
  const body=JSON.stringify(command);let sent=false;
  if(!online())return 'unsent';
  if(new TextEncoder().encode(body).length>MAX_COMMAND_BYTES)return {refused:409};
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
 const active=()=>session.canAccess(instanceKey,'health'),tries=delays?{delays}:{};
 const newest=async<T>(profileId:string,date:string,find:(found:WorkoutMonths)=>Version<T>)=>find(await months(profileId,monthOf(date),monthOf(date),AbortSignal.timeout(20000)));
 function hold<T,K extends Keeper<T>>(map:Map<string,Held<K>>,name:string,build:(onChange:()=>void)=>K,at=++clock):K{
  const keeper=build(()=>{const {stored}=held.keeper.getSnapshot();if(stored!==held.stored){held.stored=stored;held.at=++clock;}changed();});
  const held:Held<K>={keeper,at,stored:keeper.getSnapshot().stored};
  map.set(name,held);return keeper;
 }
 const anyUnsaved=()=>[...sessions.values(),...climbs.values()].some(({keeper})=>keeper.unsaved());
 // Closing the tab or signing out would lose what is not saved yet, so both ask first.
 const warn=(event:BeforeUnloadEvent)=>{if(active())event.preventDefault();};
 function changed(){
  store.set(store.getSnapshot()+1);mark();
 }
 // Once the session has ended its unsaved work is gone too, so the next session never starts with it.
 function mark(){
  const hold=active()&&anyUnsaved();if(hold===held)return;held=hold;
  if(hold)unsavedWork.add(LOST);else unsavedWork.delete(LOST);
  if(typeof window!=='undefined')window[hold?'addEventListener':'removeEventListener']('beforeunload',warn);
 }
 function sessionKeeper(profileId:string,start:Saved<Session>|Session,auto:boolean):SessionKeeper{
  const saved='revision' in start?start:null,data=saved?saved.data:start as Session,opening=saved?.id??crypto.randomUUID(),old=sessions.get(opening)?.keeper;
  if(old?.unsaved())return old;
  let id=opening,existed=false;
  // A deleted workout never comes back under its old id: an old copy of it could then match again.
  const renew=()=>{const held=sessions.get(id);sessions.delete(id);replaced.set(id,++clock);id=crypto.randomUUID();existed=false;if(held)sessions.set(id,held);if(auto&&opened?.keeper.opening===opening)rememberLogged(id);};
  const port:KeeperPort<Session>={check,active,
   put(next,expected,key){if(expected>0)existed=true;else if(next&&existed)renew();return put(next?{command:'save-workout-session',profileId,id,data:next,expected}:{command:'delete-workout-session',profileId,id,expected},key);},
   newest:()=>newest<Session>(profileId,data.date,found=>{const now=found.sessions.find(x=>x.id===id);return {revision:now?.revision??0,data:now?.data??null};})};
  return hold<Session,SessionKeeper>(sessions,id,onChange=>Object.freeze({...createKeeper<Session>(port,{...tries,onChange,stored:{revision:saved?.revision??0,data:saved?.data??null},data,auto,ready:worthStoring,mend:withoutClock}),get id(){return id;},opening,profileId,auto,name:data.name,date:data.date}));
 }
 const stop=session.subscribe(()=>{if(!active()){stop();mark();}});
 const show=(next:Opened|null)=>{opened=next;rememberLogged(next?.keeper.auto?next.keeper.id:null);changed();};
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,load,latest:(profileId:string)=>known.get(profileId)??null,
  open(profileId:string,start:Saved<Session>|Session,auto:boolean,finish=false){const keeper=sessionKeeper(profileId,start,auto);show({keeper,finish});return keeper;},
  reopen(keeper:SessionKeeper){show({keeper,finish:false});},
  lastLogged(){try{return sessionStorage.getItem(LOGGING);}catch{return null;}},
  opened:(profileId:string)=>opened?.keeper.profileId===profileId?opened:null,
  close(){show(null);},
  show(id:string|null){shown=id;},shown:()=>shown,
  stairs(profileId:string,date:string,found:MonthsRead){
   const of=({stairs}:WorkoutMonths):Version<number>=>{const month=stairs.find(x=>x.month===monthOf(date));return {revision:month?.revision??0,data:month?.days.find(day=>day.date===date)?.climbs??0};};
   const name=profileId+' '+date,old=climbs.get(name);if(old&&(old.keeper.unsaved()||old.at>=found.at))return old.keeper;
   const port:KeeperPort<number>={check,active,put:(total,expected,key)=>put({command:'save-workout-stairs',profileId,date,climbs:total??0,expected},key),newest:()=>newest<number>(profileId,date,of)},stored=of(found);
   return hold<number,StairKeeper>(climbs,name,onChange=>Object.freeze({...createKeeper<number>(port,{...tries,onChange,stored,data:stored.data,auto:true}),profileId,date}),found.at);
  },
  current(found:MonthsRead){
   const later=[...sessions.values()].filter(({keeper,at})=>keeper.profileId===found.profileId&&at>found.at).map(({keeper})=>({id:keeper.id,...keeper.getSnapshot().stored})),newer=new Set(later.map(x=>x.id));
   const kept=later.flatMap(({id,revision:saved,data})=>data&&monthOf(data.date)>=found.from&&monthOf(data.date)<=found.to?[{id,revision:saved,data}]:[]);
   const stairs=new Map(found.stairs.map(x=>[x.month,x]));
   for(const {keeper,at} of climbs.values()){
    const {date}=keeper,month=monthOf(date),{revision:saved,data}=keeper.getSnapshot().stored,read=stairs.get(month);
    if(keeper.profileId!==found.profileId||at<=found.at||month<found.from||month>found.to||!read&&!data)continue;
    const others=read?.days.filter(day=>day.date!==date)??[];
    stairs.set(month,{month,revision:Math.max(saved,read?.revision??0),days:data?[...others,{date,climbs:data}].sort((a,b)=>a.date<b.date?-1:1):others});
   }
   return {...found,stairs:[...stairs.values()].sort((a,b)=>a.month<b.month?-1:1),sessions:[...found.sessions.filter(x=>!newer.has(x.id)&&(replaced.get(x.id)??0)<=found.at),...kept].sort(bySessionDate)};
  },
  unsaved:(profileId:string)=>[...sessions.values()].map(({keeper})=>keeper).filter(x=>x.profileId===profileId&&x.unsaved()),
  discard(id:string){
   if(opened?.keeper.id===id)show(null);
   const keeper=sessions.get(id)?.keeper;if(!keeper?.unsaved())return false;
   keeper.change(null);keeper.save();keeper.retry();return true;
  },
  anyUnsaved,
  retry(){for(const {keeper} of [...sessions.values(),...climbs.values()])keeper.retry();}
 });
}
