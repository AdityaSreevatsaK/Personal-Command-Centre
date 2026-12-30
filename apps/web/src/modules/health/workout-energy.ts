// The calories of a workout: an estimate that is meant to be too low rather than too high. Pure functions.
//
// Method 4. Only sets that were logged count. A set takes its seconds, or 4 s a rep, or 40 s a climb. An exercise
// for the left and the right takes that twice, except in a circuit, which gives both sides one fixed time. After each
// set comes the rest that the plan names, once and at most 60 s (in a circuit its rest and a quarter of the rest
// between rounds), but none after climbs, because their effort is only that of the climbing itself. All sets together
// never take longer than the minutes of the workout, unless those cannot be right (`clockIsShort`). Each part of a workout has one effort value in MET, less the 1 MET
// that the body uses at rest: at or below the light entries of the 2024 Adult Compendium of Physical Activities (mild
// stretching 2.3, light calisthenics 2.8, exercises with the body's own weight 3.0, light circuit training 3.5, descending
// stairs 3.5 and slow stair climbing 4.5). kcal = (MET - 1) x weight x hours, as a whole number.
// Weight above a BMI of 25 counts for a quarter, and without a height the weight counts for 85%.
//
// Limits: it knows neither the pulse nor the pace, the load or the person, so it is no measurement. A rest that
// the plan leaves open is not counted. Change METHOD with any of these numbers.
//
// Method 1 counted only one side. Method 2 had 2.8 MET for the main and extra exercises and 4.0 for stairs, and counted
// the rest after climbs at 4.0 too. Method 3 let any minutes be the limit, also those of a workout that was only ticked off
// in the app after it was done. What any of them stored stays as it is, and is worked out again when it is shown (`restated`).
import {doneSets,WORKOUT_LIMITS,type Energy,type Saved,type Section,type Session,type SessionItem,type Unit} from '../../../../api/src/modules/health/workouts';
import {countedKg,STEPS_A_MINUTE,type Body,type WorkoutDay} from './day-energy';
export {bodyOn,kcalText,type Body} from './day-energy';
export const METHOD=4;
const MET:Readonly<Record<Section,number>>={neck:1,'warm-up':2.3,main:2.5,stairs:3.5,extra:2.5,stretch:2},CIRCUIT_MET=3.3;
const SECONDS:Readonly<Record<Unit,number>>={reps:4,seconds:1,climbs:40},MOST_REST_S=60;
// A circuit of easy movements stays as easy as they are.
const effortOf=({section,circuit}:SessionItem)=>circuit!==null&&['main','stairs','extra'].includes(section)?CIRCUIT_MET:MET[section];
// The seconds of its logged sets alone.
const setSeconds=(item:SessionItem)=>doneSets(item).reduce((sum,{value})=>sum+value*SECONDS[item.unit]*(item.side&&item.circuit===null?2:1),0);
// Whether logged sets cannot have been done in these minutes: they leave less than a quarter of the time of the sets, without
// any rest. That is under a second for a rep, which nobody keeps up, while quick reps of a second or two are real and keep
// their minutes as the limit. A clock gives only the minutes that are over, so 1 can be nearly 2.
export const clockIsShort=({items}:Session,minutes:number)=>(minutes+1)*60<=items.reduce((sum,item)=>sum+setSeconds(item),0)/4;
// The longest that all sets together can have taken.
const mostSeconds=(session:Session)=>session.minutes===null||clockIsShort(session,session.minutes)?Infinity:session.minutes*60;
// The seconds that count of an exercise: its logged sets, each with its rest.
function secondsOf(item:SessionItem,circuits:Session['circuits']):number{
 const {circuit,section,restS}=item,round=circuits.find(({id})=>id===circuit),rest=round?round.restS+round.roundRestS/4:section==='stairs'?0:restS??0;
 return setSeconds(item)+doneSets(item).length*Math.min(MOST_REST_S,rest);
}
// Hours of work, each counted as often as its effort is above rest.
function metHours(session:Session):number{
 const {items,circuits}=session;let seconds=0,effort=0;
 for(const item of items){
  const time=secondsOf(item,circuits);seconds+=time;effort+=time*(effortOf(item)-1);
 }
 return seconds?effort*Math.min(1,mostSeconds(session)/seconds)/3600:0;
}
// Null when the weight is not known, or when it does not come to 1 kcal.
export function workoutKcal(session:Session,body:Body|null):number|null{
 const kcal=body?Math.round(metHours(session)*countedKg(body)):0;
 return kcal<1?null:Math.min(kcal,WORKOUT_LIMITS.kcal);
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
// The steps that a workout may have made in the time that counts, never more than its minutes hold, if those can be right. Where one steps about is
// known only by the part of the workout: the warm-up, the stairs and any circuit. The workout for every day (`everyDay`) may
// swing the legs in any part, which a phone may take for steps, so there every part that adds calories is among them too.
const stepsAbout=({section,circuit}:SessionItem)=>circuit!==null||section==='warm-up'||section==='stairs';
export function stepsWithin(session:Session,everyDay:boolean):number{
 const {items,circuits}=session,seconds=items.filter(item=>stepsAbout(item)||everyDay&&effortOf(item)>1).reduce((sum,item)=>sum+secondsOf(item,circuits),0);
 return Math.ceil(Math.min(seconds,mostSeconds(session))*STEPS_A_MINUTE/60);
}
// What was counted before and one more workout. A known number stays when another one is not known.
const add=(sum:number|null|undefined,kcal:number|null)=>kcal===null?sum??null:(sum??0)+kcal;
// The days with a finished workout in which something was done, each with all of its workouts. `extraName` gives the name of
// one that was done as the workout for every day, and null for any other.
export function workoutDays(sessions:readonly Saved<Session>[],bodyFor:(date:string)=>Body|null|undefined,extraName:(session:Session)=>string|null):readonly WorkoutDay[]{
 const days=new Map<string,WorkoutDay>();
 for(const {data} of sessions){
  if(data.status!=='finished'||!data.items.some(item=>doneSets(item).length>0))continue;
  // With a known weight, a workout without an estimate did not come to 1 kcal.
  const {date}=data,name=extraName(data),kcal=data.energy?.kcal??(bodyFor(date)?0:null),before=days.get(date)??{date,workouts:undefined,extra:undefined,extraNames:[],within:[]},within=[...before.within,{steps:stepsWithin(data,name!==null),kcal:kcal??0}];
  days.set(date,name===null?{...before,workouts:add(before.workouts,kcal),within}:{...before,extra:add(before.extra,kcal),extraNames:[...before.extraNames,name],within});
 }
 return [...days.values()];
}
