// An ordinary to-do for a day that Wellness has no steps for. The task email's call adds it, for the
// day before, and it is ticked off once every profile has steps for that day. Its title names the
// day and the profiles, never a value. Nothing here is logged or returned to a caller.
import type {AdmissionDatabase} from '../../core/productivity-admission';
import type {PrivateRecordBox} from '../../core/private-records';
import {isSealed,openTask,sealingFrom,sealingRead} from '../../core/task-content';
import {saveWithoutSession,unattendedGuard,type UnattendedScope} from '../../core/unattended-planner';
import {decodeMonth,decodeProfileContent,monthOf,wellnessToday} from '../health/wellness';
import {create,mutate,type Context,type Item,type Plan,type Result} from '../productivity/domain';
export type StepsReminderPort=Readonly<{db:AdmissionDatabase;policy:UnattendedScope;box:PrivateRecordBox}>;
type Row=Record<string,unknown>;
type Profile=Readonly<{id:string;revision:number;sealed:string}>;
// How far back an open reminder is looked for, and how many one call ticks off. The next email's
// call takes the rest, so a large import stays within the free plan's limit on statements in one request.
const DAY=86400000,LOOK_BACK=31,MOST_TICKS=5;
const unavailable=()=>Error('steps reminder');
const dayBefore=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')-days*DAY).toISOString().slice(0,10);
// The same id for a day every time. A deleted or finished item keeps its row, so a day is never added
// twice. The id is readable in the database, so it does not say what it is about.
const reminderId=async(box:PrivateRecordBox,day:string)=>(await box.mark(JSON.stringify(['steps-reminder',day]))).slice(0,32);
const dayName=(day:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}).format(Date.parse(day+'T00:00:00Z'));
// Every read proves the current owner scope in its own transaction.
async function read({db,policy}:StepsReminderPort,...parts:readonly (readonly [string,...(string|number)[]])[]){
 const guard=unattendedGuard(policy),out=await db.batch([db.prepare('SELECT 1 AS ok WHERE '+guard.sql).bind(...guard.args),...parts.map(([sql,...args])=>db.prepare(sql).bind(...args))]);
 if(out.length!==parts.length+1||out.some(x=>x.success!==true||!Array.isArray(x.results))||out[0]!.results!.length!==1)throw unavailable();
 return out.slice(1);
}
// When an item was made, if it is open and still exactly as the server made it. Any change of the
// owner raises the revision, also one that is undone, and makes the item the owner's own.
function untouchedSince(payload:string):string|null{
 const row=JSON.parse(payload) as Row,fields=isSealed(row)?row.item as Row:row;
 return row.deleted===false&&fields.status==='open'&&fields.revision===1?String(fields.createdAt):null;
}
// The untouched reminders, and whether `missed` has one in any state. The owner's own items have
// longer ids. A reminder is made the day after its day, so each needs one mark and not one per day.
async function stored(port:StepsReminderPort,missed:string|null){
 const {box,policy:{ownerId:owner}}=port,id=missed===null?'':await reminderId(box,missed);
 const [on,found]=await read(port,[sealingRead],["SELECT id,payload FROM tx_source WHERE owner=? AND kind='task' AND (id=? OR revision=1 AND length(id)=32 AND json_type(payload,'$.deleted') IS NOT 'true' AND COALESCE(json_extract(payload,'$.item.status'),json_extract(payload,'$.status')) IS NOT 'complete')",owner,id]);
 const rows=found!.results as Row[],open:{day:string;payload:string}[]=[];
 for(const row of rows){
  const payload=String(row.payload),made=untouchedSince(payload);if(made===null)continue;
  const day=dayBefore(wellnessToday(Date.parse(made)),1);
  if(row.id===await reminderId(box,day))open.push({day,payload});
 }
 return {sealing:sealingFrom(on),known:rows.some(row=>row.id===id),open};
}
// Which profiles have no steps on a day. A record that cannot be opened throws: it is not missing.
async function withoutSteps(port:StepsReminderPort,days:readonly string[]):Promise<(day:string)=>readonly Profile[]>{
 const {box,policy:{ownerId:owner}}=port;
 const [profiles,months]=await read(port,['SELECT id,revision,sealed FROM wellness_profile WHERE owner=? ORDER BY slot',owner],["SELECT profile,id,revision,sealed FROM wellness_record WHERE owner=? AND kind='health-day' AND id IN(SELECT value FROM json_each(?))",owner,JSON.stringify([...new Set(days.map(monthOf))])]);
 const has=new Set<string>();
 await Promise.all((months!.results as Row[]).map(async row=>{
  const profile=String(row.profile),month=String(row.id),opened=decodeMonth(month,await box.open({owner,kind:'health-day',id:profile+'_'+month,revision:Number(row.revision)},String(row.sealed)));
  if(!opened)throw unavailable();
  for(const day of opened)if(day.steps!==null)has.add(profile+' '+day.date);
 }));
 return day=>(profiles!.results as Profile[]).filter(({id})=>!has.has(id+' '+day));
}
const planned=(result:Result<Plan>):Plan=>{if(!result.ok)throw unavailable();return result.data;};
const contextAt=({policy}:StepsReminderPort,now:number):Context=>({ownerScope:policy.ownerId,recipientScope:policy.recipient,now:new Date(now).toISOString()});
async function add(port:StepsReminderPort,day:string,profiles:readonly Profile[],now:number,sealing:boolean){
 const {db,policy,box}=port,names=await Promise.all(profiles.map(async({id,revision,sealed})=>{
  const content=decodeProfileContent(await box.open({owner:policy.ownerId,kind:'health-profile',id,revision},sealed));
  if(!content)throw unavailable();return content.name;
 }));
 // Due today without a time, which the planner stores as the last millisecond of the day in India.
 const due=new Date(Date.parse(wellnessToday(now)+'T23:59:59.999+05:30')).toISOString();
 const plan=planned(create(contextAt(port,now),await reminderId(box,day),{kind:'task',title:'Enter steps for '+dayName(day)+': '+names.join(' and '),due,priority:'normal',category:null}));
 await saveWithoutSession(db,policy,box,plan,null,sealing);
}
// Only an item as the server made it. The save compares the whole stored payload in its transaction,
// so a change of the owner in between makes it fail and is kept.
async function tick(port:StepsReminderPort,payload:string,now:number,sealing:boolean){
 const item=await openTask(JSON.parse(payload),port.box) as Item;
 if(item.revision!==1||item.repeat!==undefined)return;
 await saveWithoutSession(port.db,port.policy,port.box,planned(mutate(contextAt(port,now),item,item.revision,{op:'complete'},null)),payload,sealing);
}
// `missed` is the day to add if it is needed. Only the reminders of the days that `wanted` accepts are ticked off.
async function settle(port:StepsReminderPort,now:number,missed:string|null,wanted:(day:string)=>boolean){
 const {sealing,known,open}=await stored(port,missed),waiting=open.filter(({day})=>wanted(day)),absent=known?null:missed;
 if(!waiting.length&&absent===null)return;
 const missing=await withoutSteps(port,[...waiting.map(({day})=>day),...(absent===null?[]:[absent])]);
 if(absent!==null){const profiles=missing(absent);if(profiles.length)await add(port,absent,profiles,now,sealing);}
 for(const {payload} of waiting.filter(({day})=>!missing(day).length).slice(0,MOST_TICKS))await tick(port,payload,now,sealing);
}
const daysAgo=(now:number,days:number)=>dayBefore(wellnessToday(now),days);
// For the unattended call: adds the reminder for yesterday if it is needed, and ticks off those that
// are settled. It throws when something is wrong, and the caller must go on without it.
export const checkStepsReminders=(port:StepsReminderPort,now:number):Promise<void>=>{const oldest=daysAgo(now,LOOK_BACK);return settle(port,now,daysAgo(now,1),day=>day>=oldest);};
// For a Wellness save: only ticks off, and only for the days whose steps were just saved.
export async function stepsArrived(port:StepsReminderPort,dates:readonly string[],now:number):Promise<void>{
 const oldest=daysAgo(now,LOOK_BACK),saved=new Set(dates.filter(day=>day>=oldest));
 if(saved.size)await settle(port,now,null,day=>saved.has(day));
}
