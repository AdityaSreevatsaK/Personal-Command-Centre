import {isUtcInstant, occurrenceKey, type ErrorCode, type Page} from '../../../../packages/shared-core/contracts';
import type {Notification} from './transitions';
// Trusted resolver (S02/S01) supplies current verified owner session and scoped recipient.
// Never derive this binding from browser JSON. Port rechecks actual session/authority/retention atomically.
export type InboxBinding=Readonly<{ownerScope:string;recipientScope:string;sessionId:string;authorityEpoch:number;recoveryEpoch:number;expiresAtMs:number}>;
export type InboxItem=Readonly<{id:string;revision:number;category:'task'|'goal';scheduledForUtc:string;readAt:string|null;safeTitle:string}>;
export type ReadReceipt=Readonly<{id:string;revision:number;readAt:string}>;
export type ReadCommand=Readonly<{id:string;expectedRevision:number;key:string}>;
export type InboxResult<T>={ok:true;data:T}|{ok:false;code:ErrorCode};
export interface InboxStore {
 // Bounded indexed scope-filtered primary read, current live authority and target retention.
 list(binding:InboxBinding,cursor:string|null,limit:number,nowMs:number):Promise<Page<Notification>|null>;
 // Atomic exact receipt lookup (owner/recipient/operation/key + command) before CAS, current authority,
 // retained in-app delivered target, exact revision, monotonic readAt (no overwrite), mutation epoch,
 // immutable receipt. Return retained receipt on same command only. Ambiguous outcome unavailable.
 markRead(binding:InboxBinding,command:ReadCommand,nowMs:number):Promise<InboxResult<ReadReceipt>>;
 // Read-only exact retained receipt reconciliation, never a replay/no-effect inference.
 reconcile(binding:InboxBinding,command:ReadCommand,nowMs:number):Promise<ReadReceipt|null>;
}
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!/[^A-Za-z0-9_-]/.test(v);
const int=(x:unknown,min=1):x is number=>Number.isSafeInteger(x)&&typeof x==='number'&&x>=min;
const valid=(b:InboxBinding,t:number)=>opaque(b.ownerScope)&&opaque(b.recipientScope)&&opaque(b.sessionId)&&int(b.authorityEpoch)&&int(b.recoveryEpoch)&&int(t,0)&&int(b.expiresAtMs)&&b.expiresAtMs>t;
const validCommand=(c:ReadCommand)=>opaque(c.id)&&opaque(c.key)&&int(c.expectedRevision)&&c.expectedRevision<Number.MAX_SAFE_INTEGER;
const failure=(code:ErrorCode):InboxResult<never>=>({ok:false,code});
function item(n:Notification,b:InboxBinding):InboxItem {
 const i=n.identity;if(n.ownerScope!==b.ownerScope||n.recipientScope!==b.recipientScope||i.ownerScope!==b.ownerScope||i.recipientScope!==b.recipientScope||n.recordKey!==occurrenceKey(i)||n.state!=='delivered'||n.intent||n.lease!==null||i.channel!=='in_app'||i.domain!=='productivity'||(i.type!=='task'&&i.type!=='goal')||i.ruleId!==i.type+'.due'||!opaque(n.receiptId)||!int(n.revision)||!isUtcInstant(n.scheduledForUtc)||(n.readAt!==null&&!isUtcInstant(n.readAt)))throw Error('invalid row');
 // Generic title, never private task contents or internal keys.
 return {id:n.receiptId,revision:n.revision,category:i.type,scheduledForUtc:n.scheduledForUtc,readAt:n.readAt,safeTitle:i.type==='task'?'Task reminder':'Goal reminder'};
}
const validReceipt=(r:ReadReceipt,c:ReadCommand)=>r.id===c.id&&(r.revision===c.expectedRevision||r.revision===c.expectedRevision+1)&&isUtcInstant(r.readAt);
export function createInboxService(store:InboxStore,clock:()=>number){return {
 async list(binding:InboxBinding,cursor:string|null=null,limit=25):Promise<InboxResult<Page<InboxItem>>>{try{const b=structuredClone(binding),now=clock();if(!valid(b,now))return failure('UNAUTHENTICATED');if((cursor!==null&&!opaque(cursor))||!int(limit)||limit>100)return failure('INVALID_INPUT');const p=await store.list(b,cursor,limit,now);const after=clock();if(!p||after<now||!valid(b,after)||!Array.isArray(p.items)||p.items.length>limit||(p.nextCursor!==null&&!opaque(p.nextCursor)))return failure('UNAVAILABLE');const items=p.items.map(n=>item(n,b));if(new Set(items.map(x=>x.id)).size!==items.length)return failure('UNAVAILABLE');return {ok:true,data:{items,nextCursor:p.nextCursor}};}catch{return failure('UNAVAILABLE');}},
 async markRead(binding:InboxBinding,command:ReadCommand):Promise<InboxResult<ReadReceipt>>{try{const b=structuredClone(binding),c=structuredClone(command),now=clock();if(!valid(b,now))return failure('UNAUTHENTICATED');if(!validCommand(c))return failure('INVALID_INPUT');const r=await store.markRead(b,c,now);const after=clock();if(after<now||!valid(b,after))return failure('UNAVAILABLE');return r.ok?(validReceipt(r.data,c)?r:failure('UNAVAILABLE')):r;}catch{return failure('UNAVAILABLE');}},
 async reconcile(binding:InboxBinding,command:ReadCommand):Promise<InboxResult<ReadReceipt>>{try{const b=structuredClone(binding),c=structuredClone(command),now=clock();if(!valid(b,now))return failure('UNAUTHENTICATED');if(!validCommand(c))return failure('INVALID_INPUT');const r=await store.reconcile(b,c,now);const after=clock();return r&&after>=now&&valid(b,after)&&validReceipt(r,c)?{ok:true,data:r}:failure('UNAVAILABLE');}catch{return failure('UNAVAILABLE');}}
};}
