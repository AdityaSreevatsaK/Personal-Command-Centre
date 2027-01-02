// Workouts shared by the browser and the server: shapes, limits and the rules for plans
// and weeks. Pure functions: no storage, network or logging.
// The limits are technical bounds, not training advice.
import {date,opaque,shift} from './domain';
import {exact,monthOf} from './wellness';
import type {ChangesCommand} from './workout-changes';
import type {DailyCommand,ReadDaily} from './workout-daily';
import type {NamesCommand} from './workout-names';
import type {ReadStep,StepCommand} from './workout-step';
export type Unit='reps'|'seconds'|'climbs';
export type Side=''|'arm'|'leg'|'side';
export type LoadKind='body'|'weight';
export type Effort=''|'easy'|'right'|'hard';
// Weight is whole grams. Null means body weight only, or that no weight was given.
export type Movement=Readonly<{exerciseId:string;name:string;unit:Unit;side:Side;load:LoadKind}>;
// `steps` are those of one climb, and only for an exercise counted in climbs. Without the key nobody said how many.
export type Target=Readonly<{sets:number;low:number;high:number;loadG:number|null;steps?:number}>;
// Seconds to lower slowly, to hold in the worked position, and to wait before the next rep.
export type Pace=Readonly<{lowerS:number;holdS:number;resetS:number}>|null;
// In the order in which a workout goes through them.
export const SECTION_KEYS=['neck','warm-up','main','stairs','extra','stretch'] as const;
export type Section=typeof SECTION_KEYS[number];
// Where a line stands and how it is done. The rest is in seconds after a set, and null means
// the person's usual length. The circuit is an id in the same workout.
export type Setting=Readonly<{section:Section;pace:Pace;restS:number|null;circuit:string|null}>;
export type PlanLine=Movement&Setting&Readonly<{target:Target;note:string}>;
// Its lines stand next to each other. Each is done in every round for workS seconds, or for an own time: the one number of its target.
export type Circuit=Readonly<{id:string;name:string;workS:number;restS:number;roundRestS:number;rounds:number}>;
// Steady means that the build-up leaves the sets and rounds of this workout alone.
export type Template=Readonly<{id:string;name:string;lines:readonly PlanLine[];circuits:readonly Circuit[];steady:boolean}>;
// Null changes nothing. Only the last stage has no number of weeks, because it goes on.
export type Stage=Readonly<{weeks:number|null;mainSets:number|null;rounds:number|null;climbs:Readonly<{low:number;high:number}>|null;note:string}>;
// From a Monday, one stage after the other.
export type BuildUp=Readonly<{from:string;stages:readonly Stage[]}>|null;
export type PlannedDay=Readonly<{kind:'none'}>|Readonly<{kind:'rest'}>|Readonly<{kind:'workout';templateId:string;name:string;sets:number}>;
// What each weekday meant from one date on, Monday first, until the next version.
export type PlanVersion=Readonly<{from:string;week:readonly PlannedDay[]}>;
export type PlanContent=Readonly<{templates:readonly Template[];week:readonly (string|'rest'|null)[];buildUp:BuildUp;versions:readonly PlanVersion[]}>;
// The browser never sends versions: the server makes them.
export type PlanInput=Pick<PlanContent,'templates'|'week'|'buildUp'>;
export type Exercise=Readonly<{name:string;muscles:string;equipment:string;unit:Unit;side:Side;load:LoadKind;target:Target;pace:Pace;restS:number|null;video:string;level:Effort;how:string;safety:string;progression:string}>;
export type Discomfort=Readonly<{kind:'fatigue'|'soreness'|'joint'|'pain';place:string;severity:'mild'|'moderate'|'strong';lasted:string;resolved:'yes'|'no'|'unknown';action:'carried-on'|'changed'|'stopped'}>;
export type SetState='open'|'done'|'skipped';
// Only a set the person confirmed is done. An open or skipped set never holds a value.
// The steps of one climb stand in a set as they were when it was logged, so another number in the plan never changes it.
export type LoggedSet=Readonly<{planned:boolean;state:SetState;value:number|null;loadG:number|null;steps?:number}>;
// A session holds its own copy of everything planned, so plan and exercise edits never reach it.
export type SessionItem=Movement&Setting&Readonly<{target:Target;lineNote:string;added:boolean;swappedFrom:string|null;ended:''|'skipped'|'stopped';effort:Effort;note:string;discomfort:readonly Discomfort[];sets:readonly LoggedSet[]}>;
// A low estimate, worked out in the browser when the workout ends (workout-energy.ts). It has no such key when no weight was known.
export type Energy=Readonly<{kcal:number;method:number}>;
// `finishedAtMs` is when Finish was pressed, and only there when the start is known too. It is shown and nothing else.
export type Session=Readonly<{date:string;name:string;templateId:string|null;status:'open'|'finished';startedAtMs:number|null;minutes:number|null;effort:Effort;note:string;circuits:readonly Circuit[];items:readonly SessionItem[];finishedAtMs?:number;energy?:Energy}>;
// Climbs outside a workout, in total for the day.
export type StairDay=Readonly<{date:string;climbs:number}>;
export type Saved<T>=Readonly<{id:string;revision:number;data:T}>;
// A plan that an operator left for this profile. `wrong` says where it cannot be read, and is null when it can.
export type WaitingPlan=Readonly<{id:string;wrong:FileFault|null}>;
// Which exercise has pictures, and pictures that an operator left for one. Both only by id: the pictures have a read of their own.
export type PictureStamp=Readonly<{exerciseId:string;revision:number}>;
export type WaitingPictures=Readonly<{id:string;exerciseId:string}>;
export type WorkoutBase=Readonly<{state:'unavailable'}>|Readonly<{state:'ready';profileId:string;plan:Readonly<{revision:number;data:PlanContent}>|null;exercises:readonly Saved<Exercise>[];waiting?:WaitingPlan;waitingSpares?:WaitingPlan;waitingDaily?:WaitingPlan;waitingNames?:WaitingPlan;waitingChanges?:WaitingPlan;step?:ReadStep;daily?:ReadDaily;pictures?:readonly PictureStamp[];waitingPictures?:readonly WaitingPictures[]}>;
export type WorkoutMonths=Readonly<{profileId:string;from:string;to:string;sessions:readonly Saved<Session>[];stairs:readonly Readonly<{month:string;revision:number;days:readonly StairDay[]}>[]}>;
// Expected is the revision the browser last read, or zero for a new record. For stairs it is the month's.
export type WorkoutCommand=
 |Readonly<{command:'save-workout-plan';profileId:string;plan:PlanInput;expected:number}>
 |Readonly<{command:'save-workout-exercise';profileId:string;id:string;data:Exercise;expected:number}>
 |Readonly<{command:'delete-workout-exercise';profileId:string;id:string;expected:number}>
 // Adds what is not there yet, all or nothing. The server gives each one its id.
 |Readonly<{command:'import-workout-exercises';profileId:string;rows:readonly Exercise[]}>
 // The same together with a whole plan, which takes the place of the one at this revision.
 |Readonly<{command:'import-workout-plan';profileId:string;expected:number}&PlanFile>
 // The same with the file that waits in the database under this id, which is then deleted there.
 |Readonly<{command:'import-waiting-plan';profileId:string;id:string;expected:number}>
 |Readonly<{command:'delete-waiting-plan';profileId:string;id:string}>
 // Stores the pictures that wait under this id for the exercise of that name. Expected is the revision of the pictures it has.
 |Readonly<{command:'take-waiting-pictures';profileId:string;id:string;exerciseId:string;expected:number}>
 // `complete` stores a planned workout that was marked complete with one press: only once for a day.
 |Readonly<{command:'save-workout-session'|'complete-workout-session';profileId:string;id:string;data:Session;expected:number}>
 |Readonly<{command:'delete-workout-session';profileId:string;id:string;expected:number}>
 // Climbs is the day's total. Zero removes the day.
 |Readonly<{command:'save-workout-stairs';profileId:string;date:string;climbs:number;expected:number}>
 |StepCommand|DailyCommand|NamesCommand|ChangesCommand;
// Months is what one request may read: the free Workers plan ends a request that takes much more than 10 ms of CPU time.
// Changes is what one file with changes to exercises may hold: each new name is a write of its own, and one request may only make some 50.
export const WORKOUT_LIMITS={name:80,short:120,note:1200,templates:14,lines:24,circuits:4,circuitLines:10,items:36,sets:30,targetSets:20,amount:3600,paceS:60,restS:600,workS:5,stages:12,weeks:52,loadG:500000,discomfort:5,climbs:200,steps:500,minutes:1440,kcal:3000,methods:99,versions:60,exercises:200,changes:20,months:1} as const;
// A file with a plan, before it is read.
export const MAX_PLAN_FILE_BYTES=120*1024;
const {name:NAME,short:SHORT,note:NOTE}=WORKOUT_LIMITS;
// The last time a Date can hold, and how far a device's clock may be ahead of the server's.
const LAST_TIME_MS=8.64e15,CLOCK_AHEAD_MS=10*60000;
// Control characters, and half a character (a lone surrogate): that one would take six bytes when stored, not three.
const NOT_IN_LINE=/[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u,NOT_IN_LINES=/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\ud800-\udfff]/u;
export const text=(v:unknown,min:number,max:number,lines=false):v is string=>typeof v==='string'&&v.length>=min&&v.length<=max&&v.trim()===v&&!(lines?NOT_IN_LINES:NOT_IN_LINE).test(v);
export const whole=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const oneOf=<T extends string>(v:unknown,all:readonly T[]):v is T=>all.includes(v as T);
const load=(v:unknown):v is number|null=>v===null||whole(v,1,WORKOUT_LIMITS.loadG);
const effort=(v:unknown):v is Effort=>oneOf(v,['','easy','right','hard']);
const id=(v:unknown):v is string=>opaque(v)&&v.length<=60;
export const expectedRevision=(v:unknown):v is number=>whole(v,0,Number.MAX_SAFE_INTEGER-1);
export function list<T>(v:unknown,max:number,read:(x:unknown)=>T|null):readonly T[]|null{
 if(!Array.isArray(v)||v.length>max)return null;
 const out:T[]=[];for(const raw of v){const x=read(raw);if(x===null)return null;out.push(x);}
 return Object.freeze(out);
}
// Record ids stay readable in the database, so only a random UUID is accepted, which cannot
// hold a date or a name.
export const randomId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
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
// The key `steps` is only there when there is a number.
const stepped=(v:unknown,unit:unknown)=>unit==='climbs'&&record(v)&&Object.hasOwn(v,'steps');
const climbSteps=(v:unknown):v is number=>whole(v,1,WORKOUT_LIMITS.steps);
export function decodeTarget(v:unknown,unit?:unknown):Target|null{
 const own=stepped(v,unit);if(own&&!climbSteps((v as Record<string,unknown>).steps))return null;
 return exact(v,['sets','low','high','loadG',...(own?['steps']:[])])&&whole(v.sets,1,WORKOUT_LIMITS.targetSets)&&whole(v.low,1,WORKOUT_LIMITS.amount)&&whole(v.high,v.low,WORKOUT_LIMITS.amount)&&load(v.loadG)?Object.freeze({sets:v.sets,low:v.low,high:v.high,loadG:v.loadG,...(own?{steps:v.steps as number}:{})}):null;
}
const rest=(v:unknown):v is number|null=>v===null||whole(v,0,WORKOUT_LIMITS.restS);
const PACE=['lowerS','holdS','resetS'] as const;
// Null is a pace too, so undefined stands for one that is wrong.
function decodePace(v:unknown):Pace|undefined{
 if(v===null)return null;
 if(!exact(v,PACE)||!whole(v.lowerS,0,WORKOUT_LIMITS.paceS)||!whole(v.holdS,0,WORKOUT_LIMITS.paceS)||!whole(v.resetS,0,WORKOUT_LIMITS.paceS)||v.lowerS+v.holdS+v.resetS===0)return undefined;
 return Object.freeze({lowerS:v.lowerS,holdS:v.holdS,resetS:v.resetS});
}
const SETTING=['section','pace','restS','circuit'] as const;
function setting(v:Record<string,unknown>):Setting|null{
 const pace=decodePace(v.pace);
 return oneOf(v.section,SECTION_KEYS)&&pace!==undefined&&rest(v.restS)&&(v.circuit===null||id(v.circuit))?{section:v.section,pace,restS:v.restS,circuit:v.circuit}:null;
}
const LINE=[...MOVEMENT,...SETTING,'target','note'] as const;
function decodeLine(v:unknown):PlanLine|null{
 if(!exact(v,LINE)||!text(v.note,0,SHORT))return null;
 const moved=movement(v),set=setting(v),target=decodeTarget(v.target,v.unit);
 return moved&&set&&target?Object.freeze({...moved,target,...set,note:v.note}):null;
}
function decodeCircuit(v:unknown):Circuit|null{
 return exact(v,['id','name','workS','restS','roundRestS','rounds'])&&id(v.id)&&text(v.name,1,NAME)&&whole(v.workS,WORKOUT_LIMITS.workS,WORKOUT_LIMITS.restS)&&whole(v.restS,0,WORKOUT_LIMITS.restS)&&whole(v.roundRestS,0,WORKOUT_LIMITS.restS)&&whole(v.rounds,1,WORKOUT_LIMITS.targetSets)?Object.freeze({id:v.id,name:v.name,workS:v.workS,restS:v.restS,roundRestS:v.roundRestS,rounds:v.rounds}):null;
}
function decodeCircuits(v:unknown):readonly Circuit[]|null{
 const circuits=list(v,WORKOUT_LIMITS.circuits,decodeCircuit);
 return circuits&&new Set(circuits.map(circuit=>circuit.id)).size===circuits.length?circuits:null;
}
// A line behind the last one of its own part or of an earlier one, and never inside a circuit.
export function placed(lines:readonly PlanLine[],line:PlanLine):readonly PlanLine[]{
 const order=(section:Section)=>SECTION_KEYS.indexOf(section);let at=lines.length;
 while(at>0&&order(lines[at-1]!.section)>order(line.section))at--;
 while(at>0&&at<lines.length&&lines[at-1]!.circuit!==null&&lines[at-1]!.circuit===lines[at]!.circuit)at++;
 return [...lines.slice(0,at),line,...lines.slice(at)];
}
type Fault=Readonly<{part:'line'|'circuit';at:number}>;
// The first place where the lines and circuits of a workout do not fit together.
function circuitFault({lines,circuits}:Pick<Template,'lines'|'circuits'>):Fault|null{
 for(const [at,{circuit:held,unit,target}] of lines.entries()){
  if(held===null)continue;
  const circuit=circuits.find(x=>x.id===held),first=lines.findIndex(line=>line.circuit===held);
  if(!circuit||unit!=='seconds'||target.low!==target.high||!whole(target.low,WORKOUT_LIMITS.workS,WORKOUT_LIMITS.restS)||target.sets!==circuit.rounds||lines.slice(first,at).some(line=>line.circuit!==held))return {part:'line',at};
 }
 const at=circuits.findIndex(({id})=>{const held=lines.filter(line=>line.circuit===id).length;return held<1||held>WORKOUT_LIMITS.circuitLines;});
 return at<0?null:{part:'circuit',at};
}
function decodeTemplate(v:unknown):Template|null{
 // A weekday holds either a template id or the word rest, so no template may be called that.
 if(!exact(v,['id','name','lines','circuits','steady'])||!id(v.id)||v.id==='rest'||!text(v.name,1,NAME)||typeof v.steady!=='boolean')return null;
 const lines=list(v.lines,WORKOUT_LIMITS.lines,decodeLine),circuits=decodeCircuits(v.circuits);
 return lines&&circuits&&!circuitFault({lines,circuits})?Object.freeze({id:v.id,name:v.name,lines,circuits,steady:v.steady}):null;
}
const orNull=(v:unknown,max:number):v is number|null=>v===null||whole(v,1,max);
function decodeStage(v:unknown):Stage|null{
 if(!exact(v,['weeks','mainSets','rounds','climbs','note'])||!orNull(v.weeks,WORKOUT_LIMITS.weeks)||!orNull(v.mainSets,WORKOUT_LIMITS.targetSets)||!orNull(v.rounds,WORKOUT_LIMITS.targetSets)||!text(v.note,0,SHORT))return null;
 const {climbs}=v;let range:Stage['climbs']=null;
 if(climbs!==null){
  if(!exact(climbs,['low','high'])||!whole(climbs.low,1,WORKOUT_LIMITS.climbs)||!whole(climbs.high,climbs.low,WORKOUT_LIMITS.climbs))return null;
  range=Object.freeze({low:climbs.low,high:climbs.high});
 }
 return Object.freeze({weeks:v.weeks,mainSets:v.mainSets,rounds:v.rounds,climbs:range,note:v.note});
}
const startDay=(v:unknown):v is string=>date(v)&&weekdayOf(v)===0;
// Every stage has its weeks, except the last, which goes on.
const openEnded=(stages:readonly Stage[])=>stages.findIndex(stage=>stage.weeks===null)===stages.length-1;
// Null is a build-up too, so undefined stands for one that is wrong.
function decodeBuildUp(v:unknown):BuildUp|undefined{
 if(v===null)return null;
 if(!exact(v,['from','stages'])||!startDay(v.from))return undefined;
 const stages=list(v.stages,WORKOUT_LIMITS.stages,decodeStage);
 return stages?.length&&openEnded(stages)?Object.freeze({from:v.from,stages}):undefined;
}
export function decodePlanInput(v:unknown):PlanInput|null{
 if(!exact(v,['templates','week','buildUp'])||!Array.isArray(v.week)||v.week.length!==7)return null;
 const templates=list(v.templates,WORKOUT_LIMITS.templates,decodeTemplate),buildUp=decodeBuildUp(v.buildUp);if(!templates||buildUp===undefined)return null;
 const ids=new Set(templates.map(template=>template.id));
 if(ids.size!==templates.length||v.week.some(day=>day!==null&&day!=='rest'&&!ids.has(day)))return null;
 return Object.freeze({templates,week:Object.freeze([...v.week]) as PlanInput['week'],buildUp});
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
 if(!exact(v,['templates','week','buildUp','versions']))return null;
 const input=decodePlanInput({templates:v.templates,week:v.week,buildUp:v.buildUp}),versions=list(v.versions,WORKOUT_LIMITS.versions,decodeVersion);
 return input&&versions&&versions.every((version,i)=>i===0||versions[i-1]!.from<version.from)?Object.freeze({...input,versions}):null;
}
const PLAIN_VIDEO=/^https:\/\/www\.youtube\.com\/(?:watch\?v=|shorts\/)[A-Za-z0-9_-]{11}$/;
// The one plain form of a YouTube address, or an empty text for none. Null for anything else.
// Whatever stands beside the video's id, such as who shared it, is left out.
export function videoAddress(v:unknown):string|null{
 if(v===''||typeof v==='string'&&PLAIN_VIDEO.test(v))return v;
 if(!text(v,1,300)||!v.startsWith('https://'))return null;
 let url:URL;try{url=new URL(v);}catch{return null;}
 const {host,pathname,searchParams,username,password}=url,tube=['youtube.com','www.youtube.com','m.youtube.com'].includes(host);
 if(username||password||!tube&&host!=='youtu.be')return null;
 const short=tube?/^\/shorts\/([^/]+)\/?$/.exec(pathname)?.[1]:undefined,ids=short?[short]:tube?pathname==='/watch'?searchParams.getAll('v'):[]:[pathname.slice(1)];
 return ids.length===1&&/^[A-Za-z0-9_-]{11}$/.test(ids[0]!)?'https://www.youtube.com/'+(short?'shorts/':'watch?v=')+ids[0]:null;
}
export function decodeExercise(v:unknown):Exercise|null{
 if(!exact(v,['name','muscles','equipment','unit','side','load','target','pace','restS','video','level','how','safety','progression']))return null;
 const counted=counting(v),target=decodeTarget(v.target),pace=decodePace(v.pace),video=videoAddress(v.video);
 if(!counted||!target||pace===undefined||!rest(v.restS)||video===null||!text(v.name,1,NAME)||!text(v.muscles,0,SHORT)||!text(v.equipment,0,SHORT)||!effort(v.level)||!text(v.how,0,NOTE,true)||!text(v.safety,0,NOTE,true)||!text(v.progression,0,NOTE,true))return null;
 return Object.freeze({name:v.name,muscles:v.muscles,equipment:v.equipment,...counted,target,pace,restS:v.restS,video,level:v.level,how:v.how,safety:v.safety,progression:v.progression});
}
// How names are compared, also with the name beside pictures that wait.
export const nameKey=(name:string)=>name.normalize('NFKC').replace(/\s+/gu,' ').toLowerCase();
// Fills in only names that are not there yet. A saved exercise is never changed, and a name that
// comes twice is added once.
export function planExerciseImport(saved:readonly Exercise[],rows:readonly Exercise[]):Readonly<{add:readonly Exercise[];skipped:readonly Exercise[]}>{
 const names=new Set(saved.map(({name})=>nameKey(name))),add:Exercise[]=[],skipped:Exercise[]=[];
 for(const row of rows){const key=nameKey(row.name);(names.has(key)?skipped:add).push(row);names.add(key);}
 return {add,skipped};
}
// A plan in a file. It names its exercises, circuits and workouts, because the server gives the
// ids. What a line leaves out comes from its exercise.
export type FileLine=Readonly<{exercise:string;target:Target;section:Section;note:string;circuit:string|null}>&Readonly<Partial<Pick<PlanLine,'unit'|'side'|'load'|'pace'|'restS'>>>;
export type FileTemplate=Readonly<{name:string;steady:boolean;circuits:readonly Omit<Circuit,'id'>[];lines:readonly FileLine[]}>;
export type PlanFile=Readonly<{exercises:readonly Exercise[];plan:Readonly<{templates:readonly FileTemplate[];week:PlanInput['week'];buildUp:BuildUp}>}>;
// Where a file is wrong, such as "workout 3, line 2", and the name of the field when it is one
// of the format's own. Never anything that the file says.
export type FileFault=Readonly<{place:string;field:string}>;
export class Misplaced extends Error{
 readonly fault:FileFault;
 constructor(place:string,field=''){super('INVALID_INPUT');this.fault={place,field};}
}
export const located=<T extends object>(read:()=>T):T|Readonly<{wrong:FileFault}>=>{try{return read();}catch(error){if(error instanceof Misplaced)return {wrong:error.fault};throw error;}};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
// Each field is tried in an entry that is otherwise right, so that the fault can name it.
function wrongField(raw:unknown,right:object,read:(v:unknown)=>unknown):string{
 return record(raw)?Object.keys(right).find(key=>{const {[key]:_,...others}=right as Record<string,unknown>;return read(Object.hasOwn(raw,key)?{...others,[key]:raw[key]}:others)===null;})??'':'';
}
export function entries<T>(v:unknown,min:number,max:number,whole:readonly [place:string,field:string],place:(n:number)=>string,right:object,read:(v:unknown)=>T|null):readonly T[]{
 if(!Array.isArray(v)||v.length<min||v.length>max)throw new Misplaced(...whole);
 return Object.freeze(v.map((raw,i)=>{const x=read(raw);if(x===null)throw new Misplaced(place(i+1),wrongField(raw,right,read));return x;}));
}
const ONE_SET:Target={sets:1,low:1,high:1,loadG:null},ANY_ID='00000000-0000-4000-8000-000000000000';
const LEFT_OUT={unit:'reps',side:'',load:'body',pace:null,restS:null} as const;
const GIVEN=Object.keys(LEFT_OUT) as readonly (keyof typeof LEFT_OUT)[];
export const RIGHT_EXERCISE:Exercise={...LEFT_OUT,name:'x',muscles:'',equipment:'',target:ONE_SET,video:'',level:'',how:'',safety:'',progression:''};
const RIGHT_LINE:FileLine={...LEFT_OUT,exercise:'x',target:ONE_SET,section:'main',note:'',circuit:null};
const RIGHT_CIRCUIT:Omit<Circuit,'id'>={name:'x',workS:WORKOUT_LIMITS.workS,restS:0,roundRestS:0,rounds:1};
const RIGHT_STAGE:Stage={weeks:1,mainSets:null,rounds:null,climbs:null,note:''};
function decodeFileLine(v:unknown):FileLine|null{
 if(!record(v)||!text(v.exercise,1,NAME)||v.circuit!==null&&!text(v.circuit,1,NAME)||['exerciseId','name'].some(key=>Object.hasOwn(v,key)))return null;
 // Steps mean climbs. Whether the exercise is counted in them is seen once it is known.
 const {exercise,circuit,...own}=v,line=decodeLine({...LEFT_OUT,...(record(v.target)&&Object.hasOwn(v.target,'steps')?{unit:'climbs'}:{}),...own,exerciseId:ANY_ID,name:exercise,circuit:null});if(!line)return null;
 const given:Record<string,unknown>={};for(const key of GIVEN)if(Object.hasOwn(own,key))given[key]=line[key];
 return Object.freeze({exercise,target:line.target,section:line.section,note:line.note,circuit,...given});
}
function decodeFileCircuit(v:unknown):Omit<Circuit,'id'>|null{
 const circuit=exact(v,Object.keys(RIGHT_CIRCUIT))?decodeCircuit({...v,id:ANY_ID}):null;if(!circuit)return null;
 const {id:_,...own}=circuit;return Object.freeze(own);
}
// The place of the first name that stands further up already, or -1.
const repeated=(keys:readonly string[])=>keys.findIndex((key,at)=>keys.indexOf(key)<at);
function readTemplate(v:unknown,at:number):FileTemplate{
 const here='workout '+(at+1);
 if(!exact(v,['name','lines','circuits','steady']))throw new Misplaced(here);
 // The week says rest for a day of rest, so no workout may be called that.
 if(!text(v.name,1,NAME)||nameKey(v.name)==='rest')throw new Misplaced(here,'name');
 if(typeof v.steady!=='boolean')throw new Misplaced(here,'steady');
 const circuits=entries(v.circuits,0,WORKOUT_LIMITS.circuits,[here,'circuits'],n=>here+', circuit '+n,RIGHT_CIRCUIT,decodeFileCircuit);
 const again=repeated(circuits.map(circuit=>nameKey(circuit.name)));if(again>=0)throw new Misplaced(here+', circuit '+(again+1),'name');
 const lines=entries(v.lines,0,WORKOUT_LIMITS.lines,[here,'lines'],n=>here+', line '+n,RIGHT_LINE,decodeFileLine);
 return Object.freeze({name:v.name,steady:v.steady,circuits,lines});
}
function readBuildUp(v:unknown):BuildUp{
 if(v===null)return null;
 if(!exact(v,['from','stages']))throw new Misplaced('build-up');
 if(!startDay(v.from))throw new Misplaced('build-up','from');
 const stages=entries(v.stages,1,WORKOUT_LIMITS.stages,['build-up','stages'],n=>'build-up, stage '+n,RIGHT_STAGE,decodeStage);
 if(!openEnded(stages)){const early=stages.findIndex(stage=>stage.weeks===null);throw new Misplaced('build-up, stage '+(early<0?stages.length:early+1),'weeks');}
 return Object.freeze({from:v.from,stages});
}
// Reads {"exercises":[...],"plan":{...}}, or says where it is wrong. The page uses it before it
// sends anything, and the server again.
export const readPlanFile=(v:unknown):PlanFile|Readonly<{wrong:FileFault}>=>located(()=>{
 if(!exact(v,['exercises','plan']))throw new Misplaced('file');
 const exercises=entries(v.exercises,0,WORKOUT_LIMITS.exercises,['file','exercises'],n=>'exercise '+n,RIGHT_EXERCISE,decodeExercise),{plan}=v;
 if(!exact(plan,['templates','week','buildUp']))throw new Misplaced('plan');
 if(!Array.isArray(plan.templates)||plan.templates.length>WORKOUT_LIMITS.templates)throw new Misplaced('plan','templates');
 const templates=plan.templates.map(readTemplate),names=templates.map(template=>nameKey(template.name)),again=repeated(names);
 if(again>=0)throw new Misplaced('workout '+(again+1),'name');
 const {week}=plan;if(!Array.isArray(week)||week.length!==7)throw new Misplaced('plan','week');
 for(const [at,day] of week.entries())if(day!==null&&day!=='rest'&&!(typeof day==='string'&&names.includes(nameKey(day))))throw new Misplaced('week, day '+(at+1));
 return {exercises,plan:{templates,week:[...week] as PlanInput['week'],buildUp:readBuildUp(plan.buildUp)}};
});
// Why the plan of a refused command cannot be read, for the answer. Null when that is not why.
export function importFault(v:unknown):FileFault|null{
 if(!record(v)||v.command!=='import-workout-plan')return null;
 const file=readPlanFile({exercises:v.exercises,plan:v.plan});return 'wrong' in file?file.wrong:null;
}
const COUNTED=['unit','side','load'] as const;
export type PlanImport=Readonly<{add:readonly Readonly<{id:string;data:Exercise}>[];skipped:readonly Exercise[];plan:PlanInput}>;
// What a file adds to the exercises of one profile, and its plan with every name turned into an
// id. Everything fits together, or it says where it does not.
export const planImportFrom=(saved:readonly Saved<Exercise>[],{exercises,plan}:PlanFile,newId:()=>string):PlanImport|Readonly<{wrong:FileFault}>=>located(()=>{
 const {add:fresh,skipped}=planExerciseImport(saved.map(({data})=>data),exercises),add=fresh.map(data=>({id:newId(),data}));
 // By name, once for all lines. Two saved exercises of one name would leave open which is meant.
 const known=new Map<string,Readonly<{id:string;data:Exercise}>|null>(),passed=new Map<string,Exercise[]>();
 for(const exercise of [...saved,...add]){const key=nameKey(exercise.data.name);known.set(key,known.has(key)?null:exercise);}
 for(const row of skipped){const key=nameKey(row.name);passed.set(key,[...passed.get(key)??[],row]);}
 const ids=new Map<string,string>();
 const templates=plan.templates.map(({name,steady,circuits:named,lines:written},at):Template=>{
  const here='workout '+(at+1),id=newId(),circuits=named.map((circuit):Circuit=>({id:newId(),...circuit})),inside=new Map(circuits.map(circuit=>[nameKey(circuit.name),circuit.id]));
  const lines=written.map(({exercise,circuit:round,...own},n):PlanLine=>{
   const wanted=nameKey(exercise),found=known.get(wanted),circuit=round===null?null:inside.get(nameKey(round));
   if(!found)throw new Misplaced(here+', line '+(n+1),'exercise');
   if(circuit===undefined)throw new Misplaced(here+', line '+(n+1),'circuit');
   const {id:exerciseId,data:{name,unit,side,load:kind,pace,restS}}=found,others=passed.get(wanted);
   // The file means something else by this name than the saved exercise, which would turn 45 seconds into
   // 45 reps, or drop "each arm" from a weight. A line that says it itself is not in doubt.
   const other=COUNTED.find(key=>own[key]===undefined&&others?.some(row=>row[key]!==found.data[key]));
   if(other)throw new Misplaced(here+', line '+(n+1),other);
   if(own.target.steps!==undefined&&(own.unit??unit)!=='climbs')throw new Misplaced(here+', line '+(n+1),'target');
   return {exerciseId,name,unit,side,load:kind,pace,restS,...own,circuit};
  }),fault=circuitFault({lines,circuits});
  if(fault)throw new Misplaced(here+', '+fault.part+' '+(fault.at+1),fault.part==='line'?'circuit':'');
  ids.set(nameKey(name),id);return {id,name,lines,circuits,steady};
 });
 // Not decoded again: all of it is what readPlanFile and the saved exercises gave, with new ids for the names.
 return {add,skipped,plan:{templates,week:plan.week.map(day=>day===null||day==='rest'?day:ids.get(nameKey(day))!),buildUp:plan.buildUp}};
});
// The file that waits, or undefined when it is not JSON, which no reader takes.
export function waitingFile(text:string):unknown{try{return JSON.parse(text);}catch{return undefined;}}
// What a plan that waits in the database brings to these exercises, or where it is wrong.
export function waitingImport(saved:readonly Saved<Exercise>[],raw:unknown,newId:()=>string):PlanImport|Readonly<{wrong:FileFault}>{
 const file=readPlanFile(raw);if('wrong' in file)return file;
 const made=planImportFrom(saved,file,newId);
 return 'wrong' in made||saved.length+made.add.length<=WORKOUT_LIMITS.exercises?made:{wrong:{place:'file',field:'exercises'}};
}
function decodeDiscomfort(v:unknown):Discomfort|null{
 if(!exact(v,['kind','place','severity','lasted','resolved','action'])||!oneOf(v.kind,['fatigue','soreness','joint','pain'])||!text(v.place,1,SHORT)||!oneOf(v.severity,['mild','moderate','strong'])||!text(v.lasted,0,SHORT)||!oneOf(v.resolved,['yes','no','unknown'])||!oneOf(v.action,['carried-on','changed','stopped']))return null;
 return Object.freeze({kind:v.kind,place:v.place,severity:v.severity,lasted:v.lasted,resolved:v.resolved,action:v.action});
}
function decodeSet(v:unknown,unit:unknown):LoggedSet|null{
 const own=stepped(v,unit);
 if(!exact(v,['planned','state','value','loadG',...(own?['steps']:[])])||typeof v.planned!=='boolean'||!oneOf(v.state,['open','done','skipped']))return null;
 const {value,loadG}=v;
 if(v.state==='done')return whole(value,1,WORKOUT_LIMITS.amount)&&load(loadG)&&(!own||climbSteps(v.steps))?Object.freeze({planned:v.planned,state:v.state,value,loadG,...(own?{steps:v.steps as number}:{})}):null;
 return value===null&&loadG===null&&!own?Object.freeze({planned:v.planned,state:v.state,value,loadG}):null;
}
const ITEM=[...MOVEMENT,...SETTING,'target','lineNote','added','swappedFrom','ended','effort','note','discomfort','sets'] as const;
function decodeItem(v:unknown):SessionItem|null{
 if(!exact(v,ITEM)||typeof v.added!=='boolean'||v.swappedFrom!==null&&!text(v.swappedFrom,1,NAME)||!oneOf(v.ended,['','skipped','stopped'])||!effort(v.effort)||!text(v.lineNote,0,SHORT)||!text(v.note,0,NOTE,true))return null;
 const moved=movement(v),set=setting(v),target=decodeTarget(v.target,v.unit),discomfort=list(v.discomfort,WORKOUT_LIMITS.discomfort,decodeDiscomfort),sets=list(v.sets,WORKOUT_LIMITS.sets,set=>decodeSet(set,v.unit));
 return moved&&set&&target&&discomfort&&sets?Object.freeze({...moved,target,...set,lineNote:v.lineNote,added:v.added,swappedFrom:v.swappedFrom,ended:v.ended,effort:v.effort,note:v.note,discomfort,sets}):null;
}
// Undefined stands for one that is wrong. Whether the number is right is not known here, only that it can be.
const decodeEnergy=(v:unknown):Energy|undefined=>exact(v,['kcal','method'])&&whole(v.kcal,0,WORKOUT_LIMITS.kcal)&&whole(v.method,1,WORKOUT_LIMITS.methods)?Object.freeze({kcal:v.kcal,method:v.method}):undefined;
export function decodeSession(v:unknown):Session|null{
 const counted=record(v)&&Object.hasOwn(v,'energy'),energy=counted?decodeEnergy(v.energy):undefined;if(counted&&!energy)return null;
 const timed=record(v)&&Object.hasOwn(v,'finishedAtMs');
 if(!exact(v,['date','name','templateId','status','startedAtMs','minutes','effort','note','circuits','items',...(timed?['finishedAtMs']:[]),...(counted?['energy']:[])])||!date(v.date)||!text(v.name,1,NAME)||v.templateId!==null&&!id(v.templateId)||!oneOf(v.status,['open','finished'])||v.startedAtMs!==null&&!whole(v.startedAtMs,1,LAST_TIME_MS)||timed&&(v.status!=='finished'||v.startedAtMs===null||!whole(v.finishedAtMs,v.startedAtMs as number,LAST_TIME_MS))||v.minutes!==null&&!whole(v.minutes,0,WORKOUT_LIMITS.minutes)||!effort(v.effort)||!text(v.note,0,NOTE,true))return null;
 // An exercise that took another's place may be counted differently, so a line only has to name
 // a circuit of this workout.
 const items=list(v.items,WORKOUT_LIMITS.items,decodeItem),circuits=decodeCircuits(v.circuits);
 return items&&circuits&&items.every(({circuit})=>circuit===null||circuits.some(({id})=>id===circuit))?Object.freeze({date:v.date,name:v.name,templateId:v.templateId,status:v.status,startedAtMs:v.startedAtMs,minutes:v.minutes,effort:v.effort,note:v.note,circuits,items,...(timed?{finishedAtMs:v.finishedAtMs as number}:{}),...(energy?{energy}:{})}):null;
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
 if(command==='import-workout-plan'){
  if(!exact(v,['command','profileId','exercises','plan','expected'])||!opaque(v.profileId)||!expectedRevision(v.expected))return null;
  const file=readPlanFile({exercises:v.exercises,plan:v.plan});return 'wrong' in file?null:{command,profileId:v.profileId,...file,expected:v.expected};
 }
 if(command==='import-waiting-plan')return exact(v,['command','profileId','id','expected'])&&opaque(v.profileId)&&randomId(v.id)&&expectedRevision(v.expected)?{command,profileId:v.profileId,id:v.id,expected:v.expected}:null;
 if(command==='delete-waiting-plan')return exact(v,['command','profileId','id'])&&opaque(v.profileId)&&randomId(v.id)?{command,profileId:v.profileId,id:v.id}:null;
 if(command==='take-waiting-pictures')return exact(v,['command','profileId','id','exerciseId','expected'])&&opaque(v.profileId)&&randomId(v.id)&&validExerciseId(v.exerciseId)&&expectedRevision(v.expected)?{command,profileId:v.profileId,id:v.id,exerciseId:v.exerciseId,expected:v.expected}:null;
 if(command==='save-workout-session'||command==='complete-workout-session'){
  if(!exact(v,['command','profileId','id','data','expected'])||!opaque(v.profileId)||!validSessionId(v.id)||!expectedRevision(v.expected))return null;
  const data=decodeSession(v.data);if(command==='complete-workout-session'&&(v.expected>0||data?.status!=='finished'||data.templateId===null))return null;
  return data&&data.date<=today&&(data.finishedAtMs??data.startedAtMs??0)<=nowMs+CLOCK_AHEAD_MS?{command,profileId:v.profileId,id:v.id,data,expected:v.expected}:null;
 }
 if(command==='delete-workout-exercise'||command==='delete-workout-session')return exact(v,['command','profileId','id','expected'])&&opaque(v.profileId)&&(command==='delete-workout-exercise'?validExerciseId:validSessionId)(v.id)&&expectedRevision(v.expected)&&v.expected>0?{command,profileId:v.profileId,id:v.id,expected:v.expected}:null;
 if(command==='save-workout-stairs')return exact(v,['command','profileId','date','climbs','expected'])&&opaque(v.profileId)&&date(v.date)&&v.date<=today&&whole(v.climbs,0,WORKOUT_LIMITS.climbs)&&expectedRevision(v.expected)?{command,profileId:v.profileId,date:v.date,climbs:v.climbs,expected:v.expected}:null;
 return null;
}
// Monday is 0, Sunday is 6.
export const weekdayOf=(day:string)=>(new Date(day+'T00:00:00.000Z').getUTCDay()+6)%7;
export const mondayOf=(day:string)=>shift(day,-weekdayOf(day));
const DAY_MS=86400000,dayNumber=(day:string)=>Date.parse(day+'T00:00:00.000Z')/DAY_MS;
// The stage of a day and its place in the list. Before the build-up begins, the first one counts.
export function stageOn(buildUp:BuildUp,day:string):Readonly<{at:number;stage:Stage}>|null{
 if(!buildUp)return null;
 let left=Math.floor((dayNumber(day)-dayNumber(buildUp.from))/7),at=0;
 for(const {weeks} of buildUp.stages){if(weeks===null||left<weeks)break;left-=weeks;at++;}
 return {at,stage:buildUp.stages[at]!};
}
// The days in between on which another stage begins: after `from` and before `to`.
function stageTurns(buildUp:BuildUp,from:string,to:string):readonly string[]{
 const turns:string[]=[];let start=buildUp?dayNumber(buildUp.from):0;
 for(const {weeks} of buildUp?.stages??[]){
  if(weeks===null)break;
  start+=weeks*7;if(start>dayNumber(from)&&start<dayNumber(to))turns.push(new Date(start*DAY_MS).toISOString().slice(0,10));
 }
 return turns;
}
// A workout as it is on one day: the plan with that day's stage of the build-up. Every place
// that shows, counts or starts a planned workout goes through here, so all numbers agree.
export function resolveTemplate({buildUp}:Pick<PlanContent,'buildUp'>,template:Template,day:string):Template{
 const stage=stageOn(buildUp,day)?.stage;if(!stage)return template;
 const {climbs}=stage,mainSets=template.steady?null:stage.mainSets,rounds=template.steady?null:stage.rounds;
 if(mainSets===null&&rounds===null&&!climbs)return template;
 // The sets of a line in a circuit are its rounds, whatever its section.
 const lines=template.lines.map(line=>({...line,target:{...line.target,sets:(line.circuit!==null?rounds:line.section==='main'?mainSets:null)??line.target.sets,...(line.unit==='climbs'?climbs:null)}}));
 return {...template,lines,circuits:rounds===null?template.circuits:template.circuits.map(circuit=>({...circuit,rounds}))};
}
function plannedDay(plan:PlanInput,weekday:number,day:string):PlannedDay{
 const slot=plan.week[weekday],template=plan.templates.find(x=>x.id===slot);
 return template?{kind:'workout',templateId:template.id,name:template.name,sets:resolveTemplate(plan,template,day).lines.reduce((sum,line)=>sum+line.target.sets,0)}:{kind:slot==='rest'?'rest':'none'};
}
const plannedWeek=(plan:PlanInput,day:string):readonly PlannedDay[]=>plan.week.map((_,weekday)=>plannedDay(plan,weekday,day));
const sameWeek=(a:readonly PlannedDay[],b:readonly PlannedDay[])=>JSON.stringify(a)===JSON.stringify(b);
// The dated versions after a save. Days before today keep what they had: a change starts today,
// and a second change on one day replaces the first. The newest version follows the plan
// itself, so before the plan changes the stages it has been through get versions of their own.
export function nextVersions(content:PlanContent|null,input:PlanInput,today:string):readonly PlanVersion[]{
 const versions=(content?.versions??[]).filter(version=>version.from<today),newest=content?.versions.at(-1);
 if(content&&newest)for(const from of stageTurns(content.buildUp,newest.from,today)){
  const week=plannedWeek(content,from);if(!sameWeek(versions.at(-1)!.week,week))versions.push({from,week});
 }
 const last=versions.at(-1);
 // Nothing is added while the new plan says the same for every day since the last version.
 if(!last||[last.from,...stageTurns(input.buildUp,last.from,today),today].some(day=>!sameWeek(plannedWeek(input,day),last.week)))versions.push({from:today,week:plannedWeek(input,today)});
 return versions.slice(-WORKOUT_LIMITS.versions);
}
// What was planned on a date. Null before the first version: not known, and so not missed. A workout that is still in the
// plan has its present name on every day, like the workouts that were logged.
// The newest version is the current plan with its build-up, so it also answers for later days.
export function plannedOn(content:PlanContent|null,day:string):PlannedDay|null{
 const known=content?.versions.filter(version=>version.from<=day)??[];if(!content||!known.length)return null;
 if(known.length===content.versions.length)return plannedDay(content,weekdayOf(day),day);
 const planned=known.at(-1)!.week[weekdayOf(day)]??null;if(planned?.kind!=='workout')return planned;
 const now=content.templates.find(template=>template.id===planned.templateId);return now?{...planned,name:now.name}:planned;
}
export const bySessionDate=(a:Saved<Session>,b:Saved<Session>)=>a.data.date<b.data.date?-1:a.data.date>b.data.date?1:(a.data.startedAtMs??0)-(b.data.startedAtMs??0)||(a.id<b.id?-1:1);
export const doneSets=(item:SessionItem)=>item.sets.filter((set):set is LoggedSet&{readonly value:number}=>set.state==='done');
// Climbs, with the steps of those whose number is known, and how many those are.
export type Climbed=Readonly<{climbs:number;steps:number;known:number}>;
export const climbedIn=(sets:readonly Readonly<{value:number;steps?:number}>[]):Climbed=>sets.reduce<Climbed>((sum,{value,steps})=>({climbs:sum.climbs+value,steps:sum.steps+value*(steps??0),known:sum.known+(steps===undefined?0:value)}),{climbs:0,steps:0,known:0});
const climbSets=(sessions:readonly Saved<Session>[])=>sessions.flatMap(({data})=>data.items).filter(({unit})=>unit==='climbs').flatMap(doneSets);
// The steps in one climb of the extra stairs of a day, which only have their number of climbs: as they were logged last by
// then, or else as the plan says. Undefined when neither knows.
export function usualClimb(plan:PlanInput|null,sessions:readonly Saved<Session>[],day:string):number|undefined{
 const logged=climbSets(sessions.filter(({data})=>data.date<=day).sort(bySessionDate)).at(-1)?.steps;
 return logged??plan?.templates.flatMap(({lines})=>lines).find(({target})=>target.steps!==undefined)?.target.steps;
}
// Climbs between two days, in workouts and outside of them.
export function climbedBetween({plan,sessions,stairs}:Readonly<{plan:PlanInput|null;sessions:readonly Saved<Session>[];stairs:readonly StairDay[]}>,from:string,to:string):Climbed{
 const within=({date}:{readonly date:string})=>date>=from&&date<=to;
 return climbedIn([...climbSets(sessions.filter(({data})=>within(data))),...stairs.filter(within).map(({date,climbs:value})=>{const steps=usualClimb(plan,sessions,date);return {value,...(steps===undefined?{}:{steps})};})]);
}
const count=(session:Session,test:(set:LoggedSet)=>boolean)=>session.items.reduce((sum,item)=>sum+item.sets.filter(test).length,0);
export type SetCounts=Readonly<{planned:number;done:number;extra:number}>;
// Done counts planned sets only. Extra counts confirmed sets beyond the plan.
export const setCounts=(session:Session):SetCounts=>({planned:count(session,set=>set.planned),done:count(session,set=>set.planned&&set.state==='done'),extra:count(session,set=>!set.planned&&set.state==='done')});
export const sessionResult=(session:Session):'none'|'part'|'full'=>{const {planned,done,extra}=setCounts(session);return done+extra===0?'none':done>=planned?'full':'part';};
// One time an exercise was done. Total adds up its confirmed sets, in the item's own unit.
export type ExerciseTime=Readonly<{sessionId:string;date:string;session:string;templateId:string|null;item:SessionItem;total:number;heaviestG:number}>;
// Oldest first. An exercise without a confirmed set was not done and is left out.
export function exerciseHistory(sessions:readonly Saved<Session>[],exerciseId:string):readonly ExerciseTime[]{
 return [...sessions].sort(bySessionDate).flatMap(({id:sessionId,data})=>data.items.filter(item=>item.exerciseId===exerciseId&&doneSets(item).length>0).map(item=>({
  sessionId,date:data.date,session:data.name,templateId:data.templateId,item,total:doneSets(item).reduce((sum,set)=>sum+set.value,0),heaviestG:Math.max(0,...doneSets(item).map(set=>set.loadG??0))
 })));
}
// The latest time among `earlier` that belongs to the same workout as `now`. Two workouts may share a name, so its id decides,
// and the name only helps when the id is not among them and no other workout can be meant.
function sameWorkout(plan:PlanContent|null,now:ExerciseTime,earlier:readonly ExerciseTime[]):ExerciseTime|undefined{
 const {session:name,templateId:id}=now,own=id===null?[]:earlier.filter(x=>x.templateId===id);if(own.length)return own.at(-1);
 const named=earlier.filter(x=>x.session===name),others=plan?.templates.filter(x=>x.name===name&&x.id!==id).length??0;
 return new Set(named.map(x=>x.templateId)).size===1&&others<=(id===null?1:0)?named.at(-1):undefined;
}
export type WeekSummary=Readonly<{
 from:string;to:string;
 // Workout days in the plan: the whole week, and up to today. Null when no plan is known for the week.
 planned:number|null;plannedSoFar:number|null;
 // Planned days on which something was done: the "2" in "2 of 5 planned".
 kept:number;
 // Workouts with at least one confirmed set, and those with every planned set done. Those done as the extra of their day are only in `extras`.
 workouts:number;full:number;extras:number;
 sets:number;exercises:number;climbed:Climbed;minutes:number;
 // The estimates of those workouts together. Null when none has one.
 kcal:number|null;
 // More than in the same workout the week before: a higher total or weight, and neither lower.
 more:readonly Readonly<{now:ExerciseTime;before:ExerciseTime}>[];
}>;
// Facts about the week that holds `day`, from Monday. Give it the week before as well, or `more` stays empty. `extra` says
// which workouts were done beside the planned ones: their sets, minutes and calories count, and they never keep a planned day.
export function summariseWeek({plan,sessions,stairs,day,today,extra=()=>false}:Readonly<{plan:PlanContent|null;sessions:readonly Saved<Session>[];stairs:readonly StairDay[];day:string;today:string;extra?:(session:Session)=>boolean}>):WeekSummary{
 const from=mondayOf(day),to=shift(from,6),before=shift(from,-7),within=(x:{readonly date:string})=>x.date>=from&&x.date<=to;
 const did=sessions.filter(({data})=>within(data)&&sessionResult(data)!=='none'),own=did.filter(({data})=>!extra(data)),items=did.flatMap(({data})=>data.items).filter(item=>doneSets(item).length>0),ids=[...new Set(items.map(item=>item.exerciseId))];
 const days=Array.from({length:7},(_,i)=>shift(from,i)).map(on=>({on,plan:plannedOn(plan,on)})),known=days.some(x=>x.plan!==null),workoutDays=days.filter(x=>x.plan?.kind==='workout').map(x=>x.on);
 const more=ids.flatMap(exerciseId=>{
  const times=exerciseHistory(sessions,exerciseId),now=times.filter(within).at(-1);if(!now)return [];
  const earlier=sameWorkout(plan,now,times.filter(x=>x.date>=before&&x.date<from&&x.item.unit===now.item.unit&&x.item.side===now.item.side));
  return earlier&&now.total>=earlier.total&&now.heaviestG>=earlier.heaviestG&&(now.total>earlier.total||now.heaviestG>earlier.heaviestG)?[{now,before:earlier}]:[];
 });
 return {from,to,planned:known?workoutDays.length:null,plannedSoFar:known?workoutDays.filter(on=>on<=today).length:null,
  kept:workoutDays.filter(on=>own.some(({data})=>data.date===on)).length,
  workouts:own.length,full:own.filter(({data})=>sessionResult(data)==='full').length,extras:did.length-own.length,
  sets:items.reduce((sum,item)=>sum+doneSets(item).length,0),exercises:ids.length,
  climbed:climbedBetween({plan,sessions,stairs},from,to),
  minutes:did.reduce((sum,{data})=>sum+(data.minutes??0),0),kcal:did.reduce<number|null>((sum,{data})=>data.energy?(sum??0)+data.energy.kcal:sum,null),more};
}
