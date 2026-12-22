// Primary Wellness medical adapter: existing S04 codec, shared reservation
// and exact atomic before/after predicates. No independent-proof substitution.
import type {AuthDatabase} from '../auth/auth-storage';
import type {SensitiveReadAdmission,SensitiveMutationAdmission} from './sensitive-primary-read-admission';
import {createSensitiveMutationExecutor,type SensitivePredicate,type SensitiveEffect} from './sensitive-mutation-executor';
import {importWellnessReadKeyring} from './sensitive-wellness-custody';
import {decodeMedicalData,exact,medicalId,validEnvelope,openMedical,sealMedical,type MedicalKind,type MedicalItem} from '../modules/health/medical';
import {revision} from '../modules/health/domain';
type V=string|number|null;
const fail=()=>Error('SENSITIVE_UNAVAILABLE');
const NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const receipt=(v:unknown):v is {id:string;revision:number;kind:MedicalKind}=>exact(v,['id','revision','kind'])&&medicalId(v.id)&&revision(v.revision)&&(v.kind==='ailments'||v.kind==='medicines');
const pred=(sql:string,args:readonly V[]=[]):SensitivePredicate=>({sql,args});
const all=(...p:SensitivePredicate[])=>pred(p.map(x=>'('+x.sql+')').join(' AND '),p.flatMap(x=>x.args));
export async function createPrimaryMedical(db:AuthDatabase,a:SensitiveReadAdmission,m:SensitiveMutationAdmission|null,rawRing:unknown,receiptKey:CryptoKey,writeVersion:number,k:MedicalKind,clock:()=>number=Date.now){
 if(a.domain!=='wellness'||m&&(m.domain!==a.domain||m.ownerId!==a.ownerId||m.recipient!==a.recipient||m.profileId!==a.profileId||m.sessionId!==a.sessionId||m.recoveryGeneration!==a.recoveryGeneration||m.consentRevision!==a.consentRevision||m.selectionRevision!==a.selectionRevision||m.mutationEpoch!==a.mutationEpoch)||!await a.current())return null;
 const ring=await importWellnessReadKeyring(rawRing,a.ownerId,a.recipient,a.recoveryGeneration);if(!ring)return null;
 const executor=createSensitiveMutationExecutor(db,receiptKey),scope=[a.ownerId,a.recipient,a.profileId,k],keyScope=[a.ownerId,a.recipient,a.profileId,a.recoveryGeneration];
 const stmt=(sql:string,args:readonly V[]=[])=>{if(args.length>100)throw fail();return db.prepare(sql).bind(...args);};
 async function rows(sql:string,args:readonly V[],max=1){const r=await db.batch([stmt(sql,args)]);if(r.length!==1||r[0]?.success!==true||!Array.isArray(r[0].results)||r[0].results.length>max)throw fail();return r[0].results;}
 const keyWhere="owner=? AND recipient=? AND domain='wellness' AND profile_id=? AND generation=? AND retained=1 AND revoked=0 AND key_version IN("+a.keyVersions.map(()=>'?').join(',')+")";
 const keyArgs=[...keyScope,...a.keyVersions],keySql='SELECT key_ref,key_version,consent_revision FROM pcc_sensitive_key_version WHERE '+keyWhere+' AND '+a.readPredicate.sql+' ORDER BY key_ref LIMIT 9';
 const captured=await rows(keySql,[...keyArgs,...a.readPredicate.args],8),keys=new Map<string,{key:CryptoKey;version:number;consent:number}>();
 for(const r of captured){if(!exact(r,['key_ref','key_version','consent_revision'])||!opaque(r.key_ref)||!revision(r.key_version)||!revision(r.consent_revision)||keys.has(r.key_ref))return null;const root=ring.roots.get(r.key_version);if(!root)return null;
  const info=new TextEncoder().encode(JSON.stringify(['pcc-medical-key-v1',a.ownerId,a.recipient,a.profileId,k,a.recoveryGeneration,r.consent_revision,r.key_version,r.key_ref]));
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(32),info},root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);keys.set(r.key_ref,{key,version:r.key_version,consent:r.consent_revision});
 }
 const write=[...keys].find(([,v])=>v.version===writeVersion&&v.consent===a.consentRevision);
 const current=async(signal:AbortSignal)=>!signal.aborted&&await a.current()&&JSON.stringify(captured)===JSON.stringify(await rows(keySql,[...keyArgs,...a.readPredicate.args],8))&&await a.current();
 const where='owner_id=? AND recipient=? AND profile_id=? AND kind=?',target=where+' AND id=?';
 const keyAt=(ref:string)=>pred('EXISTS(SELECT 1 FROM pcc_sensitive_key_version WHERE '+keyWhere+' AND key_ref=?)',[...keyArgs,ref]);
 const effect=(sql:string,args:readonly V[],before:SensitivePredicate,after:SensitivePredicate):SensitiveEffect=>({statement:stmt(sql,args),before,after});
 const unpack=(r:unknown)=>{if(!exact(r,['id','revision','deleted','key_ref','ciphertext'])||!medicalId(r.id)||!revision(r.revision)||!(r.deleted===0||r.deleted===1))throw fail();const e=r.deleted===1?null:{version:1,keyRef:r.key_ref,payload:r.ciphertext};if(r.deleted===1?(r.key_ref!==null||r.ciphertext!==null):!validEnvelope(e))throw fail();return {id:r.id,revision:r.revision,deleted:r.deleted,key_ref:r.key_ref as string|null,ciphertext:r.ciphertext as string|null};};
 const fields='id,revision,deleted,key_ref,ciphertext';
 async function list(after:string|null,signal:AbortSignal){
  if(after!==null&&!medicalId(after)||!await current(signal))throw fail();
  const query=()=>rows('SELECT '+fields+' FROM health_medical_record WHERE '+where+' AND deleted=0 AND id>? AND '+a.readPredicate.sql+' ORDER BY id LIMIT 11',[...scope,after??'',...a.readPredicate.args],11);
  const first=await query(),items:MedicalItem[]=[];
  for(const raw of first.slice(0,10)){const r=unpack(raw),key=r.key_ref&&keys.get(r.key_ref);if(!key||r.deleted!==0)throw fail();const data=await openMedical({ownerId:a.ownerId,recipient:a.recipient,profileId:a.profileId,kind:k,id:r.id,revision:r.revision},{version:1,keyRef:r.key_ref,payload:r.ciphertext},key.key);items.push({id:r.id,revision:r.revision,data});}
  if(JSON.stringify(first)!==JSON.stringify(await query())||!await current(signal))throw fail();return {profileId:a.profileId,kind:k,items,nextCursor:first.length===11?items[9]!.id:null};
 }
 async function status(signal:AbortSignal){if(!await current(signal))throw fail();const r=await rows("SELECT idem_key FROM pcc_sensitive_attempt WHERE owner=? AND state='open' AND "+a.readPredicate.sql,[a.ownerId,...a.readPredicate.args]);if(!await current(signal))throw fail();return {state:r.length?'held':'ready',pending:null};}
 async function allocate(signal:AbortSignal){
  if(!m||m.purpose!=='write'||!write||!await current(signal)||!await m.current())throw fail();
  const id=crypto.randomUUID(),allocationId=crypto.randomUUID(),expiresAtMs=Math.min(m.expiresAtMs,clock()+120000);
  const r=await db.batch([stmt("INSERT INTO pcc_sensitive_medical_allocation SELECT ?,?,?,?,?,?,?,?,?,?,?,0 WHERE "+m.readPredicate.sql+" AND "+NOW+"<? AND (SELECT COUNT(*) FROM pcc_sensitive_medical_allocation WHERE owner=? AND used=0 AND expires_ms>"+NOW+")<4",[allocationId,id,a.ownerId,a.recipient,a.profileId,a.recoveryGeneration,a.consentRevision,a.selectionRevision,m.grantId,k,expiresAtMs,...m.readPredicate.args,expiresAtMs,a.ownerId])]);
  if(r.length!==1||r[0]?.success!==true||r[0].meta?.changes!==1||!await current(signal)||!await m.current())throw fail();return {id,allocationId,expiresAtMs};
 }
 async function submit(op:'create'|'replace'|'delete',id:string,allocation:string|null,idem:string,expected:number|null,input:unknown,signal:AbortSignal){
  if(!m||m.purpose!==(op==='delete'?'delete':'write')||!medicalId(id)||!opaque(idem)||(op==='create'?expected!==null||!opaque(allocation):!revision(expected)||expected>=Number.MAX_SAFE_INTEGER-1||allocation!==null)||!await current(signal)||!await m.current())throw fail();
  const data=op==='delete'?null:decodeMedicalData(k,input);if(op!=='delete'&&(!data||!write))throw fail();
  const rev=(expected??0)+1,rowArgs=[...scope,id],at=(r:number,deleted:number,key:string|null,cipher:string|null)=>pred('EXISTS(SELECT 1 FROM health_medical_record WHERE '+target+' AND revision=? AND deleted=? AND key_ref IS ? AND ciphertext IS ?)',[...rowArgs,r,deleted,key,cipher]);
  const result=await executor.execute(m,idem,{op,kind:k,id,allocation,expected,data},async()=>{
   const rows0=await rows('SELECT '+fields+' FROM health_medical_record WHERE '+target+' AND '+m.readPredicate.sql,[...rowArgs,...m.readPredicate.args]),prior=rows0.length?unpack(rows0[0]):null;
   if(op==='create'?prior!==null:!prior||prior.deleted!==0||prior.revision!==expected||!prior.key_ref||!keys.has(prior.key_ref))return null;
   // Refuse replacing/deleting a corrupted or foreign encrypted row.
   if(prior){await openMedical({ownerId:a.ownerId,recipient:a.recipient,profileId:a.profileId,kind:k,id,revision:prior.revision},{version:1,keyRef:prior.key_ref,payload:prior.ciphertext},keys.get(prior.key_ref!)!.key);}
   const sealed=data&&write?await sealMedical({ownerId:a.ownerId,recipient:a.recipient,profileId:a.profileId,kind:k,id,revision:rev},data,write[0],write[1].key):null;
   const after=at(rev,op==='delete'?1:0,sealed?.keyRef??null,sealed?.payload??null),before=prior?all(at(prior.revision,0,prior.key_ref,prior.ciphertext),keyAt(prior.key_ref!)):pred('NOT EXISTS(SELECT 1 FROM health_medical_record WHERE '+target+')',rowArgs),effects:SensitiveEffect[]=[];
   if(op==='create'){
    const aw='allocation_id=? AND id=? AND owner=? AND recipient=? AND profile_id=? AND generation=? AND consent_revision=? AND selection_revision=? AND grant_id=? AND kind=?',av=[allocation,id,a.ownerId,a.recipient,a.profileId,a.recoveryGeneration,a.consentRevision,a.selectionRevision,m.grantId,k];
    effects.push(effect('UPDATE pcc_sensitive_medical_allocation SET used=1 WHERE '+aw+' AND used=0',av,pred('EXISTS(SELECT 1 FROM pcc_sensitive_medical_allocation WHERE '+aw+' AND used=0 AND expires_ms>'+NOW+')',av),pred('EXISTS(SELECT 1 FROM pcc_sensitive_medical_allocation WHERE '+aw+' AND used=1)',av)));
    effects.push(effect('INSERT INTO health_medical_record VALUES(?,?,?,?,?,?,0,?,?)',[...rowArgs,rev,sealed!.keyRef,sealed!.payload],all(before,keyAt(sealed!.keyRef)),after));
   }else effects.push(effect('UPDATE health_medical_record SET revision=?,deleted=?,key_ref=?,ciphertext=? WHERE '+target,[rev,op==='delete'?1:0,sealed?.keyRef??null,sealed?.payload??null,...rowArgs],sealed?all(before,keyAt(sealed.keyRef)):before,after));
   return {effects,receipt:{id,revision:rev,kind:k}};
  },receipt,signal);
  if(result.state!=='committed')throw fail();return {id:result.receipt.id,revision:result.receipt.revision};
 }
 async function reconcile(key:string,signal:AbortSignal){const r=await executor.reconcile(a,key,receipt,signal);if(r.state!=='committed'||r.receipt.kind!==k||!await current(signal))throw fail();return {key,receipt:{id:r.receipt.id,revision:r.receipt.revision}};}
 return Object.freeze({list,status,allocate,submit,reconcile});
}
