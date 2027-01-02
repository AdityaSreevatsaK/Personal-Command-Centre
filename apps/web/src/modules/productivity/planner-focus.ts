import {classifyDeadline,indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import {istDate,nextDate,parseSeries} from '../../../../../packages/shared-core/recurrence';
import type {Kind} from '../../../../api/src/modules/productivity/domain';
import type {Detail} from '../../../../api/src/modules/productivity/handler';
import type {RouteFocus} from '../workspace/workspace-navigation';
import type {ProductivityClient} from './client';
export type PlannerFocus=Extract<RouteFocus,{view:'today'|'day'|'task'|'goal'}>;
type Row=Pick<Detail,'id'|'kind'|'status'|'due'|'repeat'>;
export type PlanScope=Readonly<{view:'today'}|{view:'day';date:string}|{view:'item'}>;
// `upcoming` lists open tasks whose later repeat falls on the shown day.
export type FocusedPlan<T>=Readonly<{scope:PlanScope;rows:readonly T[];upcoming:readonly T[];target:string|null;missing:boolean}>;
// Only dates after both today and the current occurrence, as completing it would.
export function repeatsOn(item:Readonly<{due:string|null;repeat?:string}>,date:string,now:number):boolean{
 const series=parseSeries(item.repeat);
 if(!series||item.due===null)return false;
 return date>istDate(now)&&date>istDate(Date.parse(item.due))&&nextDate(series,istDate(Date.parse(date+'T00:00:00.000Z')-86400000))===date;
}
// The list around the focus: an item brings the open work it belongs with, today's
// or its due date's, and stands alone when it is finished or undated. `held` keeps
// that choice while the view stays open, so completing the item leaves the list.
export function focusPlan<T extends Row>(items:readonly T[],focus:PlannerFocus,now:number,held:PlanScope|null=null):FocusedPlan<T>{
 const item=focus.view==='task'||focus.view==='goal'?items.find(x=>x.kind===focus.view&&x.id===focus.id):undefined;
 const todays=(due:string)=>{const bucket=classifyDeadline(due,now);return bucket==='overdue'||bucket==='today';};
 const scope:PlanScope=held??(focus.view==='today'||focus.view==='day'?focus:!item||item.status!=='open'||item.due===null?{view:'item'}:todays(item.due)?{view:'today'}:{view:'day',date:indiaDateKey(Date.parse(item.due))});
 const listed=(x:T)=>x===item||x.status==='open'&&x.due!==null&&(scope.view==='today'?todays(x.due):scope.view==='day'&&indiaDateKey(Date.parse(x.due))===scope.date);
 const rows=items.filter(listed).sort((a,b)=>(a.due??'').localeCompare(b.due??''));
 const upcoming=scope.view==='day'?items.filter(x=>x.status==='open'&&!rows.includes(x)&&repeatsOn(x,scope.date,now)):[];
 return {scope,rows,upcoming,target:item?.id??null,missing:(focus.view==='task'||focus.view==='goal')&&!item};
}
// A page of the list is a page of each kind, put together, so that no stored goal stands behind many pages of
// tasks. A place names where each kind goes on. One that has no more pages is not in it.
export type PlannerPlace=Readonly<Partial<Record<Kind,string|null>>>;
export const FIRST_PAGE:PlannerPlace=Object.freeze({task:null,goal:null});
export const byId=(a:Pick<Detail,'id'>,b:Pick<Detail,'id'>)=>a.id<b.id?-1:a.id>b.id?1:0;
export async function loadPage(client:Pick<ProductivityClient,'list'>,place:PlannerPlace,signal:AbortSignal):Promise<Readonly<{items:readonly Detail[];next:PlannerPlace|null}>>{
 const kinds=(['task','goal'] as const).filter(kind=>place[kind]!==undefined),pages=await Promise.all(kinds.map(kind=>client.list(kind,place[kind]??null,signal)));
 const more=kinds.flatMap((kind,index)=>{const cursor=pages[index]!.nextCursor;return cursor===null?[]:[[kind,cursor] as const];});
 return {items:pages.flatMap(page=>page.items).sort(byId),next:more.length?Object.fromEntries(more):null};
}
// Both kinds, every page: the server holds at most 400 records of a kind, in pages of 25.
const PAGES=16;
export async function loadFocused(client:Pick<ProductivityClient,'list'>,signal:AbortSignal):Promise<Readonly<{items:readonly Detail[];complete:boolean}>>{
 const items:Detail[]=[];let complete=true;
 for(const kind of ['task','goal'] as readonly Kind[]){
  let cursor:string|null=null,pages=0;
  do{const page:Awaited<ReturnType<ProductivityClient['list']>>=await client.list(kind,cursor,signal);items.push(...page.items);cursor=page.nextCursor;pages++;}while(cursor!==null&&pages<PAGES&&!signal.aborted);
  if(cursor!==null)complete=false;
 }
 return {items,complete};
}
