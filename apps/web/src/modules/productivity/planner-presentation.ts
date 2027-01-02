import {PLANNER_LIMIT} from '../../../../../packages/shared-core/planner-limit';
const ZONE='Asia/Kolkata';
const date=new Intl.DateTimeFormat('en-GB',{timeZone:ZONE,day:'numeric',month:'short',year:'numeric'});
const month=new Intl.DateTimeFormat('en-GB',{timeZone:ZONE,month:'long',year:'numeric'});
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h12'});
// Date-only convention already chosen by the compact planner, not a migration.
// The original UTC value is always retained for storage and comparisons.
export function isDateOnlyDeadline(value:string):boolean{return /^\d{4}-\d{2}-\d{2}T18:29:59\.999Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;}
export function formatPlannerTime(value:string|number):string{
 const parts=clock.formatToParts(typeof value==='string'?Date.parse(value):value);
 const hour=parts.find(p=>p.type==='hour')?.value,minute=parts.find(p=>p.type==='minute')?.value,period=parts.find(p=>p.type==='dayPeriod')?.value.toUpperCase();
 if(!hour||!minute||(period!=='AM'&&period!=='PM'))throw Error('PLANNER_TIME_UNAVAILABLE');
 return hour+':'+minute+' '+period+' IST';
}
export function formatPlannerInstant(value:string):string{return date.format(new Date(value))+', '+formatPlannerTime(value);}
export function formatPlannerDeadline(value:string):string{return isDateOnlyDeadline(value)?date.format(new Date(value))+' IST':formatPlannerInstant(value);}
// Rows in order of date, one group for each month in India, then the rows without a date.
export type MonthGroup<T>=Readonly<{month:string|null;rows:readonly T[]}>;
export function groupByMonth<T extends Readonly<{due:string|null}>>(items:readonly T[]):readonly MonthGroup<T>[]{
 const groups:{month:string|null;rows:T[]}[]=[];
 for(const item of [...items].sort((a,b)=>a.due===b.due?0:a.due===null?1:b.due===null?-1:a.due<b.due?-1:1)){
  const label=item.due===null?null:month.format(new Date(item.due)),last=groups.at(-1);
  if(last&&last.month===label)last.rows.push(item);else groups.push({month:label,rows:[item]});
 }
 return groups;
}
const statuses={open:'Open',complete:'Complete'} as const;
const priorities={low:'Low',normal:'Normal',high:'High'} as const;
export function formatPlannerStatus(value:keyof typeof statuses):string{return statuses[value];}
// Trying again cannot help here, so this says what does.
// The server counts tasks stored as goals apart, so deleting one of those makes no room for a new task.
export const plannerFull=(kind:'task'|'goal',saved='Nothing was saved.',start='Your planner is full')=>kind==='task'
 ?`${start}: it can hold ${PLANNER_LIMIT} tasks, completed ones included. ${saved} Delete a task you no longer need, then try again. Tasks that began as goals are counted apart, so deleting one of those makes no room.`
 :`${start}: it can hold ${PLANNER_LIMIT} tasks that began as goals, completed ones included. ${saved} Delete one of those, then try again.`;
export function formatPlannerPriority(value:keyof typeof priorities):string{return priorities[value];}
