// Explicit primary mode adapter to the EXISTING note_source and NotesRoutePort.
// Keep ordinary metadata/retention shape; do not use independent-proof echo.
import type {AuthDatabase} from '../auth/auth-storage';
import type {SensitiveMutationAdmission,SensitiveReadAdmission} from './sensitive-primary-read-admission';
import {createSensitiveMutationExecutor,type SensitivePredicate,type SensitiveEffect} from './sensitive-mutation-executor';
import {envelopeBytes,exact,opaque,positive,type SealedNote} from '../modules/productivity/note-envelope';
import type {Command,Receipt,NotesRoutePort,Status,Page} from '../modules/productivity/notes-route';
import {encode64} from './sensitive-webauthn';
type V=string|number|null;
const NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const fail=()=>Error('NOTE_UNAVAILABLE');
const id=()=>encode64(crypto.getRandomValues(new Uint8Array(32)));
const noteId=(v:unknown):v is string=>opaque(v)&&!['write-status','reconcile','create-target'].includes(v);
const stamp=(v:unknown):v is string=>typeof v==='string'&&v.length===24&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const receipt=(v:unknown):v is Receipt=>exact(v,['id','revision'])&&noteId(v.id)&&positive(v.revision);
type Wrapped=Readonly<{version:1;keyVersion:number;keyRef:string;salt:string;iv:string;ciphertext:string}>;
const hex=(x:unknown,n:number)=>typeof x==='string'&&x.length===2*n&&/^[a-f0-9]+$/.test(x);
const wrapped=(x:unknown):x is Wrapped=>exact(x,['version','keyVersion','keyRef','salt','iv','ciphertext'])&&x.version===1&&positive(x.keyVersion)&&opaque(x.keyRef)&&hex(x.salt,32)&&hex(x.iv,12)&&hex(x.ciphertext,48);
const wrappedReceipt=(x:unknown):x is Readonly<{keyRef:string;keyVersion:number}>=>exact(x,['keyRef','keyVersion'])&&opaque(x.keyRef)&&positive(x.keyVersion);
const scope=(a:SensitiveReadAdmission)=>a.domain==='documents'&&a.profileId==='self';
export function createSensitiveDocumentStorage(db:AuthDatabase,receiptKey:CryptoKey,recoveryEpoch:number,clock:()=>number=Date.now){
 if(!positive(recoveryEpoch))throw fail();
 const executor=createSensitiveMutationExecutor(db,receiptKey);
 const stmt=(sql:string,args:readonly V[]=[])=>{if(args.length>100)throw fail();return db.prepare(sql).bind(...args);};
 const pred=(sql:string,args:readonly V[]=[]):SensitivePredicate=>({sql,args});
 const and=(...p:SensitivePredicate[])=>pred(p.map(x=>'('+x.sql+')').join(' AND '),p.flatMap(x=>x.args));
 const effect=(sql:string,args:readonly V[],before:SensitivePredicate,after:SensitivePredicate):SensitiveEffect=>({statement:stmt(sql,args),before,after});
 async function rows(sql:string,args:readonly V[],max:number){const r=await db.batch([stmt(sql,args)]);if(r.length!==1||r[0]?.success!==true||!Array.isArray(r[0].results)||r[0].results.length>max)throw fail();return r[0].results;}
 const keysFrom="FROM pcc_sensitive_key_version v JOIN pcc_sensitive_document_keyring k ON k.owner=v.owner AND k.recipient=v.recipient AND k.profile_id=v.profile_id AND k.generation=v.generation AND k.consent_revision=v.consent_revision AND k.key_version=v.key_version AND k.key_ref=v.key_ref";
 const keyWhere=(a:SensitiveReadAdmission,mode:'read'|'write')=>`v.owner=? AND v.recipient=? AND v.domain='documents' AND v.profile_id='self' AND v.generation=? AND v.retained=1 AND v.revoked=0 AND v.key_version IN(${a.keyVersions.map(()=>'?').join(',')})${mode==='write'?' AND v.consent_revision=?':''}`;
 const keyArgs=(a:SensitiveReadAdmission,mode:'read'|'write'):V[]=>[a.ownerId,a.recipient,a.recoveryGeneration,...a.keyVersions,...(mode==='write'?[a.consentRevision]:[])];
 const keyAllowed=(a:SensitiveReadAdmission,ref:string,mode:'read'|'write')=>pred('EXISTS(SELECT 1 '+keysFrom+' WHERE '+keyWhere(a,mode)+' AND v.key_ref=?)',[...keyArgs(a,mode),ref]);
 async function addWrappedKey(a:SensitiveMutationAdmission,idem:string,input:unknown,signal:AbortSignal){
  if(!scope(a)||a.purpose!=='key-recovery'||!wrapped(input)||!a.keyVersions.includes(input.keyVersion))return {state:'denied' as const};
  const row=structuredClone(input),args:V[]=[a.ownerId,a.recipient,'documents','self',a.recoveryGeneration,a.consentRevision,row.keyVersion,row.keyRef],kargs:V[]=[a.ownerId,a.recipient,'self',a.recoveryGeneration,a.consentRevision,row.keyVersion,row.keyRef,JSON.stringify(row)];
  const vacancy="owner=? AND recipient=? AND profile_id='self' AND generation=? AND (key_version=? OR key_ref=?)",vargs=[a.ownerId,a.recipient,a.recoveryGeneration,row.keyVersion,row.keyRef];
  return executor.execute(a,idem,{op:'wrapped-key',row},async()=>({effects:[
   effect('INSERT INTO pcc_sensitive_key_version VALUES(?,?,?,?,?,?,?,?,1,0)',args,pred("NOT EXISTS(SELECT 1 FROM pcc_sensitive_key_version WHERE domain='documents' AND "+vacancy+")",vargs),pred('EXISTS(SELECT 1 FROM pcc_sensitive_key_version WHERE owner=? AND recipient=? AND domain=? AND profile_id=? AND generation=? AND consent_revision=? AND key_version=? AND key_ref=? AND retained=1 AND revoked=0)',args)),
   effect('INSERT INTO pcc_sensitive_document_keyring VALUES(?,?,?,?,?,?,?,?)',kargs,pred('NOT EXISTS(SELECT 1 FROM pcc_sensitive_document_keyring WHERE '+vacancy+')',vargs),pred('EXISTS(SELECT 1 FROM pcc_sensitive_document_keyring WHERE owner=? AND recipient=? AND profile_id=? AND generation=? AND consent_revision=? AND key_version=? AND key_ref=? AND wrapped_json=?)',kargs))
  ],receipt:{keyRef:row.keyRef,keyVersion:row.keyVersion}}),wrappedReceipt,signal);
 }
 async function keyring(a:SensitiveReadAdmission,signal:AbortSignal){
  if(!scope(a)||signal.aborted||!await a.current())throw fail();
  const query=()=>rows('SELECT k.wrapped_json AS wrapped '+keysFrom+' WHERE '+keyWhere(a,'read')+' AND '+a.readPredicate.sql+' ORDER BY v.key_version LIMIT 9',[...keyArgs(a,'read'),...a.readPredicate.args],8),first=await query(),out:Wrapped[]=[];
  for(const x of first){if(!exact(x,['wrapped'])||typeof x.wrapped!=='string')throw fail();const v:unknown=JSON.parse(x.wrapped);if(!wrapped(v)||JSON.stringify(v)!==x.wrapped)throw fail();out.push(Object.freeze(v));}
  if(signal.aborted||JSON.stringify(first)!==JSON.stringify(await query())||!await a.current())throw fail();return Object.freeze(out);
 }
 function open(a:SensitiveReadAdmission,m:SensitiveMutationAdmission|null,writeRef:string|null,taskId:string|null=null):NotesRoutePort|null{
  if(!scope(a)||taskId!==null&&!noteId(taskId)||m&&(!scope(m)||m.ownerId!==a.ownerId||m.recipient!==a.recipient||m.sessionId!==a.sessionId||m.recoveryGeneration!==a.recoveryGeneration||m.consentRevision!==a.consentRevision||m.selectionRevision!==a.selectionRevision||m.mutationEpoch!==a.mutationEpoch))return null;
  const taskArgs:V[]=[a.ownerId,a.recipient,a.recoveryGeneration,taskId];
  const taskWhere='owner=? AND recipient=? AND generation=? AND task_id=?';
  const taskRetained=taskId===null?pred('1'):pred("EXISTS(SELECT 1 FROM tx_source s JOIN tx_retention t ON t.source_key=s.source_key AND t.owner=s.owner WHERE s.owner=? AND s.kind='task' AND s.id=? AND s.source_key=json_array(s.owner,'task',s.id) AND json_type(s.payload,'$.deleted')='false' AND json_extract(s.payload,'$.ownerScope')=s.owner AND json_extract(s.payload,'$.id')=s.id AND json_extract(s.payload,'$.kind')='task' AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1)",[a.ownerId,taskId,a.recipient,recoveryEpoch]);
  const noLink=pred('NOT EXISTS(SELECT 1 FROM pcc_sensitive_task_note_link WHERE '+taskWhere+' AND active=1)',taskArgs);
  const linkAt=(note:string,active:number)=>pred('EXISTS(SELECT 1 FROM pcc_sensitive_task_note_link WHERE '+taskWhere+' AND note_id=? AND active=?)',[...taskArgs,note,active]);
  const noteScope=(note:string)=>taskId===null?pred('NOT EXISTS(SELECT 1 FROM pcc_sensitive_task_note_link WHERE owner=? AND note_id=?)',[a.ownerId,note]):and(taskRetained,linkAt(note,1));
  const live=async(s:AbortSignal)=>!s.aborted&&await a.current()&&(taskId===null||(await rows('SELECT 1 AS ok WHERE '+taskRetained.sql+' AND '+a.readPredicate.sql,[...taskRetained.args,...a.readPredicate.args],1)).length===1)&&await a.current();
  const source=(note:string)=>JSON.stringify([a.ownerId,'note',note]);
  const ret=(note:string,allowed:number)=>pred('EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=?)',[source(note),a.ownerId,a.recipient,recoveryEpoch,allowed]);
  const metadata=(note:string,rev:number)=>JSON.stringify({kind:'note',targetId:note,revision:rev});
  const meta=(note:string,rev:number)=>pred("EXISTS(SELECT 1 FROM tx_source WHERE source_key=? AND owner=? AND kind='note' AND id=? AND revision=? AND generation IS NULL AND payload=?)",[source(note),a.ownerId,note,rev,metadata(note,rev)]);
  async function list(after:string|null,signal:AbortSignal):Promise<Page>{
   if(after!==null&&(!noteId(after)||taskId!==null)||!await live(signal))throw fail();
   const link=taskId===null?pred('NOT EXISTS(SELECT 1 FROM pcc_sensitive_task_note_link l WHERE l.owner=n.owner AND l.note_id=n.id)'):and(taskRetained,pred('EXISTS(SELECT 1 FROM pcc_sensitive_task_note_link l WHERE l.owner=n.owner AND l.note_id=n.id AND l.recipient=? AND l.generation=? AND l.task_id=? AND l.active=1)',[a.recipient,a.recoveryGeneration,taskId]));
   const sql=`SELECT n.id,n.revision,n.created_at AS createdAt,n.updated_at AS updatedAt,
   CASE WHEN EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=n.source_key AND t.owner=n.owner AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1)
   AND EXISTS(SELECT 1 FROM tx_source t WHERE t.source_key=n.source_key AND t.owner=n.owner AND t.kind='note' AND t.id=n.id AND t.revision=n.revision AND t.payload=json_object('kind','note','targetId',n.id,'revision',n.revision))
   AND EXISTS(SELECT 1 ${keysFrom} WHERE ${keyWhere(a,'read')} AND v.key_ref=json_extract(n.sealed,'$.keyRef')) THEN n.sealed ELSE NULL END AS sealed
   FROM note_source n WHERE n.owner=? AND n.source_key=json_array(n.owner,'note',n.id) AND n.deleted=0 AND n.id>? AND ${link.sql} AND ${a.readPredicate.sql} ORDER BY n.id LIMIT 11`;
   const query=()=>rows(sql,[a.recipient,recoveryEpoch,...keyArgs(a,'read'),a.ownerId,after??'',...link.args,...a.readPredicate.args],taskId===null?11:1),first=await query(),items=[];let last=after??'';
   for(const x of first){if(!exact(x,['id','revision','createdAt','updatedAt','sealed'])||!noteId(x.id)||x.id<=last||!positive(x.revision)||!stamp(x.createdAt)||!stamp(x.updatedAt)||x.updatedAt<x.createdAt||typeof x.sealed!=='string'||x.sealed.length>16384)throw fail();const sealed:unknown=JSON.parse(x.sealed);if(!envelopeBytes(sealed)||JSON.stringify(sealed)!==x.sealed)throw fail();items.push({id:x.id,revision:x.revision,createdAt:x.createdAt,updatedAt:x.updatedAt,sealed:sealed as SealedNote});last=x.id;}
   if(JSON.stringify(first)!==JSON.stringify(await query())||!await live(signal))throw fail();return {items:items.slice(0,10),nextCursor:items.length===11?items[9]!.id:null};
  }
  async function statusSnapshot(signal:AbortSignal):Promise<Status>{
   if(!await live(signal))throw fail();const x=await rows("SELECT idem_key FROM pcc_sensitive_attempt WHERE owner=? AND state='open' AND "+a.readPredicate.sql,[a.ownerId,...a.readPredicate.args],1);
   if(!await live(signal))throw fail();return {state:x.length?'blocked':'clear',pending:null};
  }
  async function allocate(signal:AbortSignal){
   if(!m||m.purpose!=='write'||!writeRef||!opaque(writeRef)||!await live(signal)||!await m.current())throw fail();
   const noteId=id(),allocationId=id(),expiry=Math.min(m.expiresAtMs,clock()+120000),k=keyAllowed(m,writeRef,'write');
   const target=taskId===null?pred('1'):and(taskRetained,noLink);
   const r=await db.batch([stmt("INSERT INTO pcc_sensitive_note_allocation SELECT ?,?,?,?,?,?,?,?,?,?,?,0,? WHERE "+m.readPredicate.sql+" AND "+k.sql+" AND "+target.sql+" AND "+NOW+"<? AND (SELECT COUNT(*) FROM pcc_sensitive_note_allocation WHERE owner=? AND used=0 AND expires_ms>"+NOW+")<4",[allocationId,noteId,a.ownerId,a.recipient,'self',a.recoveryGeneration,a.consentRevision,a.selectionRevision,m.grantId,writeRef,expiry,taskId,...m.readPredicate.args,...k.args,...target.args,expiry,a.ownerId])]);
   if(r.length!==1||r[0]?.success!==true||r[0].meta?.changes!==1||!await live(signal)||!await m.current())throw fail();return {noteId,allocationId,expiresAtMs:expiry};
  }
  async function submit(input:Command,idem:string,expected:number|null,signal:AbortSignal):Promise<Receipt>{
   if(!m||!await live(signal)||!await m.current())throw fail();const c=structuredClone(input);
   if(!noteId(c.id)||!opaque(idem)||!['create','replace','delete'].includes(c.op)||m.purpose!==(c.op==='delete'?'delete':'write')||(c.op==='create'?expected!==null:!positive(expected)||expected>=Number.MAX_SAFE_INTEGER))throw fail();
   const raw=c.op==='delete'?null:JSON.stringify(c.sealed);
   if(c.op!=='delete'&&(!envelopeBytes(c.sealed)||c.sealed.keyRef!==writeRef))throw fail();
   const rev=(expected??0)+1,at=new Date(clock()).toISOString(),s=source(c.id),pkey=[s,a.ownerId,c.id];
   const done=await executor.execute(m,idem,{...c,expected,taskId},async()=>{
    const old=(await rows('SELECT revision,created_at,updated_at,sealed,deleted FROM note_source WHERE source_key=? AND owner=? AND id=? AND '+m.readPredicate.sql,[...pkey,...m.readPredicate.args],1))[0];
    const effects:SensitiveEffect[]=[];
    const rowAt=(r:number,created:string,updated:string,sealed:string|null,deleted:number)=>pred('EXISTS(SELECT 1 FROM note_source WHERE source_key=? AND owner=? AND id=? AND revision=? AND created_at=? AND updated_at=? AND sealed IS ? AND deleted=?)',[...pkey,r,created,updated,sealed,deleted]);
    if(c.op==='create'){
     if(old||!writeRef)return null;
     const ar=[idem,c.id,a.ownerId,a.recipient,'self',a.recoveryGeneration,a.consentRevision,a.selectionRevision,m.grantId,writeRef,taskId],aw='allocation_id=? AND note_id=? AND owner=? AND recipient=? AND profile_id=? AND generation=? AND consent_revision=? AND selection_revision=? AND grant_id=? AND key_ref=? AND task_id IS ?';
     const unused=pred('EXISTS(SELECT 1 FROM pcc_sensitive_note_allocation WHERE '+aw+' AND used=0 AND expires_ms>'+NOW+')',ar);
     effects.push(effect('UPDATE pcc_sensitive_note_allocation SET used=1 WHERE '+aw+' AND used=0',ar,unused,pred('EXISTS(SELECT 1 FROM pcc_sensitive_note_allocation WHERE '+aw+' AND used=1)',ar)),
      effect('INSERT INTO note_source VALUES(?,?,?,?,?,?,?,0)',[...pkey,rev,at,at,raw],and(pred('NOT EXISTS(SELECT 1 FROM note_source WHERE source_key=? OR (owner=? AND id=?))',pkey),keyAllowed(m,writeRef,'write')),rowAt(rev,at,at,raw,0)),
      effect("INSERT INTO tx_source VALUES(?,?,'note',?,?,NULL,?)",[s,a.ownerId,c.id,rev,metadata(c.id,rev)],pred('NOT EXISTS(SELECT 1 FROM tx_source WHERE source_key=?)',[s]),meta(c.id,rev)),
      effect('INSERT INTO tx_retention VALUES(?,?,?,?,1)',[s,a.ownerId,a.recipient,recoveryEpoch],pred('NOT EXISTS(SELECT 1 FROM tx_retention WHERE source_key=? AND owner=? AND recipient=?)',[s,a.ownerId,a.recipient]),ret(c.id,1)));
     if(taskId!==null)effects.push(effect('INSERT INTO pcc_sensitive_task_note_link VALUES(?,?,?,?,?,1)',[...taskArgs,c.id],and(taskRetained,noLink),and(taskRetained,linkAt(c.id,1))));
    }else{
     if(!exact(old,['revision','created_at','updated_at','sealed','deleted'])||old.revision!==expected||!stamp(old.created_at)||!stamp(old.updated_at)||typeof old.sealed!=='string'||old.deleted!==0||!envelopeBytes(JSON.parse(old.sealed)))return null;
     const next=old.updated_at>at?old.updated_at:at,retained=ret(c.id,1);
     const key=c.op==='replace'?keyAllowed(m,c.sealed.keyRef,'write'):pred('1');
     effects.push(effect('UPDATE note_source SET revision=?,updated_at=?,sealed=?,deleted=? WHERE source_key=? AND owner=? AND id=? AND revision=?',[rev,next,raw,c.op==='delete'?1:0,...pkey,expected],and(rowAt(expected!,old.created_at,old.updated_at,old.sealed,0),retained,key,noteScope(c.id)),rowAt(rev,old.created_at,next,raw,c.op==='delete'?1:0)),
      effect("UPDATE tx_source SET revision=?,payload=? WHERE source_key=? AND owner=? AND kind='note' AND id=? AND revision=?",[rev,metadata(c.id,rev),s,a.ownerId,c.id,expected],meta(c.id,expected!),meta(c.id,rev)));
     if(c.op==='delete')effects.push(effect('UPDATE tx_retention SET allowed=0 WHERE source_key=? AND owner=? AND recipient=? AND recovery_epoch=? AND allowed=1',[s,a.ownerId,a.recipient,recoveryEpoch],retained,ret(c.id,0)));
     if(taskId!==null&&c.op==='delete')effects.push(effect('UPDATE pcc_sensitive_task_note_link SET active=0 WHERE '+taskWhere+' AND note_id=? AND active=1',[...taskArgs,c.id],and(taskRetained,linkAt(c.id,1)),linkAt(c.id,0)));
    }
    return {effects,before:taskId===null?[]:[taskRetained],after:taskId===null?[]:[taskRetained],receipt:{id:c.id,revision:rev}};
   },receipt,signal);
   if(done.state!=='committed')throw fail();return done.receipt;
  }
  async function reconcile(key:string,signal:AbortSignal):Promise<Receipt|null>{const r=await executor.reconcile(a,key,receipt,signal);if(r.state!=='committed'||!await live(signal))return null;const match=taskId===null?noteScope(r.receipt.id):pred('EXISTS(SELECT 1 FROM pcc_sensitive_task_note_link WHERE '+taskWhere+' AND note_id=?)',[...taskArgs,r.receipt.id]);return (await rows('SELECT 1 AS ok WHERE '+match.sql+' AND '+a.readPredicate.sql,[...match.args,...a.readPredicate.args],1)).length===1&&await live(signal)?r.receipt:null;}
  return Object.freeze({allocate,list,statusSnapshot,submit,reconcile});
 }
 return Object.freeze({open,addWrappedKey,keyring});
}
