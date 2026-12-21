import type {ProductivityClient,ReceiptLookup} from './client';
type Kind='task'|'goal';
type Receipt=Readonly<{kind:Kind;id:string;revision:number}>;
type Attempt=Readonly<{index:number;kind:Kind;createKey:string;rollbackKey:string;digest:string}>;
export type RecoveredAttempt=Readonly<{index:number;kind:Kind;create:Receipt|null;rollback:Receipt|null;rollbackChecked:boolean}>;
const deny=():never=>{throw Error('RECOVERY_UNAVAILABLE')};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const fields=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const opaque=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const current=(s:AbortSignal)=>{if(s.aborted)deny()};
// Only the pre-dispatch reference format already emitted by attemptReference.
// Its digest and keys are advisory lookup inputs, never grants or receipts.
export function parseAttemptReference(raw:string):readonly Attempt[]{
 if(typeof raw!=='string'||new TextEncoder().encode(raw).length>65536)deny();
 const x:unknown=JSON.parse(raw);if(!object(x)||!fields(x,['format','attempts'])||x.format!=='pcc-productivity-attempt-reference-v1'||!Array.isArray(x.attempts)||x.attempts.length>50)return deny();
 const used=new Set<string>();return Object.freeze(x.attempts.map((a:unknown,index:number):Attempt=>{
  if(!object(a)||!fields(a,['index','kind','createKey','rollbackKey','digest'])||a.index!==index||(a.kind!=='task'&&a.kind!=='goal')||!opaque(a.createKey)||!opaque(a.rollbackKey)||a.createKey===a.rollbackKey||used.has(a.createKey)||used.has(a.rollbackKey)||typeof a.digest!=='string'||a.digest.length!==64||/[^a-f0-9]/.test(a.digest))return deny();
  used.add(a.createKey);used.add(a.rollbackKey);return Object.freeze({index,kind:a.kind,createKey:a.createKey,rollbackKey:a.rollbackKey,digest:a.digest});
 }));
}
// Check newest creates first, so a later committed-but-unacknowledged attempt
// can be reconciled before earlier receipts. Missing proof is never no effect.
// The rollback target comes only from the independently verified create receipt.
export async function recoverMigrationReference(client:Pick<ProductivityClient,'reconcile'>,raw:string,checkRollback:boolean,signal:AbortSignal):Promise<readonly RecoveredAttempt[]>{
 const refs=parseAttemptReference(raw),lookup=client.reconcile;if(!lookup||typeof checkRollback!=='boolean')return deny();current(signal);
 async function check(ref:ReceiptLookup):Promise<Receipt|null>{
  current(signal);try{const r=await lookup!(ref,signal);current(signal);if(!r||Object.keys(r).length!==3||r.kind!==ref.kind||!opaque(r.id)||r.revision!==ref.expectedRevision||(ref.id!==null&&r.id!==ref.id))return null;return Object.freeze({kind:r.kind,id:r.id,revision:r.revision});}catch{current(signal);return null;}
 }
 const out:RecoveredAttempt[]=[];
 for(const a of [...refs].reverse()){
  const create=await check({key:a.createKey,kind:a.kind,method:'POST',id:null,expectedRevision:1});
  const rollbackChecked=checkRollback&&create!==null;
  const rollback=rollbackChecked?await check({key:a.rollbackKey,kind:a.kind,method:'DELETE',id:create!.id,expectedRevision:2}):null;
  out.push(Object.freeze({index:a.index,kind:a.kind,create,rollback,rollbackChecked}));
 }
 current(signal);return Object.freeze(out.reverse());
}
