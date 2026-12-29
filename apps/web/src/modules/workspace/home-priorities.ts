import {indiaDateKey,type DailyPriorities} from '../../../../../packages/shared-core/daily-overview';
import {failureReason,staleNotice,type Reading} from './resilient-read';
// One plain sentence for the banner. Null data stays null: totals are never assumed.
// An item due earlier today is still today's; only one from an earlier day is carried over.
export function prioritySentence(data:Readonly<{overdue:Readonly<{total:number}>;today:Readonly<{total:number}>;carried?:number}>|null):string|null{
 if(data===null)return null;
 const carried=data.carried??data.overdue.total,today=data.today.total+data.overdue.total-carried;
 if(today===0)return carried===0?'Nothing due today.':carried+' carried over, nothing else due today.';
 return today+' due today'+(carried===0?'.':' and '+carried+' carried over.');
}
// `askedAt`: when this page asked for the summary, by this computer's clock.
export type HomeSummary=DailyPriorities&Readonly<{askedAt?:number}>;
type Dated=Readonly<Pick<HomeSummary,'observedAt'|'askedAt'>>;
// An answer to a question asked today is today's, also when the clocks of server and computer name different days.
// A clock that is wrong can therefore never make the page ask again and again.
export function isOfToday({observedAt,askedAt}:Dated,now:number):boolean{
 const today=indiaDateKey(now);return indiaDateKey(Date.parse(observedAt))===today||askedAt!==undefined&&indiaDateKey(askedAt)===today;
}
// After midnight an open page asks once for the new day (`asked` is the last day it asked for), a few seconds
// late: the server's clock must have passed midnight too, and open pages should not all ask at the same moment.
const TURN_AFTER=2000,TURN_SPREAD=8000,LATEST_CLOCK=60000;
export function dayTurn(summary:Dated|null,asked:string,now:number,spread:number):Readonly<{expired:boolean;turning:boolean;wait:number}>{
 const expired=summary!==null&&!isOfToday(summary,now),today=indiaDateKey(now),midnight=Date.parse(today+'T00:00:00+05:30');
 const ahead=summary?.askedAt===undefined?0:summary.askedAt-Date.parse(summary.observedAt);
 return {expired,turning:expired&&asked!==today,wait:Math.max(0,midnight+TURN_AFTER+spread*TURN_SPREAD+Math.min(Math.max(ahead,0),LATEST_CLOCK)-now)};
}
type Totals=NonNullable<Parameters<typeof prioritySentence>[0]>;
// The banner line and the card's status line. A routine check is silent: the banner
// and the card stay empty until the first answer, and a held value reads as normal. `troubled`
// means updating has failed, or is taking long after a failure, and must be said.
export function plannerLines({data,pending,failure}:Reading<Totals>,{expired,troubled,asOf}:Readonly<{expired:boolean;troubled:boolean;asOf:string}>):Readonly<{banner:string;card:string;stale:boolean}>{
 const sentence=expired?null:prioritySentence(data);
 if(sentence===null){
  if(pending&&!troubled)return {banner:'',card:'',stale:false};
  const text=pending?'Still trying to reach your planner…':'Your planner summary couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.';
  return {banner:text,card:text,stale:false};
 }
 const notice=troubled?staleNotice({data,pending,failure},asOf):null;
 return {banner:notice===null?sentence:sentence+' (as of '+asOf+')',card:notice??'Open tasks and goals · As of '+asOf,stale:notice!==null};
}
