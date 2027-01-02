// The calories and the active time of a workout, both from its logged sets and never from a clock. Pure functions. The
// calories are an estimate that is meant to be too low rather than too high.
//
// Method 6. Only sets that were logged count. A set takes its seconds, or 4 s a rep, or for a climb
// 4 s for three steps, and 40 s when its steps are not known. An exercise for the left and the right takes that twice, except in a circuit, which gives both sides one fixed time. After each
// set comes the rest that the plan names, once and at most 60 s (in a circuit its rest and a quarter of the rest
// between rounds), but none after climbs, because their effort is only that of the climbing itself. The minutes of
// the workout have no part in this, because it may be left and taken up again all day. Only the usual length that a person
// gave the workout is a limit, because it says how quick their reps are, for as much of the planned work as was logged: half of it has half the
// time, and more than planned has more (`usualSeconds`). Without a usual length there is no limit then. Each part of a workout has one effort value in MET, less the 1 MET
// that the body uses at rest: at or below the light entries of the 2024 Adult Compendium of Physical Activities (mild
// stretching 2.3, light calisthenics 2.8, exercises with the body's own weight 3.0, light circuit training 3.5, descending
// stairs 3.5 and slow stair climbing 4.5). kcal = (MET - 1) x weight x hours, as a whole number.
// Weight above a BMI of 25 counts for a quarter, and without a height the weight counts for 85%.
//
// Limits: it knows neither the pulse nor the pace, the load or the person, so it is no measurement. A rest that
// the plan leaves open is not counted. Change METHOD with any of these numbers. The steps of a climb (2 January 2027)
// did not: a workout that was stored before holds none, so its estimate is still that of 40 s a climb.
//
// Method 1 counted only one side. Method 2 had 2.8 MET for the main and extra exercises and 4.0 for stairs, and counted
// the rest after climbs at 4.0 too. Method 3 let any minutes be the limit, also those of a workout that was only ticked off
// in the app after it was done. Method 4 had no limit at all for such a workout, so it gave more than one with a true clock. Method 5 let the usual length be
// the limit for it. All of 3 to 5 took the minutes from start to finish as a limit where those could be right. What any of them stored stays as it is, and is worked out again when it is shown (`restated`).
import {doneSets,WORKOUT_LIMITS,type Energy,type Saved,type Section,type Session,type SessionItem,type Unit} from '../../../../api/src/modules/health/workouts';
import {countedKg,STEPS_A_MINUTE,type Body,type WorkoutDay} from './day-energy';
export {bodyOn,kcalText,type Body} from './day-energy';
export const METHOD=6;
// The minutes that a workout usually takes (`usualMinutesOn`): null when nobody said, and undefined while the plan was not read.
export type Usual=number|null|undefined;
const MET:Readonly<Record<Section,number>>={neck:1,'warm-up':2.3,main:2.5,stairs:3.5,extra:2.5,stretch:2},CIRCUIT_MET=3.3;
// Three steps in 4 s, so 30 steps are the 40 s of a climb of which nobody said how many it has.
const CLIMB_S=40;
export const climbSeconds=(steps?:number)=>steps===undefined?CLIMB_S:steps*4/3;
const SECONDS:Readonly<Record<Exclude<Unit,'climbs'>,number>>={reps:4,seconds:1},MOST_REST_S=60;
// A circuit of easy movements stays as easy as they are.
const effortOf=({section,circuit}:SessionItem)=>circuit!==null&&['main','stairs','extra'].includes(section)?CIRCUIT_MET:MET[section];
const total=<T>(all:readonly T[],of:(one:T)=>number)=>all.reduce((sum,one)=>sum+of(one),0);
const amountSeconds=({unit,side,circuit}:SessionItem,amount:number,steps?:number)=>amount*(unit==='climbs'?climbSeconds(steps):SECONDS[unit])*(side&&circuit===null?2:1);
// The seconds of its logged sets alone.
const setSeconds=(item:SessionItem)=>total(doneSets(item),({value,steps})=>amountSeconds(item,value,steps));
// Whether sets cannot be done in these minutes: they leave less than a quarter of the time of the sets, without any rest.
// That is under a second for a rep, which nobody keeps up, while quick reps of a second or two are real.
const tooShort=(minutes:number,seconds:number)=>(minutes+1)*60<=seconds/4;
// The seconds that count of the rest after one set.
function restAfter({circuit,section,restS}:SessionItem,circuits:Session['circuits']):number{
 const round=circuits.find(({id})=>id===circuit);
 return Math.min(MOST_REST_S,round?round.restS+round.roundRestS/4:section==='stairs'?0:restS??0);
}
// The seconds that count of an exercise: its logged sets, each with its rest.
const secondsOf=(item:SessionItem,circuits:Session['circuits'])=>setSeconds(item)+doneSets(item).length*restAfter(item,circuits);
// The usual length for the work that was logged, measured against the workout's own copy of the plan, at the low end of each
// target as "Done" logs it. What was added is no part of the plan. A length that the planned sets cannot fit into says nothing.
function usualSeconds({items,circuits}:Session,usual:Usual):number{
 const plan=items.filter(({added})=>!added),sets=total(plan,item=>amountSeconds(item,item.target.sets*item.target.low,item.target.steps)),planned=sets+total(plan,item=>item.target.sets*restAfter(item,circuits));
 return usual==null||!planned||tooShort(usual,sets)?Infinity:usual*60*total(items,item=>secondsOf(item,circuits))/planned;
}
// The active time of a workout: its logged sets with their rests. Breaks are no part of it, however long they are.
export const activeSeconds=(session:Session,usual:Usual)=>Math.min(total(session.items,item=>secondsOf(item,session.circuits)),usualSeconds(session,usual));
// The same in minutes, a begun one too, or null while nothing is logged.
export const activeMinutes=(session:Session,usual:Usual):number|null=>{const seconds=Math.round(activeSeconds(session,usual));return seconds?Math.min(WORKOUT_LIMITS.minutes,Math.ceil(seconds/60)):null;};
// The minutes that the person typed, which stay whatever is logged. Null when they are worked out from the sets: a finished
// workout stores those too, and they are told by being just what its sets give, as it is now or as it was `stored`.
export const typedMinutes=(session:Session,usual:Usual,stored:Session|null=null):number|null=>session.status==='finished'&&[session,stored].some(one=>one?.status==='finished'&&one.minutes===session.minutes&&one.minutes===activeMinutes(one,usual))?null:session.minutes;
// Hours of work, each counted as often as its effort is above rest.
function metHours(session:Session,usual:Usual):number{
 const {items,circuits}=session;let seconds=0,effort=0;
 for(const item of items){
  const time=secondsOf(item,circuits);seconds+=time;effort+=time*(effortOf(item)-1);
 }
 return seconds?effort*activeSeconds(session,usual)/seconds/3600:0;
}
// Null when the weight is not known, or when it does not come to 1 kcal.
export function workoutKcal(session:Session,body:Body|null,usual:Usual):number|null{
 const kcal=body?Math.round(metHours(session,usual)*countedKg(body)):0;
 return kcal<1?null:Math.min(kcal,WORKOUT_LIMITS.kcal);
}
// The workout with its estimate: one that has ended has it, and an open one has none. `body` is undefined while the
// weight could not be read. The estimate of `before` then stays only when the work in both is the same. An estimate
// that needed the usual length before the plan was read is the one of method 4, so that it is worked out again later.
export function withEnergy(session:Session,body:Body|null|undefined,before:Session|null,usual:Usual):Session{
 const {energy:held,...bare}=session;let next:Energy|undefined;
 if(session.status==='finished'){
  if(body===undefined)next=before?.energy&&metHours(before,usual)===metHours(session,usual)?before.energy:undefined;
  else{const kcal=workoutKcal(session,body,usual);if(kcal!==null)next={kcal,method:usual===undefined?4:METHOD};}
 }
 return held?.kcal===next?.kcal&&held?.method===next?.method?session:next?{...bare,energy:next}:bare;
}
// A finished workout that an earlier method counted, or that had no weight yet, as this one counts it. Only to be shown.
export const restated=(session:Session,body:Body|null|undefined,usual:Usual):Session=>body&&session.status==='finished'&&(session.energy?.method??0)<METHOD?withEnergy(session,body,null,usual):session;
// The steps that a workout may have made in the time that counts, never more than its usual length allows. Where one steps about is
// known only by the part of the workout: the warm-up, the stairs and any circuit. The workout for every day (`everyDay`) may
// swing the legs in any part, which a phone may take for steps, so there every part that adds calories is among them too.
const stepsAbout=({section,circuit}:SessionItem)=>circuit!==null||section==='warm-up'||section==='stairs';
export function stepsWithin(session:Session,everyDay:boolean,usual:Usual):number{
 const {items,circuits}=session,seconds=items.filter(item=>stepsAbout(item)||everyDay&&effortOf(item)>1).reduce((sum,item)=>sum+secondsOf(item,circuits),0);
 return Math.ceil(Math.min(seconds,usualSeconds(session,usual))*STEPS_A_MINUTE/60);
}
// What was counted before and one more workout. A known number stays when another one is not known.
const add=(sum:number|null|undefined,kcal:number|null)=>kcal===null?sum??null:(sum??0)+kcal;
// The days with a finished workout in which something was done, each with all of its workouts. `extraName` gives the name of
// one that was done as the workout for every day, and null for any other, and `usualFor` its usual length.
export function workoutDays(sessions:readonly Saved<Session>[],bodyFor:(date:string)=>Body|null|undefined,extraName:(session:Session)=>string|null,usualFor:(session:Session)=>Usual):readonly WorkoutDay[]{
 const days=new Map<string,WorkoutDay>();
 for(const {data} of sessions){
  if(data.status!=='finished'||!data.items.some(item=>doneSets(item).length>0))continue;
  // With a known weight, a workout without an estimate did not come to 1 kcal.
  const {date}=data,name=extraName(data),kcal=data.energy?.kcal??(bodyFor(date)?0:null),before=days.get(date)??{date,workouts:undefined,extra:undefined,extraNames:[],within:[]},within=[...before.within,{steps:stepsWithin(data,name!==null,usualFor(data)),kcal:kcal??0}];
  days.set(date,name===null?{...before,workouts:add(before.workouts,kcal),within}:{...before,extra:add(before.extra,kcal),extraNames:[...before.extraNames,name],within});
 }
 return [...days.values()];
}
