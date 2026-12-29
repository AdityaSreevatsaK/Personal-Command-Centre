// The calories of a workout: an estimate that is meant to be too low rather than too high. Pure functions.
//
// Method 2. Only sets that were logged count. A set takes its seconds, or 4 s a rep, or 40 s a climb. An exercise
// for the left and the right takes that twice, except in a circuit, which gives both sides one fixed time. After each
// set comes the rest that the plan names, once and at most 60 s (in a circuit its rest and a quarter of the rest
// between rounds). All sets together never take longer than the minutes of the workout. Each part of a
// workout has one effort value in MET, less the 1 MET that the body uses at rest: at or below the light entries of
// the 2024 Adult Compendium of Physical Activities (mild stretching 2.3, light calisthenics 2.8, light circuit
// training 3.5, slow stair climbing 4.5). kcal = (MET - 1) x weight x hours, rounded down to ten.
// Weight above a BMI of 25 counts for a quarter, and without a height the weight counts for 85%.
//
// Limits: it knows neither the pulse nor the pace, the load or the person, so it is no measurement. A rest that
// the plan leaves open is not counted. Change METHOD with any of these numbers.
//
// Method 1 counted only one side. What it stored stays as it is, and is worked out again when it is shown (`restated`).
import {doneSets,WORKOUT_LIMITS,type Energy,type Saved,type Section,type Session,type SessionItem,type Unit} from '../../../../api/src/modules/health/workouts';
import {countedKg,downToTen,STEPS_A_MINUTE,type Body,type WorkoutDay} from './day-energy';
export {bodyOn,kcalText,type Body} from './day-energy';
export const METHOD=2;
const MET:Readonly<Record<Section,number>>={neck:1,'warm-up':2.3,main:2.8,stairs:4,extra:2.8,stretch:2},CIRCUIT_MET=3.3;
const SECONDS:Readonly<Record<Unit,number>>={reps:4,seconds:1,climbs:40},MOST_REST_S=60;
// A circuit of easy movements stays as easy as they are.
const effortOf=({section,circuit}:SessionItem)=>circuit!==null&&['main','stairs','extra'].includes(section)?CIRCUIT_MET:MET[section];
// The seconds that one set works, without its rest.
const workOf=({unit,side,circuit}:SessionItem,value:number)=>value*SECONDS[unit]*(side&&circuit===null?2:1);
// Hours of work, each counted as often as its effort is above rest.
function metHours({items,circuits,minutes}:Session):number{
 let seconds=0,effort=0;
 for(const item of items){
  const round=circuits.find(({id})=>id===item.circuit),rest=Math.min(MOST_REST_S,round?round.restS+round.roundRestS/4:item.restS??0);
  for(const {value} of doneSets(item)){const time=workOf(item,value)+rest;seconds+=time;effort+=time*(effortOf(item)-1);}
 }
 return seconds?effort*Math.min(1,minutes===null?1:minutes*60/seconds)/3600:0;
}
// Null when the weight is not known, or when there is too little to speak of.
export function workoutKcal(session:Session,body:Body|null):number|null{
 const kcal=body?downToTen(metHours(session)*countedKg(body)):0;
 return kcal<10?null:Math.min(kcal,WORKOUT_LIMITS.kcal);
}
// The workout with its estimate: one that has ended has it, and an open one has none. `body` is undefined while the
// weight could not be read. The estimate of `before` then stays only when the work in both is the same.
export function withEnergy(session:Session,body:Body|null|undefined,before:Session|null):Session{
 const {energy:held,...bare}=session;let next:Energy|undefined;
 if(session.status==='finished'){
  if(body===undefined)next=before?.energy&&metHours(before)===metHours(session)?before.energy:undefined;
  else{const kcal=workoutKcal(session,body);if(kcal!==null)next={kcal,method:METHOD};}
 }
 return held?.kcal===next?.kcal&&held?.method===next?.method?session:next?{...bare,energy:next}:bare;
}
// A finished workout that an earlier method counted, or that had no weight yet, as this one counts it. Only to be shown.
export const restated=(session:Session,body:Body|null|undefined):Session=>body&&session.status==='finished'&&(session.energy?.method??0)<METHOD?withEnergy(session,body,null):session;
// The steps that the logged work of a workout may have made. Where one steps about is known only by the part of the
// workout: the warm-up, the stairs and any circuit. Never more than its minutes hold.
const stepsAbout=({section,circuit}:SessionItem)=>circuit!==null||section==='warm-up'||section==='stairs';
export function stepsWithin({items,minutes}:Session):number{
 const seconds=items.filter(stepsAbout).reduce((sum,item)=>sum+doneSets(item).reduce((own,{value})=>own+workOf(item,value),0),0);
 return Math.ceil(Math.min(seconds,minutes===null?seconds:minutes*60)*STEPS_A_MINUTE/60);
}
// The days with a finished workout in which something was done, each with all of its workouts.
export function workoutDays(sessions:readonly Saved<Session>[],bodyFor:(date:string)=>Body|null|undefined):readonly WorkoutDay[]{
 const days=new Map<string,WorkoutDay>();
 for(const {data} of sessions){
  if(data.status!=='finished'||!data.items.some(item=>doneSets(item).length>0))continue;
  // With a known weight, a workout without an estimate was too short for one.
  const {date}=data,before=days.get(date),kcal=data.energy?.kcal??(bodyFor(date)?0:null);
  days.set(date,{date,kcal:kcal===null?before?.kcal??null:kcal+(before?.kcal??0),steps:stepsWithin(data)+(before?.steps??0)});
 }
 return [...days.values()];
}
