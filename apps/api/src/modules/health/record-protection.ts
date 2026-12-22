import {date,metric,opaque,revision,utc,validValue,type Observation,type Settings,type Metric} from './domain';
import type {Grant} from './service';
import {sealWellness,openWellness,type WellnessBinding,type WellnessCiphertext} from './wellness-crypto';
type RecordDomain='observation'|'settings';
export type ApprovedKey=Readonly<{consentEpoch:number;keyVersion:number;master:CryptoKey}>;
export type ApprovedWellnessKeys=Readonly<{recipient:string;ownerId:string;profileId:string;sessionId:string;selectionRevision:number;expiresAtMs:number;settingsRevision:number;readKeys:readonly ApprovedKey[];writeKey:ApprovedKey|null;fingerprintKey:CryptoKey|null}>;
export type HealthFingerprint=Readonly<{day:string;metric:Metric;expected:number|null;key:string;digest:string}>;
export interface WellnessKeyCustody{
 /** Independent current consent, step-up, retention, key approval and settings revision.
  * Selection revision is NOT consent epoch. Historical keys require explicit approval.
  * The fingerprint key is separately scoped and stable for retained receipts; rotate
  * only with a reviewed receipt-retention transition, not during ordinary encryption rotation. */
 approve(grant:Grant,mode:'read'|'write'):Promise<ApprovedWellnessKeys|null>;
}
export type ObservationMetadata=Omit<Observation,'value'>;
export interface HealthRecordSession{
 current(grant:Grant):boolean;
 openObservation(metadata:ObservationMetadata,stored:unknown):Promise<Observation>;
 sealObservation(observation:Observation):Promise<string>;
 openSettings(stored:unknown):Promise<Settings>;
 sealSettings(settings:Settings,expectedRevision:number):Promise<string>;
 protectFingerprint(attempt:HealthFingerprint):Promise<string>;
}
export interface HealthRecordProtection{open(grant:Grant,mode:'read'|'write'):Promise<HealthRecordSession|null>}
const denied=()=>Error('UNAVAILABLE');
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hex=(x:ArrayBuffer)=>Array.from(new Uint8Array(x),n=>n.toString(16).padStart(2,'0')).join('');
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const hash=async(x:unknown)=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(x))));
const validKey=(k:ApprovedKey)=>revision(k.consentEpoch)&&revision(k.keyVersion)&&k.master.type==='secret'&&!k.master.extractable&&k.master.algorithm.name==='HKDF'&&k.master.usages.includes('deriveKey');
const fingerprintKey=(key:CryptoKey|null)=>!!key&&key.type==='secret'&&!key.extractable&&key.algorithm.name==='HMAC'&&(key.algorithm as HmacKeyAlgorithm).hash.name==='SHA-256'&&(key.algorithm as HmacKeyAlgorithm).length===256&&key.usages.includes('sign');
const validMetadata=(o:ObservationMetadata,g:Grant)=>o.ownerId===g.ownerId&&o.profileId===g.profileId&&date(o.date)&&metric(o.metric)&&revision(o.revision)&&(o.source==='manual'||(o.source==='native'&&(o.metric==='steps'||o.metric==='distanceMm'))||(o.source==='pacer'&&(o.metric==='steps'||o.metric==='weightG')))&&utc(o.observedAt)&&utc(o.importedAt)&&o.observedAt<=o.importedAt;
const metadata=(o:Observation):ObservationMetadata=>({ownerId:o.ownerId,profileId:o.profileId,date:o.date,metric:o.metric,revision:o.revision,source:o.source,observedAt:o.observedAt,importedAt:o.importedAt});
function storedEnvelope(raw:unknown){
 if(typeof raw!=='string'||raw.length>9000)throw denied();
 const value:unknown=JSON.parse(raw);if(!exact(value,['revision','consentEpoch','envelope'])||!revision(value.revision)||!revision(value.consentEpoch)||!exact(value.envelope,['version','keyVersion','nonce','ciphertext'])||value.envelope.version!==1||!revision(value.envelope.keyVersion)||JSON.stringify(value)!==raw)throw denied();
 return {revision:value.revision,consentEpoch:value.consentEpoch,envelope:value.envelope as WellnessCiphertext};
}
/** Request-lifetime encryption session; no browser storage, cross-request cache,
 * plaintext fallback, generated grants, or key material from request/SQL fields. */
export function createHealthRecordProtection(recipient:string,custody:WellnessKeyCustody,clock:()=>number=Date.now):HealthRecordProtection{
 if(!opaque(recipient))throw denied();
 return Object.freeze({async open(grant:Grant,mode:'read'|'write'):Promise<HealthRecordSession|null>{try{
  const g=Object.freeze({...grant});if(!opaque(g.ownerId)||!opaque(g.profileId)||!opaque(g.sessionId)||!revision(g.authorityVersion)||!revision(g.expiresAtMs)||!date(g.today)||g.readAllowed!==true||(mode==='write'&&g.writeAllowed!==true)||clock()>=g.expiresAtMs)return null;
  const a=await custody.approve(g,mode);if(!a||a.recipient!==recipient||a.ownerId!==g.ownerId||a.profileId!==g.profileId||a.sessionId!==g.sessionId||a.selectionRevision!==g.authorityVersion||!revision(a.expiresAtMs)||a.expiresAtMs>g.expiresAtMs||clock()>=a.expiresAtMs||!revision(a.settingsRevision)||!Array.isArray(a.readKeys)||a.readKeys.length<1||a.readKeys.length>8||!a.readKeys.every(validKey))return null;
  const readKeys=a.readKeys.map(k=>Object.freeze({...k})),keyIds=new Set(readKeys.map(k=>k.consentEpoch+':'+k.keyVersion));if(keyIds.size!==readKeys.length)return null;
  const writeKey=a.writeKey?Object.freeze({...a.writeKey}):null,signKey=a.fingerprintKey;
  if(mode==='write'&&(!writeKey||!validKey(writeKey)||!readKeys.some(k=>k.consentEpoch===writeKey.consentEpoch&&k.keyVersion===writeKey.keyVersion&&k.master===writeKey.master)||!fingerprintKey(signKey)))return null;
  const expiry=a.expiresAtMs,settingsRevision=a.settingsRevision;
  const current=(candidate:Grant)=>clock()<expiry&&JSON.stringify(candidate)===JSON.stringify(g);
  const live=()=>{if(!current(g))throw denied()};
  async function binding(domain:RecordDomain,id:string,rev:number,k:ApprovedKey):Promise<WellnessBinding>{
   // Recipient scope is included in the authenticated record identity without changing S07's codec.
   return {ownerId:g.ownerId,profileId:g.profileId,domain,recordId:await hash(['pcc-wellness-record-v1',recipient,domain,id]),revision:rev,consentEpoch:k.consentEpoch,keyVersion:k.keyVersion};
  }
  async function seal(domain:RecordDomain,id:string,rev:number,data:unknown){live();if(mode!=='write'||!writeKey)throw denied();const plaintext=encoder.encode(JSON.stringify(data));try{const e=await sealWellness(writeKey.master,await binding(domain,id,rev,writeKey),plaintext);live();if(!e)throw denied();return JSON.stringify({revision:rev,consentEpoch:writeKey.consentEpoch,envelope:e});}finally{plaintext.fill(0)}}
  async function open(domain:RecordDomain,id:string,rev:number,stored:unknown):Promise<unknown>{live();const row=storedEnvelope(stored);if(row.revision!==rev)throw denied();const k=readKeys.find(k=>k.consentEpoch===row.consentEpoch&&k.keyVersion===row.envelope.keyVersion);if(!k)throw denied();const plaintext=await openWellness(k.master,await binding(domain,id,rev,k),row.envelope);if(!plaintext)throw denied();try{live();const raw=decoder.decode(plaintext),value:unknown=JSON.parse(raw);if(JSON.stringify(value)!==raw)throw denied();return value;}finally{plaintext.fill(0)}}
  const api:HealthRecordSession={current,
   async openObservation(m,stored){if(!validMetadata(m,g))throw denied();const value=await open('observation',m.date+'_'+m.metric,m.revision,stored);if(!exact(value,['date','metric','source','observedAt','importedAt','value'])||value.date!==m.date||value.metric!==m.metric||value.source!==m.source||value.observedAt!==m.observedAt||value.importedAt!==m.importedAt||!validValue(m.metric,value.value))throw denied();return {...m,value:value.value};},
   async sealObservation(o){if(!validMetadata(metadata(o),g)||!validValue(o.metric,o.value))throw denied();return seal('observation',o.date+'_'+o.metric,o.revision,{date:o.date,metric:o.metric,source:o.source,observedAt:o.observedAt,importedAt:o.importedAt,value:o.value});},
   async openSettings(stored){const v=await open('settings','settings',settingsRevision,stored);if(!v||typeof v!=='object'||Array.isArray(v))throw denied();return v as Settings;},
   async sealSettings(settings,expectedRevision){if(expectedRevision!==settingsRevision)throw denied();return seal('settings','settings',settingsRevision,settings);},
   async protectFingerprint(a){live();if(mode!=='write'||!signKey||!date(a.day)||!metric(a.metric)||!opaque(a.key)||!(a.expected===null||revision(a.expected))||!(/^[0-9a-f]{64}$/.test(a.digest)))throw denied();const output=hex(await crypto.subtle.sign('HMAC',signKey,encoder.encode(JSON.stringify(['pcc-wellness-fingerprint-v1',g.ownerId,recipient,g.profileId,a.day,a.metric,a.expected,a.key,a.digest]))));live();return output;}
  };return Object.freeze(api);
 }catch{return null}}});
}
