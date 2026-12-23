import {classifyDeadline,indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import type {Kind} from '../../../../api/src/modules/productivity/domain';
import type {Detail} from '../../../../api/src/modules/productivity/handler';
import type {RouteFocus} from '../workspace/workspace-navigation';
import type {ProductivityClient} from './client';
export type PlannerFocus=Exclude<RouteFocus,{view:'desk'}>;
type Row=Pick<Detail,'id'|'kind'|'status'|'due'>;
export type FocusedPlan<T>=Readonly<{scope:Readonly<{view:'today'}|{view:'day';date:string}|{view:'item'}>;rows:readonly T[];target:string|null;missing:boolean}>;
// The list around the focus: an item brings the open work it belongs with, today's
// or its due date's, and stands alone when it is finished or undated.
export function focusPlan<T extends Row>(items:readonly T[],focus:PlannerFocus,now:number):FocusedPlan<T>{
 const item=focus.view==='task'||focus.view==='goal'?items.find(x=>x.kind===focus.view&&x.id===focus.id):undefined;
 const todays=(due:string)=>{const bucket=classifyDeadline(due,now);return bucket==='overdue'||bucket==='today';};
 const scope:FocusedPlan<T>['scope']=focus.view==='today'||focus.view==='day'?focus:!item||item.status!=='open'||item.due===null?{view:'item'}:todays(item.due)?{view:'today'}:{view:'day',date:indiaDateKey(Date.parse(item.due))};
 const listed=(x:T)=>x===item||x.status==='open'&&x.due!==null&&(scope.view==='today'?todays(x.due):scope.view==='day'&&indiaDateKey(Date.parse(x.due))===scope.date);
 const rows=items.filter(listed).sort((a,b)=>(a.due??'').localeCompare(b.due??''));
 return {scope,rows,target:item?.id??null,missing:(focus.view==='task'||focus.view==='goal')&&!item};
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
