import {DAILY_PRIORITIES_HORIZON} from '../../../../../packages/shared-core/daily-overview';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {clockLabel} from '../workspace/sky-model';
import {istNow,readDate} from './date-reader';
import type {FormData} from './client';
import {splitPlannerDue} from './planner-fields';
import {quickAddCommand} from './quick-add';
// What the person said about the date words: taken off, or an unsure one put on.
export type DateChoice=Readonly<{refused:string|null;accepted:string|null}>;
export const NO_CHOICE:DateChoice=Object.freeze({refused:null,accepted:null});
export type TaskDate=Readonly<{date:string;minute:number|null}>;
// A typed task as it would be saved. `when` is the date in use and `offer` one that is only suggested.
export type TypedTask=Readonly<{title:string;when:TaskDate|null;offer:TaskDate|null;phrase:string;note:string|null}>;
// `now` is the moment the text was typed, so "in 30 minutes" keeps the time that was shown.
export function typedTask(text:string,choice:DateChoice,now:number):TypedTask{
 const typed=text.trim(),{title,date,minute,sure,phrase,note}=readDate(typed,istNow(now));
 if(date===null)return {title:typed,when:null,offer:null,phrase,note};
 const read={date,minute};
 return (sure?choice.refused!==phrase:choice.accepted===phrase)?{title,when:read,offer:null,phrase,note}:{title:typed,when:null,offer:read,phrase,note:null};
}
// A choice about a date lasts only while the words it was about are still typed.
export function keepChoice(choice:DateChoice,text:string,now:number):DateChoice{
 const {phrase}=readDate(text,istNow(now));
 return phrase!==''&&(phrase===choice.refused||phrase===choice.accepted)?choice:NO_CHOICE;
}
const time=(minute:number)=>String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
// The planner's own title and date rules. Null when nothing may be sent, which includes
// a day or time that has passed since it was read.
export function typedTaskCommand({title,when}:TypedTask,now:number):FormData|null{
 if(!when)return quickAddCommand(title,'none','',now);
 const today=istNow(now);
 if(when.date===today.date&&when.minute!==null&&when.minute<=today.minute)return null;
 return quickAddCommand(title,'pick',when.date,now,when.minute===null?null:time(when.minute));
}
const format=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
// "Fri 25 Dec, 5:00 pm", with the year only when it is not the current one.
export function taskDateText({date,minute}:TaskDate,now:number):string{
 const parts=format.formatToParts(new Date(date+'T00:00:00Z')),part=(type:string)=>parts.find(p=>p.type===type)?.value??'';
 return part('weekday')+' '+part('day')+' '+part('month').slice(0,3)+(date.slice(0,4)===istNow(now).date.slice(0,4)?'':' '+date.slice(0,4))+(minute===null?'':', '+clockLabel(minute));
}
// The other way round: when a saved task is due.
export function taskDate(due:string|null):TaskDate|null{
 const when=splitPlannerDue(due);
 return when&&{date:when.date,minute:when.time===null?null:Number(when.time.slice(0,2))*60+Number(when.time.slice(3))};
}
// Said once it is saved, with the homepage tab it went to. A task without a date never reaches the homepage.
// While the day is `closed` there is no Today tab, only a line that says what is still open from today.
export function addedMessage({title,due}:FormData,now:number,closed=false):string{
 const when=taskDate(due);
 if(!when)return 'Added “'+plainTitle(title)+'” to your planner only. It has no date, so it isn’t on the homepage.';
 const days=(Date.parse(when.date)-Date.parse(istNow(now).date))/86400000,tab=days===0?'Today':days===1?'Tomorrow':days>1&&days<=DAILY_PRIORITIES_HORIZON?'Next 7 days':null;
 return 'Added “'+plainTitle(title)+'”, due '+taskDateText(when,now)+'.'+(days===0&&closed?' Your day is closed, so the homepage counts it as still open from today.':tab?' It is under '+tab+' on the homepage.':'');
}
