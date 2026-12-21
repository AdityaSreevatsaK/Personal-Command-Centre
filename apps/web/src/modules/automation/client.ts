import {isUtcInstant,type Page} from '../../../../../packages/shared-core/contracts';
import type {InboxItem,ReadCommand,ReadReceipt} from '../../../../api/src/jobs/inbox';
export type Admission = {status:'ready'}|{status:'unavailable'}|{status:'unresolved';command:ReadCommand};
// S01's authenticated durable admission/receipt adapter must own command capture across reloads.
// No local key generation, synthetic success, replay or refresh-as-reconciliation here.
export interface AdmittedReadPort {
 status():Promise<Admission>;
 markRead(id:string,revision:number):Promise<ReadReceipt>;
 reconcile():Promise<ReadReceipt|null>;
}
export type DueReminder=Readonly<{id:string;category:'task'|'goal';title:string;due:string;state:'due'|'overdue'}>;
export type DueReminderView=Readonly<{mode:'derived-due-v1';observedAt:string;total:number;items:readonly DueReminder[]}>;
export type AutomationPage=Page<InboxItem>&{derived?:DueReminderView};
export interface AutomationClient extends AdmittedReadPort {list(cursor:string|null,signal:AbortSignal):Promise<AutomationPage>}
function decodeDue(v:unknown):DueReminderView|null{
 const p=v as DueReminderView;if(!p||typeof p!=='object'||Object.keys(p).length!==4||p.mode!=='derived-due-v1'||!isUtcInstant(p.observedAt)||!Number.isSafeInteger(p.total)||p.total<0||p.total>400||!Array.isArray(p.items)||p.items.length!==Math.min(p.total,25))return null;
 const day=new Date(Date.parse(p.observedAt)+330*60000).toISOString().slice(0,10),seen=new Set<string>();
 for(const x of p.items){if(!x||typeof x!=='object'||Object.keys(x).length!==5||!opaque(x.id)||(x.category!=='task'&&x.category!=='goal')||typeof x.title!=='string'||x.title.trim().length===0||x.title.length>200||/[\x00-\x1f\x7f]/.test(x.title)||!isUtcInstant(x.due)||new Date(Date.parse(x.due)+330*60000).toISOString().slice(0,10)>day||x.state!==(Date.parse(x.due)<Date.parse(p.observedAt)?'overdue':'due')||seen.has(x.category+':'+x.id))return null;seen.add(x.category+':'+x.id);}
 return {mode:p.mode,observedAt:p.observedAt,total:p.total,items:p.items.map(x=>({id:x.id,category:x.category,title:x.title,due:x.due,state:x.state}))};
}
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!/[^A-Za-z0-9_-]/.test(v);
function validItem(x:unknown):x is InboxItem {if(!x||typeof x!=='object')return false;const n=x as InboxItem;return opaque(n.id)&&Number.isSafeInteger(n.revision)&&n.revision>0&&(n.category==='task'||n.category==='goal')&&n.safeTitle===(n.category==='task'?'Task reminder':'Goal reminder')&&isUtcInstant(n.scheduledForUtc)&&(n.readAt===null||isUtcInstant(n.readAt));}
const validCommand=(c:ReadCommand)=>opaque(c.id)&&opaque(c.key)&&Number.isSafeInteger(c.expectedRevision)&&c.expectedRevision>0&&c.expectedRevision<Number.MAX_SAFE_INTEGER;
const validReceipt=(r:ReadReceipt|null,id:string,revision:number):r is ReadReceipt=>!!r&&r.id===id&&(r.revision===revision||r.revision===revision+1)&&isUtcInstant(r.readAt);
/** Proposed same-origin read route, not mounted until S01 registers authenticated transport.
 * Mutations require the centrally admitted port; never use a bare fetch fallback. */
export function createAutomationClient(admitted:AdmittedReadPort,transport:typeof fetch):AutomationClient {
 return {async status(){const s=await admitted.status();if(s.status==='ready'||s.status==='unavailable')return {status:s.status};if(s.status==='unresolved'&&validCommand(s.command))return {status:'unresolved',command:{...s.command}};return {status:'unavailable'};},async markRead(id,revision){if(!opaque(id)||!Number.isSafeInteger(revision)||revision<1||revision>=Number.MAX_SAFE_INTEGER)throw Error('INVALID_INPUT');const r=await admitted.markRead(id,revision);if(!validReceipt(r,id,revision))throw Error('UNAVAILABLE');return {id:r.id,revision:r.revision,readAt:r.readAt};},async reconcile(){const s=await admitted.status();if(s.status!=='unresolved'||!validCommand(s.command))return null;const c={...s.command},r=await admitted.reconcile();return validReceipt(r,c.id,c.expectedRevision)?{id:r.id,revision:r.revision,readAt:r.readAt}:null;},async list(cursor,signal){
  if(cursor!==null&&!opaque(cursor))throw Error('INVALID_INPUT');
  const r=await transport('/api/v1/notifications?limit=25'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal});
  if(!r.ok)throw Error('UNAVAILABLE');const body=await r.json();const p=body?.data;
  if(body?.ok===true&&p?.mode==='derived-due-v1'){const derived=decodeDue(p);if(cursor!==null||!derived)throw Error('UNAVAILABLE');return {items:[],nextCursor:null,derived};}
  if(body?.ok!==true||!p||!Array.isArray(p.items)||p.items.length>25||!p.items.every(validItem)||(p.nextCursor!==null&&!opaque(p.nextCursor))||new Set(p.items.map((x:InboxItem)=>x.id)).size!==p.items.length)throw Error('UNAVAILABLE');return {items:p.items.map((x:InboxItem)=>({id:x.id,revision:x.revision,category:x.category,scheduledForUtc:x.scheduledForUtc,readAt:x.readAt,safeTitle:x.safeTitle})),nextCursor:p.nextCursor};
 }};
}
