// The text of a stored task or goal: title, category, milestones and repeat pattern.
// Once the owner applies the optional migration 0019 it is stored only as ciphertext.
// Dates, priority, status, ids and times stay readable to the server.
import type {Item} from '../modules/productivity/domain';
import type {PrivateRecordBox,PrivateRecordScope} from './private-records';
type Predicate=Readonly<{sql:string;args:string[]}>;
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const unreadable=()=>Error('sealed task');
// The most a stored item may take, by the table's own CHECK.
export const MAX_STORED_BYTES=65536;
export const storedBytes=(payload:string)=>new TextEncoder().encode(payload).length;
const TEXT:readonly string[]=['title','category','milestones','repeat'];
// Readable from inside any batch, before the table exists as well: 1 when the switch is on.
export const SEALING_ON="(SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name='task_sealing')";
export const sealingRead='SELECT '+SEALING_ON+' AS sealing';
export function sealingFrom(result:Readonly<{success:boolean;results?:unknown[]}>|undefined):boolean{
 const n=(result?.results?.[0] as {sealing?:unknown}|undefined)?.sealing;
 if(result?.success!==true||result.results?.length!==1||(n!==0&&n!==1))throw unreadable();
 return n===1;
}
// Names the key without revealing it, so SQL can tell that a row belongs to another key.
// Calculated once for each box. The owner's offline check is scripts/pcc-private-key-id.mjs.
const keyIds=new WeakMap<PrivateRecordBox,Promise<string>>();
export function taskKeyId(box:PrivateRecordBox):Promise<string>{
 let id=keyIds.get(box);
 if(!id){id=box.mark('task-key').then(mark=>mark.slice(0,32));keyIds.set(box,id);}
 return id;
}
// Kept in the place of the digest of a command, which would let anyone holding the database
// test guesses at its text. Nothing recomputes that digest: a lost save is found by its key.
export const attemptMark=(box:PrivateRecordBox,receiptKey:string)=>box.mark(JSON.stringify(['task-attempt',receiptKey]));
// Holds while this key can read every stored task and goal. Without a key, only while nothing
// is sealed and the switch is off. Part of the first statement of a save, so a missing or
// wrong key turns the save away before it reserves anything.
export function keyFits(owner:string,keyId:string|null):Predicate{
 const other=(rule:string)=>`NOT EXISTS(SELECT 1 FROM tx_source k WHERE k.owner=? AND k.kind IN('task','goal') AND json_extract(k.payload,'$.sealedBy') ${rule})`;
 return keyId===null?{sql:`(${SEALING_ON}=0 AND ${other('IS NOT NULL')})`,args:[owner]}:{sql:other('<>?'),args:[owner,keyId]};
}
export const isSealed=(stored:unknown):stored is Record<string,unknown>=>record(stored)&&Object.hasOwn(stored,'sealedBy');
// `deleted` stays outside because the list query reads it. A release that does not know this
// form finds no owner, kind, id or revision here, so it refuses the row instead of changing it.
export async function sealTask(item:Item,box:PrivateRecordBox):Promise<string>{
 const {title,category,milestones,repeat,deleted,...open}=item;
 const scope:PrivateRecordScope={owner:item.ownerScope,kind:item.kind,id:item.id,revision:item.revision};
 return JSON.stringify({sealedBy:await taskKeyId(box),sealed:await box.seal(scope,{title,category,milestones,...(repeat===undefined?{}:{repeat})}),deleted,item:open});
}
// The readable fields of a sealed payload, for a caller that may not need its text. Decrypts
// nothing, but throws without the key that sealed it, so a wrong key is always noticed.
export async function sealedFields(stored:Record<string,unknown>,box:PrivateRecordBox|null):Promise<Record<string,unknown>>{
 const {sealedBy,sealed,deleted,item}=stored;
 if(!box||Object.keys(stored).length!==4||typeof sealed!=='string'||!record(item)||[...TEXT,'deleted'].some(k=>Object.hasOwn(item,k))||sealedBy!==await taskKeyId(box))throw unreadable();
 return {...item,deleted};
}
// Takes a parsed stored payload and gives back the item for the caller's own validation. A
// plain one passes unchanged. Throws rather than show a task as empty or in part.
export async function openTask(stored:unknown,box:PrivateRecordBox|null):Promise<unknown>{
 if(!isSealed(stored))return stored;
 const fields=await sealedFields(stored,box);
 const text=await box!.open({owner:fields.ownerScope,kind:fields.kind,id:fields.id,revision:fields.revision} as PrivateRecordScope,stored.sealed as string);
 if(!record(text)||!Object.keys(text).every(k=>TEXT.includes(k)))throw unreadable();
 return {...fields,...text};
}
