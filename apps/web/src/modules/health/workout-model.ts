// The rules and words of the Workouts page. Pure functions: no storage, network or logging.
// `confirmSet` is the only place that makes a set done, and only a person's press leads there.
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {doneSets,exerciseHistory,plannedOn,sessionResult,setCounts,WORKOUT_LIMITS,type Discomfort,type Exercise,type ExerciseTime,type LoggedSet,type Movement,type PlanContent,type Saved,type Session,type SessionItem,type Side,type Target,type Template,type Unit} from '../../../../api/src/modules/health/workouts';
import {currentLine,movementOf,type LibraryEntry} from './workout-library';
import {addDays,formatDay,kilograms,summarise} from './wellness-series';
export const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'] as const;
const written=(date:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(new Date(date+'T00:00:00Z')).replace(',','');
export const shortDate=(date:string)=>written(date,{weekday:'short',day:'numeric',month:'short'});
export const longDate=(date:string)=>written(date,{weekday:'long',day:'numeric',month:'long'});
export const dayMonth=(date:string)=>formatDay(date,false);
export const plural=(count:number,one:string,many=one+'s')=>count.toLocaleString('en-GB')+' '+(count===1?one:many);
export const listed=(items:readonly string[])=>items.length<2?items.join(''):items.slice(0,-1).join(', ')+' and '+items.at(-1);
const ONE:Readonly<Record<Unit,string>>={reps:'rep',seconds:'second',climbs:'climb'};
export const UNIT_NAMES:Readonly<Record<Unit,string>>={reps:'Reps',seconds:'Seconds',climbs:'Climbs'};
const each=(side:Side)=>side?' each '+side:'';
type Counted=Pick<Movement,'unit'|'side'>;
const counted=(high:number,{unit,side}:Counted)=>ONE[unit]+(high===1?'':'s')+each(side);
export const kilos=(grams:number)=>kilograms(grams)+' kg';
export const rangeText=({low,high}:Target)=>low===high?String(low):low+'–'+high;
export const aimText=(target:Target,movement:Counted)=>rangeText(target)+' '+counted(target.high,movement);
export const amountText=(value:number,loadG:number|null,movement:Counted)=>value+' '+counted(value,movement)+(loadG===null?'':', '+kilos(loadG));
// "3 sets of 5–6 reps each leg, 7.5 kg", or "1 climb" for a single go.
export function targetText({target,...movement}:Readonly<{target:Target}>&Counted&Pick<Movement,'load'>):string{
 const aim=aimText(target,movement),weight=target.loadG!==null?', '+kilos(target.loadG):movement.load==='weight'?', weight not set':'';
 return (movement.unit==='climbs'&&target.sets===1?aim:plural(target.sets,'set')+' of '+aim)+weight;
}
// "6 and 5 reps, 7.5 kg". Differing weights are named set by set.
export function doneText(item:SessionItem):string{
 const sets=doneSets(item),[first]=sets;if(!first)return 'Nothing logged';
 const words=counted(sets.length===1?first.value:2,item),{loadG}=first;
 return sets.every(set=>set.loadG===loadG)?listed(sets.map(set=>String(set.value)))+' '+words+(loadG===null?'':', '+kilos(loadG)):listed(sets.map(set=>set.value+(set.loadG===null?'':' at '+kilos(set.loadG))))+' '+words;
}
export const setsText=(session:Session)=>{const {done,planned,extra}=setCounts(session);return planned?done+' of '+plural(planned,'planned set')+(extra?', '+extra+' extra':''):plural(extra,'set');};
export const templateSets=({lines}:Template)=>lines.reduce((sum,{target})=>sum+target.sets,0);
export const minutesText=({minutes}:Session)=>minutes===null?'':', '+minutes+' min';

// Each status has its own word and its own mark, so none depends on colour alone.
export type Mark='plan'|'done'|'part'|'skip'|'stop'|'swap'|'none'|'rest';
export const STATUS={planned:['Planned','plan'],todo:['Not started','plan'],doing:['In progress','part'],done:['Done','done'],part:['Part done','part'],skipped:['Skipped','skip'],stopped:['Stopped early','stop'],swapped:['Swapped','swap'],not:['Not done','skip'],open:['Not finished','part'],none:['Nothing recorded','none'],unknown:['No plan yet','none'],rest:['Recovery','rest'],free:['Nothing planned','none']} as const satisfies Readonly<Record<string,readonly [string,Mark]>>;
export type Status=keyof typeof STATUS;
// The exercise that took this one's place, if it was swapped.
export const replacement=({items}:Session,at:number):SessionItem|null=>{const item=items[at],next=items[at+1];return item?.ended&&next?.added&&next.swappedFrom===item.name?next:null;};
export function itemStatus(session:Session,at:number,live:boolean):Status{
 const item=session.items[at]!,done=doneSets(item).length;
 if(replacement(session,at))return 'swapped';
 if(item.ended==='stopped')return 'stopped';
 if(!done)return item.ended==='skipped'||item.sets.length>0&&item.sets.every(set=>set.state==='skipped')?'skipped':live?'todo':'not';
 return live&&item.sets.some(set=>set.state==='open')?'doing':item.sets.some(set=>set.planned&&set.state!=='done')?'part':'done';
}
export const sessionStatus=(session:Session):Status=>session.status==='open'?'open':({none:'not',part:'part',full:'done'} as const)[sessionResult(session)];
// What a day shows. A day before the first plan is not known, so it is never called missed.
export function dayStatus(plan:PlanContent|null,sessions:readonly Saved<Session>[],date:string,today:string):Status{
 const held=sessions.filter(({data})=>data.date===date).map(({data})=>sessionStatus(data));
 if(held.length)return held.includes('done')?'done':held.includes('part')?'part':held.includes('open')?date===today?'doing':'open':'not';
 const planned=plannedOn(plan,date);
 if(!planned)return date<today?'unknown':'free';
 return planned.kind==='workout'?date<today?'none':'planned':planned.kind==='rest'?'rest':'free';
}

const blankSets=(count:number,planned:boolean):readonly LoggedSet[]=>Array.from({length:count},()=>({planned,state:'open',value:null,loadG:null}));
const newItem=(movement:Movement,target:Target,added:boolean,sets:readonly LoggedSet[],swappedFrom:string|null=null):SessionItem=>({exerciseId:movement.exerciseId,name:movement.name,unit:movement.unit,side:movement.side,load:movement.load,target,added,swappedFrom,ended:'',effort:'',note:'',discomfort:[],sets});
// A workout with its own copy of names and targets. Every set starts open and empty.
export function startSession(template:Template|null,date:string,startedAtMs:number|null,library:readonly LibraryEntry[]):Session{
 const items=(template?.lines??[]).map(line=>{const {target,...movement}=currentLine(line,library);return newItem(movement,target,false,blankSets(target.sets,true));});
 return {date,name:template?.name??'Workout',templateId:template?.id??null,status:'open',startedAtMs,minutes:null,effort:'',note:'',items};
}
const withItem=(session:Session,at:number,change:Partial<SessionItem>):Session=>({...session,items:session.items.map((item,i)=>i===at?{...item,...change}:item)});
const withSet=(session:Session,at:number,set:number,change:Partial<LoggedSet>):Session=>withItem(session,at,{sets:session.items[at]!.sets.map((old,i)=>i===set?{...old,...change}:old)});
export const editItem=(session:Session,at:number,change:Pick<Partial<SessionItem>,'effort'|'note'|'discomfort'>)=>withItem(session,at,change);
export const confirmSet=(session:Session,at:number,set:number,value:number,loadG:number|null)=>withSet(session,at,set,{state:'done',value,loadG});
export const clearSet=(session:Session,at:number,set:number,state:'open'|'skipped')=>withSet(session,at,set,{state,value:null,loadG:null});
export const addSet=(session:Session,at:number)=>withItem(session,at,{sets:[...session.items[at]!.sets,...blankSets(1,false)]});
export const dropSet=(session:Session,at:number,set:number)=>withItem(session,at,{sets:session.items[at]!.sets.filter((_,i)=>i!==set)});
export const endItem=(session:Session,at:number)=>withItem(session,at,{ended:doneSets(session.items[at]!).length?'stopped':'skipped'});
export const addExercise=(session:Session,{id,data}:Saved<Exercise>):Session=>({...session,items:[...session.items,newItem(movementOf({id,revision:0,data}),data.target,true,blankSets(data.target.sets,false))]});
// The open sets move to the new exercise, so what was planned for the day does not change.
export function swapExercise(session:Session,at:number,{id,data}:Saved<Exercise>):Session{
 const old=session.items[at]!,open=old.sets.filter(set=>set.state==='open'),added=newItem(movementOf({id,revision:0,data}),{...data.target,sets:Math.min(WORKOUT_LIMITS.targetSets,Math.max(1,open.length))},true,open,old.name);
 const items=[...session.items];items.splice(at,1,{...old,ended:doneSets(old).length?'stopped':'skipped',sets:old.sets.filter(set=>set.state!=='open')},added);
 return {...session,items};
}
// Takes back a stop, a skip or a swap. What was logged for the other exercise stays there.
export function resumeItem(session:Session,at:number):Session{
 const old=session.items[at]!,other=replacement(session,at),reopened=(sets:readonly LoggedSet[])=>sets.map((set):LoggedSet=>set.state==='skipped'?{...set,state:'open'}:set);
 if(!other)return withItem(session,at,{ended:'',sets:reopened(old.sets)});
 const none=doneSets(other).length===0,back=other.sets.filter(set=>none||set.state==='open'),items=[...session.items];
 const sets=reopened([...old.sets,...back]);
 items.splice(at,2,{...old,ended:'',sets},...(none?[]:[{...other,sets:other.sets.filter(set=>set.state!=='open')}]));
 return {...session,items};
}
export const finishSession=(session:Session,{minutes,effort,note}:Pick<Session,'minutes'|'effort'|'note'>):Session=>({...session,status:'finished',minutes,effort,note:note.trim()});
// The set the main button acts on: the first that is still open, or -1.
export const openSet=({ended,sets}:SessionItem)=>ended?-1:sets.findIndex(set=>set.state==='open');
export function nextItem({items}:Session,at:number):number{
 const order=[...items.keys()],found=[...order.slice(at+1),...order.slice(0,Math.max(0,at))].find(i=>openSet(items[i]!)>=0);
 return found??-1;
}
export const lastTime=(sessions:readonly Saved<Session>[],exerciseId:string,before:string):ExerciseTime|null=>exerciseHistory(sessions,exerciseId).filter(({date})=>date<before).at(-1)??null;

export const KINDS:Readonly<Record<Discomfort['kind'],string>>={fatigue:'Tired muscle',soreness:'Sore muscle',joint:'Joint discomfort',pain:'Sharp pain'};
export const SEVERITIES:Readonly<Record<Discomfort['severity'],string>>={mild:'Mild',moderate:'Moderate',strong:'Strong'};
export const RESOLVED:Readonly<Record<Discomfort['resolved'],string>>={yes:'It went away',no:'It is still there',unknown:'Not sure yet'};
export const ACTIONS:Readonly<Record<Discomfort['action'],string>>={'carried-on':'Carried on',changed:'Changed it',stopped:'Stopped'};
export const FELT={easy:'Easy',right:'About right',hard:'Hard'} as const;
export const PLACES=['Neck','Shoulder','Upper back','Lower back','Chest','Elbow','Wrist','Hand','Hip','Thigh','Knee','Shin','Calf','Ankle','Foot','Other'] as const;
export const SIDES=['Left','Right','Both'] as const;
// One text holds the place and its side.
export const placeText=(place:string,side:string)=>side==='Both'?place+', both sides':side?side+' '+place.toLowerCase():place;
export function readPlace(text:string):Readonly<{place:string;side:string}>{
 for(const place of PLACES)for(const side of ['',...SIDES])if(placeText(place,side)===text)return {place,side};
 return {place:text,side:''};
}
export const discomfortText=({kind,place,severity,resolved,lasted,action}:Discomfort)=>KINDS[kind]+', '+place.toLowerCase()+', '+SEVERITIES[severity].toLowerCase()+'. '+RESOLVED[resolved]+(lasted?', lasted '+lasted.toLowerCase():'')+'. '+({'carried-on':'You carried on.',changed:'You changed the exercise.',stopped:'You stopped the exercise.'})[action];
export const isWorrying=({kind,severity,resolved}:Readonly<Record<'kind'|'severity'|'resolved',string>>)=>kind==='pain'||severity==='strong'||resolved==='no';
export const CARE='If pain is sharp, gets worse or does not go away, stop and see a doctor or physiotherapist.';
export type Recorded=Readonly<{date:string;name:string;exerciseId:string;entry:Discomfort}>;
export const discomfortBetween=(sessions:readonly Saved<Session>[],from:string,to:string):readonly Recorded[]=>sessions.filter(({data})=>data.date>=from&&data.date<=to).flatMap(({data})=>data.items.flatMap(({name,exerciseId,discomfort})=>discomfort.map(entry=>({date:data.date,name,exerciseId,entry}))));
// The same exercise on two or more days in the last 14. A tired muscle is not counted.
export function repeatedDiscomfort(sessions:readonly Saved<Session>[],exerciseId:string,to:string):Readonly<{places:string;days:string}>|null{
 const found=discomfortBetween(sessions,addDays(to,-13),to).filter(x=>x.exerciseId===exerciseId&&x.entry.kind!=='fatigue'),dates=[...new Set(found.map(x=>x.date))];
 return dates.length>1?{places:listed([...new Set(found.map(x=>x.entry.place.toLowerCase()))]),days:listed(dates.map(dayMonth))}:null;
}
// One read-only line from Daily records: the weight trend and the steps, or nothing.
export function dailyLine(days:readonly WellnessDay[],targetSteps:number|null,today:string):string{
 const weights=days.filter(({date,weightG})=>weightG!==null&&date>addDays(today,-30)&&date<=today),change=weights.length>1?weights.at(-1)!.weightG!-weights[0]!.weightG!:null,week=summarise(days,'steps',7,today),parts:string[]=[];
 if(change!==null)parts.push('Weight: '+(change===0?'the same as at the start of the last 30 days.':kilos(Math.abs(change))+(change<0?' lower':' higher')+' over 30 days.'));
 if(targetSteps!==null&&week.recorded>0)parts.push('Steps: target met on '+days.filter(day=>day.date>addDays(today,-7)&&day.date<=today&&(day.steps??0)>=targetSteps).length+' of the last 7 days.');
 else if(week.average!==null)parts.push('Steps: '+week.average.toLocaleString('en-GB')+' a day, over '+plural(week.recorded,'logged day')+' this past week.');
 return parts.join(' ');
}
// Typed numbers. Null means that it cannot be read.
export const wholeNumber=(text:string,low:number,high:number):number|null=>{const typed=text.trim(),value=/^\d{1,5}$/.test(typed)?Number(typed):NaN;return value>=low&&value<=high?value:null;};
// Weight in grams. Empty or zero means body weight only, and undefined that it cannot be read.
export function typedLoad(text:string,most:number):number|null|undefined{
 const typed=text.trim().replace(',','.');if(!typed)return null;
 if(!/^\d{1,3}(?:\.\d{1,3})?$/.test(typed))return undefined;
 const grams=Math.round(Number(typed)*1000);return grams>most?undefined:grams||null;
}
export const loadInput=(grams:number|null)=>grams===null?'':String(grams/1000);
