// The calories of a workout: an estimate that is meant to be too low rather than too high. Pure functions.
//
// Method 1. Only sets that were logged count. A set takes its seconds, or 4 s a rep, or 40 s a climb, and
// the rest that the plan names after it, at most 60 s (in a circuit its rest and a quarter of the rest
// between rounds). All sets together never take longer than the minutes of the workout. Each part of a
// workout has one effort value in MET, less the 1 MET that the body uses at rest: at or below the light entries of
// the 2024 Adult Compendium of Physical Activities (mild stretching 2.3, light calisthenics 2.8, light circuit
// training 3.5, slow stair climbing 4.5). kcal = (MET - 1) x weight x hours, rounded down to ten.
// Weight above a BMI of 25 counts for a quarter, and without a height the weight counts for 85%.
//
// Limits: it knows neither the pulse nor the pace, the load or the person, so it is no measurement. A rest that
// the plan leaves open and the second side of an exercise are not counted. Change METHOD with any of these numbers.
import {doneSets,WORKOUT_LIMITS,type Energy,type Section,type Session,type SessionItem,type Unit} from '../../../../api/src/modules/health/workouts';
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays} from './wellness-series';
export const METHOD=1;
export type Body=Readonly<{kg:number;heightCm:number|null}>;
const MET:Readonly<Record<Section,number>>={neck:1,'warm-up':2.3,main:2.8,stairs:4,extra:2.8,stretch:2},CIRCUIT_MET=3.3;
const SECONDS:Readonly<Record<Unit,number>>={reps:4,seconds:1,climbs:40},MOST_REST_S=60;
// A circuit of easy movements stays as easy as they are.
const effortOf=({section,circuit}:SessionItem)=>circuit!==null&&['main','stairs','extra'].includes(section)?CIRCUIT_MET:MET[section];
// Hours of work, each counted as often as its effort is above rest.
function metHours({items,circuits,minutes}:Session):number{
 let seconds=0,effort=0;
 for(const item of items){
  const round=circuits.find(({id})=>id===item.circuit),rest=Math.min(MOST_REST_S,round?round.restS+round.roundRestS/4:item.restS??0);
  for(const {value} of doneSets(item)){const time=value*SECONDS[item.unit]+rest;seconds+=time;effort+=time*(effortOf(item)-1);}
 }
 return seconds?effort*Math.min(1,minutes===null?1:minutes*60/seconds)/3600:0;
}
function countedKg({kg,heightCm}:Body):number{
 if(heightCm===null)return kg*.85;
 const usual=25*(heightCm/100)**2;return Math.min(kg,usual+(kg-usual)/4);
}
// Null when the weight is not known, or when there is too little to speak of.
export function workoutKcal(session:Session,body:Body|null):number|null{
 // The small part keeps an exact ten from being rounded down to the one before it.
 const kcal=body?Math.floor(metHours(session)*countedKg(body)/10+1e-9)*10:0;
 return kcal<10?null:Math.min(kcal,WORKOUT_LIMITS.kcal);
}
const WEIGHT_DAYS=90;
// The latest weight on or before a day, unless it is older than 90 days.
export function bodyOn(days:readonly WellnessDay[],heightMm:number|null,date:string):Body|null{
 const oldest=addDays(date,-WEIGHT_DAYS);let last:WellnessDay|null=null;
 for(const day of days)if(day.weightG!==null&&day.date<=date&&day.date>=oldest&&(!last||day.date>last.date))last=day;
 return last&&{kg:last.weightG!/1000,heightCm:heightMm===null?null:heightMm/10};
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
export const kcalText=(kcal:number)=>kcal.toLocaleString('en-GB')+'+ kcal';
