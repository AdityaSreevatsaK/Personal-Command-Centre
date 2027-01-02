// The calories of a day: its walking, worked out here, and its workouts (workout-energy.ts). The workout that is done
// every day beside the planned one is a part of its own. All of it is an estimate, only of what is above rest. Pure functions.
//
// Walking. A day has only one number of steps, which mixes errands with walks. So the steps count in bands (`BANDS`):
//   1 to 5,000       2.5 MET at 100 steps a minute, everyday steps
//   5,001 to 8,000   3 MET at 100 a minute, an ordinary walk
//   above 8,000      3.8 MET at 115 a minute, a fast walk
// each less the 1 MET that the body uses at rest: kcal = (MET - 1) x weight x hours, rounded once, at the end. The bands go
// by the steps of each single day, never by an average. 3.8 MET is level walking at about 5 km/h (2024 Adult Compendium,
// 17190). People use about 3 MET at 100 steps a minute, 4 at 110 and 5 at 120 (CADENCE-Adults, 21 to 40 years), so no
// band is above what its pace takes. Where a band begins is an assumption. The weight is the latest
// one of the 90 days up to that day and counts as it does for a workout. Without one there is no estimate, which is not zero.
//
// The steps made in a finished workout are among those of the day too. So that they never count twice, 100 steps are
// taken off for each minute that counts in the parts where one steps about, and in all of the workout for every day
// (`stepsWithin` in workout-energy.ts). They come off the top of the day's steps, and the bands apply to those that are left.
// A workout can have less effort than the walking taken off for it, so its own calories come off instead where those are
// less, and one without a number takes nothing off: adding a workout never lowers the total of a day, whatever else was
// done, and their order changes nothing. Walking is never below zero.
//
// Limits: it sees only the total of a day. A fast walk on a day with few steps counts too low, and many errands on one day
// count too high. It knows neither the pace, the slope, the load nor the length of a step, so it is no measurement. Movement
// without steps is not counted, and steps that a workout did not make are taken off as well.
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {periodEnd} from './wellness-period';
import {addDays,rangeStart,slotsOf,type Series,type WellnessRange} from './wellness-series';
export const STEPS_A_MINUTE=100;
const WEIGHT_DAYS=90;
// The dearest band first: each begins above `from` steps, and its pace is in steps a minute.
const BANDS=[{from:8000,met:3.8,pace:115},{from:5000,met:3,pace:100},{from:0,met:2.5,pace:100}] as const;
export type Body=Readonly<{kg:number;heightCm:number|null}>;
// The latest weight on or before a day, unless it is older than 90 days. The days are gone through once, so that
// years of them can be asked about.
export function bodies(days:readonly WellnessDay[]):(date:string,heightMm:number|null)=>Body|null{
 const weighed=days.filter(({weightG})=>weightG!==null).sort((a,b)=>a.date<b.date?-1:1);
 return (date,heightMm)=>{
  let low=0,high=weighed.length;
  while(low<high){const middle=(low+high)>>1;if(weighed[middle]!.date<=date)low=middle+1;else high=middle;}
  const last=weighed[low-1];
  return last&&last.date>=addDays(date,-WEIGHT_DAYS)?{kg:last.weightG!/1000,heightCm:heightMm===null?null:heightMm/10}:null;
 };
}
export const bodyOn=(days:readonly WellnessDay[],heightMm:number|null,date:string)=>bodies(days)(date,heightMm);
export function countedKg({kg,heightCm}:Body):number{
 if(heightCm===null)return kg*.85;
 const usual=25*(heightCm/100)**2;return Math.min(kg,usual+(kg-usual)/4);
}
export const kcalText=(kcal:number)=>kcal.toLocaleString('en-GB')+' kcal';
// The steps of one finished workout and the calories that it adds, 0 when it has no number.
export type Within=Readonly<{steps:number;kcal:number}>;
function stepsKcal(steps:number,body:Body):number{
 let left=steps,effort=0;
 for(const {from,met,pace} of BANDS){const inside=Math.max(0,left-from);effort+=inside*(met-1)/pace;left-=inside;}
 return effort/60*countedKg(body);
}
// The walking of a day beside its workouts, not rounded yet. Null when the weight is not known. Each workout takes off either
// its steps, from the top of the day, or its own calories, whichever choice for all of them leaves the most walking. The more
// calories a workout has for its steps, the sooner its steps are the choice, so in that order one pass finds the best.
export function walkingKcal(steps:number,within:readonly Within[],body:Body|null):number|null{
 if(!body)return null;
 const counted=within.filter(workout=>workout.steps>0&&workout.kcal>0).sort((a,b)=>b.kcal*a.steps-a.kcal*b.steps);
 let left=steps,own=counted.reduce((sum,{kcal})=>sum+kcal,0),most=stepsKcal(left,body)-own;
 for(const workout of counted){left=Math.max(0,left-workout.steps);own-=workout.kcal;most=Math.max(most,stepsKcal(left,body)-own);}
 return most;
}
// Undefined when there was nothing to count, and null when the weight is not known.
type Kcal=number|null|undefined;
// The finished workouts of one day: `extra` is what was done as the workout for every day, under `extraNames`, and
// `workouts` are all others. `within` has each of them on its own.
export type WorkoutDay=Readonly<{date:string;workouts:Kcal;extra:Kcal;extraNames:readonly string[];within:readonly Within[]}>;
// `marked` is the name of the workout that is for every day now, or null without one.
export type Burnt=Readonly<{days:readonly WorkoutDay[];marked:string|null}>;
// Null is nothing to show: there was none, or, with `unknown`, no weight to work it out with.
export type EnergyPart=Readonly<{kcal:number|null;unknown:boolean}>;
export type EnergyPoint=Readonly<{from:string;to:string;walking:EnergyPart;workouts:EnergyPart;extra:EnergyPart;total:number|null;recorded:number}>;
// `all` is the whole period as one point. `unweighed`: something was done on a day without a known weight. `extra` is what
// to call the workout for every day, or null when there is none now and none was done in the period.
export type EnergySeries=Readonly<{unit:Series['unit'];points:readonly EnergyPoint[];all:EnergyPoint;total:number;unweighed:boolean;extra:string|null}>;
const PARTS=['walking','workouts','extra'] as const;
type DayEnergy=Readonly<{date:string}&Record<typeof PARTS[number],Kcal>>;
// The parts are averages over the same recorded days, each rounded to a whole number. The total is the sum of those,
// so that what is shown always adds up.
function averageOf(from:string,to:string,days:readonly DayEnergy[]):EnergyPoint{
 const recorded=days.filter(day=>PARTS.some(name=>typeof day[name]==='number')).length;
 const part=(name:typeof PARTS[number]):EnergyPart=>{
  const there=days.flatMap(day=>day[name]===undefined?[]:[day[name]]),known=there.filter(kcal=>kcal!==null);
  return known.length?{kcal:Math.round(known.reduce((a,b)=>a+b,0)/recorded),unknown:false}:{kcal:null,unknown:there.length>0};
 };
 const walking=part('walking'),workouts=part('workouts'),extra=part('extra');
 return {from,to,walking,workouts,extra,total:recorded?(walking.kcal??0)+(workouts.kcal??0)+(extra.kcal??0):null,recorded};
}
// The points of the graph, in days, weeks or months exactly as the steps graph has them.
export function energySeries(days:readonly WellnessDay[],{days:workouts,marked}:Burnt,heightMm:number|null,range:WellnessRange,today:string):EnergySeries{
 const bodyFor=bodies(days),steps=new Map(days.flatMap(day=>day.steps===null?[]:[[day.date,day.steps] as const])),done=new Map(workouts.map(day=>[day.date,day]));
 const first=rangeStart(days,range,today,['steps']),end=periodEnd(range,today),start=range==='all'?[...done.keys()].reduce((a,b)=>a<b?a:b,first):first;
 const each=[...new Set([...steps.keys(),...done.keys()])].filter(date=>date>=start&&date<=end).sort().map((date):DayEnergy=>{
  const walked=steps.get(date),workout=done.get(date);
  return {date,walking:walked===undefined?undefined:walkingKcal(walked,workout?.within??[],bodyFor(date,heightMm)),workouts:workout?.workouts,extra:workout?.extra};
 });
 const names=[...new Set(each.flatMap(({date})=>done.get(date)?.extraNames??[]))],{unit,total,slots}=slotsOf(start,end,true);let next=0;
 const points=slots.map(({from,to})=>{const begin=next;while(next<each.length&&each[next]!.date<=to)next++;return averageOf(from,to,each.slice(begin,next));});
 return {unit,points,all:averageOf(start,end,each),total,unweighed:each.some(day=>PARTS.some(name=>day[name]===null)),
  // Another one may have been marked in the meantime.
  extra:names.length>1?'Extra workouts':names[0]??marked};
}
