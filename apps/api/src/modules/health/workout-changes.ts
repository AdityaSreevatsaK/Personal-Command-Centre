// Changes to exercises, from a file that an operator leaves: a new name for one, or another one in its place in every
// workout of the plan, and lines of one in the workouts of the week: added, removed, or with other sets. The rest of the
// plan stays as it is, and so does every workout that was started or logged. Shared by the browser and the server. Pure
// functions: no storage, network or logging.
import {opaque} from './domain';
import {exact} from './wellness';
import {decodeExercise,decodeTarget,entries,located,Misplaced,nameKey,placed,randomId,RIGHT_EXERCISE,SECTION_KEYS,text,whole,WORKOUT_LIMITS,type Exercise,type FileFault,type PlanInput,type PlanLine,type Saved,type Section,type Target} from './workouts';
import {canGrow,type WorkoutStep} from './workout-step';
// Stores the changes that wait in the database under this id, which are then deleted there.
export type ChangesCommand=Readonly<{command:'import-waiting-changes';profileId:string;id:string}>;
type Asked=Omit<Target,'loadG'>;
// The last three are only for the workouts that the week plans, not for others such as the one for every day.
export type Change=Readonly<{rename:string;to:string}>|Readonly<{replace:string;with:Exercise}>
 // A line at the end of that part, in each workout that has none of this exercise, nor of the one in `unless`.
 |Readonly<{add:string;section:Section;target:Asked;unless?:string}>
 // The lines of that part, where the same workout has the exercise in the part `beside` too.
 |Readonly<{remove:string;section:Section;beside:Section}>
 |Readonly<{setsOf:string;section:Section;sets:number}>;
// The file that waits: {"changes":[{"rename":"Sample pull","to":"Sample row"},{"replace":"Sample lift","with":{...}}]}.
export type ChangesFile=Readonly<{changes:readonly Change[]}>;
// Told apart from a plan by its own word, so that a plan with a fault still counts as a plan.
export const isChangesFile=(v:unknown):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.hasOwn(v,'changes');
const name=(v:unknown):v is string=>text(v,1,WORKOUT_LIMITS.name),place=(at:number)=>'change '+(at+1),inside=(at:number)=>place(at)+', with';
const isReplace=(v:unknown):v is Readonly<{replace:unknown;with:unknown}>=>exact(v,['replace','with']);
const section=(v:unknown):v is Section=>SECTION_KEYS.includes(v as Section);
// One of each that is right, so that a fault can name its field.
const RIGHT={rename:{rename:'x',to:'x'},replace:{replace:'x',with:RIGHT_EXERCISE},add:{add:'x',section:'main',target:{sets:1,low:1,high:1},unless:'x'},remove:{remove:'x',section:'warm-up',beside:'main'},setsOf:{setsOf:'x',section:'main',sets:1}} as const;
const LINE_KINDS=['add','remove','setsOf'] as const;
const rightOf=(v:unknown):object=>isReplace(v)?RIGHT.replace:RIGHT[LINE_KINDS.find(kind=>!!v&&typeof v==='object'&&Object.hasOwn(v,kind))??'rename'];
function decodeChange(v:unknown):Change|null{
 const excepted=exact(v,['add','section','target','unless']);if(excepted||exact(v,['add','section','target'])){
  const target=exact(v.target,['sets','low','high'])?decodeTarget({...v.target,loadG:null}):null;
  if(!target||!name(v.add)||!section(v.section))return null;
  const own={add:v.add,section:v.section,target:{sets:target.sets,low:target.low,high:target.high}};if(!excepted)return Object.freeze(own);
  return name(v.unless)?Object.freeze({...own,unless:v.unless}):null;
 }
 if(exact(v,['remove','section','beside']))return name(v.remove)&&section(v.section)&&section(v.beside)&&v.section!==v.beside?Object.freeze({remove:v.remove,section:v.section,beside:v.beside}):null;
 if(exact(v,['setsOf','section','sets']))return name(v.setsOf)&&section(v.section)&&whole(v.sets,1,WORKOUT_LIMITS.targetSets)?Object.freeze({setsOf:v.setsOf,section:v.section,sets:v.sets}):null;
 if(exact(v,['rename','to']))return name(v.rename)&&name(v.to)?Object.freeze({rename:v.rename,to:v.to}):null;
 const own=isReplace(v)&&name(v.replace)?decodeExercise(v.with):null;return own?Object.freeze({replace:(v as {replace:string}).replace,with:own}):null;
}
export const readChangesFile=(v:unknown):ChangesFile|Readonly<{wrong:FileFault}>=>located(()=>{
 if(!exact(v,['changes']))throw new Misplaced('file');
 if(!Array.isArray(v.changes)||v.changes.length<1||v.changes.length>WORKOUT_LIMITS.changes)throw new Misplaced('file','changes');
 const changes=v.changes.map((raw,at):Change=>{
  // The new exercise is read by itself first, so that a fault in it names its own field.
  if(isReplace(raw))entries([raw.with],1,1,['file','changes'],()=>inside(at),RIGHT_EXERCISE,decodeExercise);
  return entries([raw],1,1,['file','changes'],()=>place(at),rightOf(raw),decodeChange)[0]!;
 });
 // Every name stands there once. Otherwise the order would count, and the same file a second time could change more.
 const seen=new Set<string>(),once=(name:string,place:string,field:string)=>{const key=nameKey(name);if(seen.has(key))throw new Misplaced(place,field);seen.add(key);};
 for(const [at,change] of changes.entries()){
  if('replace' in change){once(change.replace,place(at),'replace');once(change.with.name,inside(at),'name');}
  else if('rename' in change){once(change.rename,place(at),'rename');if(nameKey(change.to)!==nameKey(change.rename))once(change.to,place(at),'to');}
 }
 // An exercise may have its lines changed in more than one way, but each only once, and not beside a new name.
 const lines=new Set<string>();
 for(const [at,change] of changes.entries()){
  const [kind,own,part]='add' in change?['add',change.add,''] as const:'remove' in change?['remove',change.remove,''] as const:'setsOf' in change?['setsOf',change.setsOf,change.section] as const:[null,'',''] as const;
  if(!kind)continue;
  const key=kind+' '+part+' '+nameKey(own);if(seen.has(nameKey(own))||lines.has(key))throw new Misplaced(place(at),kind);lines.add(key);
 }
 // What the file itself adds or names anew cannot be an exception: the order would count again.
 for(const [at,change] of changes.entries())if('add' in change&&change.unless!==undefined){const key=nameKey(change.unless);if(seen.has(key)||lines.has('add  '+key))throw new Misplaced(place(at),'unless');}
 return {changes};
});
type Entry=Readonly<{id:string;data:Exercise}>;
// Renamed and replaced go by the id of the exercise that the file names first.
export type ChangesImport=Readonly<{add:readonly Entry[];renamed:ReadonlyMap<string,string>;replaced:ReadonlyMap<string,Entry>;lines:LineChanges}>;
type At=Readonly<{at:number;exerciseId:string;section:Section}>;
type LineChanges=Readonly<{added:readonly (At&Readonly<{data:Exercise;target:Asked;unlessId:string|null}>)[];removed:readonly (At&Readonly<{beside:Section}>)[];sets:readonly (At&Readonly<{sets:number}>)[]}>;
// What the file means for the exercises of one profile. A new name that is there already, without the old one, counts as
// done, and an exercise that has the name of a new one is used as it is. `plans` are those that it is for: each needs
// room for the lines that are added.
export const changesImportFrom=(saved:readonly Saved<Exercise>[],{changes}:ChangesFile,newId:()=>string,plans:readonly PlanInput[]):ChangesImport|Readonly<{wrong:FileFault}>=>located(()=>{
 const add:Entry[]=[],renamed=new Map<string,string>(),replaced=new Map<string,Entry>(),added:LineChanges['added'][number][]=[],removed:LineChanges['removed'][number][]=[],sets:LineChanges['sets'][number][]=[],called=(name:string)=>saved.filter(({data})=>nameKey(data.name)===nameKey(name));
 for(const [at,change] of changes.entries()){
  // Two exercises of one name would leave open which is meant.
  if('replace' in change){
   const [old,other]=called(change.replace),[there,another]=called(change.with.name);
   if(!old||other)throw new Misplaced(place(at),'replace');
   if(another)throw new Misplaced(inside(at),'name');
   const entry=there??{id:newId(),data:change.with};if(!there)add.push(entry);
   replaced.set(old.id,entry);continue;
  }
  if(!('rename' in change)){
   const [kind,name]='add' in change?['add',change.add] as const:'remove' in change?['remove',change.remove] as const:['setsOf',change.setsOf] as const,[own,other]=called(name);
   if(!own||other)throw new Misplaced(place(at),kind);
   const where={at,exerciseId:own.id,section:change.section};
   if('add' in change){
    const [there,another]=change.unless===undefined?[]:called(change.unless);if(change.unless!==undefined&&(!there||another))throw new Misplaced(place(at),'unless');
    added.push({...where,data:own.data,target:change.target,unlessId:there?.id??null});
   }else if('remove' in change)removed.push({...where,beside:change.beside});else sets.push({...where,sets:change.sets});
   continue;
  }
  const [own,other]=called(change.rename),taken=called(change.to).filter(x=>x!==own);
  if(other||!own&&!taken.length)throw new Misplaced(place(at),'rename');
  if(own&&taken.length)throw new Misplaced(place(at),'to');
  if(own&&own.data.name!==change.to)renamed.set(own.id,change.to);
 }
 if(saved.length+add.length>WORKOUT_LIMITS.exercises)throw new Misplaced('file','changes');
 const made={add,renamed,replaced,lines:{added,removed,sets}};
 for(const plan of plans)for(const [n,{lines}] of withChanges(plan,made).templates.entries())if(lines.length>WORKOUT_LIMITS.lines){
  // The last one that this workout did not have.
  const {at}=added.filter(one=>lacks(plan.templates[n]!.lines,one)).at(-1)!;throw new Misplaced(place(at),'add');
 }
 return made;
});
// The line keeps its place, section, sets and note. What one set asks for comes from the new exercise, except in a
// circuit, where every line lasts as long as the circuit says.
function changedLine(line:PlanLine,{renamed,replaced}:ChangesImport):PlanLine{
 const next=replaced.get(line.exerciseId);if(!next)return {...line,name:renamed.get(line.exerciseId)??line.name};
 const {id:exerciseId,data:{name,unit,side,load,target,pace,restS}}=next,held=line.circuit!==null;
 return {...line,exerciseId,name,unit:held?line.unit:unit,side,load,target:held?{...line.target,loadG:target.loadG}:{...target,sets:line.target.sets},pace,restS};
}
const lacks=(lines:readonly PlanLine[],{exerciseId,unlessId}:LineChanges['added'][number])=>!lines.some(line=>line.exerciseId===exerciseId||line.exerciseId===unlessId);
// A new line is done like the first one of that exercise in the week, with its weight, and else as the exercise says.
function addedLine({exerciseId,section,target,data}:LineChanges['added'][number],planned:readonly PlanLine[]):PlanLine{
 const {name,unit,side,load,pace,restS,target:{loadG}}=planned.find(line=>line.exerciseId===exerciseId&&line.circuit===null)??data;
 return {exerciseId,name,unit,side,load,target:{...target,loadG},section,pace,restS,circuit:null,note:''};
}
// Always in this order, whatever the order in the file, so that the same file a second time finds nothing to do. A circuit
// stays as it is: its rounds are the sets of its lines.
function changedLines(lines:readonly PlanLine[],{added,removed,sets}:LineChanges,planned:readonly PlanLine[]):readonly PlanLine[]{
 for(const one of added)if(lacks(lines,one))lines=placed(lines,addedLine(one,planned));
 const there=({exerciseId}:At,section:Section)=>lines.some(line=>line.exerciseId===exerciseId&&line.section===section),hit=(line:PlanLine,{exerciseId,section}:At)=>line.exerciseId===exerciseId&&line.section===section&&line.circuit===null;
 for(const one of removed)if(there(one,one.beside))lines=lines.filter(line=>!hit(line,one));
 return lines.map(line=>{const own=sets.find(one=>hit(line,one));return own?{...line,target:{...line.target,sets:own.sets}}:line;});
}
export function withChanges({templates,week,buildUp}:PlanInput,made:ChangesImport):PlanInput{
 const all=templates.map(template=>({...template,lines:template.lines.map(line=>changedLine(line,made))})),inWeek=({id}:{readonly id:string})=>week.includes(id),planned=all.filter(inWeek).flatMap(({lines})=>lines);
 return {templates:all.map(template=>inWeek(template)?{...template,lines:changedLines(template.lines,made.lines,planned)}:template),week,buildUp};
}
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
