// The daily encrypted backup. It runs only with all four settings, and only for its own
// token. Nothing about a run is logged or stored: the dataset itself shows what exists.
import type {ModuleHandler} from '../../core/application';
import type {AdmissionDatabase} from '../../core/productivity-admission';
import {isSchedulerCall,readSchedulerToken,schedulerReply} from '../../core/scheduler-call';
import type {BackupStatus} from '../../../../../packages/shared-core/backup-status';
import {exportDatabase} from './export';
import {MIN_SEALED_LENGTH,readBackupPublicKey,sealForOwner} from './seal';
import {createBackupStore,type BackupStore,type StoreView} from './store';
export const BACKUP_PATH='/api/v1/scheduler/backup';
export type BackupBindings=Readonly<{PCC_BACKUP_DATASET?:string;PCC_BACKUP_HF_TOKEN?:string;PCC_BACKUP_PUBLIC_KEY?:string;PCC_BACKUP_SCHEDULER_TOKEN?:string}>;
type Settings=Readonly<{store:BackupStore;owner:CryptoKey;trigger:string}>;
const HOUR=3600000,DAILY=14,MONTHLY=6,FILE=/^(\d{4}-\d{2}-\d{2})\.jwe$/;
const indianDay=(ms:number)=>new Date(ms+5.5*HOUR).toISOString().slice(0,10),month=(day:string)=>day.slice(0,7);
async function readSettings(env:BackupBindings,transport:typeof fetch):Promise<Settings|'off'|'invalid'>{
 const {PCC_BACKUP_DATASET:dataset,PCC_BACKUP_HF_TOKEN:token,PCC_BACKUP_PUBLIC_KEY:key,PCC_BACKUP_SCHEDULER_TOKEN:raw}=env;
 if([dataset,token,key,raw].every(x=>x===undefined))return 'off';
 const owner=await readBackupPublicKey(key),trigger=readSchedulerToken(raw);
 if(!owner||!trigger||typeof dataset!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(dataset)||typeof token!=='string'||!/^hf_[A-Za-z0-9]{20,200}$/.test(token))return 'invalid';
 return {store:createBackupStore(dataset,token,transport),owner,trigger};
}
// Only files that can be real count: not dated after today, and not too small.
const backupDays=(files:ReadonlyMap<string,number>,today:string)=>[...files].flatMap(([name,size])=>size<MIN_SEALED_LENGTH?[]:FILE.exec(name)?.[1]??[]).filter(day=>day<=today).sort();
// Keeps the newest 14 and the first of each of the newest 6 months. Counting backups
// instead of their age means that nothing is deleted while no new ones arrive.
export function expiredDays(days:readonly string[]):string[]{
 const sorted=[...days].sort(),first=new Map<string,string>();
 for(const day of sorted)if(!first.has(month(day)))first.set(month(day),day);
 const kept=new Set([...sorted.slice(-DAILY),...[...first.values()].slice(-MONTHLY)]);
 return sorted.filter(day=>!kept.has(day));
}
// Runs after every call that finds today's backup stored, so the second call of the night
// repeats a clean-up that failed. The history is cleared with the first backup of a new month.
async function tidy(store:BackupStore,{head,files}:Extract<StoreView,{state:'private'}>,today:string):Promise<void>{
 const days=backupDays(files,today),old=expiredDays(days),previous=days.at(-2);
 if(old.length&&!await store.remove(head,old.map(day=>day+'.jwe')))return;
 if(previous!==undefined&&month(previous)!==month(today))await store.forgetHistory();
}
async function runBackup({store,owner}:Settings,db:AdmissionDatabase,clock:()=>number):Promise<'saved'|'already'|null>{
 const now=clock(),day=indianDay(now),name=day+'.jwe',before=await store.view();
 // Nothing is even read from the database until the dataset is known to be private.
 if(before.state!=='private')return null;
 if(backupDays(before.files,day).includes(day)){await tidy(store,before,day);return 'already';}
 const sealed=await sealForOwner(await exportDatabase(db,new Date(now).toISOString()),owner);
 const added=await store.add(before.head,name,sealed),after=await store.view();
 // Saved means listed there, at full size, in a dataset that is still private. Without a
 // confirmed save it can still be there: the answer was lost, or another call was first.
 if(after.state!=='private'||!backupDays(after.files,day).includes(day)||added&&after.files.get(name)!==sealed.length)return null;
 // Today's backup is safe, so a failed clean-up is not a failed run.
 await tidy(store,after,day);
 return 'saved';
}
export async function handleBackupRun(request:Request,env:BackupBindings,options:Readonly<{origin:string;db:AdmissionDatabase;transport:typeof fetch;clock:()=>number}>):Promise<Response>{
 try{
  const settings=await readSettings(env,options.transport);
  if(typeof settings==='string'||!await isSchedulerCall(request,options.origin+BACKUP_PATH,settings.trigger))return schedulerReply(404);
  const state=await runBackup(settings,options.db,options.clock);
  return state?schedulerReply(200,{ok:true,state}):schedulerReply(503);
 }catch{return schedulerReply(503);}
}
async function readStatus(env:BackupBindings,transport:typeof fetch,clock:()=>number):Promise<BackupStatus>{
 const settings=await readSettings(env,transport),problem=(state:'none'|'public'|'denied'|'unavailable'|'setting')=>({connected:true,state,last:null,kept:0}) as const;
 if(settings==='off')return {connected:false};
 if(settings==='invalid')return problem('setting');
 const view=await settings.store.view();if(view.state!=='private')return problem(view.state);
 const now=clock(),days=backupDays(view.files,indianDay(now)),last=days.at(-1);if(last===undefined)return problem('none');
 // The run is at night, and GitHub may start it hours late, so today's is expected from noon.
 return {connected:true,state:last<indianDay(now-12*HOUR)?'late':'ok',last,kept:days.length};
}
export const createBackupStatus=(env:BackupBindings,transport:typeof fetch,clock:()=>number):ModuleHandler=>async()=>Response.json({ok:true,data:await readStatus(env,transport,clock)});
