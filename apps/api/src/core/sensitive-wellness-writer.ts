// Explicit primary sensitive Wellness writer using the existing S04 codec,
// manual planner and shared Pacer batch planner. No independent proof echo.
import type {AuthDatabase} from '../auth/auth-storage';
import type {SensitiveMutationAdmission} from './sensitive-primary-read-admission';
import {createSensitiveMutationExecutor,type SensitiveEffect,type SensitivePredicate} from './sensitive-mutation-executor';
import {importWellnessReadKeyring} from './sensitive-wellness-custody';
import {createHealthRecordProtection,type ApprovedKey,type HealthRecordProtection,type ObservationMetadata,type WellnessKeyCustody} from '../modules/health/record-protection';
import {aggregate,date,metric,revision,utc,planManual,validValue,type Settings,type Metric,type Observation} from '../modules/health/domain';
import {prepareEncryptedPacerBatch,type ImportCommand,type ImportReceipt,type ImportScope} from '../modules/health/pacer-persistence';
import type {Grant} from '../modules/health/service';
import {encode64} from './sensitive-webauthn';
type V=string|number|null;
const fail=()=>Error('SENSITIVE_UNAVAILABLE');
const NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const id=()=>encode64(crypto.getRandomValues(new Uint8Array(32)));
const noteReceipt=(x:unknown):x is Readonly<{profileId:string;revision:number;dataEpoch:number}>=>exact(x,['profileId','revision','dataEpoch'])&&opaque(x.profileId)&&revision(x.revision)&&integer(x.dataEpoch);
const importReceipt=(x:unknown):x is ImportReceipt=>exact(x,['key','profileId','inserted','duplicate','conflicts','dataEpoch'])&&opaque(x.key)&&opaque(x.profileId)&&integer(x.inserted)&&integer(x.duplicate)&&integer(x.conflicts)&&integer(x.dataEpoch);
export async function createSensitiveWellnessWriter(db:AuthDatabase,a:SensitiveMutationAdmission,rawRing:unknown,receiptKey:CryptoKey,writeVersion:number,today:string,clock:()=>number=Date.now){
 try{
  if(a.domain!=='wellness'||!['write','import'].includes(a.purpose)||!date(today)||!revision(writeVersion)||!a.keyVersions.includes(writeVersion)||!await a.current())return null;
  const ring=await importWellnessReadKeyring(rawRing,a.ownerId,a.recipient,a.recoveryGeneration);if(!ring||!await a.current())return null;
  const executor=createSensitiveMutationExecutor(db,receiptKey),scope=[a.ownerId,a.recipient,a.profileId,a.recoveryGeneration],gr:Grant=Object.freeze({ownerId:a.ownerId,profileId:a.profileId,sessionId:a.sessionId,authorityVersion:a.selectionRevision,expiresAtMs:a.expiresAtMs,today,readAllowed:true,writeAllowed:true});
  const stmt=(sql:string,args:readonly V[]=[])=>{if(args.length>100)throw fail();return db.prepare(sql).bind(...args);};
  const pred=(sql:string,args:readonly V[]=[]):SensitivePredicate=>({sql,args});
  const and=(...p:SensitivePredicate[])=>pred(p.map(x=>'('+x.sql+')').join(' AND '),p.flatMap(x=>x.args));
  const effect=(sql:string,args:readonly V[],before:SensitivePredicate,after:SensitivePredicate):SensitiveEffect=>({statement:stmt(sql,args),before,after});
  async function rows(sql:string,args:readonly V[],max=1){const r=await db.batch([stmt(sql,args)]);if(r.length!==1||r[0]?.success!==true||!Array.isArray(r[0].results)||r[0].results.length>max)throw fail();return r[0].results;}
  const keyQuery="owner=? AND recipient=? AND domain='wellness' AND profile_id=? AND generation=? AND retained=1 AND revoked=0 AND key_version IN("+a.keyVersions.map(()=>'?').join(',')+")";
  const keyArgs=[...scope,...a.keyVersions];
  const ks=await rows("SELECT consent_revision AS consentEpoch,key_version AS keyVersion FROM pcc_sensitive_key_version WHERE "+keyQuery+" AND "+a.readPredicate.sql+" ORDER BY consent_revision,key_version LIMIT 9",[...keyArgs,...a.readPredicate.args],8);
  const keys:ApprovedKey[]=[];
  for(const k of ks){if(!exact(k,['consentEpoch','keyVersion'])||!revision(k.consentEpoch)||!revision(k.keyVersion))return null;const master=ring.roots.get(k.keyVersion);if(!master)return null;keys.push({consentEpoch:k.consentEpoch,keyVersion:k.keyVersion,master});}
  const writeKey=keys.find(k=>k.keyVersion===writeVersion&&k.consentEpoch===a.consentRevision);if(!writeKey)return null;
  const keysCurrent=pred("EXISTS(SELECT 1 FROM pcc_sensitive_key_version WHERE "+keyQuery+" AND consent_revision=? AND key_version=?)",[...keyArgs,a.consentRevision,writeVersion]);
  const set=(await rows("SELECT settings_json FROM health_settings WHERE owner_id=? AND profile_id=? AND "+a.readPredicate.sql,[a.ownerId,a.profileId,...a.readPredicate.args]))[0];
  let settingsRev=1,oldSettings:string|null=null;
  if(set!==undefined){if(!exact(set,['settings_json'])||typeof set.settings_json!=='string')return null;const v:unknown=JSON.parse(set.settings_json);if(!exact(v,['revision','consentEpoch','envelope'])||!revision(v.revision)||!revision(v.consentEpoch)||!exact(v.envelope,['version','keyVersion','nonce','ciphertext']) )return null;const envelope=v.envelope;if(!keys.some(k=>k.consentEpoch===v.consentEpoch&&k.keyVersion===envelope.keyVersion))return null;settingsRev=v.revision;oldSettings=set.settings_json;}
  const settingAt=(raw:string|null)=>raw===null?pred('NOT EXISTS(SELECT 1 FROM health_settings WHERE owner_id=? AND profile_id=?)',[a.ownerId,a.profileId]):pred('EXISTS(SELECT 1 FROM health_settings WHERE owner_id=? AND profile_id=? AND settings_json=?)',[a.ownerId,a.profileId,raw]);
  // Derive a stable purpose-specific HMAC key, never reuse the receipt key directly.
  const fpBytes=new Uint8Array(await crypto.subtle.sign('HMAC',receiptKey,new TextEncoder().encode('pcc-wellness-record-fingerprint-key-v1')));
  const fingerprintKey=await crypto.subtle.importKey('raw',fpBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);fpBytes.fill(0);
  const custody:WellnessKeyCustody={async approve(g,mode){if(mode!=='write'||JSON.stringify(g)!==JSON.stringify(gr)||!await a.current())return null;return {recipient:a.recipient,ownerId:a.ownerId,profileId:a.profileId,sessionId:a.sessionId,selectionRevision:a.selectionRevision,expiresAtMs:a.expiresAtMs,settingsRevision:settingsRev,readKeys:keys,writeKey,fingerprintKey};}};
  const protection:HealthRecordProtection=createHealthRecordProtection(a.recipient,custody,clock);
  const epochWhere='owner=? AND recipient=? AND profile_id=? AND generation=?';
  const epochAt=(n:number|null)=>n===null?pred('NOT EXISTS(SELECT 1 FROM pcc_sensitive_health_epoch WHERE '+epochWhere+')',scope):pred('EXISTS(SELECT 1 FROM pcc_sensitive_health_epoch WHERE '+epochWhere+' AND data_epoch=?)',[...scope,n]);
  const epochRow=(await rows('SELECT data_epoch FROM pcc_sensitive_health_epoch WHERE '+epochWhere+' AND '+a.readPredicate.sql,[...scope,...a.readPredicate.args]))[0];
  const dataEpoch=epochRow===undefined?null:exact(epochRow,['data_epoch'])&&integer(epochRow.data_epoch)?epochRow.data_epoch:null;
  if((oldSettings===null)!==(dataEpoch===null)||!await a.current())return null;
  async function initialize(key:string,settings:Settings,signal:AbortSignal){
   if(a.purpose!=='write'||oldSettings!==null||dataEpoch!==null)return {state:'denied' as const};
   const value=structuredClone(settings);aggregate({ownerId:a.ownerId,profileId:a.profileId},today,7,value,[],clock());
   return executor.execute(a,key,{op:'settings-initialize',settings:value},async()=>{
    const session=await protection.open(gr,'write');if(!session)return null;const sealed=await session.sealSettings(value,1);
    return {effects:[effect('INSERT INTO health_settings VALUES(?,?,?)',[a.ownerId,a.profileId,sealed],and(settingAt(null),keysCurrent),settingAt(sealed)),effect('INSERT INTO pcc_sensitive_health_epoch VALUES(?,?,?,?,0)',scope,epochAt(null),epochAt(0))],receipt:{profileId:a.profileId,revision:1,dataEpoch:0}};
   },noteReceipt,signal);
  }
  async function writeObservation(key:string,day:string,m:Metric,value:unknown,expected:number|null,expectedDataEpoch:number,signal:AbortSignal){
   if(a.purpose!=='write'||!date(day)||day>today||!metric(m)||!validValue(m,value)||expected!==null&&!revision(expected)||dataEpoch===null||dataEpoch!==expectedDataEpoch||dataEpoch>=Number.MAX_SAFE_INTEGER||oldSettings===null)return {state:'denied' as const};
   return executor.execute(a,key,{op:'observation',day,metric:m,value,expected,expectedDataEpoch},async()=>{
    const session=await protection.open(gr,'write');if(!session)return null;
    const target=[a.ownerId,a.profileId,day,m],where='owner_id=? AND profile_id=? AND local_date=? AND metric=?';
    const row=(await rows('SELECT value,revision,source,observed_at,imported_at FROM health_observation WHERE '+where+' AND '+a.readPredicate.sql,[...target,...a.readPredicate.args]))[0];
    let existing:Observation|null=null,prior:SensitivePredicate=pred('NOT EXISTS(SELECT 1 FROM health_observation WHERE '+where+')',target);
    const at=(values:readonly V[])=>pred('EXISTS(SELECT 1 FROM health_observation WHERE '+where+' AND value=? AND revision=? AND source=? AND observed_at=? AND imported_at=?)',[...target,...values]);
    if(row!==undefined){if(!exact(row,['value','revision','source','observed_at','imported_at'])||typeof row.value!=='string'||!revision(row.revision)||!['manual','pacer','native'].includes(String(row.source))||!utc(row.observed_at)||!utc(row.imported_at))return null;
     const meta:ObservationMetadata={ownerId:a.ownerId,profileId:a.profileId,date:day,metric:m,revision:row.revision,source:row.source as Observation['source'],observedAt:row.observed_at,importedAt:row.imported_at};
     existing=await session.openObservation(meta,row.value);prior=at([row.value,row.revision,String(row.source),row.observed_at,row.imported_at]);
    }
    const observation=planManual({ownerId:a.ownerId,profileId:a.profileId},existing,day,m,value,expected,clock()),sealed=await session.sealObservation(observation);
    const next:V[]=[sealed,observation.revision,observation.source,observation.observedAt,observation.importedAt],before=and(prior,keysCurrent,settingAt(oldSettings));
    const change=existing?effect('UPDATE health_observation SET value=?,revision=?,source=?,observed_at=?,imported_at=? WHERE '+where,[...next,...target],before,at(next)):effect('INSERT INTO health_observation VALUES(?,?,?,?,?,?,?,?,?)',[...target,...next],before,at(next));
    return {effects:[change,effect('UPDATE pcc_sensitive_health_epoch SET data_epoch=? WHERE '+epochWhere+' AND data_epoch=?',[dataEpoch+1,...scope,dataEpoch],epochAt(dataEpoch),epochAt(dataEpoch+1))],receipt:{profileId:a.profileId,revision:observation.revision,dataEpoch:dataEpoch+1}};
   },noteReceipt,signal);
  }
  async function approveImportScope(zone:string,from:string,to:string,signal:AbortSignal){
   if(a.purpose!=='import'||oldSettings===null||dataEpoch===null||!date(from)||!date(to)||from>to||to>today||typeof zone!=='string'||zone.length>80||!await a.current()||signal.aborted)return null;
   try{new Intl.DateTimeFormat('en-GB',{timeZone:zone}).format(0);}catch{return null;}
   const scopeId=id(),expiresAtMs=a.expiresAtMs;
   const r=await db.batch([stmt('INSERT INTO pcc_sensitive_import_scope SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE '+a.readPredicate.sql+' AND '+NOW+'<?',[scopeId,a.grantId,a.ownerId,a.recipient,a.profileId,a.recoveryGeneration,a.consentRevision,a.selectionRevision,zone,from,to,expiresAtMs,...a.readPredicate.args,expiresAtMs])]);
   return r.length===1&&r[0]?.success===true&&r[0].meta?.changes===1&&!signal.aborted&&await a.current()?Object.freeze({scopeId,profileId:a.profileId,zone,from,to,today,dataEpoch,expiresAtMs}):null;
  }
  async function importPacer(scopeId:string,input:ImportCommand,signal:AbortSignal){
   if(a.purpose!=='import'||!opaque(scopeId)||oldSettings===null||dataEpoch===null||dataEpoch!==input.expectedDataEpoch||dataEpoch>=Number.MAX_SAFE_INTEGER||signal.aborted)return {state:'denied' as const};
   const q='id=? AND grant_id=? AND owner=? AND recipient=? AND profile_id=? AND generation=? AND consent_revision=? AND selection_revision=? AND expires_ms>'+NOW,qa=[scopeId,a.grantId,a.ownerId,a.recipient,a.profileId,a.recoveryGeneration,a.consentRevision,a.selectionRevision],row=(await rows('SELECT zone,from_day,to_day,expires_ms FROM pcc_sensitive_import_scope WHERE '+q+' AND '+a.readPredicate.sql,[...qa,...a.readPredicate.args]))[0];
   if(!exact(row,['zone','from_day','to_day','expires_ms'])||typeof row.zone!=='string'||!date(row.from_day)||!date(row.to_day)||!revision(row.expires_ms)||row.expires_ms>a.expiresAtMs)return {state:'denied' as const};
   const expiry=row.expires_ms,scopeProof=pred('EXISTS(SELECT 1 FROM pcc_sensitive_import_scope WHERE '+q+' AND zone=? AND from_day=? AND to_day=? AND expires_ms=?)',[...qa,row.zone,row.from_day,row.to_day,expiry]);
   const s:ImportScope=Object.freeze({grant:gr,zone:row.zone,from:row.from_day,to:row.to_day,dataEpoch,current:()=>!signal.aborted&&clock()<expiry});
   const command=Object.freeze({...structuredClone(input),rows:Object.freeze([...structuredClone(input.rows)].sort((a,b)=>(a.date+'_'+a.metric).localeCompare(b.date+'_'+b.metric)))});
   return executor.execute(a,command.key,{op:'pacer',scopeId,command},async()=>{
    const read=and(a.readPredicate,scopeProof,epochAt(dataEpoch),keysCurrent),p=await prepareEncryptedPacerBatch(db,protection,read,s,command,signal,clock);
    const expected=p.expected,epoch=effect('UPDATE pcc_sensitive_health_epoch SET data_epoch=? WHERE '+epochWhere+' AND data_epoch=?',[expected.dataEpoch,...scope,dataEpoch],and(epochAt(dataEpoch),scopeProof,settingAt(oldSettings),keysCurrent),epochAt(expected.dataEpoch));
    const effects:SensitiveEffect[]=[...p.writes.map(statement=>({statement,before:pred('1'),after:pred('1')})),epoch];
    return {effects,before:p.before,after:p.after,receipt:{key:command.key,profileId:a.profileId,...expected}};
   },importReceipt,signal);
  }
  return Object.freeze({initialize,writeObservation,approveImportScope,importPacer,dataEpoch});
 }catch{return null;}
}
