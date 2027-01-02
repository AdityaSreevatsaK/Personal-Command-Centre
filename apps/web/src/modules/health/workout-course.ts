// Guided steps that follow each other by the clock: the reps of a slow exercise, or the work and rests
// of a circuit. Pure functions, but for `logFinished`, which puts the finished work of a circuit into the workout.
import type {Circuit,Pace,Session,SessionItem} from '../../../../api/src/modules/health/workouts';
import {confirmSet,usualLoad} from './workout-model';
import type {Timers} from './workout-timer';
export type Part='lower'|'hold'|'reset'|'work'|'rest'|'round';
// The set that a time of work is for.
export type WorkSet=Readonly<{item:number;exerciseId:string;name:string;set:number}>;
// `round` counts from 0. It is the rep, or the round that a step belongs to; a rest leads to its round.
export type Step=Readonly<{part:Part;seconds:number;round:number;work:WorkSet|null}>;
export type Course=readonly Step[];
export const courseSeconds=(course:Course)=>course.reduce((sum,{seconds})=>sum+seconds,0);
export const roundsOf=(course:Course)=>(course.at(-1)?.round??-1)+1;
// Coming back up takes time, also when the plan names no wait. Without this second the next rep would
// begin while the person is still down.
const BACK=1;
export function paceCourse(pace:NonNullable<Pace>,reps:number):Course{
 const rep=(round:number):Course=>([['lower',pace.lowerS],['hold',pace.holdS],['reset',pace.resetS||BACK]] as const).filter(([,seconds])=>seconds>0).map(([part,seconds])=>({part,seconds,round,work:null}));
 // Nothing follows the last rep, so there is nothing to wait for.
 return Array.from({length:reps},(_,round)=>rep(round)).flat().slice(0,-1);
}
// How long an exercise of a circuit lasts. One that took another's place is counted in its own way, so it lasts as long as the circuit says.
const workOf=({workS}:Circuit,{unit,swappedFrom,target}:SessionItem)=>unit==='seconds'&&swappedFrom===null?target.low:workS;
// Every set of a circuit that is still open, round by round. The rounds are counted from the last one
// back, so a circuit goes on where it was left, also after a swap.
export function circuitCourse({items,circuits}:Session,id:string):Course{
 const circuit=circuits.find(x=>x.id===id);if(!circuit)return [];
 const lines=items.flatMap((own,item)=>{const {circuit:held,ended,exerciseId,name,sets}=own;return held===id&&!ended?[{item,exerciseId,name,seconds:workOf(circuit,own),open:sets.flatMap(({state},set)=>state==='open'?[set]:[])}]:[];});
 const rounds=Math.max(circuit.rounds,...lines.map(({open})=>open.length)),course:Step[]=[];
 for(let round=0;round<rounds;round++)for(const [place,{open,seconds,...line}] of lines.filter(({open})=>rounds-open.length<=round).entries()){
  const between=place?circuit.restS:circuit.roundRestS;
  if(course.length&&between)course.push({part:place?'rest':'round',seconds:between,round,work:null});
  course.push({part:'work',seconds,round,work:{...line,set:open[round-rounds+open.length]!}});
 }
 return course;
}
type Placed=Readonly<{index:number;step:Step;from:number;to:number}>;
function placed(course:Course):readonly Placed[]{
 let to=0;return course.map((step,index)=>{const from=to;to+=step.seconds*1000;return {index,step,from,to};});
}
// The step at a time in milliseconds, and the first one before the start. Null once all is over.
export const stepAt=(course:Course,at:number):Placed|null=>placed(course).find(({to})=>at<to)??null;
// Which step is on the screen, for telling one screen of a circuit from the next. The lead-in is one of its own.
export const turnAt=(course:Course,at:number):number|null=>at<0?-1:stepAt(course,at)?.index??null;
// The reps that ran to their end: those before the first step that is not over yet.
export const repsReached=(course:Course,at:number):number=>placed(course).find(({to})=>at<to)?.step.round??roundsOf(course);
// The last change of step after one time and up to another. Without a step it is the end.
export const lastTurn=(course:Course,after:number,to:number):Readonly<{step:Step|null;at:number}>|null=>[...placed(course).map(({step,from})=>({step,at:from})),{step:null,at:courseSeconds(course)*1000}].filter(({at})=>at>after&&at<=to).at(-1)??null;
// The times of work that ran to their end. One that was skipped is not among them.
export const finishedWork=(course:Course,at:number,missed:readonly number[]):Course=>placed(course).filter(({index,step,to})=>step.work!==null&&to<=at&&!missed.includes(index)).map(({step})=>step);
export type Offer=Readonly<{item:number;set:number;value:number;loadG:number|null}>;
// Where the exercise of a time of work stands now, or -1.
export const placeOf=({items}:Session,{item,exerciseId}:WorkSet)=>items[item]?.exerciseId===exerciseId?item:items.findIndex(entry=>entry.exerciseId===exerciseId);
// What can be logged of it now: sets that are still open, of exercises counted in seconds.
export function offeredSets(session:Session,done:Course):readonly Offer[]{
 const {items}=session;
 return done.flatMap(({work,seconds})=>{
  const at=work?placeOf(session,work):-1,item:SessionItem|undefined=items[at];
  return work&&item&&!item.ended&&item.unit==='seconds'&&item.sets[work.set]?.state==='open'?[{item:at,set:work.set,value:seconds,loadG:usualLoad(item)}]:[];
 });
}
export const logOffered=(session:Session,offers:readonly Offer[]):Session=>offers.reduce((next,{item,set,value,loadG})=>confirmSet(next,item,set,value,loadG),session);
// Logs what an ended circuit finished, and gives the number of sets, or null when there was nothing to do. It reads the
// timer and the workout as they are now, and the timer keeps that it was done. So it acts once for each end, however often
// the page is drawn. After "Resume" the sets that are logged already are not open any more, so only new ones are added.
export function logFinished(timers:Pick<Timers,'getSnapshot'|'markLogged'>,keeper:Readonly<{getSnapshot():Readonly<{data:Session|null}>;change(next:Session):void}>):number|null{
 const timer=timers.getSnapshot(),{data}=keeper.getSnapshot();if(timer?.kind!=='circuit'||!timer.ended||timer.logged||data?.status!=='open')return null;
 const offers=offeredSets(data,finishedWork(timer.course,timer.kept,timer.missed));timers.markLogged();
 if(offers.length)keeper.change(logOffered(data,offers));return offers.length;
}
// The exercises of finished work, in their order, with the sets of it that are logged now.
export function finishedItems(session:Session,done:Course):readonly Readonly<{at:number;sets:SessionItem['sets']}>[]{
 const found=new Map<number,SessionItem['sets'][number][]>();
 for(const {work} of done){const at=work?placeOf(session,work):-1,set=session.items[at]?.sets[work!.set];if(at>=0)found.set(at,[...found.get(at)??[],...(set?.state==='done'?[set]:[])]);}
 return [...found].map(([at,sets])=>({at,sets}));
}
