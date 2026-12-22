const ZONE='Asia/Kolkata';
const date=new Intl.DateTimeFormat('en-GB',{timeZone:ZONE,day:'numeric',month:'short',year:'numeric'});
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
const statuses={open:'Open',complete:'Complete'} as const;
const priorities={low:'Low',normal:'Normal',high:'High'} as const;
export function formatPlannerStatus(value:keyof typeof statuses):string{return statuses[value];}
export function formatPlannerPriority(value:keyof typeof priorities):string{return priorities[value];}
