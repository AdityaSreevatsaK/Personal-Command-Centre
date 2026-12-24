import {failureReason,staleNotice,type Reading} from './resilient-read';
type Group<T>=Readonly<{total:number;items:readonly T[]}>;
// One plain sentence for the banner. Null data stays null: totals are never assumed.
export function prioritySentence(data:Readonly<{overdue:Readonly<{total:number}>;today:Readonly<{total:number}>}>|null):string|null{
 if(data===null)return null;
 const today=data.today.total,overdue=data.overdue.total;
 if(today===0)return overdue===0?'Nothing due today.':overdue+' overdue, nothing else due today.';
 return today+' due today'+(overdue===0?'.':' and '+overdue+' overdue.');
}
type Totals=NonNullable<Parameters<typeof prioritySentence>[0]>;
// The banner line and the card's status line. A routine check is silent: the banner
// stays empty until the first answer, and a held value reads as normal. `troubled`
// means updating has failed, or is taking long after a failure, and must be said.
export function plannerLines({data,pending,failure}:Reading<Totals>,{expired,troubled,asOf}:Readonly<{expired:boolean;troubled:boolean;asOf:string}>):Readonly<{banner:string;card:string;stale:boolean}>{
 const sentence=expired?null:prioritySentence(data);
 if(sentence===null){
  if(pending&&!troubled)return {banner:'',card:'Checking your planner…',stale:false};
  const text=pending?'Still trying to reach your planner…':expired&&!failure?'Today has changed. Refresh to check current deadlines.':'Your planner summary couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.';
  return {banner:text,card:text,stale:false};
 }
 const notice=troubled?staleNotice({data,pending,failure},asOf):null;
 return {banner:notice===null?sentence:sentence+' (as of '+asOf+')',card:notice??'Open tasks and goals · As of '+asOf,stale:notice!==null};
}
// Input is the already verified bounded overview response, not a new read.
export function todayPrioritySummary<T>(data:Readonly<{overdue:Group<T>;today:Group<T>}>|null){
 if(data===null)return null;
 const items=[...data.overdue.items,...data.today.items].slice(0,5);
 return {overdue:data.overdue.total,today:data.today.total,items,hidden:data.overdue.total+data.today.total-items.length};
}
