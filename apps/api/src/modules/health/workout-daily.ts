// A workout that is done every day, as an extra beside the one that the week plans. Shared by the browser and the
// server. It has a record of its own, because the plan is read exactly and an earlier release has to go on reading it.
// Pure functions: no storage, network or logging.
import {date,opaque} from './domain';
import {exact} from './wellness';
import {expectedRevision,list,located,Misplaced,nameKey,planImportFrom,plannedOn,randomId,readPlanFile,whole,WORKOUT_LIMITS,type Exercise,type FileFault,type FileTemplate,type PlanContent,type PlanInput,type Saved,type Session,type Template} from './workouts';
// `minutes` is how long it usually takes, and null when nobody said.
export type DailyMark=Readonly<{templateId:string;minutes:number|null}>;
// The days on which a workout was the extra. `to` is null while it still is, and that can only be the last one. The
// earlier ones stay, so that a past day never changes its meaning when the mark goes.
export type DailySpan=DailyMark&Readonly<{from:string;to:string|null}>;
export type Daily=readonly DailySpan[];
export type ReadDaily=Readonly<{revision:number;spans:Daily}>;
export type DailyCommand=
 // One workout at a time. Null takes the mark off. `expected` is the revision of this record, or zero.
 |Readonly<{command:'save-workout-daily';profileId:string;mark:DailyMark|null;expected:number}>
 // Stores the workout that waits in the database under this id, which is then deleted there.
 |Readonly<{command:'import-waiting-daily';profileId:string;id:string}>;
const MOST_SPANS=60;
const templateId=(v:unknown):v is string=>opaque(v)&&v.length<=60&&v!=='rest';
const minutes=(v:unknown):v is number|null=>v===null||whole(v,1,WORKOUT_LIMITS.minutes);
function decodeSpan(v:unknown):DailySpan|null{
 return exact(v,['templateId','minutes','from','to'])&&templateId(v.templateId)&&minutes(v.minutes)&&date(v.from)&&(v.to===null||date(v.to)&&v.to>=v.from)?Object.freeze({templateId:v.templateId,minutes:v.minutes,from:v.from,to:v.to}):null;
}
function decodeSpans(v:unknown):Daily|null{
 const spans=list(v,MOST_SPANS,decodeSpan);
 return spans?.slice(1).every(({from},at)=>{const {to}=spans[at]!;return to!==null&&to<=from;})?spans:null;
}
export const packDaily=(spans:Daily)=>({spans});
export const decodeDaily=(v:unknown):Daily|null=>exact(v,['spans'])?decodeSpans(v.spans):null;
export function decodeReadDaily(v:unknown):ReadDaily|null{
 const spans=exact(v,['revision','spans'])&&whole(v.revision,1,Number.MAX_SAFE_INTEGER)?decodeSpans(v.spans):null;
 return spans?Object.freeze({revision:(v as ReadDaily).revision,spans}):null;
}
const later=(a:string,b:string)=>a>b?a:b;
// The spans after a mark was set, changed or taken off. The last day of an old one still counts for it, because it may
// have been done on that day already.
export function markDaily(spans:Daily,mark:DailyMark|null,today:string):Daily{
 const last=spans.at(-1),others=spans.slice(0,-1);
 if(mark&&last?.templateId===mark.templateId&&(last.to===null||last.to>=today))return [...others,{...last,minutes:mark.minutes,to:null}];
 const closed=last?.to===null?[...others,{...last,to:later(last.from,today)}]:spans;
 return (mark?[...closed,{templateId:mark.templateId,minutes:mark.minutes,from:later(closed.at(-1)?.to??today,today),to:null}]:closed).slice(-MOST_SPANS);
}
// The mark of now. The workout itself may have been deleted from the plan since, and then it means nothing.
export const dailyMark=(spans:Daily):DailyMark|null=>{const last=spans.at(-1);return last?.to===null?last:null;};
// How long this workout usually takes, as the person said it.
export const usualMinutes=(spans:Daily,id:string|null):number|null=>{const mark=dailyMark(spans);return mark!==null&&mark.templateId===id?mark.minutes:null;};
// The same for a workout that was done: as said for its day, or else what was said last about this workout.
export function usualMinutesOn(spans:Daily,{templateId:id,date:day}:Done):number|null{
 const said=spans.filter(({templateId,minutes})=>templateId===id&&minutes!==null);
 return (said.filter(({from,to})=>day>=from&&(to===null||day<=to)).at(-1)??said.at(-1))?.minutes??null;
}
const plans=(plan:PlanContent|null,day:string,id:string)=>{const planned=plannedOn(plan,day);return planned?.kind==='workout'&&planned.templateId===id;};
// The extra workout of a day. On a day that plans the very same one there is only that one.
export function dailyTemplate(plan:PlanContent|null,spans:Daily,day:string):Template|null{
 const id=dailyMark(spans)?.templateId,template=plan?.templates.find(x=>x.id===id);
 return template&&!plans(plan,day,template.id)?template:null;
}
type Done=Pick<Session,'templateId'|'date'>;
// Whether a workout was done as the extra of its day. It then says nothing about the planned one.
export const isExtra=(spans:Daily,plan:PlanContent|null,{templateId:id,date:day}:Done):boolean=>id!==null&&spans.some(({templateId,from,to})=>templateId===id&&day>=from&&(to===null||day<=to))&&!plans(plan,day,id);
// Whether two workouts of one day stand in the same place: the same workout, or both beside the extra one.
export const samePlace=(spans:Daily,plan:PlanContent|null,a:Done,b:Done):boolean=>a.templateId!==null&&a.templateId===b.templateId||!isExtra(spans,plan,a)&&!isExtra(spans,plan,b);

// The file that waits: {"exercises":[...],"daily":{"workout":{...},"minutes":20}}, both parts as in a file with a plan.
export type DailyFile=Readonly<{exercises:readonly Exercise[];workout:FileTemplate;minutes:number|null}>;
// Told apart from a plan by its own word, so that a plan with a fault still counts as a plan.
export const isDailyFile=(v:unknown):boolean=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.hasOwn(v,'daily');
const NO_WEEK=Object.freeze(Array<null>(7).fill(null));
export const readDailyFile=(v:unknown):DailyFile|Readonly<{wrong:FileFault}>=>located(()=>{
 if(!exact(v,['exercises','daily']))throw new Misplaced('file');
 const {daily}=v;if(!exact(daily,['workout','minutes']))throw new Misplaced('daily');
 if(!minutes(daily.minutes))throw new Misplaced('daily','minutes');
 const file=readPlanFile({exercises:v.exercises,plan:{templates:[daily.workout],week:NO_WEEK,buildUp:null}});if('wrong' in file)throw new Misplaced(file.wrong.place,file.wrong.field);
 const workout=file.plan.templates[0]!;if(!workout.lines.length)throw new Misplaced('workout 1','lines');
 return {exercises:file.exercises,workout,minutes:daily.minutes};
});
export type DailyImport=Readonly<{add:readonly Readonly<{id:string;data:Exercise}>[];skipped:readonly Exercise[];mark:DailyMark;
 // The plan with the new workout in it, or null when a workout of that name is there already and stays as it is.
 plan:PlanInput|null}>;
// What the file adds to one profile. Nothing that is there already is changed: neither an exercise nor a workout of the
// same name, nor the week or the build-up.
export const dailyImportFrom=(saved:readonly Saved<Exercise>[],plan:PlanInput|null,{exercises,workout,minutes}:DailyFile,newId:()=>string):DailyImport|Readonly<{wrong:FileFault}>=>located(()=>{
 const made=planImportFrom(saved,{exercises,plan:{templates:[workout],week:NO_WEEK,buildUp:null}},newId);if('wrong' in made)throw new Misplaced(made.wrong.place,made.wrong.field);
 if(saved.length+made.add.length>WORKOUT_LIMITS.exercises)throw new Misplaced('file','exercises');
 const templates=plan?.templates??[],[there,another]=templates.filter(({name})=>nameKey(name)===nameKey(workout.name)),fresh=made.plan.templates[0]!;
 // Two workouts of one name would leave open which is meant.
 if(another)throw new Misplaced('workout 1','name');
 if(!there&&templates.length>=WORKOUT_LIMITS.templates)throw new Misplaced('daily','workout');
 return {add:made.add,skipped:made.skipped,mark:{templateId:(there??fresh).id,minutes},plan:there?null:{templates:[...templates,fresh],week:plan?.week??NO_WEEK,buildUp:plan?.buildUp??null}};
});
export function decodeDailyCommand(v:unknown):DailyCommand|null{
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const command=(v as Record<string,unknown>).command;
 if(command==='save-workout-daily'){
  if(!exact(v,['command','profileId','mark','expected'])||!opaque(v.profileId)||!expectedRevision(v.expected))return null;
  const {mark}=v;if(mark===null)return {command,profileId:v.profileId,mark,expected:v.expected};
  return exact(mark,['templateId','minutes'])&&templateId(mark.templateId)&&minutes(mark.minutes)?{command,profileId:v.profileId,mark:{templateId:mark.templateId,minutes:mark.minutes},expected:v.expected}:null;
 }
 if(command==='import-waiting-daily')return exact(v,['command','profileId','id'])&&opaque(v.profileId)&&randomId(v.id)?{command,profileId:v.profileId,id:v.id}:null;
 return null;
}
