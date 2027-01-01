// "Ready for a bit more?": what one profile keeps beside its plan, shared by the browser and the
// server. It has a record of its own, because plans, exercises and workouts are read exactly and an
// earlier release has to go on reading them. Pure functions: no storage, network or logging.
import {date,opaque,shift} from './domain';
import {exact} from './wellness';
import {decodeExercise,decodePlanInput,entries,expectedRevision,list,located,Misplaced,nameKey,planExerciseImport,randomId,resolveTemplate,RIGHT_EXERCISE,validExerciseId,whole,WORKOUT_LIMITS,type Exercise,type FileFault,type PlanInput,type PlanLine,type Saved,type Template} from './workouts';
export const SPARE_GROUPS=['strength','hold','cardio','balance','mobility'] as const;
export type SpareGroup=typeof SPARE_GROUPS[number];
export const BODY_PARTS=['legs','hips','chest','back','shoulders','arms','core','whole'] as const;
export type BodyPart=typeof BODY_PARTS[number];
// What the list of exercises cannot say of one. `quieterOf` is the version with jumps that this one stands in for.
// It only counts as a spare exercise while no workout of the plan has it.
export type Spare=Readonly<{exerciseId:string;group:SpareGroup;part:BodyPart;quieterOf:string|null}>;
// A timed line of the warm-up that gets longer by itself: `addS` seconds more after every so many weeks since `from`, up to `capS`.
export type Grow=Readonly<{exerciseId:string;from:string;addS:number;everyWeeks:number;capS:number}>;
// The plan before the last step, as long as the plan still has the revision that the step gave it.
export type WayBack=Readonly<{changedOn:string;planRevision:number;plan:PlanInput}>;
// `quietUntil` is the first day on which the app may ask again, and `refusals` how often it heard "Not now" since the last step.
export type WorkoutStep=Readonly<{quietUntil:string|null;refusals:number;refused:readonly string[];back:WayBack|null;spares:readonly Spare[];grows:readonly Grow[]}>;
// What the browser gets. The earlier plan stays on the server, which is the only one that puts it back. `workouts` are
// the ids of those that the step changed.
export type ReadStep=Omit<WorkoutStep,'back'>&Readonly<{revision:number;back:Omit<WayBack,'plan'>&Readonly<{workouts:readonly string[]}>|null}>;
export type StepCommand=
 // Saves a harder plan together with the way back. `expected` is the revision of the plan, `stepExpected` that of the step record, or zero.
 |Readonly<{command:'raise-workout-plan';profileId:string;plan:PlanInput;refused:readonly string[];expected:number;stepExpected:number}>
 |Readonly<{command:'restore-workout-plan';profileId:string;expected:number;stepExpected:number}>
 // From here on `expected` is the revision of the step record.
 |Readonly<{command:'rest-workout-step';profileId:string;why:RestReason;expected:number}>
 // The whole list of exercises that are not to be offered.
 |Readonly<{command:'save-workout-refused';profileId:string;refused:readonly string[];expected:number}>
 // Stores the spare exercises that wait in the database under this id, which are then deleted there.
 |Readonly<{command:'import-waiting-spares';profileId:string;id:string}>;
export type RestReason='not-now'|'hurts';
// Days without a question: after the first "Not now" and after every step, and after each later "Not now".
export const QUIET_DAYS={first:14,later:28} as const;
const MOST={spares:WORKOUT_LIMITS.exercises,grows:WORKOUT_LIMITS.lines,refusals:9999} as const;
export const EMPTY_STEP:WorkoutStep=Object.freeze({quietUntil:null,refusals:0,refused:[],back:null,spares:[],grows:[]});
const saved=(v:unknown):v is number=>expectedRevision(v)&&v>0;
const oneOf=<T extends string>(v:unknown,all:readonly T[]):v is T=>all.includes(v as T);
const each=(all:readonly {readonly exerciseId:string}[])=>new Set(all.map(({exerciseId})=>exerciseId)).size===all.length;
type Tags=Pick<Spare,'group'|'part'>;
type Growth=Pick<Grow,'addS'|'everyWeeks'|'capS'>;
const tags=(v:Record<string,unknown>):Tags|null=>oneOf(v.group,SPARE_GROUPS)&&oneOf(v.part,BODY_PARTS)?{group:v.group,part:v.part}:null;
const growth=(v:Record<string,unknown>):Growth|null=>whole(v.addS,1,WORKOUT_LIMITS.restS)&&whole(v.everyWeeks,1,WORKOUT_LIMITS.weeks)&&whole(v.capS,1,WORKOUT_LIMITS.amount)?{addS:v.addS,everyWeeks:v.everyWeeks,capS:v.capS}:null;
function decodeSpare(v:unknown):Spare|null{
 const own=exact(v,['exerciseId','group','part','quieterOf'])?tags(v):null;
 return own&&exact(v,['exerciseId','group','part','quieterOf'])&&validExerciseId(v.exerciseId)&&(v.quieterOf===null||validExerciseId(v.quieterOf)&&v.quieterOf!==v.exerciseId)?Object.freeze({exerciseId:v.exerciseId,...own,quieterOf:v.quieterOf}):null;
}
function decodeGrow(v:unknown):Grow|null{
 if(!exact(v,['exerciseId','from','addS','everyWeeks','capS'])||!validExerciseId(v.exerciseId)||!date(v.from))return null;
 const own=growth(v);return own?Object.freeze({exerciseId:v.exerciseId,from:v.from,...own}):null;
}
function decodeRefused(v:unknown):readonly string[]|null{
 const ids=list(v,WORKOUT_LIMITS.exercises,x=>validExerciseId(x)?x:null);
 return ids&&new Set(ids).size===ids.length?ids:null;
}
const changed=(v:Record<string,unknown>):Omit<WayBack,'plan'>|null=>date(v.changedOn)&&whole(v.planRevision,1,Number.MAX_SAFE_INTEGER)?{changedOn:v.changedOn,planRevision:v.planRevision}:null;
// Everything but the way back, which the server and the browser hold in different forms.
function decodeOthers(v:Record<string,unknown>):Omit<WorkoutStep,'back'>|null{
 const refused=decodeRefused(v.refused),spares=list(v.spares,MOST.spares,decodeSpare),grows=list(v.grows,MOST.grows,decodeGrow);
 return refused&&spares&&grows&&each(spares)&&each(grows)&&(v.quietUntil===null||date(v.quietUntil))&&whole(v.refusals,0,MOST.refusals)?{quietUntil:v.quietUntil,refusals:v.refusals,refused,spares,grows}:null;
}
const STEP=['quietUntil','refusals','refused','back','spares','grows'] as const;
export function decodeStep(v:unknown):WorkoutStep|null{
 if(!exact(v,STEP))return null;
 const others=decodeOthers(v);if(!others)return null;
 if(v.back===null)return Object.freeze({...others,back:null});
 const own=exact(v.back,['changedOn','planRevision','plan'])?changed(v.back):null,plan=own&&decodePlanInput((v.back as Record<string,unknown>).plan);
 return own&&plan?Object.freeze({...others,back:Object.freeze({...own,plan})}):null;
}
export function decodeReadStep(v:unknown):ReadStep|null{
 if(!exact(v,['revision',...STEP])||!whole(v.revision,1,Number.MAX_SAFE_INTEGER))return null;
 const others=decodeOthers(v);if(!others)return null;
 if(v.back===null)return Object.freeze({revision:v.revision,...others,back:null});
 const own=exact(v.back,['changedOn','planRevision','workouts'])?changed(v.back):null,workouts=own&&list((v.back as Record<string,unknown>).workouts,WORKOUT_LIMITS.templates,x=>opaque(x)?x:null);
 return own&&workouts?Object.freeze({revision:v.revision,...others,back:Object.freeze({...own,workouts})}):null;
}
// Compared as they were asked for on the day of the step, because it writes the numbers of a build-up into the plan.
const asked=(plan:PlanInput,template:Template,day:string)=>JSON.stringify(resolveTemplate(plan,template,day).lines.map(({exerciseId,target:{sets,low,high,loadG}})=>[exerciseId,sets,low,high,loadG]));
function changedWorkouts({changedOn,plan:before}:WayBack,now:PlanInput):readonly string[]{
 const old=new Map(before.templates.map(template=>[template.id,asked(before,template,changedOn)]));
 return now.templates.filter(template=>old.get(template.id)!==asked(now,template,changedOn)).map(({id})=>id);
}
// `plan` is the one of now. The way back only counts while it is still the plan that the step made.
export const readStepOf=(revision:number,{back,...others}:WorkoutStep,plan:PlanInput|null):ReadStep=>({revision,...others,back:back&&{changedOn:back.changedOn,planRevision:back.planRevision,workouts:plan?changedWorkouts(back,plan):[]}});
const later=(a:string|null,b:string)=>a!==null&&a>b?a:b;
// The step record after each thing that a person can say. Each only ever makes the app quieter.
export const rested=(step:WorkoutStep,why:RestReason,today:string):WorkoutStep=>why==='hurts'?{...step,quietUntil:later(step.quietUntil,shift(today,QUIET_DAYS.first))}
 :{...step,refusals:Math.min(MOST.refusals,step.refusals+1),quietUntil:later(step.quietUntil,shift(today,step.refusals?QUIET_DAYS.later:QUIET_DAYS.first))};
export const raisedStep=(step:WorkoutStep,refused:readonly string[],{templates,week,buildUp}:PlanInput,planRevision:number,today:string):WorkoutStep=>({...step,refused,refusals:0,quietUntil:shift(today,QUIET_DAYS.first),back:{changedOn:today,planRevision,plan:{templates,week,buildUp}}});
export const restoredStep=(step:WorkoutStep,today:string):WorkoutStep=>({...step,back:null,quietUntil:shift(today,QUIET_DAYS.first)});

// How long a line that grows lasts on a day. Never shorter than the plan says, also when that is above the cap.
const weeksSince=(from:string,day:string)=>Math.floor((Date.parse(day)-Date.parse(from))/(7*86400000));
export function grownSeconds({from,addS,everyWeeks,capS}:Grow,seconds:number,day:string):number{
 const steps=Math.max(0,Math.floor(weeksSince(from,day)/everyWeeks));
 return Math.max(seconds,Math.min(capS,seconds+steps*addS));
}
// The lines that can get longer: a timed one of the warm-up, outside of a circuit.
export const canGrow=({section,unit,circuit}:Pick<PlanLine,'section'|'unit'|'circuit'>)=>section==='warm-up'&&unit==='seconds'&&circuit===null;
// A workout with the lines that have grown by that day. The plan itself never changes, and neither does a workout
// that was started: it has its own copy of the times.
export function grownTemplate(template:Template,grows:readonly Grow[],day:string):Template{
 let same=true;
 const lines=template.lines.map(line=>{
  const grow=canGrow(line)?grows.find(({exerciseId})=>exerciseId===line.exerciseId):undefined;if(!grow)return line;
  const low=grownSeconds(grow,line.target.low,day),high=Math.max(low,grownSeconds(grow,line.target.high,day));if(low===line.target.low&&high===line.target.high)return line;
  same=false;return {...line,target:{...line.target,low,high}};
 });
 return same?template:{...template,lines};
}

// The file that waits: {"spares":[...],"grows":[...]}. It names its exercises, because the server gives the ids.
export type SpareFile=Readonly<{spares:readonly Readonly<{exercise:Exercise;quieterOf:string|null}&Tags>[];grows:readonly Readonly<{exercise:string}&Growth>[]}>;
// Told apart from a plan by its own two words, so that a plan with a fault still counts as a plan.
export const isSpareFile=(v:unknown):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.hasOwn(v,'spares')||Object.hasOwn(v,'grows'));
const name=(v:unknown):v is string=>typeof v==='string'&&decodeExercise({...RIGHT_EXERCISE,name:v})!==null;
const SPARE=['exercise','group','part','quieterOf'] as const,RIGHT_SPARE={exercise:RIGHT_EXERCISE,group:'strength',part:'legs',quieterOf:null},RIGHT_GROW={exercise:'x',addS:1,everyWeeks:1,capS:1};
export const readSpareFile=(v:unknown):SpareFile|Readonly<{wrong:FileFault}>=>located(()=>{
 if(!exact(v,['spares','grows'])||Array.isArray(v.spares)&&Array.isArray(v.grows)&&v.spares.length+v.grows.length===0)throw new Misplaced('file');
 // The exercise is read by itself first, so that a fault in it names its own field.
 if(Array.isArray(v.spares))for(const [at,raw] of v.spares.slice(0,MOST.spares).entries())if(exact(raw,SPARE))entries([raw.exercise],1,1,['file','spares'],()=>'spare '+(at+1)+', exercise',RIGHT_EXERCISE,decodeExercise);
 const spares=entries(v.spares,0,MOST.spares,['file','spares'],n=>'spare '+n,RIGHT_SPARE,raw=>{
  const own=exact(raw,SPARE)?tags(raw):null,exercise=own&&decodeExercise((raw as Record<string,unknown>).exercise),quieterOf=own?(raw as Record<string,unknown>).quieterOf:null;
  return own&&exercise&&(quieterOf===null||name(quieterOf))?Object.freeze({exercise,...own,quieterOf}):null;
 });
 const grows=entries(v.grows,0,MOST.grows,['file','grows'],n=>'grow '+n,RIGHT_GROW,raw=>{const own=exact(raw,Object.keys(RIGHT_GROW))?growth(raw):null,exercise=own&&(raw as Record<string,unknown>).exercise;return own&&name(exercise)?Object.freeze({exercise,...own}):null;});
 const twice=(names:readonly string[])=>names.map(nameKey).findIndex((key,at,all)=>all.indexOf(key)<at),spare=twice(spares.map(({exercise})=>exercise.name)),grow=twice(grows.map(({exercise})=>exercise));
 if(spare>=0)throw new Misplaced('spare '+(spare+1)+', exercise','name');
 if(grow>=0)throw new Misplaced('grow '+(grow+1),'exercise');
 return {spares,grows};
});
export type SpareImport=Readonly<{add:readonly Readonly<{id:string;data:Exercise}>[];skipped:readonly Exercise[];spares:readonly Spare[];grows:readonly Omit<Grow,'from'>[]}>;
// What the file brings to the exercises of one profile, with every name turned into an id. An exercise that is there
// already is kept as it is.
export const spareImportFrom=(saved:readonly Saved<Exercise>[],file:SpareFile,newId:()=>string):SpareImport|Readonly<{wrong:FileFault}>=>located(()=>{
 const {add:fresh,skipped}=planExerciseImport(saved.map(({data})=>data),file.spares.map(({exercise})=>exercise)),add=fresh.map(data=>({id:newId(),data}));
 if(saved.length+add.length>WORKOUT_LIMITS.exercises)throw new Misplaced('file','spares');
 // Two saved exercises of one name would leave open which is meant.
 const known=new Map<string,Readonly<{id:string;data:Exercise}>|null>();
 for(const exercise of [...saved,...add]){const key=nameKey(exercise.data.name);known.set(key,known.has(key)?null:exercise);}
 const spares=file.spares.map(({exercise,group,part,quieterOf},at):Spare=>{
  const own=known.get(nameKey(exercise.name)),other=quieterOf===null?null:known.get(nameKey(quieterOf));
  if(!own)throw new Misplaced('spare '+(at+1)+', exercise','name');
  if(other===undefined||quieterOf!==null&&!other||other?.id===own.id)throw new Misplaced('spare '+(at+1),'quieterOf');
  return {exerciseId:own.id,group,part,quieterOf:other?.id??null};
 });
 const grows=file.grows.map(({exercise,...own},at)=>{
  const found=known.get(nameKey(exercise));if(found?.data.unit!=='seconds')throw new Misplaced('grow '+(at+1),'exercise');
  return {exerciseId:found.id,...own};
 });
 return {add,skipped,spares,grows};
});
// The lists of the file join those of the record, and where both name an exercise, the file's words count. A line that
// grows already keeps its first day, so its time never falls back.
export function withSpares(step:WorkoutStep,{spares,grows}:Pick<SpareImport,'spares'|'grows'>,today:string):WorkoutStep{
 const others=<T extends {readonly exerciseId:string}>(old:readonly T[],added:readonly {readonly exerciseId:string}[])=>old.filter(({exerciseId})=>!added.some(x=>x.exerciseId===exerciseId));
 return {...step,spares:[...others(step.spares,spares),...spares],grows:[...others(step.grows,grows),...grows.map(grow=>({...grow,from:step.grows.find(({exerciseId})=>exerciseId===grow.exerciseId)?.from??today}))]};
}
export const fitsStep=({refused,spares,grows}:WorkoutStep)=>refused.length<=WORKOUT_LIMITS.exercises&&spares.length<=MOST.spares&&grows.length<=MOST.grows;

export function decodeStepCommand(v:unknown):StepCommand|null{
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const command=(v as Record<string,unknown>).command;
 if(command==='raise-workout-plan'){
  if(!exact(v,['command','profileId','plan','refused','expected','stepExpected'])||!opaque(v.profileId)||!saved(v.expected)||!expectedRevision(v.stepExpected))return null;
  const plan=decodePlanInput(v.plan),refused=decodeRefused(v.refused);return plan&&refused?{command,profileId:v.profileId,plan,refused,expected:v.expected,stepExpected:v.stepExpected}:null;
 }
 if(command==='restore-workout-plan')return exact(v,['command','profileId','expected','stepExpected'])&&opaque(v.profileId)&&saved(v.expected)&&saved(v.stepExpected)?{command,profileId:v.profileId,expected:v.expected,stepExpected:v.stepExpected}:null;
 if(command==='rest-workout-step')return exact(v,['command','profileId','why','expected'])&&opaque(v.profileId)&&oneOf(v.why,['not-now','hurts'])&&expectedRevision(v.expected)?{command,profileId:v.profileId,why:v.why,expected:v.expected}:null;
 if(command==='save-workout-refused'){
  if(!exact(v,['command','profileId','refused','expected'])||!opaque(v.profileId)||!expectedRevision(v.expected))return null;
  const refused=decodeRefused(v.refused);return refused?{command,profileId:v.profileId,refused,expected:v.expected}:null;
 }
 if(command==='import-waiting-spares')return exact(v,['command','profileId','id'])&&opaque(v.profileId)&&randomId(v.id)?{command,profileId:v.profileId,id:v.id}:null;
 return null;
}
