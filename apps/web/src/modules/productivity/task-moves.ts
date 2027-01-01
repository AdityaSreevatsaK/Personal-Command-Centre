import {istDate,nextDate,nextDue,parseSeries,ruleOf,seriesFor} from '../../../../../packages/shared-core/recurrence';
import type {Detail} from '../../../../api/src/modules/productivity/handler';
import type {Action,FormData} from './client';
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
export const formOf=({title,due,priority,category,repeat}:Detail):FormData=>({title,due,priority,category,...(repeat?{repeat:ruleOf(repeat)}:{})});
// A change that was refused because someone else got there first, and what the planner then held.
export type Clash=Readonly<{id:string;kind:Detail['kind'];found:'newer'|'deleted'|'unread'}>;
// Worded for the moment it is shown. `typing`: what was typed for the item is on the page then. A form can
// close, or its item leave the list, after the refusal.
export function clashText({kind,found}:Clash,typing:boolean):string{
 const name='This '+kind,again=' If your change is still needed, make it again.';
 if(found==='deleted')return name+' was deleted in another tab or device, so nothing was changed.';
 if(found==='unread')return name+' was changed or deleted in another tab or device, so nothing was overwritten.'+(typing?' What you typed is still here, but the newer version couldn’t be read. Refresh before trying again.':again);
 return name+' was changed in another tab or device, so nothing was overwritten. The newer version is shown.'+(typing?' What you typed is still here: check it, then save again.':again);
}
// An edit states every field, so the ones the person left alone take the newer version's
// values. Otherwise saving again would quietly put someone else's change back.
export function rebaseForm(typed:FormData,opened:Detail,newer:Detail):FormData{
 const was=formOf(opened),now=formOf(newer),pick=<T>(mine:T,before:T,latest:T)=>mine===before?latest:mine;
 const repeat=newer.status==='complete'?null:pick(typed.repeat??null,was.repeat??null,now.repeat??null);
 return {title:pick(typed.title,was.title,now.title),due:pick(typed.due,was.due,now.due),priority:pick(typed.priority,was.priority,now.priority),category:pick(typed.category,was.category,now.category),...(repeat?{repeat}:{})};
}
// An edit states every field, so all but the date are sent back as they were. The rule is
// left out, which tells the planner to keep it.
export const withDue=({title,priority,category}:Pick<Detail,'title'|'priority'|'category'>,due:string|null):TaskEdit=>({op:'edit',title,due,priority,category});
