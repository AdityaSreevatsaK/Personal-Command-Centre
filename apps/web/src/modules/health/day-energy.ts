// The calories of a day: its walking, worked out here, and its workouts (workout-energy.ts). The workout that is done
// every day beside the planned one is a part of its own. All of it is an estimate that is meant to be too low rather than
// too high, and only what is above rest. Pure functions.
//
// Walking. The steps of a day at an ordinary 100 a minute give its minutes. People who walk at that pace use about 3 MET
// (CADENCE-Adults, 21 to 60 years). 2.8 MET count here, that of slow walking in the 2024 Adult Compendium of Physical
// Activities (17152), less the 1 MET that the body uses at rest. kcal = 1.8 x weight x hours, rounded once, at the end.
// That is already on the low side: 1.8 MET at 100 steps a minute give 0.0003 kcal per kg and step, and the usual formula
// for level walking (ACSM: 0.1 ml of oxygen per kg and metre above rest, about 0.5 kcal per kg and km) gives 0.00035 at
// an ordinary step of 0.7 m. By that formula the cost above rest follows the distance and not the pace, so walking slowly
// is no reason to count less, and 0.0003 already allows for steps of only 0.6 m. The weight is the latest one of
// the 90 days up to that day and counts as it does for a workout. Without one there is no estimate, which is not zero.
//
// The steps made in a finished workout are among those of the day too. So that they never count twice, 100 steps are
// taken off for each minute that counts in the parts where one steps about, and in all of the workout for every day
// (`stepsWithin` in workout-energy.ts). A workout can have less effort than the walking taken off for it, so what the
// workouts of a day take off is never more than what they add (`walkingBeside`): a day is never lower for having worked
// out. The steps of the whole day still bound it, so walking is never below zero.
//
// Limits: it knows neither the pace, the slope, the load nor the length of a step, so it is no measurement. Movement
// without steps is not counted, and steps that a workout did not make are taken off as well.
import type {WellnessDay} from '../../../../api/src/modules/health/wellness';
import {addDays,rangeStart,slotsOf,type Series,type WellnessRange} from './wellness-series';
export const STEPS_A_MINUTE=100;
const WALKING_MET=2.8,WEIGHT_DAYS=90;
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
// Not rounded yet. Null when the weight is not known. `within` are the steps that belong to workouts.
export const walkingKcal=(steps:number,within:number,body:Body|null):number|null=>body&&Math.max(0,steps-within)/STEPS_A_MINUTE/60*(WALKING_MET-1)*countedKg(body);
// The walking of a day beside its workouts. What they have no number for adds nothing, so it takes nothing off either.
function walkingBeside(steps:number,workout:WorkoutDay|undefined,body:Body|null):number|null{
 const all=walkingKcal(steps,0,body),left=walkingKcal(steps,workout?.steps??0,body);
 return all===null||left===null?null:Math.max(left,all-(workout?.workouts??0)-(workout?.extra??0));
}
// Undefined when there was nothing to count, and null when the weight is not known.
type Kcal=number|null|undefined;
// The finished workouts of one day: `extra` is what was done as the workout for every day, under `extraNames`, and
// `workouts` are all others. `steps` are those within all of them.
export type WorkoutDay=Readonly<{date:string;workouts:Kcal;extra:Kcal;extraNames:readonly string[];steps:number}>;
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
 const first=rangeStart(days,range,today,['steps']),start=range==='all'?[...done.keys()].reduce((a,b)=>a<b?a:b,first):first;
 const each=[...new Set([...steps.keys(),...done.keys()])].filter(date=>date>=start&&date<=today).sort().map((date):DayEnergy=>{
  const walked=steps.get(date),workout=done.get(date);
  return {date,walking:walked===undefined?undefined:walkingBeside(walked,workout,bodyFor(date,heightMm)),workouts:workout?.workouts,extra:workout?.extra};
 });
 const names=[...new Set(each.flatMap(({date})=>done.get(date)?.extraNames??[]))],{unit,total,slots}=slotsOf(start,today,true);let next=0;
 const points=slots.map(({from,to})=>{const begin=next;while(next<each.length&&each[next]!.date<=to)next++;return averageOf(from,to,each.slice(begin,next));});
 return {unit,points,all:averageOf(start,today,each),total,unweighed:each.some(day=>PARTS.some(name=>day[name]===null)),
  // Another one may have been marked in the meantime.
  extra:names.length>1?'Extra workouts':names[0]??marked};
}
