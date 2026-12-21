// Shared descriptive operation IDs, canonical paths and runtime wire contract.
// Existing REST paths remain supported. No alias adds new authority.
import {isUtcInstant} from './contracts';
export const workspaceOperations=Object.freeze({
 getPreferences:{method:'GET',path:'/api/v1/preferences'},
 updatePreferences:{method:'PATCH',path:'/api/v1/preferences'},
 getDailyOverview:{method:'GET',path:'/api/v1/automation/getDailyOverview'},
 getSessionScope:{method:'GET',path:'/api/v1/me'},
 getTasks:{method:'GET',path:'/api/v1/tasks'},
 getGoals:{method:'GET',path:'/api/v1/goals'}
} as const);
export type DailyOverviewItem=Readonly<{id:string;kind:'task'|'goal';title:string;due:string|null;priority:'low'|'normal'|'high'}>;
export type DailyOverview=Readonly<{mode:'daily-overview-v1';observedAt:string;overdue:number;dueToday:number;upcomingCount:number;highPriorityCount:number;priorities:readonly DailyOverviewItem[];upcoming:readonly DailyOverviewItem[]}>;
export function indiaDateKey(ms:number){return new Date(ms+330*60000).toISOString().slice(0,10);}
const exact=(value:unknown,keys:readonly string[]):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const count=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=400;
function decodeItems(value:unknown):readonly DailyOverviewItem[]|null{
 if(!Array.isArray(value)||value.length>5)return null;
 const items:DailyOverviewItem[]=[];const seen=new Set<string>();
 for(const row of value){
  if(!exact(row,['id','kind','title','due','priority'])||typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(row.id)||(row.kind!=='task'&&row.kind!=='goal')||typeof row.title!=='string'||!row.title.trim()||row.title.length>200||/[\x00-\x1f\x7f]/.test(row.title)||(row.due!==null&&!isUtcInstant(row.due))||!['low','normal','high'].some(priority=>priority===row.priority))return null;
  const key=row.kind+':'+row.id;if(seen.has(key))return null;seen.add(key);
  items.push(Object.freeze({id:row.id,kind:row.kind,title:row.title,due:row.due,priority:row.priority as DailyOverviewItem['priority']}));
 }
 return Object.freeze(items);
}
export function decodeDailyOverview(value:unknown):DailyOverview|null{
 if(!exact(value,['mode','observedAt','overdue','dueToday','upcomingCount','highPriorityCount','priorities','upcoming'])||value.mode!=='daily-overview-v1'||!isUtcInstant(value.observedAt)||!count(value.overdue)||!count(value.dueToday)||!count(value.upcomingCount)||!count(value.highPriorityCount)||value.overdue+value.dueToday+value.upcomingCount>400)return null;
 const priorities=decodeItems(value.priorities),upcoming=decodeItems(value.upcoming);if(!priorities||!upcoming||upcoming.length!==Math.min(5,value.upcomingCount))return null;
 const now=Date.parse(value.observedAt),today=indiaDateKey(now),week=indiaDateKey(now+7*86400000);
 if(priorities.length>Math.min(5,value.overdue+value.dueToday+value.highPriorityCount)||priorities.some(row=>row.priority!=='high'&&(row.due===null||indiaDateKey(Date.parse(row.due))>today))||upcoming.some(row=>row.due===null||indiaDateKey(Date.parse(row.due))<=today||indiaDateKey(Date.parse(row.due))>week))return null;
 return Object.freeze({mode:value.mode,observedAt:value.observedAt,overdue:value.overdue,dueToday:value.dueToday,upcomingCount:value.upcomingCount,highPriorityCount:value.highPriorityCount,priorities,upcoming});
}
