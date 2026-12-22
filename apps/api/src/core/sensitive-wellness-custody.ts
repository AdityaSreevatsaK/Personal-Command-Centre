// Actual read-only custody adapter for the existing S04 encrypted records.
// No write key, no server plaintext document key, no key release from a bare
// HF session. The request-local sensitive authority owns all row predicates.
import type {AuthDatabase} from '../auth/auth-storage';
import type {ApplicationContext} from './application';
import type {SensitiveReadAdmission} from './sensitive-primary-read-admission';
import {createHealthRecordProtection,type ApprovedKey,type ObservationMetadata,type WellnessKeyCustody} from '../modules/health/record-protection';
import type {Grant} from '../modules/health/service';
import {aggregate,date,metric,revision,utc} from '../modules/health/domain';
type V=string|number|null;
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const int=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function decodeRoot(v:string){return Uint8Array.from(v.match(/../g)!,b=>parseInt(b,16));}
const unavailable=()=>Error('SENSITIVE_UNAVAILABLE');
type Keyring=Readonly<{ownerId:string;recipient:string;generation:number;roots:ReadonlyMap<number,CryptoKey>}>;
export async function importWellnessReadKeyring(raw:unknown,ownerId:string,recipient:string,generation:number):Promise<Keyring|null>{
 try{
  if(typeof raw!=='string'||raw.length>4096||!int(generation))return null;
  const p:unknown=JSON.parse(raw);if(!exact(p,['mode','ownerId','recipient','generation','roots'])||p.mode!=='wellness-keyring-v1'||p.ownerId!==ownerId||p.recipient!==recipient||p.generation!==generation||!Array.isArray(p.roots)||p.roots.length<1||p.roots.length>8)return null;
  const roots=new Map<number,CryptoKey>(),used=new Set<string>();
  for(const k of p.roots){if(!exact(k,['version','rootHex'])||!int(k.version)||!hex(k.rootHex)||roots.has(k.version)||used.has(k.rootHex)||/^0+$/.test(k.rootHex))return null;used.add(k.rootHex);const bytes=decodeRoot(k.rootHex);try{roots.set(k.version,await crypto.subtle.importKey('raw',bytes,'HKDF',false,['deriveKey']));}finally{bytes.fill(0);}}
  return Object.freeze({ownerId,recipient,generation,roots});
 }catch{return null;}
}
type CapturedEnvelope={revision:number;consentEpoch:number;envelope:{version:number;keyVersion:number;nonce:string;ciphertext:string}};
function envelope(raw:unknown):CapturedEnvelope|null{
 try{if(typeof raw!=='string'||raw.length>9000)return null;const p:unknown=JSON.parse(raw);if(!exact(p,['revision','consentEpoch','envelope'])||!revision(p.revision)||!revision(p.consentEpoch)||!exact(p.envelope,['version','keyVersion','nonce','ciphertext'])||p.envelope.version!==1||!revision(p.envelope.keyVersion)||typeof p.envelope.nonce!=='string'||typeof p.envelope.ciphertext!=='string'||JSON.stringify(p)!==raw)return null;return p as CapturedEnvelope;}catch{return null;}
}
export async function createSensitiveWellnessReader(db:AuthDatabase,a:SensitiveReadAdmission,ctx:ApplicationContext,rawKeyring:unknown,generation:number,today:string,clock:()=>number=Date.now){
 try{
  if(a.domain!=='wellness'||a.ownerId!==ctx.principal.ownerId||a.recipient!==ctx.recipientScope||a.sessionId!==ctx.principal.sessionId||generation!==a.recoveryGeneration||!date(today)||!a.keyVersions.length||!await a.current())return null;
  const ring=await importWellnessReadKeyring(rawKeyring,a.ownerId,a.recipient,generation);if(!ring||!await a.current())return null;
  const scope=[a.ownerId,a.recipient,a.profileId,generation],keyCheck=(alias:string,col:string)=>`EXISTS(SELECT 1 FROM pcc_sensitive_key_version v WHERE v.owner=${alias}.owner_id AND v.recipient=? AND v.domain='wellness' AND v.profile_id=${alias}.profile_id AND v.generation=? AND v.consent_revision=json_extract(${alias}.${col},'$.consentEpoch') AND v.key_version=json_extract(${alias}.${col},'$.envelope.keyVersion') AND v.key_version IN(${a.keyVersions.map(()=>'?').join(',')}) AND v.retained=1 AND v.revoked=0)`;
  const keyArgs:V[]=[a.recipient,generation,...a.keyVersions];
  const stmt=(sql:string,args:readonly V[])=>{if(args.length>100)throw unavailable();return db.prepare(sql).bind(...args);};
  const ksql='SELECT consent_revision AS consentEpoch,key_version AS keyVersion FROM pcc_sensitive_key_version WHERE owner=? AND recipient=? AND domain=\'wellness\' AND profile_id=? AND generation=? AND retained=1 AND revoked=0 AND key_version IN('+a.keyVersions.map(()=>'?').join(',')+') AND '+a.readPredicate.sql+' LIMIT 9';
  const ssql='SELECT CASE WHEN '+keyCheck('s','settings_json')+' THEN s.settings_json ELSE NULL END AS sealed FROM health_settings s WHERE s.owner_id=? AND s.profile_id=? AND '+a.readPredicate.sql;
  const out=await db.batch([stmt(ksql,[...scope,...a.keyVersions,...a.readPredicate.args]),stmt(ssql,[...keyArgs,a.ownerId,a.profileId,...a.readPredicate.args])]);
  if(out.length!==2||out.some(x=>x.success!==true||!Array.isArray(x.results))||out[0]!.results!.length<1||out[0]!.results!.length>8||out[1]!.results!.length!==1||!await a.current())return null;
  const rows=out[0]!.results!,keys:ApprovedKey[]=[];
  for(const k of rows){if(!exact(k,['consentEpoch','keyVersion'])||!int(k.consentEpoch)||!int(k.keyVersion)||!a.keyVersions.includes(k.keyVersion))return null;const master=ring.roots.get(k.keyVersion);if(!master)return null;keys.push(Object.freeze({consentEpoch:k.consentEpoch,keyVersion:k.keyVersion,master}));}
  const item=out[1]!.results![0];if(!exact(item,['sealed']))return null;const e=envelope(item.sealed);if(!e||!keys.some(k=>k.consentEpoch===e.consentEpoch&&k.keyVersion===e.envelope.keyVersion))return null;
  const grant:Grant=Object.freeze({ownerId:a.ownerId,profileId:a.profileId,sessionId:ctx.principal.sessionId,authorityVersion:a.selectionRevision,expiresAtMs:a.expiresAtMs,today,readAllowed:true,writeAllowed:false});
  const custody:WellnessKeyCustody={async approve(g,mode){if(mode!=='read'||JSON.stringify(g)!==JSON.stringify(grant)||!await a.current())return null;return Object.freeze({recipient:a.recipient,ownerId:a.ownerId,profileId:a.profileId,sessionId:grant.sessionId,selectionRevision:a.selectionRevision,expiresAtMs:a.expiresAtMs,settingsRevision:e.revision,readKeys:Object.freeze(keys),writeKey:null,fingerprintKey:null});}};
  const retained=async()=>{
   if(!await a.current())return false;
   const r=await db.batch([stmt(ksql,[...scope,...a.keyVersions,...a.readPredicate.args]),stmt(ssql,[...keyArgs,a.ownerId,a.profileId,...a.readPredicate.args])]);
   return r.length===2&&r.every(x=>x.success===true&&Array.isArray(x.results))&&JSON.stringify(r[0]!.results)===JSON.stringify(rows)&&JSON.stringify(r[1]!.results)===JSON.stringify([item])&&await a.current();
  };
  const protection=createHealthRecordProtection(a.recipient,custody,clock),opened=await protection.open(grant,'read');if(!opened||!await a.current())return null;
  const settings=await opened.openSettings(item.sealed);aggregate({ownerId:a.ownerId,profileId:a.profileId},today,7,settings,[],clock());if(!await retained())return null;
  async function observations(from:string,to:string){
   if(!date(from)||!date(to)||from>to||to>today||!await a.current())throw unavailable();
   // Exact scope on the data row, not only an uncorrelated admission EXISTS.
   // Denied key on any selected row yields NULL and denies the entire response.
   const sql='SELECT h.owner_id,h.profile_id,h.local_date,h.metric,h.revision,h.source,h.observed_at,h.imported_at,CASE WHEN '+keyCheck('h','value')+' THEN h.value ELSE NULL END AS sealed FROM health_observation h WHERE h.owner_id=? AND h.profile_id=? AND h.local_date BETWEEN ? AND ? AND '+a.readPredicate.sql+' ORDER BY h.local_date,h.metric LIMIT 21';
   const r=await db.batch([stmt(sql,[...keyArgs,a.ownerId,a.profileId,from,to,...a.readPredicate.args])]);if(r.length!==1||r[0]?.success!==true||!Array.isArray(r[0].results)||r[0].results.length>20||!await a.current())throw unavailable();
   const data=[];
   for(const x of r[0].results){if(!exact(x,['owner_id','profile_id','local_date','metric','revision','source','observed_at','imported_at','sealed'])||x.owner_id!==a.ownerId||x.profile_id!==a.profileId||!date(x.local_date)||!metric(x.metric)||!revision(x.revision)||!(x.source==='manual'||x.source==='native'||x.source==='pacer')||!utc(x.observed_at)||!utc(x.imported_at)||!envelope(x.sealed))throw unavailable();
    const m:ObservationMetadata={ownerId:a.ownerId,profileId:a.profileId,date:x.local_date,metric:x.metric,revision:x.revision,source:x.source,observedAt:x.observed_at,importedAt:x.imported_at};
    data.push(await opened!.openObservation(m,x.sealed));
   }
   if(!await retained())throw unavailable();return Object.freeze(data);
  }
  // Return request-scoped methods; final revalidation required before release.
  return Object.freeze({settings:async()=>{if(!await retained())throw unavailable();return structuredClone(settings);},observations,current:a.current});
 }catch{return null;}
}
