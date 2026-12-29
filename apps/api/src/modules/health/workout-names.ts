// New names for the workouts of a plan, from a file that an operator leaves. Only the names change: ids, lines, the week,
// the build-up and everything that points to a workout by its id stay. Shared by the browser and the server. Pure
// functions: no storage, network or logging.
import {opaque} from './domain';
import {exact} from './wellness';
import {entries,located,Misplaced,nameKey,randomId,text,WORKOUT_LIMITS,type FileFault,type PlanContent,type PlanInput} from './workouts';
import type {WorkoutStep} from './workout-step';
// Stores the names that wait in the database under this id, which are then deleted there.
export type NamesCommand=Readonly<{command:'import-waiting-names';profileId:string;id:string}>;
// The file that waits: {"names":[{"from":"Sample day one","to":"Sample Strength"}]}.
export type NamesFile=Readonly<{names:readonly Readonly<{from:string;to:string}>[]}>;
// Told apart from a plan by its own word, so that a plan with a fault still counts as a plan.
export const isNamesFile=(v:unknown):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.hasOwn(v,'names');
const name=(v:unknown):v is string=>text(v,1,WORKOUT_LIMITS.name),place=(at:number)=>'name '+(at+1);
export const readNamesFile=(v:unknown):NamesFile|Readonly<{wrong:FileFault}>=>located(()=>{
 if(!exact(v,['names']))throw new Misplaced('file');
 const names=entries(v.names,1,WORKOUT_LIMITS.templates,['file','names'],n=>place(n-1),{from:'x',to:'x'},raw=>exact(raw,['from','to'])&&name(raw.from)&&name(raw.to)?Object.freeze({from:raw.from,to:raw.to}):null);
 const froms=names.map(({from})=>nameKey(from));
 for(const [at,{to}] of names.entries()){
  if(froms.indexOf(froms[at]!)<at)throw new Misplaced(place(at),'from');
  // The same file a second time would rename that workout once more.
  if(froms.some((from,other)=>other!==at&&from===nameKey(to)))throw new Misplaced(place(at),'to');
 }
 return {names};
});
// The new names by the id of the workout. One that has its new name already is left out.
export type NewNames=Readonly<{named:ReadonlyMap<string,string>}>;
export const namesImportFrom=({templates}:PlanInput,{names}:NamesFile):NewNames|Readonly<{wrong:FileFault}>=>located(()=>{
 const named=new Map<string,string>(),called=(name:string)=>templates.filter(template=>nameKey(template.name)===nameKey(name));
 for(const [at,{from,to}] of names.entries()){
  const [own,another]=called(from);
  if(another||!own&&!called(to).length)throw new Misplaced(place(at),'from');
  if(own&&own.name!==to)named.set(own.id,to);
 }
 return {named};
});
export const withNames=({templates,week,buildUp}:PlanInput,{named}:NewNames):PlanInput=>({templates:templates.map(template=>({...template,name:named.get(template.id)??template.name})),week,buildUp});
// The way back from a harder plan goes on with the renamed plan, which has the next revision. Null when there is none.
export function stepWithNames(step:WorkoutStep,names:NewNames,planRevision:number):WorkoutStep|null{
 const {back}=step;return back?.planRevision===planRevision?{...step,back:{...back,planRevision:planRevision+1,plan:withNames(back.plan,names)}}:null;
}
// The present name of a workout, or null when the plan has it no more.
export const nameNow=(plan:Pick<PlanContent,'templates'>|null|undefined,id:string|null):string|null=>plan?.templates.find(template=>template.id===id)?.name??null;
export function decodeNamesCommand(v:unknown):NamesCommand|null{
 return exact(v,['command','profileId','id'])&&v.command==='import-waiting-names'&&opaque(v.profileId)&&randomId(v.id)?{command:v.command,profileId:v.profileId,id:v.id}:null;
}
