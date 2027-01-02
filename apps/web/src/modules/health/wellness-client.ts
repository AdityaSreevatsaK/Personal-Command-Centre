// Browser side of the owner-only Wellness records. Values live in memory only:
// never in storage, a URL or a log, and on the homepage only while the owner closes the day.
import {opaque,revision} from '../../../../api/src/modules/health/domain';
import {commandBytes,decodeDay,decodeMedical,decodeProfileContent,exact,rangeKeys,WELLNESS_PATH,type Ailment,type ImportCounts,type MedicalData,type MedicalKind,type MedicalRecord,type Medicine,type WellnessCommand,type WellnessDay,type WellnessDays,type WellnessMedical,type WellnessOverview,type WellnessProfile,type WellnessReceipt} from '../../../../api/src/modules/health/wellness';
import type {WorkoutCommand} from '../../../../api/src/modules/health/workouts';
import {noAnswer,ReadError} from '../../core/scoped-read';
import {createHeldReads} from '../../core/held-reads';
import {boundedJson} from '../workspace/session-client';
import {showToast} from '../../core/toast-store';
import {featureTransport,readData,type FeatureSession} from '../workspace/feature-read';
import {createStore,type Store} from '../workspace/resilient-read';
// refused: certainly not saved. unconfirmed: it was sent and no clear answer came
// back, so only a check of the original key may follow. It is never sent again.
export type WellnessWrite=Readonly<{phase:'idle'|'saving'|'refused'|'unconfirmed'|'checking';notice:string}>;
// Version rises whenever saved records may have changed, so open views read again.
// The Wellness pages, Workouts, the doctor page and the evening close share one answer of each kind for
// each profile. `forget` makes the next read a new one.
export type WellnessState=Readonly<{profileId:string|null;version:number;write:WellnessWrite}>;
export type WellnessClient=Store<WellnessState>&Readonly<{
 // Whose computer this is, if it is not the owner's own sign-in. Every screen starts with that person's profile.
 person:string|null;
 choose(profileId:string):void;forget():void;overview(signal:AbortSignal):Promise<WellnessOverview>;days(profileId:string,signal:AbortSignal):Promise<WellnessDays>;medical(profileId:string,signal:AbortSignal):Promise<WellnessMedical>;
 write(command:WellnessCommand|WorkoutCommand):Promise<WellnessReceipt|null>;check():Promise<void>;
}>;
const invalid=()=>Error('UNAVAILABLE');
// Short, because another device can change the records too. A save over an older month is refused.
export const SHARED_MS=300000;
const array=(v:unknown,max:number):readonly unknown[]=>{if(!Array.isArray(v)||v.length>max)throw invalid();return v;};
export function decodeOverview(v:unknown):WellnessOverview{
 if(exact(v,['state'])&&v.state==='unavailable')return {state:'unavailable'};
 if(!exact(v,['state','profiles'])||v.state!=='ready')throw invalid();
 const profiles=array(v.profiles,2).map((p):WellnessProfile=>{if(!exact(p,['id','slot','name','revision','heightMm','targetWeightG','targetSteps',...rangeKeys(p)]))throw invalid();const {id,slot,revision:saved,...rest}=p,content=decodeProfileContent(rest);if(!opaque(id)||slot!==1&&slot!==2||!revision(saved)||!content)throw invalid();return {id,slot,revision:saved,...content};});
 if(new Set(profiles.map(p=>p.slot)).size!==profiles.length)throw invalid();
 return {state:'ready',profiles};
}
// Records that name another profile are refused, so they can never be shown here.
export function decodeDays(v:unknown,profileId:string):WellnessDays{
 if(!exact(v,['profileId','revisions','days'])||v.profileId!==profileId||!v.revisions||typeof v.revisions!=='object'||Object.values(v.revisions).some(x=>!revision(x)))throw invalid();
 const days=array(v.days,37200).map((raw):WellnessDay=>{const day=decodeDay(raw);if(!day)throw invalid();return day;});
 if(days.some((day,i)=>i>0&&days[i-1]!.date>=day.date))throw invalid();
 return {profileId,revisions:v.revisions as Record<string,number>,days};
}
function decodeRecords<T extends MedicalData>(kind:MedicalKind,v:unknown):readonly MedicalRecord<T>[]{
 return array(v,100).map(raw=>{if(!exact(raw,['id','revision','data'])||!opaque(raw.id)||!revision(raw.revision))throw invalid();const data=decodeMedical(kind,raw.data);if(!data)throw invalid();return {id:raw.id,revision:raw.revision,data:data as T};});
}
export function decodeMedicalList(v:unknown,profileId:string):WellnessMedical{
 if(!exact(v,['profileId','ailments','medicines'])||v.profileId!==profileId)throw invalid();
 return {profileId,ailments:decodeRecords<Ailment>('health-condition',v.ailments),medicines:decodeRecords<Medicine>('health-medicine',v.medicines)};
}
export function decodeReceipt(v:unknown):WellnessReceipt{
 if(exact(v,['saved'])&&v.saved===true)return {saved:true};
 const counts=exact(v,['saved','imported'])&&v.saved===true?v.imported:null;
 if(!exact(counts,['added','duplicates','conflicts'])||Object.values(counts).some(n=>typeof n!=='number'||!Number.isSafeInteger(n)||n<0))throw invalid();
 return {saved:true,imported:counts as ImportCounts};
}
export const refusals:Readonly<Record<number,string>>={400:'Not saved. Check the values and try again.',404:'Not saved. That record no longer exists, so this page has been refreshed.',409:'Not saved. This month is full: there is no room for more readings in it. Nothing was changed.',412:'Not saved. The record had changed since this page read it, so the page has been refreshed.'};
const LARGE_PLAN='Not saved. This plan is too large to store. Use fewer or shorter workouts, then save it again. Nothing was changed.',FULL_EXERCISES='Not saved. There is no room for more exercises. Nothing was changed.';
// An import stores everything in the file or nothing.
const PLAN_IMPORT:Readonly<Record<number,string>>={
 400:'Nothing was imported. The file no longer fits the exercises in your list, so the page has been refreshed. Look at the file again.',
 404:'Nothing was imported. The plan that it would replace no longer exists, so the page has been refreshed.',
 409:'Nothing was imported. There is no room for this many exercises, or the plan is too large. Use a file with fewer of them.',
 412:'Nothing was imported. Your plan was changed meanwhile, so the page has been refreshed. Look at what would be replaced, then import again.'
};
// A waiting plan that is gone was answered on another page, so there the ordinary words fit.
const refusalOf=(command:string,status:number)=>command==='import-workout-plan'||command==='import-waiting-plan'&&status!==404?PLAN_IMPORT[status]:status!==409?refusals[status]:command==='save-workout-plan'||command==='raise-workout-plan'||command==='restore-workout-plan'?LARGE_PLAN:command==='save-workout-exercise'||command==='import-workout-exercises'?FULL_EXERCISES:refusals[409];
// The server gives 503 when it could not finish. That is no refusal: the change may still have been stored.
const UNCONFIRMED='This change may or may not have been saved. It has not been sent again.',UNCONFIRMED_PLAN='The server could not finish the import, so the file may or may not have been stored. If it was, all of it was. It has not been sent again.';
export type WellnessSend=(path:string,method:'PUT'|'POST',key:string,onSend:()=>void,body?:string)=>Promise<Readonly<{status:number;data:unknown}>>;
// `verified` asks for the session scope before each request. Without it a request still carries this
// session's own token, and the server checks the live session either way.
export function createWellnessSend(session:FeatureSession,instanceKey:string,transport:typeof fetch,verified=true):WellnessSend{
 const csrf=()=>session.canAccess(instanceKey,'health')?session.csrfFor(instanceKey):null;
 return async(path,method,key,onSend,body)=>{
  const signal=AbortSignal.timeout(20000);
  if(verified&&(!await session.verifyFeature(instanceKey,'health',signal)||signal.aborted))throw invalid();
  const token=csrf();if(!token)throw invalid();
  onSend();
  const r=await transport(path,{method,headers:{'Idempotency-Key':key,'X-CSRF-Token':token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body}),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
  if(r.status===401||r.status===403){session.invalidate(instanceKey);throw invalid();}
  const reply=await boundedJson(r);if(csrf()!==token)throw invalid();
  return {status:r.status,data:r.status===200&&exact(reply,['ok','data'])&&reply.ok===true?reply.data:null};
 };
}
export function createWellnessClient(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,newKey:()=>string=()=>crypto.randomUUID(),person:string|null=null):WellnessClient{
 const store=createStore<WellnessState>({profileId:null,version:0,write:{phase:'idle',notice:''}}),shared=createHeldReads(SHARED_MS);let original:string|null=null;
 const set=(change:Partial<WellnessState>)=>store.set({...store.getSnapshot(),...change}),settle=(write:WellnessWrite,changed:boolean)=>{const {version}=store.getSnapshot();shared.clear();set({write,version:changed?version+1:version});if(write.phase==='idle'&&write.notice)showToast(write.notice);};
 const read=featureTransport(session,instanceKey,'health',path=>path===WELLNESS_PATH||path.startsWith(WELLNESS_PATH+'/')&&/^\/[A-Za-z0-9_-]{1,128}\/(days|medical)$/.test(path.slice(WELLNESS_PATH.length)),transport);
 const send=createWellnessSend(session,instanceKey,transport);
 // Nothing is held after signing out.
 session.subscribe(()=>{if(!session.canAccess(instanceKey,'health'))shared.clear();});
 // While a save is under way or unconfirmed, what is stored can change at any moment, so nothing is shared.
 async function once<T>(path:string,decode:(data:unknown)=>T,signal:AbortSignal,keep?:(value:T)=>boolean):Promise<T>{
  // A new read checks the session itself. An answer that is already here is handed on only after a check of its own.
  if(shared.holds(path)&&!await session.verifyFeature(instanceKey,'health',signal))throw new ReadError('ended');
  const {phase}=store.getSnapshot().write,get=async(until:AbortSignal)=>decode(await readData(read,path,until));
  return (phase==='idle'||phase==='refused')&&session.canAccess(instanceKey,'health')?shared.read(path,get,signal,keep):get(signal);
 }
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,person,
  choose(profileId:string){if(store.getSnapshot().write.phase!=='saving')set({profileId});},
  forget:shared.clear,
  overview:(signal:AbortSignal)=>once(WELLNESS_PATH,decodeOverview,signal,({state})=>state==='ready'),
  days:(profileId:string,signal:AbortSignal)=>once(WELLNESS_PATH+'/'+profileId+'/days',data=>decodeDays(data,profileId),signal),
  medical:(profileId:string,signal:AbortSignal)=>once(WELLNESS_PATH+'/'+profileId+'/medical',data=>decodeMedicalList(data,profileId),signal),
  async write(command:WellnessCommand|WorkoutCommand){
   const {phase}=store.getSnapshot().write;if(phase!=='idle'&&phase!=='refused')return null;
   const body=JSON.stringify(command);let sent=false,answer=0;
   if(new TextEncoder().encode(body).length>commandBytes(command.command)){settle({phase:'refused',notice:(command.command==='save-workout-plan'||command.command==='raise-workout-plan'||command.command==='import-workout-plan'?refusalOf(command.command,409):refusals[400])!},false);return null;}
   settle({phase:'saving',notice:'Saving…'},false);
   try{
    const key=newKey(),{status,data}=await send(WELLNESS_PATH,'PUT',key,()=>{sent=true;original=key;},body),refusal=refusalOf(command.command,status);answer=status;
    if(refusal){original=null;settle({phase:'refused',notice:refusal},status!==400||command.command==='import-workout-plan');return null;}
    const receipt=decodeReceipt(data);original=null;settle({phase:'idle',notice:'Saved.'},true);return receipt;
   }catch(error){
    if(sent)settle({phase:'unconfirmed',notice:answer===503&&command.command==='import-workout-plan'?UNCONFIRMED_PLAN:UNCONFIRMED},false);
    else settle({phase:'refused',notice:noAnswer(error)?'Not saved. The server could not be reached. Try again.':'Not sent. The session could not be verified.'},false);
    return null;
   }
  },
  async check(){
   if(!original||store.getSnapshot().write.phase!=='unconfirmed')return;
   settle({phase:'checking',notice:'Checking the original change…'},false);
   try{
    const {data}=await send(WELLNESS_PATH+'/reconcile','POST',original,()=>{});
    if(!exact(data,['saved'])||typeof data.saved!=='boolean')throw invalid();
    original=null;settle(data.saved?{phase:'idle',notice:'Checked: the change was saved.'}:{phase:'refused',notice:'Checked: the change was not saved. You can enter it again.'},true);
   }catch{settle({phase:'unconfirmed',notice:'The check could not be completed. The change has not been sent again.'},false);}
  }
 });
}
