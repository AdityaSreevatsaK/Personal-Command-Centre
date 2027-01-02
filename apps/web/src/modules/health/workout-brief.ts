// The few words that the page of a running workout shows. Pure functions.
import {mondayOf,type Saved,type Session,type SessionItem} from '../../../../api/src/modules/health/workouts';
import {addDays} from './wellness-series';
import {DAYS,kilos,plannedSteps,plural,rangeText} from './workout-model';
type Amount=Pick<SessionItem,'unit'|'side'>;
const eachSide=({side}:Amount)=>side?' each '+side:'';
// "reps · 8–12", under a number that starts at the low end. With one number planned it says nothing twice.
export const unitText=({target,...of}:SessionItem)=>({reps:'reps',seconds:'seconds',climbs:'climbs'})[of.unit]+eachSide(of)+(target.low===target.high?'':' · '+rangeText(target));
// "2 × 8–12 · 6 kg", "40 s", "5 each side".
export function briefTarget({target,sets,...of}:SessionItem):string{
 return (sets.length>1?sets.length+' × ':'')+rangeText(target)+(of.unit==='seconds'?' s':of.unit==='climbs'?target.high===1?' climb':' climbs':'')+eachSide(of)+plannedSteps(target,Math.max(1,sets.length))+(target.loadG===null?'':' · '+kilos(target.loadG));
}
// What the end of a workout shows.
export function workoutFigures({items}:Session):Readonly<{exercises:number;sets:number}>{
 const done=items.map(({sets})=>sets.filter(({state})=>state==='done').length).filter(Boolean);
 return {exercises:done.length,sets:done.reduce((sum,count)=>sum+count,0)};
}
export const figureWord=(count:number,one:string)=>plural(count,one).replace(/^\S+ /,'');
// The seven days around a workout, and whether anything was done on each.
export function weekOf(session:Session,sessions:readonly Saved<Session>[]):readonly Readonly<{day:string;done:boolean}>[]{
 const monday=mondayOf(session.date),days=new Set([session,...sessions.map(({data})=>data)].filter(one=>workoutFigures(one).sets>0).map(({date})=>date));
 return DAYS.map((day,i)=>({day,done:days.has(addDays(monday,i))}));
}
