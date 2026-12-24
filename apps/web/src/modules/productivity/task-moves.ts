import {istDate,nextDate,nextDue,parseSeries,ruleOf,seriesFor} from '../../../../../packages/shared-core/recurrence';
import type {Detail} from '../../../../api/src/modules/productivity/handler';
import type {Action} from './client';
export type TaskEdit=Extract<Action,{op:'edit'}>;
// Changing the date of a repeating task restarts its schedule on the new date. That is
// harmless only while every later date stays the same: a daily task, but not one due on
// the 31st that is moved to the 1st. Forty dates cover every rule the planner can store.
export function keepsSchedule(series:string,from:string,to:string):boolean{
 const before=parseSeries(series),after=parseSeries(seriesFor(ruleOf(series),to,{repeat:series,due:from}));
 if(!before||!after)return false;
 let date=istDate(Date.parse(to));
 for(let step=0;step<40;step++){const next=nextDate(before,date);if(next!==nextDate(after,date))return false;if(next===null)return true;date=next;}
 return true;
}
// A repeating task is ticked by moving it to its next date, so the tick is offered only
// when that can be undone exactly. The last date of a series is not: its rule is dropped.
export function canTick({due,repeat}:Readonly<{due:string;repeat?:string}>,now:number):boolean{
 if(!repeat)return true;
 const next=nextDue(repeat,due,now);return next!==null&&keepsSchedule(repeat,next,due);
}
// An edit states every field, so all but the date are sent back as they were. The rule is
// left out, which tells the planner to keep it.
export const withDue=({title,priority,category}:Pick<Detail,'title'|'priority'|'category'>,due:string|null):TaskEdit=>({op:'edit',title,due,priority,category});
