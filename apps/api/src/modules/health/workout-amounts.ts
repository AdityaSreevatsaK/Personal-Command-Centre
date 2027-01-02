// What a plan and a workout say beyond what an earlier release can read: the own time of a line in a circuit, the
// steps in one climb, and when a workout was finished. Plans and workouts are read exactly, so these numbers are stored in records of their own, and
// the plan and the workout are stored as if there were none. An earlier release then shows the common time of the
// circuit, climbs without steps and no time of the finish. Shared by the browser and the server. Pure functions: no storage, network or logging.
import {exact} from './wellness';
import {list,validExerciseId,whole,WORKOUT_LIMITS,type LoggedSet,type PlanInput,type PlanLine,type Session,type SessionItem,type Target,type Template} from './workouts';
// A line is found by its exercise and its circuit, and by how many such lines stand further up, so that it may move.
type Place=Readonly<{exerciseId:string;nth:number}>;
export type OwnAmount=Place&Readonly<{templateId:string;circuit:string|null;seconds:number|null;steps:number|null}>;
// `back` belongs to the plan before the last step (workout-step.ts), as long as there is a way back to it.
export type PlanAmounts=Readonly<{plan:readonly OwnAmount[];back:readonly OwnAmount[]}>;
export type LoggedSteps=readonly (Place&Readonly<{target:number|null;sets:readonly (number|null)[]}>)[];
export const NO_AMOUNTS:PlanAmounts=Object.freeze({plan:[],back:[]});
const nthOf=(lines:readonly Pick<PlanLine,'exerciseId'|'circuit'>[],at:number)=>lines.slice(0,at).filter(({exerciseId,circuit})=>exerciseId===lines[at]!.exerciseId&&circuit===lines[at]!.circuit).length;
const withoutSteps=({steps:_,...target}:Target):Target=>target;
const commonTime=({circuits}:Template,{circuit}:PlanLine)=>circuits.find(({id})=>id===circuit)?.workS;
export const ownAmounts=({templates}:PlanInput):readonly OwnAmount[]=>templates.flatMap(template=>template.lines.flatMap((line,at)=>{
 const {exerciseId,circuit,target:{low,steps=null}}=line,common=commonTime(template,line),seconds=common===undefined||low===common?null:low;
 return seconds===null&&steps===null?[]:[{templateId:template.id,exerciseId,circuit,nth:nthOf(template.lines,at),seconds,steps}];
}));
// The plan as it is stored, which every release since the first can read.
export const plainPlan=<T extends PlanInput>(plan:T):T=>({...plan,templates:plan.templates.map(template=>({...template,lines:template.lines.map(line=>{
 const target=withoutSteps(line.target),common=commonTime(template,line);return {...line,target:common===undefined?target:{...target,low:common,high:common}};
})}))});
// A number whose line is gone, or is counted in another way since, means nothing.
export const withAmounts=<T extends PlanInput>(plan:T,own:readonly OwnAmount[]):T=>!own.length?plan:{...plan,templates:plan.templates.map(template=>({...template,lines:template.lines.map((line,at)=>{
 const found=own.find(({templateId,exerciseId,circuit,nth})=>templateId===template.id&&exerciseId===line.exerciseId&&circuit===line.circuit&&nth===nthOf(template.lines,at));if(!found)return line;
 const {seconds,steps}=found;
 return {...line,target:{...line.target,...(seconds!==null&&line.circuit!==null?{low:seconds,high:seconds}:{}),...(steps!==null&&line.unit==='climbs'?{steps}:{})}};
})}))};
export const loggedSteps=({items}:Session):LoggedSteps=>items.flatMap(({exerciseId,target,sets},at)=>target.steps===undefined&&!sets.some(({steps})=>steps!==undefined)?[]:[{exerciseId,nth:nthOf(items,at),target:target.steps??null,sets:sets.map(({steps=null})=>steps)}]);
export const plainSession=({finishedAtMs:_,...session}:Session):Session=>({...session,items:session.items.map(item=>({...item,target:withoutSteps(item.target),sets:item.sets.map(({steps:_,...set}):LoggedSet=>set)}))});
// A set that is not done any more never gets a number back.
export const withLoggedSteps=(session:Session,own:LoggedSteps):Session=>({...session,items:session.items.map((item,at):SessionItem=>{
 const found=item.unit==='climbs'?own.find(({exerciseId,nth})=>exerciseId===item.exerciseId&&nth===nthOf(session.items,at)):undefined;if(!found)return item;
 return {...item,target:{...item.target,...(found.target===null?{}:{steps:found.target})},sets:item.sets.map((set,i)=>{const steps=found.sets[i]??null;return set.state==='done'&&steps!==null?{...set,steps}:set;})};
})});
// When a workout was finished, in a record of its own kind, because an earlier release reads the record of the steps exactly.
export type Times=Readonly<{finishedAtMs:number}>;
export const timesOf=({finishedAtMs}:Session):Times|null=>finishedAtMs===undefined?null:{finishedAtMs};
// An earlier release may have opened the workout again or dropped its start meanwhile. Then the time means nothing.
export const withTimes=(session:Session,{finishedAtMs}:Times):Session=>session.status==='finished'&&session.startedAtMs!==null&&finishedAtMs>=session.startedAtMs?{...session,finishedAtMs}:session;
export const decodeTimes=(v:unknown):Times|null=>exact(v,['finishedAtMs'])&&whole(v.finishedAtMs,1,Number.MAX_SAFE_INTEGER)?{finishedAtMs:v.finishedAtMs}:null;
const steps=(v:unknown):v is number|null=>v===null||whole(v,1,WORKOUT_LIMITS.steps);
const place=(v:Record<string,unknown>):Place|null=>validExerciseId(v.exerciseId)&&whole(v.nth,0,WORKOUT_LIMITS.items)?{exerciseId:v.exerciseId,nth:v.nth}:null;
function decodeOwn(v:unknown):OwnAmount|null{
 if(!exact(v,['templateId','exerciseId','circuit','nth','seconds','steps'])||typeof v.templateId!=='string'||v.circuit!==null&&typeof v.circuit!=='string'||v.seconds!==null&&!whole(v.seconds,WORKOUT_LIMITS.workS,WORKOUT_LIMITS.restS)||!steps(v.steps))return null;
 const at=place(v);return at&&{...at,templateId:v.templateId,circuit:v.circuit,seconds:v.seconds,steps:v.steps};
}
export function decodeAmounts(v:unknown):PlanAmounts|null{
 if(!exact(v,['plan','back']))return null;
 const most=WORKOUT_LIMITS.templates*WORKOUT_LIMITS.lines,plan=list(v.plan,most,decodeOwn),back=list(v.back,most,decodeOwn);return plan&&back?{plan,back}:null;
}
export const decodeLoggedSteps=(v:unknown):LoggedSteps|null=>exact(v,['items'])?list(v.items,WORKOUT_LIMITS.items,raw=>{
 if(!exact(raw,['exerciseId','nth','target','sets'])||!steps(raw.target))return null;
 const at=place(raw),sets=Array.isArray(raw.sets)&&raw.sets.length<=WORKOUT_LIMITS.sets&&raw.sets.every(steps)?raw.sets as readonly (number|null)[]:null;
 return at&&sets?{...at,target:raw.target,sets}:null;
}):null;
