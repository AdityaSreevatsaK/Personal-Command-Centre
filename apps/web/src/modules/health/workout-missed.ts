// The workout that today asks for. On the day of a light workout that is the one that was missed earlier in the week, if
// there is one. It is worked out each time and never stored, so the plan and the missed day stay as they are. Pure functions.
import {mondayOf,plannedOn,sessionResult,type PlanContent,type Saved,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import {isExtra,type Daily} from '../../../../api/src/modules/health/workout-daily';
import type {Grow} from '../../../../api/src/modules/health/workout-step';
import {DAYS,longDate,plannedTemplate,templateOn} from './workout-model';
import {addDays} from './wellness-series';
type Known=Readonly<{plan:PlanContent|null;sessions:readonly Saved<Session>[];today:string;extras:Daily}>;
// `from` is the missed day, and `light` the workout that the plan has for today.
export type Moved=Readonly<{from:string;light:Template}>;
export type Due=Readonly<{template:Template|null;moved:Moved|null}>;
// The latest workout of this week that was missed and not made up. A day before the plan is unknown and so never missed,
// and light workouts are not moved: `steady`, which the build-up leaves alone, is what the plan says about being light.
function missedBefore({plan,sessions,today,extras}:Known):Readonly<{template:Template;from:string}>|null{
 if(!plan)return null;
 const monday=mondayOf(today),week=DAYS.map((_,at)=>{const day=addDays(monday,at),planned=plannedOn(plan,day);return {day,id:planned?.kind==='workout'?planned.templateId:null};});
 const did=sessions.map(({data})=>data).filter(session=>session.date>=monday&&session.date<=today&&!isExtra(extras,plan,session)&&sessionResult(session)!=='none');
 // The workout of another day of this week, done on this one, only changes their order. Any other workout took the place of the planned one.
 const moves=(session:Session)=>week.some(({id})=>id!==null&&id===session.templateId);
 const days=week.filter(({day,id})=>id!==null&&day<today),missed=days.filter(({day,id})=>!did.some(session=>session.date===day&&(session.templateId===id||!moves(session))));
 // A workout that the week plans twice is made up once for each time that it was done on a day of something else.
 const madeUp=(id:string|null)=>did.filter(session=>session.templateId===id).length-days.filter(x=>x.id===id&&did.some(session=>session.date===x.day&&session.templateId===id)).length;
 const open=missed.filter(({day,id})=>missed.filter(x=>x.id===id&&x.day<day).length>=madeUp(id));
 for(const {day,id} of open.reverse()){
  const template=plan.templates.find(x=>x.id===id);
  // The workout for every day stands on today already.
  if(template&&!template.steady&&template.lines.length&&!isExtra(extras,plan,{templateId:template.id,date:today}))return {template,from:day};
 }
 return null;
}
// What was started or done today counts before this, as with every planned workout.
export function dueToday({plan,grows,today,...known}:Known&Readonly<{grows:readonly Grow[]}>):Due{
 const light=plannedTemplate(plan,today,grows),missed=light?.steady?missedBefore({plan,today,...known}):null;
 return light&&missed?{template:templateOn(plan!,missed.template,today,grows),moved:{from:missed.from,light}}:{template:light,moved:null};
}
export const movedText=({from}:Moved)=>'Moved from '+longDate(from).split(' ')[0];
export const insteadText=({light}:Moved)=>'Do '+light.name+' instead';
