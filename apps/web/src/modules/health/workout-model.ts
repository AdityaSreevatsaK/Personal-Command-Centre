// The rules and words of the Workouts page. Pure functions: no storage, network or logging.
// `confirmSet` is the only place that makes a set done, and only a person's press leads there.
import {climbedIn,doneSets,exerciseHistory,plannedOn,resolveTemplate,sessionResult,setCounts,WORKOUT_LIMITS,type Discomfort,type Exercise,type ExerciseTime,type LoggedSet,type Climbed,type Movement,type PlanContent,type PlanLine,type Saved,type Session,type SessionItem,type Side,type Target,type Template,type Unit} from '../../../../api/src/modules/health/workouts';
import {dailyTemplate,isExtra,type Daily} from '../../../../api/src/modules/health/workout-daily';
import {grownTemplate,type Grow} from '../../../../api/src/modules/health/workout-step';
import {activeMinutes,typedMinutes} from './workout-energy';
import {currentLine,lineOf,type LibraryEntry} from './workout-library';
import {addDays,formatDay,kilograms} from './wellness-series';
export const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'] as const;
const written=(date:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(new Date(date+'T00:00:00Z')).replace(',','');
export const shortDate=(date:string)=>written(date,{weekday:'short',day:'numeric',month:'short'});
export const longDate=(date:string)=>written(date,{weekday:'long',day:'numeric',month:'long'});
export const dayMonth=(date:string)=>formatDay(date,false);
export const plural=(count:number,one:string,many=one+'s')=>count.toLocaleString('en-GB')+' '+(count===1?one:many);
export const listed=(items:readonly string[])=>items.length<2?items.join(''):items.slice(0,-1).join(', ')+' and '+items.at(-1);
const ONE:Readonly<Record<Unit,string>>={reps:'rep',seconds:'second',climbs:'climb'};
export const UNIT_NAMES:Readonly<Record<Unit,string>>={reps:'Reps',seconds:'Seconds',climbs:'Climbs'};
// Pasted text can hold characters that no box shows and the server refuses.
export const plainText=(text:string,lines=false)=>text.replace(lines?/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/gu:/[\u0000-\u001f\u007f-\u009f]+/gu,' ').replace(/\p{Cs}/gu,'').trim();
const each=(side:Side)=>side?' each '+side:'';
type Counted=Pick<Movement,'unit'|'side'>;
const counted=(high:number,{unit,side}:Counted)=>ONE[unit]+(high===1?'':'s')+each(side);
export const kilos=(grams:number)=>kilograms(grams)+' kg';
export const rangeText=({low,high}:Target)=>low===high?String(low):low+'–'+high;
export const aimText=(target:Target,movement:Counted)=>rangeText(target)+' '+counted(target.high,movement);
export const amountText=(value:number,loadG:number|null,movement:Counted,steps?:number)=>value+' '+counted(value,movement)+(steps===undefined?'':stepsText(climbedIn([{value,steps}])))+(loadG===null?'':', '+kilos(loadG));
// " · 90 steps" behind a number of climbs, and nothing while nobody said how many steps a climb has.
export const stepCount=({climbs,steps,known}:Climbed)=>known?(known<climbs?'at least ':'')+plural(steps,'step'):'';
export const stepsText=(climbed:Climbed)=>{const steps=stepCount(climbed);return steps&&' · '+steps;};
export const climbsText=(climbed:Climbed)=>plural(climbed.climbs,'climb')+stepsText(climbed);
// The same for what is planned, all sets together: " · 60–90 steps".
export const plannedSteps=({low,high,steps}:Target,sets:number)=>steps===undefined?'':' · '+(low===high?'':(low*sets*steps).toLocaleString('en-GB')+'–')+plural(high*sets*steps,'step');
// "3 sets of 5–6 reps each leg, 7.5 kg", or "1 climb" for a single go.
export function targetText({target,...movement}:Readonly<{target:Target}>&Counted&Pick<Movement,'load'>):string{
 const aim=aimText(target,movement),weight=target.loadG!==null?', '+kilos(target.loadG):movement.load==='weight'?', weight not set':'';
 return (movement.unit==='climbs'&&target.sets===1?aim:plural(target.sets,'set')+' of '+aim)+plannedSteps(target,target.sets)+weight;
}
// "6 and 5 reps, 7.5 kg". Differing weights are named set by set.
export function doneText(item:SessionItem):string{
 const sets=doneSets(item),[first]=sets;if(!first)return 'Nothing logged';
 const words=counted(sets.length===1?first.value:2,item)+(item.unit==='climbs'?stepsText(climbedIn(sets)):''),{loadG}=first;
 return sets.every(set=>set.loadG===loadG)?listed(sets.map(set=>String(set.value)))+' '+words+(loadG===null?'':', '+kilos(loadG)):listed(sets.map(set=>set.value+(set.loadG===null?'':' at '+kilos(set.loadG))))+' '+words;
}
export const setsText=(session:Session)=>{const {done,planned,extra}=setCounts(session);return planned?done+' of '+plural(planned,'planned set')+(extra?', '+extra+' extra':''):plural(extra,'set');};
// What differs between the version saved elsewhere and the one on this screen, so that a person can choose.
// An exercise that is there twice is told apart by its order.
export function differences(there:Session,here:Session):readonly string[]{
 const named=({items}:Session)=>new Map(items.map((item,at)=>[item.exerciseId+' '+items.slice(0,at).filter(x=>x.exerciseId===item.exerciseId).length,item])),theirs=named(there),mine=named(here);
 const others=(name:string,parts:readonly (readonly [differs:boolean,word:string])[])=>{const words=parts.flatMap(([differs,word])=>differs?[word]:[]);return words.length?[name+': not the same '+listed(words)]:[];};
 const states=({ended,sets}:SessionItem)=>ended+sets.map(({state,value,loadG,steps})=>[state,value,loadG,steps].join(' ')).join(),hurts=({discomfort}:SessionItem)=>discomfort.map(discomfortText).join();
 const status=there.status===here.status?[]:[there.status==='finished'?'Finished there, still open here':'Still open there, finished here'];
 return [...status,...[...new Set([...mine.keys(),...theirs.keys()])].flatMap(key=>{
  const a=theirs.get(key),b=mine.get(key);if(!a||!b)return [(a??b)!.name+': only '+(a?'there':'here')];
  const [was,now]=[a,b].map(item=>doneText(item).toLowerCase());
  return was!==now?[b.name+': '+was+' there, '+now+' here']:others(b.name,[[states(a)!==states(b),'open or skipped sets'],[a.effort!==b.effort,'feeling'],[a.note!==b.note,'note'],[hurts(a)!==hurts(b),'discomfort record']]);
 }),...others('The whole workout',[[there.minutes!==here.minutes,'minutes'],[there.effort!==here.effort,'feeling'],[there.note!==here.note,'note']])];
}
// The days on which the week plans each workout that shares its name with another one, so that a list can tell them apart.
export const sameNameDays=(templates:readonly Template[],week:PlanContent['week']):ReadonlyMap<string,string>=>new Map(templates.filter(({id,name})=>templates.some(other=>other.id!==id&&other.name===name)).map(({id})=>[id,listed(DAYS.filter((_,at)=>week[at]===id))||'not in your week']));
export const templateSets=({lines}:Template)=>lines.reduce((sum,{target})=>sum+target.sets,0);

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
// What a day shows. A day before the first plan is not known, so it is never called missed. A workout that was done as the
// extra of its day says nothing about the planned one, so it does not count here.
export function dayStatus(plan:PlanContent|null,sessions:readonly Saved<Session>[],date:string,today:string,extras:Daily=[]):Status{
 const held=sessions.filter(({data})=>data.date===date&&!isExtra(extras,plan,data)).map(({data})=>sessionStatus(data));
 if(held.length)return held.includes('done')?'done':held.includes('part')?'part':held.includes('open')?date===today?'doing':'open':'not';
 const planned=plannedOn(plan,date);
 if(!planned)return date<today?'unknown':'free';
 return planned.kind==='workout'?date<today?'none':'planned':planned.kind==='rest'?'rest':'free';
}

const blankSets=(count:number,planned:boolean):readonly LoggedSet[]=>Array.from({length:count},()=>({planned,state:'open',value:null,loadG:null}));
const newItem=({note:lineNote,...planned}:PlanLine,added:boolean,sets:readonly LoggedSet[],swappedFrom:string|null=null):SessionItem=>({...planned,lineNote,added,swappedFrom,ended:'',effort:'',note:'',discomfort:[],sets});
// A workout with its own copy of names and targets. Every set starts open and empty.
export function startSession(template:Template|null,date:string,startedAtMs:number|null,library:readonly LibraryEntry[]):Session{
 const items=(template?.lines??[]).map(line=>newItem(currentLine(line,library),false,blankSets(line.target.sets,true)));
 return {date,name:template?.name??'Workout',templateId:template?.id??null,status:'open',startedAtMs,minutes:null,effort:'',note:'',circuits:template?.circuits??[],items};
}
const withItem=(session:Session,at:number,change:Partial<SessionItem>):Session=>({...session,items:session.items.map((item,i)=>i===at?{...item,...change}:item)});
const withSet=(session:Session,at:number,set:number,change:Omit<LoggedSet,'planned'>):Session=>withItem(session,at,{sets:session.items[at]!.sets.map(({planned,...old},i)=>({planned,...(i===set?change:old)}))});
// The texts that a person types into a workout, as the server takes them. A single one that it refuses would hold
// back every later set.
export const withPlainTexts=(session:Session):Session=>({...session,note:plainText(session.note,true),items:session.items.map(item=>({...item,note:plainText(item.note,true),discomfort:item.discomfort.map(entry=>({...entry,lasted:plainText(entry.lasted)}))}))});
export const editItem=(session:Session,at:number,change:Pick<Partial<SessionItem>,'effort'|'note'|'discomfort'>)=>withItem(session,at,change);
export const confirmSet=(session:Session,at:number,set:number,value:number,loadG:number|null,steps?:number)=>withSet(session,at,set,{state:'done',value,loadG,...(steps===undefined?{}:{steps})});
export const clearSet=(session:Session,at:number,set:number,state:'open'|'skipped')=>withSet(session,at,set,{state,value:null,loadG:null});
export const addSet=(session:Session,at:number)=>withItem(session,at,{sets:[...session.items[at]!.sets,...blankSets(1,false)]});
export const dropSet=(session:Session,at:number,set:number)=>withItem(session,at,{sets:session.items[at]!.sets.filter((_,i)=>i!==set)});
export const endItem=(session:Session,at:number)=>withItem(session,at,{ended:doneSets(session.items[at]!).length?'stopped':'skipped'});
export const addExercise=(session:Session,entry:Saved<Exercise>):Session=>({...session,items:[...session.items,newItem(lineOf(entry),true,blankSets(entry.data.target.sets,false))]});
// The open sets move to the new exercise, so what was planned for the day does not change.
export function swapExercise(session:Session,at:number,entry:Saved<Exercise>):Session{
 const old=session.items[at]!,open=old.sets.filter(set=>set.state==='open'),round=session.circuits.find(({id})=>id===old.circuit),
  // In a circuit it lasts as long as the circuit says: an own time belongs to the exercise that had it.
  time=round&&entry.data.unit==='seconds'?{low:round.workS,high:round.workS}:{},added=newItem({...lineOf(entry),section:old.section,circuit:old.circuit,target:{...entry.data.target,...time,sets:Math.min(WORKOUT_LIMITS.targetSets,Math.max(1,open.length))}},true,open,old.name);
 const items=[...session.items];items.splice(at,1,{...old,ended:doneSets(old).length?'stopped':'skipped',sets:old.sets.filter(set=>set.state!=='open')},added);
 return {...session,items};
}
// Takes back a stop, a skip or a swap. What was logged for the other exercise stays there.
export function resumeItem(session:Session,at:number):Session{
 const old=session.items[at]!,other=replacement(session,at),reopened=(sets:readonly LoggedSet[])=>sets.map((set):LoggedSet=>set.state==='skipped'?{...set,state:'open'}:set);
 if(!other)return withItem(session,at,{ended:'',sets:reopened(old.sets)});
 const none=doneSets(other).length===0,back=other.sets.filter(set=>none||set.state==='open'),items=[...session.items];
 // More may have been added meanwhile than fit. What goes then is open, and nothing that was logged.
 const sets=reopened([...old.sets,...back].slice(0,WORKOUT_LIMITS.sets));
 items.splice(at,2,{...old,ended:'',sets},...(none?[]:[{...other,sets:other.sets.filter(set=>set.state!=='open')}]));
 return {...session,items};
}
export const finishSession=(session:Session,{minutes,effort,note}:Pick<Session,'minutes'|'effort'|'note'>):Session=>({...session,status:'finished',minutes,effort,note:plainText(note,true)});
// The set the main button acts on: the first that is still open, or -1.
export const openSet=({ended,sets}:SessionItem)=>ended?-1:sets.findIndex(set=>set.state==='open');
// The weight of the set before, also when that one was done without, or else the planned one.
export const usualLoad=(item:SessionItem):number|null=>{const last=doneSets(item).at(-1);return last?last.loadG:item.target.loadG;};
// The steps in one climb, in the same way.
export const usualSteps=(item:SessionItem):number|undefined=>{const last=doneSets(item).at(-1);return last?last.steps:item.target.steps;};
// The number of the set before when it was more than planned, or else the low end of the target. Less does not carry on.
export const usualAmount=(item:SessionItem):number=>Math.max(item.target.low,doneSets(item).at(-1)?.value??0);
export function nextItem({items}:Session,at:number):number{
 const order=[...items.keys()],found=[...order.slice(at+1),...order.slice(0,Math.max(0,at))].find(i=>openSet(items[i]!)>=0);
 return found??-1;
}
// The sets that can still be done. One of an exercise that was skipped or stopped is not among them.
export const openSets=({items}:Session)=>items.reduce((sum,{ended,sets})=>ended?sum:sum+sets.filter(set=>set.state==='open').length,0);
// Marks every set that is still open as done, with what the log proposes for it: the number and
// the weight of the set before, or else the planned ones. What was logged, skipped or ended stays as it is.
export function confirmRest(session:Session):Session{
 let next=session;
 for(const at of session.items.keys())for(let item=next.items[at]!,set=openSet(item);set>=0;item=next.items[at]!,set=openSet(item))next=confirmSet(next,at,set,usualAmount(item),usualLoad(item),usualSteps(item));
 return next;
}
// A workout as it is on a day: with that day's stage of the build-up, and with the time of the lines that get longer by
// themselves. Every place that shows or starts a planned workout goes through here, and for today
// or a day to come through `dueOn`, which may put a missed workout in its place. It reads the plan's own workout, so one
// that has been through here already, as on Today, does not get longer twice.
export const templateOn=(plan:PlanContent,template:Template,date:string,grows:readonly Grow[]):Template=>grownTemplate(resolveTemplate(plan,plan.templates.find(({id})=>id===template.id)??template,date),grows,date);
export function plannedTemplate(plan:PlanContent|null,date:string,grows:readonly Grow[]=[]):Template|null{
 const planned=plannedOn(plan,date),own=planned?.kind==='workout'?plan!.templates.find(x=>x.id===planned.templateId):undefined;
 return own?templateOn(plan!,own,date,grows):null;
}
// The workout for every day as it is on a date, or null when there is none beside the planned one.
export function extraOn(plan:PlanContent|null,extras:Daily,date:string,grows:readonly Grow[]):Template|null{
 const own=dailyTemplate(plan,extras,date);return own&&templateOn(plan!,own,date,grows);
}
// A workout that was done but not logged. It has no start, and the minutes that the person said it usually takes, or else those of its sets.
export const completeSession=(template:Template,date:string,library:readonly LibraryEntry[],usual:number|null=null):Session=>{const done=confirmRest(startSession(template,date,null,library));return finishSession(done,{minutes:usual??activeMinutes(done,null),effort:'',note:''});};
// Whether a workout holds just what was planned and nothing of the person's own, so that it can be taken
// back without a question and made again with one press. `usual` are the minutes that the person
// gave this workout. An earlier release stored none without them.
export const markedWhole=(session:Session,usual:number|null=null)=>session.status==='finished'&&session.startedAtMs===null&&(session.minutes===usual||typedMinutes(session,usual)===null)&&!session.effort&&!session.note&&session.items.length>0
 &&session.items.every(({target,added,ended,effort,note,discomfort,sets})=>!added&&!ended&&!effort&&!note&&!discomfort.length&&sets.length===target.sets&&sets.every(set=>set.planned&&set.state==='done'&&set.value===target.low&&set.loadG===target.loadG&&set.steps===target.steps));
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
// Typed numbers. Null means that it cannot be read.
export const wholeNumber=(text:string,low:number,high:number):number|null=>{const typed=text.trim(),value=/^\d{1,5}$/.test(typed)?Number(typed):NaN;return value>=low&&value<=high?value:null;};
// Weight in grams. Empty or zero means body weight only, and undefined that it cannot be read.
export function typedLoad(text:string,most:number):number|null|undefined{
 const typed=text.trim().replace(',','.');if(!typed)return null;
 if(!/^\d{1,3}(?:\.\d{1,3})?$/.test(typed))return undefined;
 const grams=Math.round(Number(typed)*1000);return grams>most?undefined:grams||null;
}
export const loadInput=(grams:number|null)=>grams===null?'':String(grams/1000);
