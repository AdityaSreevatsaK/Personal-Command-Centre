// Workouts shared by the browser and the server: shapes, limits and the rules for plans
// and weeks. Pure functions: no storage, network or logging.
// The limits are technical bounds, not training advice.
import {date,opaque,shift} from './domain';
import {exact,monthOf} from './wellness';
export type Unit='reps'|'seconds'|'climbs';
export type Side=''|'arm'|'leg'|'side';
export type LoadKind='body'|'weight';
export type Effort=''|'easy'|'right'|'hard';
// Weight is whole grams. Null means body weight only, or that no weight was given.
export type Movement=Readonly<{exerciseId:string;name:string;unit:Unit;side:Side;load:LoadKind}>;
export type Target=Readonly<{sets:number;low:number;high:number;loadG:number|null}>;
export type PlanLine=Movement&Readonly<{target:Target}>;
export type Template=Readonly<{id:string;name:string;lines:readonly PlanLine[]}>;
export type PlannedDay=Readonly<{kind:'none'}>|Readonly<{kind:'rest'}>|Readonly<{kind:'workout';templateId:string;name:string;sets:number}>;
// What each weekday meant from one date on, Monday first, until the next version.
export type PlanVersion=Readonly<{from:string;week:readonly PlannedDay[]}>;
export type PlanContent=Readonly<{templates:readonly Template[];week:readonly (string|'rest'|null)[];versions:readonly PlanVersion[]}>;
// The browser never sends versions: the server makes them.
export type PlanInput=Pick<PlanContent,'templates'|'week'>;
export type Exercise=Readonly<{name:string;muscles:string;equipment:string;unit:Unit;side:Side;load:LoadKind;target:Target;level:Effort;how:string;safety:string;progression:string}>;
export type Discomfort=Readonly<{kind:'fatigue'|'soreness'|'joint'|'pain';place:string;severity:'mild'|'moderate'|'strong';lasted:string;resolved:'yes'|'no'|'unknown';action:'carried-on'|'changed'|'stopped'}>;
export type SetState='open'|'done'|'skipped';
// Only a set the person confirmed is done. An open or skipped set never holds a value.
export type LoggedSet=Readonly<{planned:boolean;state:SetState;value:number|null;loadG:number|null}>;
// A session holds its own copy of names and targets, so plan and exercise edits never reach it.
export type SessionItem=Movement&Readonly<{target:Target;added:boolean;swappedFrom:string|null;ended:''|'skipped'|'stopped';effort:Effort;note:string;discomfort:readonly Discomfort[];sets:readonly LoggedSet[]}>;
export type Session=Readonly<{date:string;name:string;templateId:string|null;status:'open'|'finished';startedAtMs:number|null;minutes:number|null;effort:Effort;note:string;items:readonly SessionItem[]}>;
// Climbs outside a workout, in total for the day.
export type StairDay=Readonly<{date:string;climbs:number}>;
export type Saved<T>=Readonly<{id:string;revision:number;data:T}>;
export type WorkoutBase=Readonly<{state:'unavailable'}>|Readonly<{state:'ready';profileId:string;plan:Readonly<{revision:number;data:PlanContent}>|null;exercises:readonly Saved<Exercise>[]}>;
export type WorkoutMonths=Readonly<{profileId:string;from:string;to:string;sessions:readonly Saved<Session>[];stairs:readonly Readonly<{month:string;revision:number;days:readonly StairDay[]}>[]}>;
// Expected is the revision the browser last read, or zero for a new record. For stairs it is the month's.
export type WorkoutCommand=
 |Readonly<{command:'save-workout-plan';profileId:string;plan:PlanInput;expected:number}>
 |Readonly<{command:'save-workout-exercise';profileId:string;id:string;data:Exercise;expected:number}>
 |Readonly<{command:'delete-workout-exercise';profileId:string;id:string;expected:number}>
 // Adds what is not there yet, all or nothing. The server gives each one its id.
 |Readonly<{command:'import-workout-exercises';profileId:string;rows:readonly Exercise[]}>
 |Readonly<{command:'save-workout-session';profileId:string;id:string;data:Session;expected:number}>
 |Readonly<{command:'delete-workout-session';profileId:string;id:string;expected:number}>
 // Climbs is the day's total. Zero removes the day.
 |Readonly<{command:'save-workout-stairs';profileId:string;date:string;climbs:number;expected:number}>;
export const WORKOUT_LIMITS={name:80,short:120,note:1200,templates:14,lines:20,items:30,sets:30,targetSets:20,amount:3600,loadG:500000,discomfort:5,climbs:200,minutes:1440,versions:60,exercises:200,months:12} as const;
const {name:NAME,short:SHORT,note:NOTE}=WORKOUT_LIMITS;
// The last time a Date can hold, and how far a device's clock may be ahead of the server's.
const LAST_TIME_MS=8.64e15,CLOCK_AHEAD_MS=10*60000;
const text=(v:unknown,min:number,max:number,lines=false):v is string=>typeof v==='string'&&v.trim()===v&&v.length>=min&&v.length<=max&&!(lines?/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u:/[\u0000-\u001f\u007f-\u009f]/u).test(v);
const whole=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const oneOf=<T extends string>(v:unknown,all:readonly T[]):v is T=>all.includes(v as T);
const load=(v:unknown):v is number|null=>v===null||whole(v,1,WORKOUT_LIMITS.loadG);
const effort=(v:unknown):v is Effort=>oneOf(v,['','easy','right','hard']);
const id=(v:unknown):v is string=>opaque(v)&&v.length<=60;
const expectedRevision=(v:unknown):v is number=>whole(v,0,Number.MAX_SAFE_INTEGER-1);
function list<T>(v:unknown,max:number,read:(x:unknown)=>T|null):readonly T[]|null{
 if(!Array.isArray(v)||v.length>max)return null;
 const out:T[]=[];for(const raw of v){const x=read(raw);if(x===null)return null;out.push(x);}
 return Object.freeze(out);
}
// Record ids stay readable in the database, so only a random UUID is accepted, which cannot
// hold a date or a name.
const randomId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export const validSessionId=randomId;
export const validExerciseId=randomId;
export const validMonth=(v:unknown):v is string=>typeof v==='string'&&date(v+'-01');
const MOVEMENT=['exerciseId','name','unit','side','load'] as const;
type Counting=Readonly<{unit:Unit;side:Side;load:LoadKind}>;
const counting=(v:Record<string,unknown>):Counting|null=>oneOf(v.unit,['reps','seconds','climbs'])&&oneOf(v.side,['','arm','leg','side'])&&oneOf(v.load,['body','weight'])?{unit:v.unit,side:v.side,load:v.load}:null;
function movement(v:Record<string,unknown>):Movement|null{
 const counted=counting(v);
 return counted&&validExerciseId(v.exerciseId)&&text(v.name,1,NAME)?{exerciseId:v.exerciseId,name:v.name,...counted}:null;
}
function decodeTarget(v:unknown):Target|null{
 return exact(v,['sets','low','high','loadG'])&&whole(v.sets,1,WORKOUT_LIMITS.targetSets)&&whole(v.low,1,WORKOUT_LIMITS.amount)&&whole(v.high,v.low,WORKOUT_LIMITS.amount)&&load(v.loadG)?Object.freeze({sets:v.sets,low:v.low,high:v.high,loadG:v.loadG}):null;
}
function decodeLine(v:unknown):PlanLine|null{
 if(!exact(v,[...MOVEMENT,'target']))return null;
 const moved=movement(v),target=decodeTarget(v.target);
 return moved&&target?Object.freeze({...moved,target}):null;
}
function decodeTemplate(v:unknown):Template|null{
 // A weekday holds either a template id or the word rest, so no template may be called that.
 if(!exact(v,['id','name','lines'])||!id(v.id)||v.id==='rest'||!text(v.name,1,NAME))return null;
 const lines=list(v.lines,WORKOUT_LIMITS.lines,decodeLine);
 return lines?Object.freeze({id:v.id,name:v.name,lines}):null;
}
export function decodePlanInput(v:unknown):PlanInput|null{
 if(!exact(v,['templates','week'])||!Array.isArray(v.week)||v.week.length!==7)return null;
 const templates=list(v.templates,WORKOUT_LIMITS.templates,decodeTemplate);if(!templates)return null;
 const ids=new Set(templates.map(template=>template.id));
 if(ids.size!==templates.length||v.week.some(day=>day!==null&&day!=='rest'&&!ids.has(day)))return null;
 return Object.freeze({templates,week:Object.freeze([...v.week]) as PlanInput['week']});
}
function decodePlannedDay(v:unknown):PlannedDay|null{
 if(exact(v,['kind']))return v.kind==='none'||v.kind==='rest'?Object.freeze({kind:v.kind}):null;
 return exact(v,['kind','templateId','name','sets'])&&v.kind==='workout'&&id(v.templateId)&&text(v.name,1,NAME)&&whole(v.sets,0,WORKOUT_LIMITS.lines*WORKOUT_LIMITS.targetSets)?Object.freeze({kind:v.kind,templateId:v.templateId,name:v.name,sets:v.sets}):null;
}
function decodeVersion(v:unknown):PlanVersion|null{
 if(!exact(v,['from','week'])||!date(v.from))return null;
 const week=list(v.week,7,decodePlannedDay);
 return week?.length===7?Object.freeze({from:v.from,week}):null;
}
export function decodePlan(v:unknown):PlanContent|null{
 if(!exact(v,['templates','week','versions']))return null;
 const input=decodePlanInput({templates:v.templates,week:v.week}),versions=list(v.versions,WORKOUT_LIMITS.versions,decodeVersion);
 return input&&versions&&versions.every((version,i)=>i===0||versions[i-1]!.from<version.from)?Object.freeze({...input,versions}):null;
}
export function decodeExercise(v:unknown):Exercise|null{
 if(!exact(v,['name','muscles','equipment','unit','side','load','target','level','how','safety','progression']))return null;
 const counted=counting(v),target=decodeTarget(v.target);
 if(!counted||!target||!text(v.name,1,NAME)||!text(v.muscles,0,SHORT)||!text(v.equipment,0,SHORT)||!effort(v.level)||!text(v.how,0,NOTE,true)||!text(v.safety,0,NOTE,true)||!text(v.progression,0,NOTE,true))return null;
 return Object.freeze({name:v.name,muscles:v.muscles,equipment:v.equipment,...counted,target,level:v.level,how:v.how,safety:v.safety,progression:v.progression});
}
const nameKey=(name:string)=>name.normalize('NFKC').replace(/\s+/gu,' ').toLowerCase();
// Fills in only names that are not there yet. A saved exercise is never changed, and a name that
// comes twice is added once.
export function planExerciseImport(saved:readonly Exercise[],rows:readonly Exercise[]):Readonly<{add:readonly Exercise[];skipped:readonly Exercise[]}>{
 const names=new Set(saved.map(({name})=>nameKey(name))),add:Exercise[]=[],skipped:Exercise[]=[];
 for(const row of rows){const key=nameKey(row.name);(names.has(key)?skipped:add).push(row);names.add(key);}
 return {add,skipped};
}
function decodeDiscomfort(v:unknown):Discomfort|null{
 if(!exact(v,['kind','place','severity','lasted','resolved','action'])||!oneOf(v.kind,['fatigue','soreness','joint','pain'])||!text(v.place,1,SHORT)||!oneOf(v.severity,['mild','moderate','strong'])||!text(v.lasted,0,SHORT)||!oneOf(v.resolved,['yes','no','unknown'])||!oneOf(v.action,['carried-on','changed','stopped']))return null;
 return Object.freeze({kind:v.kind,place:v.place,severity:v.severity,lasted:v.lasted,resolved:v.resolved,action:v.action});
}
function decodeSet(v:unknown):LoggedSet|null{
 if(!exact(v,['planned','state','value','loadG'])||typeof v.planned!=='boolean'||!oneOf(v.state,['open','done','skipped']))return null;
 const {value,loadG}=v;
 if(v.state==='done')return whole(value,1,WORKOUT_LIMITS.amount)&&load(loadG)?Object.freeze({planned:v.planned,state:v.state,value,loadG}):null;
 return value===null&&loadG===null?Object.freeze({planned:v.planned,state:v.state,value,loadG}):null;
}
function decodeItem(v:unknown):SessionItem|null{
 if(!exact(v,[...MOVEMENT,'target','added','swappedFrom','ended','effort','note','discomfort','sets'])||typeof v.added!=='boolean'||v.swappedFrom!==null&&!text(v.swappedFrom,1,NAME)||!oneOf(v.ended,['','skipped','stopped'])||!effort(v.effort)||!text(v.note,0,NOTE,true))return null;
 const moved=movement(v),target=decodeTarget(v.target),discomfort=list(v.discomfort,WORKOUT_LIMITS.discomfort,decodeDiscomfort),sets=list(v.sets,WORKOUT_LIMITS.sets,decodeSet);
 return moved&&target&&discomfort&&sets?Object.freeze({...moved,target,added:v.added,swappedFrom:v.swappedFrom,ended:v.ended,effort:v.effort,note:v.note,discomfort,sets}):null;
}
export function decodeSession(v:unknown):Session|null{
 if(!exact(v,['date','name','templateId','status','startedAtMs','minutes','effort','note','items'])||!date(v.date)||!text(v.name,1,NAME)||v.templateId!==null&&!id(v.templateId)||!oneOf(v.status,['open','finished'])||v.startedAtMs!==null&&!whole(v.startedAtMs,1,LAST_TIME_MS)||v.minutes!==null&&!whole(v.minutes,0,WORKOUT_LIMITS.minutes)||!effort(v.effort)||!text(v.note,0,NOTE,true))return null;
 const items=list(v.items,WORKOUT_LIMITS.items,decodeItem);
 return items?Object.freeze({date:v.date,name:v.name,templateId:v.templateId,status:v.status,startedAtMs:v.startedAtMs,minutes:v.minutes,effort:v.effort,note:v.note,items}):null;
}
// The decrypted content of one stored month. An emptied month stays an empty list.
export function decodeStairs(month:string,v:unknown):readonly StairDay[]|null{
 if(!exact(v,['days']))return null;
 const days=list(v.days,31,(x):StairDay|null=>exact(x,['date','climbs'])&&date(x.date)&&monthOf(x.date)===month&&whole(x.climbs,1,WORKOUT_LIMITS.climbs)?Object.freeze({date:x.date,climbs:x.climbs}):null);
 return days&&days.every((day,i)=>i===0||days[i-1]!.date<day.date)?days:null;
}
export function decodeWorkoutCommand(v:unknown,today:string,nowMs:number):WorkoutCommand|null{
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const command=(v as Record<string,unknown>).command;
 if(command==='save-workout-plan'){
  if(!exact(v,['command','profileId','plan','expected'])||!opaque(v.profileId)||!expectedRevision(v.expected))return null;
  const plan=decodePlanInput(v.plan);return plan?{command,profileId:v.profileId,plan,expected:v.expected}:null;
 }
 if(command==='save-workout-exercise'){
  if(!exact(v,['command','profileId','id','data','expected'])||!opaque(v.profileId)||!validExerciseId(v.id)||!expectedRevision(v.expected))return null;
  const data=decodeExercise(v.data);return data?{command,profileId:v.profileId,id:v.id,data,expected:v.expected}:null;
 }
 if(command==='import-workout-exercises'){
  if(!exact(v,['command','profileId','rows'])||!opaque(v.profileId))return null;
  const rows=list(v.rows,WORKOUT_LIMITS.exercises,decodeExercise);return rows?.length?{command,profileId:v.profileId,rows}:null;
 }
 if(command==='save-workout-session'){
  if(!exact(v,['command','profileId','id','data','expected'])||!opaque(v.profileId)||!validSessionId(v.id)||!expectedRevision(v.expected))return null;
  const data=decodeSession(v.data);return data&&data.date<=today&&(data.startedAtMs??0)<=nowMs+CLOCK_AHEAD_MS?{command,profileId:v.profileId,id:v.id,data,expected:v.expected}:null;
 }
 if(command==='delete-workout-exercise'||command==='delete-workout-session')return exact(v,['command','profileId','id','expected'])&&opaque(v.profileId)&&(command==='delete-workout-exercise'?validExerciseId:validSessionId)(v.id)&&expectedRevision(v.expected)&&v.expected>0?{command,profileId:v.profileId,id:v.id,expected:v.expected}:null;
 if(command==='save-workout-stairs')return exact(v,['command','profileId','date','climbs','expected'])&&opaque(v.profileId)&&date(v.date)&&v.date<=today&&whole(v.climbs,0,WORKOUT_LIMITS.climbs)&&expectedRevision(v.expected)?{command,profileId:v.profileId,date:v.date,climbs:v.climbs,expected:v.expected}:null;
 return null;
}
// Monday is 0, Sunday is 6.
export const weekdayOf=(day:string)=>(new Date(day+'T00:00:00.000Z').getUTCDay()+6)%7;
export const mondayOf=(day:string)=>shift(day,-weekdayOf(day));
const plannedWeek=({templates,week}:PlanInput):readonly PlannedDay[]=>week.map((day):PlannedDay=>{
 const template=templates.find(x=>x.id===day);
 return template?{kind:'workout',templateId:template.id,name:template.name,sets:template.lines.reduce((sum,line)=>sum+line.target.sets,0)}:{kind:day==='rest'?'rest':'none'};
});
// The dated versions after a save. Days before today keep the version they had: a change
// starts today, and a second change on one day replaces the first.
export function nextVersions(content:PlanContent|null,input:PlanInput,today:string):readonly PlanVersion[]{
 const earlier=(content?.versions??[]).filter(version=>version.from<today),week=plannedWeek(input),last=earlier.at(-1);
 if(last&&JSON.stringify(last.week)===JSON.stringify(week))return earlier;
 return [...earlier,{from:today,week}].slice(-WORKOUT_LIMITS.versions);
}
// What was planned on a date. Null before the first version: not known, and so not missed.
// The newest version is the current plan, so it also answers for today and later.
export function plannedOn(content:PlanContent|null,day:string):PlannedDay|null{
 return content?.versions.filter(version=>version.from<=day).at(-1)?.week[weekdayOf(day)]??null;
}
export const bySessionDate=(a:Saved<Session>,b:Saved<Session>)=>a.data.date<b.data.date?-1:a.data.date>b.data.date?1:(a.data.startedAtMs??0)-(b.data.startedAtMs??0)||(a.id<b.id?-1:1);
export const doneSets=(item:SessionItem)=>item.sets.filter((set):set is LoggedSet&{readonly value:number}=>set.state==='done');
const count=(session:Session,test:(set:LoggedSet)=>boolean)=>session.items.reduce((sum,item)=>sum+item.sets.filter(test).length,0);
export type SetCounts=Readonly<{planned:number;done:number;extra:number}>;
// Done counts planned sets only. Extra counts confirmed sets beyond the plan.
export const setCounts=(session:Session):SetCounts=>({planned:count(session,set=>set.planned),done:count(session,set=>set.planned&&set.state==='done'),extra:count(session,set=>!set.planned&&set.state==='done')});
export const sessionResult=(session:Session):'none'|'part'|'full'=>{const {planned,done,extra}=setCounts(session);return done+extra===0?'none':done>=planned?'full':'part';};
// One time an exercise was done. Total adds up its confirmed sets, in the item's own unit.
export type ExerciseTime=Readonly<{sessionId:string;date:string;session:string;item:SessionItem;total:number;heaviestG:number}>;
// Oldest first. An exercise without a confirmed set was not done and is left out.
export function exerciseHistory(sessions:readonly Saved<Session>[],exerciseId:string):readonly ExerciseTime[]{
 return [...sessions].sort(bySessionDate).flatMap(({id:sessionId,data})=>data.items.filter(item=>item.exerciseId===exerciseId&&doneSets(item).length>0).map(item=>({
  sessionId,date:data.date,session:data.name,item,total:doneSets(item).reduce((sum,set)=>sum+set.value,0),heaviestG:Math.max(0,...doneSets(item).map(set=>set.loadG??0))
 })));
}
export type WeekSummary=Readonly<{
 from:string;to:string;
 // Workout days in the plan: the whole week, and up to today. Null when no plan is known for the week.
 planned:number|null;plannedSoFar:number|null;
 // Planned days on which something was done: the "2" in "2 of 5 planned".
 kept:number;
 // Workouts with at least one confirmed set, and those with every planned set done.
 workouts:number;full:number;
 sets:number;exercises:number;climbs:number;minutes:number;
 // More than in the same workout the week before: a higher total or weight, and neither lower.
 more:readonly Readonly<{now:ExerciseTime;before:ExerciseTime}>[];
}>;
// Facts about the week that holds `day`, from Monday. Give it the week before as well, or `more` stays empty.
export function summariseWeek({plan,sessions,stairs,day,today}:Readonly<{plan:PlanContent|null;sessions:readonly Saved<Session>[];stairs:readonly StairDay[];day:string;today:string}>):WeekSummary{
 const from=mondayOf(day),to=shift(from,6),before=shift(from,-7),within=(x:{readonly date:string})=>x.date>=from&&x.date<=to;
 const did=sessions.filter(({data})=>within(data)&&sessionResult(data)!=='none'),items=did.flatMap(({data})=>data.items).filter(item=>doneSets(item).length>0),ids=[...new Set(items.map(item=>item.exerciseId))];
 const days=Array.from({length:7},(_,i)=>shift(from,i)).map(on=>({on,plan:plannedOn(plan,on)})),known=days.some(x=>x.plan!==null),workoutDays=days.filter(x=>x.plan?.kind==='workout').map(x=>x.on);
 const more=ids.flatMap(exerciseId=>{
  const times=exerciseHistory(sessions,exerciseId),now=times.filter(within).at(-1);if(!now)return [];
  const earlier=times.filter(x=>x.date>=before&&x.date<from&&x.session===now.session&&x.item.unit===now.item.unit&&x.item.side===now.item.side).at(-1);
  return earlier&&now.total>=earlier.total&&now.heaviestG>=earlier.heaviestG&&(now.total>earlier.total||now.heaviestG>earlier.heaviestG)?[{now,before:earlier}]:[];
 });
 return {from,to,planned:known?workoutDays.length:null,plannedSoFar:known?workoutDays.filter(on=>on<=today).length:null,
  kept:workoutDays.filter(on=>did.some(({data})=>data.date===on)).length,
  workouts:did.length,full:did.filter(({data})=>sessionResult(data)==='full').length,
  sets:items.reduce((sum,item)=>sum+doneSets(item).length,0),exercises:ids.length,
  climbs:items.filter(item=>item.unit==='climbs').flatMap(doneSets).reduce((sum,set)=>sum+set.value,0)+stairs.filter(within).reduce((sum,x)=>sum+x.climbs,0),
  minutes:did.reduce((sum,{data})=>sum+(data.minutes??0),0),more};
}
