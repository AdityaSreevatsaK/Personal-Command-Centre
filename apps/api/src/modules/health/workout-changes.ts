// Changes to exercises, from a file that an operator leaves: a new name for one, or another one in its place in every
// workout of the plan. The rest of the plan stays as it is, and so does every workout that was started or logged. Shared
// by the browser and the server. Pure functions: no storage, network or logging.
import {opaque} from './domain';
import {exact} from './wellness';
import {decodeExercise,entries,located,Misplaced,nameKey,randomId,RIGHT_EXERCISE,text,WORKOUT_LIMITS,type Exercise,type FileFault,type PlanInput,type PlanLine,type Saved} from './workouts';
import {canGrow,type WorkoutStep} from './workout-step';
// Stores the changes that wait in the database under this id, which are then deleted there.
export type ChangesCommand=Readonly<{command:'import-waiting-changes';profileId:string;id:string}>;
export type Change=Readonly<{rename:string;to:string}>|Readonly<{replace:string;with:Exercise}>;
// The file that waits: {"changes":[{"rename":"Sample pull","to":"Sample row"},{"replace":"Sample lift","with":{...}}]}.
export type ChangesFile=Readonly<{changes:readonly Change[]}>;
// Told apart from a plan by its own word, so that a plan with a fault still counts as a plan.
export const isChangesFile=(v:unknown):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.hasOwn(v,'changes');
const name=(v:unknown):v is string=>text(v,1,WORKOUT_LIMITS.name),place=(at:number)=>'change '+(at+1),inside=(at:number)=>place(at)+', with';
const isReplace=(v:unknown):v is Readonly<{replace:unknown;with:unknown}>=>exact(v,['replace','with']);
function decodeChange(v:unknown):Change|null{
 if(exact(v,['rename','to']))return name(v.rename)&&name(v.to)?Object.freeze({rename:v.rename,to:v.to}):null;
 const own=isReplace(v)&&name(v.replace)?decodeExercise(v.with):null;return own?Object.freeze({replace:(v as {replace:string}).replace,with:own}):null;
}
export const readChangesFile=(v:unknown):ChangesFile|Readonly<{wrong:FileFault}>=>located(()=>{
 if(!exact(v,['changes']))throw new Misplaced('file');
 if(!Array.isArray(v.changes)||v.changes.length<1||v.changes.length>WORKOUT_LIMITS.changes)throw new Misplaced('file','changes');
 const changes=v.changes.map((raw,at):Change=>{
  // The new exercise is read by itself first, so that a fault in it names its own field.
  if(isReplace(raw))entries([raw.with],1,1,['file','changes'],()=>inside(at),RIGHT_EXERCISE,decodeExercise);
  return entries([raw],1,1,['file','changes'],()=>place(at),isReplace(raw)?{replace:'x',with:RIGHT_EXERCISE}:{rename:'x',to:'x'},decodeChange)[0]!;
 });
 // Every name stands there once. Otherwise the order would count, and the same file a second time could change more.
 const seen=new Set<string>(),once=(name:string,place:string,field:string)=>{const key=nameKey(name);if(seen.has(key))throw new Misplaced(place,field);seen.add(key);};
 for(const [at,change] of changes.entries()){
  if('replace' in change){once(change.replace,place(at),'replace');once(change.with.name,inside(at),'name');}
  else{once(change.rename,place(at),'rename');if(nameKey(change.to)!==nameKey(change.rename))once(change.to,place(at),'to');}
 }
 return {changes};
});
type Entry=Readonly<{id:string;data:Exercise}>;
// Renamed and replaced go by the id of the exercise that the file names first.
export type ChangesImport=Readonly<{add:readonly Entry[];renamed:ReadonlyMap<string,string>;replaced:ReadonlyMap<string,Entry>}>;
// What the file means for the exercises of one profile. A new name that is there already, without the old one, counts as
// done, and an exercise that has the name of a new one is used as it is.
export const changesImportFrom=(saved:readonly Saved<Exercise>[],{changes}:ChangesFile,newId:()=>string):ChangesImport|Readonly<{wrong:FileFault}>=>located(()=>{
 const add:Entry[]=[],renamed=new Map<string,string>(),replaced=new Map<string,Entry>(),called=(name:string)=>saved.filter(({data})=>nameKey(data.name)===nameKey(name));
 for(const [at,change] of changes.entries()){
  // Two exercises of one name would leave open which is meant.
  if('replace' in change){
   const [old,other]=called(change.replace),[there,another]=called(change.with.name);
   if(!old||other)throw new Misplaced(place(at),'replace');
   if(another)throw new Misplaced(inside(at),'name');
   const entry=there??{id:newId(),data:change.with};if(!there)add.push(entry);
   replaced.set(old.id,entry);continue;
  }
  const [own,other]=called(change.rename),taken=called(change.to).filter(x=>x!==own);
  if(other||!own&&!taken.length)throw new Misplaced(place(at),'rename');
  if(own&&taken.length)throw new Misplaced(place(at),'to');
  if(own&&own.data.name!==change.to)renamed.set(own.id,change.to);
 }
 if(saved.length+add.length>WORKOUT_LIMITS.exercises)throw new Misplaced('file','changes');
 return {add,renamed,replaced};
});
// The line keeps its place, section, sets and note. What one set asks for comes from the new exercise, except in a
// circuit, where every line lasts as long as the circuit says.
function changedLine(line:PlanLine,{renamed,replaced}:ChangesImport):PlanLine{
 const next=replaced.get(line.exerciseId);if(!next)return {...line,name:renamed.get(line.exerciseId)??line.name};
 const {id:exerciseId,data:{name,unit,side,load,target,pace,restS}}=next,held=line.circuit!==null;
 return {...line,exerciseId,name,unit:held?line.unit:unit,side,load,target:held?{...line.target,loadG:target.loadG}:{...target,sets:line.target.sets},pace,restS};
}
export const withChanges=({templates,week,buildUp}:PlanInput,made:ChangesImport):PlanInput=>({templates:templates.map(template=>({...template,lines:template.lines.map(line=>changedLine(line,made))})),week,buildUp});
// The step record beside the changed plan. `before` is the plan until now, at this revision, and `next` the revision
// that it gets. The way back goes on with the same changes.
export function stepWithChanges(step:WorkoutStep,made:ChangesImport,before:PlanInput,planRevision:number,next:number,today:string):WorkoutStep{
 const {back}=step,lines=before.templates.flatMap(template=>template.lines);let {refused,grows}=step;
 for(const [old,{id}] of made.replaced){
  const own=lines.filter(({exerciseId})=>exerciseId===old);if(!own.length)continue;
  // Once no workout has it, a spare exercise would be offered again, also this one that had to go.
  if(step.spares.some(({exerciseId})=>exerciseId===old)&&!refused.includes(old))refused=[...refused,old];
  // A warm-up that gets longer goes on doing so, from the time of the new exercise and from today.
  if(!grows.some(({exerciseId})=>exerciseId===id)&&own.some(line=>canGrow(line)&&canGrow(changedLine(line,made))))grows=grows.map(grow=>grow.exerciseId===old?{...grow,exerciseId:id,from:today}:grow);
 }
 return {...step,refused,grows,back:back?.planRevision===planRevision?{...back,planRevision:next,plan:withChanges(back.plan,made)}:back};
}
export function decodeChangesCommand(v:unknown):ChangesCommand|null{
 return exact(v,['command','profileId','id'])&&v.command==='import-waiting-changes'&&opaque(v.profileId)&&randomId(v.id)?{command:v.command,profileId:v.profileId,id:v.id}:null;
}
