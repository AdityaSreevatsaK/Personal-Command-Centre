// What stands on each side of the workout tile on Wellness: the workout that the week plans, and the one for every day.
// Each side only ever looks at its own workouts, so neither stands for the other.
import {isExtra,type Daily} from '../../../../api/src/modules/health/workout-daily';
import type {PlanContent,Saved,Session,Template} from '../../../../api/src/modules/health/workouts';
import type {Grow} from '../../../../api/src/modules/health/workout-step';
import {extraOn,plannedTemplate} from './workout-model';
import type {SessionKeeper} from './workouts-client';
// `begun` was started here and left before its first set, so only this page knows of it. `none` is a day without one.
export type OpenPart=Readonly<{state:'open';entry:Saved<Session>}|{state:'begun';keeper:SessionKeeper}>;
export type FoundPart=OpenPart|Readonly<{state:'saved';entry:Saved<Session>}|{state:'todo';template:Template}>;
export type TilePart=FoundPart|Readonly<{state:'none'}>;
type Day=Readonly<{plan:PlanContent|null;sessions:readonly Saved<Session>[];today:string;extras:Daily;grows:readonly Grow[]}>;
// `extra` is null when today has no workout for every day, also when the week plans that very one.
export function tileParts({plan,sessions,today,extras,grows}:Day,begun:readonly SessionKeeper[]):Readonly<{home:TilePart;extra:FoundPart|null}>{
 const here=sessions.filter(({data})=>data.date===today),left=begun.filter(({date})=>date===today);
 const side=(every:boolean,template:Template|null):TilePart=>{
  const mine=here.filter(({data})=>isExtra(extras,plan,data)===every),open=mine.filter(({data})=>data.status==='open').at(-1),saved=mine.at(-1);
  if(open)return {state:'open',entry:open};
  const keeper=left.find(({getSnapshot})=>{const {data}=getSnapshot();return data!==null&&isExtra(extras,plan,data)===every;});
  return keeper?{state:'begun',keeper}:saved?{state:'saved',entry:saved}:template?{state:'todo',template}:{state:'none'};
 };
 const extra=side(true,extraOn(plan,extras,today,grows));
 return {home:side(false,plannedTemplate(plan,today,grows)),extra:extra.state==='none'?null:extra};
}
