// The free text of a stored task or goal. In a sealed row it exists only inside
// `sealed`; dates, priority and status stay readable to the server. Rows written
// before sealing was switched on are read as they are and left alone until the
// owner next changes them.
import type {Item} from '../modules/productivity/domain';
import type {AdmissionDatabase} from './productivity-admission';
import type {PrivateRecordBox,PrivateRecordScope} from './private-records';
const SWITCH_TABLE='task_sealing';
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const unavailable=()=>Error('UNAVAILABLE');
const scope=(x:Record<string,unknown>):PrivateRecordScope=>({owner:x.ownerScope,kind:x.kind,id:x.id,revision:x.revision}) as PrivateRecordScope;
// False until the owner applies the optional migration.
export async function taskSealingRequired(db:AdmissionDatabase):Promise<boolean>{
 const out=await db.batch([db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name=?").bind(SWITCH_TABLE)]);
 const n=(out[0]?.results?.[0] as {n?:unknown}|undefined)?.n;
 if(out.length!==1||out[0]?.success!==true||(n!==0&&n!==1))throw unavailable();
 return n===1;
}
export const isSealedPayload=(payload:unknown):boolean=>{
 if(typeof payload!=='string')return false;
 const x:unknown=JSON.parse(payload);return record(x)&&Object.hasOwn(x,'sealed');
};
// Never falls back to plain text: sealing without a key is a failure.
export async function taskPayload(item:Item,box:PrivateRecordBox|null,seal:boolean):Promise<string>{
 if(!seal)return JSON.stringify(item);
 if(!box)throw unavailable();
 const {title,category,milestones,...open}=item;
 return JSON.stringify({...open,sealed:await box.seal(scope(open),{title,category,milestones})});
}
// Takes a parsed stored payload and returns the item as it was before sealing,
// for the caller's own validation. Throws rather than show partial content.
export async function openTaskPayload(x:unknown,box:PrivateRecordBox|null):Promise<unknown>{
 if(!record(x)||!Object.hasOwn(x,'sealed'))return x;
 const {sealed,...open}=x;
 if(!box||typeof sealed!=='string'||['title','category','milestones'].some(k=>Object.hasOwn(open,k)))throw unavailable();
 const content=await box.open(scope(open),sealed);
 if(!record(content)||Object.keys(content).length!==3||!['title','category','milestones'].every(k=>Object.hasOwn(content,k)))throw unavailable();
 return {...open,...content};
}
