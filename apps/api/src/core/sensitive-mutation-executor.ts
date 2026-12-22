// One explicit PRIMARY sensitive mutation executor. Only trusted fixed-domain
// adapters may supply statements and exact before/after predicates. Never pass
// client SQL or use the independent proof interface. No replay of open attempts.
import type {AuthDatabase} from '../auth/auth-storage';
import type {Statement} from './productivity-d1-batch';
import type {SensitiveMutationAdmission,SensitiveReadAdmission} from './sensitive-primary-read-admission';
type V=string|number|null;
export type SensitivePredicate=Readonly<{sql:string;args:readonly V[]}>;
export type SensitiveEffect=Readonly<{statement:Statement;before:SensitivePredicate;after:SensitivePredicate}>;
type Receipt=Readonly<Record<string,string|number>>;
type Outcome<T>=Readonly<{state:'committed';receipt:T}>|Readonly<{state:'held'|'denied'}>;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const enc=new TextEncoder();
const unavailable=()=>Error('SENSITIVE_UNAVAILABLE');
const result=(state:'held'|'denied')=>Object.freeze({state});
const keyOK=(k:CryptoKey)=>k.type==='secret'&&!k.extractable&&k.algorithm.name==='HMAC'&&(k.algorithm as HmacKeyAlgorithm).hash.name==='SHA-256'&&(k.algorithm as HmacKeyAlgorithm).length===256&&k.usages.includes('sign');
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
export async function importSensitiveReceiptKey(raw:unknown){
 try{if(!hex(raw)||/^0+$/.test(raw))return null;const b=Uint8Array.from(raw.match(/../g)!,x=>parseInt(x,16));try{return await crypto.subtle.importKey('raw',b,{name:'HMAC',hash:'SHA-256'},false,['sign']);}finally{b.fill(0);}}catch{return null;}
}
export function createSensitiveMutationExecutor(db:AuthDatabase,key:CryptoKey){
 if(!keyOK(key))throw unavailable();
 const stmt=(sql:string,args:readonly V[]=[])=>{if(args.length>100)throw unavailable();return db.prepare(sql).bind(...args);};
 async function one(sql:string,args:readonly V[]){const r=await db.batch([stmt(sql,args)]);if(r.length!==1||r[0]?.success!==true||!Array.isArray(r[0].results)||r[0].results.length>1)throw unavailable();return r[0].results[0]??null;}
 const fingerprint=async(a:SensitiveMutationAdmission,idem:string,command:unknown)=>{
  const raw=enc.encode(JSON.stringify(['pcc-sensitive-command-v1',a.ownerId,a.recipient,a.domain,a.profileId,a.recoveryGeneration,a.consentRevision,a.purpose,idem,command]));
  if(raw.length>32768)throw unavailable();try{return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,raw)),v=>v.toString(16).padStart(2,'0')).join('');}finally{raw.fill(0);}
 };
 const where='owner=? AND recipient=? AND domain=? AND profile_id=? AND generation=? AND consent_revision=? AND selection_revision=? AND grant_id=? AND purpose=? AND idem_key=? AND command_hmac=? AND mutation_epoch=?';
 const values=(a:SensitiveMutationAdmission,idem:string,digest:string):V[]=>[a.ownerId,a.recipient,a.domain,a.profileId,a.recoveryGeneration,a.consentRevision,a.selectionRevision,a.grantId,a.purpose,idem,digest,a.mutationEpoch];
 const receiptAt=(a:SensitiveMutationAdmission,idem:string,digest:string,receipt:string):SensitivePredicate=>({sql:"EXISTS(SELECT 1 FROM pcc_sensitive_attempt WHERE "+where+" AND state='committed' AND receipt_json=?)",args:[...values(a,idem,digest),receipt]});
 const openAt=(a:SensitiveMutationAdmission,idem:string,digest:string):SensitivePredicate=>({sql:"EXISTS(SELECT 1 FROM pcc_sensitive_attempt WHERE "+where+" AND state='open' AND receipt_json IS NULL)",args:values(a,idem,digest)});
 const and=(...p:SensitivePredicate[]):SensitivePredicate=>({sql:p.map(x=>'('+x.sql+')').join(' AND '),args:p.flatMap(x=>x.args)});
 function validateReceipt<T extends Receipt>(value:unknown,valid:(x:unknown)=>x is T):T|null{
  if(!obj(value)||Object.keys(value).length>8||!Object.values(value).every(x=>typeof x==='string'&&opaque(x)||typeof x==='number'&&Number.isSafeInteger(x)&&x>=0)||!valid(value))return null;return Object.freeze({...value}) as T;
 }
 async function reconcile<T extends Receipt>(a:SensitiveReadAdmission,idem:string,valid:(x:unknown)=>x is T,signal:AbortSignal):Promise<Outcome<T>>{
  try{
   if(!opaque(idem)||signal.aborted||!await a.current())return result('denied');
   const r=await one("SELECT state,receipt_json FROM pcc_sensitive_attempt WHERE owner=? AND recipient=? AND domain=? AND profile_id=? AND generation=? AND consent_revision=? AND idem_key=? AND "+a.readPredicate.sql,[a.ownerId,a.recipient,a.domain,a.profileId,a.recoveryGeneration,a.consentRevision,idem,...a.readPredicate.args]);
   if(signal.aborted||!await a.current())return result('held');
   if(!obj(r))return result('denied');
   if(r.state!=='committed'||typeof r.receipt_json!=='string'||r.receipt_json.length>2048)return result('held');
   const x:unknown=JSON.parse(r.receipt_json),receipt=validateReceipt(x,valid);return receipt&&JSON.stringify(receipt)===r.receipt_json?Object.freeze({state:'committed',receipt}):result('held');
  }catch{return result('held');}
 }
 async function execute<T extends Receipt>(a:SensitiveMutationAdmission,idem:string,command:unknown,plan:()=>Promise<Readonly<{effects:readonly SensitiveEffect[];before?:readonly SensitivePredicate[];after?:readonly SensitivePredicate[];receipt:T}>|null>,valid:(x:unknown)=>x is T,signal:AbortSignal):Promise<Outcome<T>>{
  let reserved=false;
  try{
   if(!opaque(idem)||signal.aborted||a.mutationEpoch>=Number.MAX_SAFE_INTEGER||!await a.current())return result('denied');
   const digest=await fingerprint(a,idem,structuredClone(command));if(signal.aborted||!await a.current())return result('denied');
   // Existing keys never execute again, including a different command under
   // the same key. Reconciliation is a distinct read-only operation.
   const prior=await one("SELECT state FROM pcc_sensitive_attempt WHERE owner=? AND recipient=? AND idem_key=?",[a.ownerId,a.recipient,idem]);if(prior)return result('held');
   const proposed=await plan();if(!proposed||!proposed.effects.length||proposed.effects.length>9||signal.aborted||!await a.current())return result('denied');
   const receipt=validateReceipt(structuredClone(proposed.receipt),valid);if(!receipt)return result('denied');const raw=JSON.stringify(receipt);
   const open=openAt(a,idem,digest);
   reserved=true;
   const r=await db.batch([stmt("INSERT INTO pcc_sensitive_attempt SELECT ?,?,?,?,?,?,?,?,?,?,?,?,'open',NULL WHERE "+a.readPredicate.sql+" AND NOT EXISTS(SELECT 1 FROM pcc_sensitive_attempt WHERE owner=? AND state='open')",[...values(a,idem,digest),...a.readPredicate.args,a.ownerId])]);
   if(r.length!==1||r[0]?.success!==true||r[0].meta?.changes!==1||signal.aborted||!await a.current())return result('held');
   const id=random(),p=and(a.readPredicate,open);
   const guard=(label:string,p:SensitivePredicate)=>stmt('INSERT INTO pcc_sensitive_batch_guard VALUES(?,CASE WHEN ('+p.sql+') THEN 1 ELSE 0 END)',[id+label,...p.args]);
   // Separate row guards bound each statement independently, avoiding 100
   // bind limit when multiple records are compared. All are in one D1 batch.
   const batch:Statement[]=[guard('pre',p)];
   // Pack only independent row predicates, never combine them with the large
   // canonical authority predicate. Keep the reviewed 100-bind/30-stmt bound.
   function guards(label:string,predicates:readonly SensitivePredicate[]){
    let group:SensitivePredicate[]=[],n=0,part=0;
    for(const q of predicates){if(q.args.length>98)throw unavailable();if(n+q.args.length>98&&group.length){batch.push(guard(label+part++,and(...group)));group=[];n=0;}group.push(q);n+=q.args.length;}
    if(group.length)batch.push(guard(label+part,and(...group)));
   }
   guards('before',[...proposed.effects.map(e=>e.before),...(proposed.before??[])]);
   for(const e of proposed.effects)batch.push(e.statement);
   guards('after',[...proposed.effects.map(e=>e.after),...(proposed.after??[])]);
   batch.push(stmt('UPDATE pcc_sensitive_authority SET mutation_epoch=mutation_epoch+1 WHERE owner=? AND recipient=? AND domain=? AND generation=? AND mutation_epoch=?',[a.ownerId,a.recipient,a.domain,a.recoveryGeneration,a.mutationEpoch]),stmt("UPDATE pcc_sensitive_attempt SET state='committed',receipt_json=? WHERE "+where+" AND state='open'",[raw,...values(a,idem,digest)]),guard('post',and(a.afterPredicate,receiptAt(a,idem,digest,raw))),stmt("DELETE FROM pcc_sensitive_batch_guard WHERE substr(id,1,32)=?",[id]));
   if(batch.length>30||signal.aborted||!await a.current())return result('held');
   const applied=await db.batch(batch);
   if(applied.length!==batch.length||applied.some(x=>x.success!==true)||signal.aborted||!await a.currentAfter())return result('held');
   const terminal=and(a.afterPredicate,receiptAt(a,idem,digest,raw)),proof=await one('SELECT 1 AS ok WHERE '+terminal.sql,terminal.args);
   return obj(proof)&&proof.ok===1&&!signal.aborted&&await a.currentAfter()?Object.freeze({state:'committed',receipt}):result('held');
  }catch{return result(reserved?'held':'denied');}
 }
 return Object.freeze({execute,reconcile});
}
