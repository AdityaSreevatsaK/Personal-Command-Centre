// Verify an independently retained owner-signed ciphertext checkpoint before
// a recovery transition. No restore, export or live authority is inferred.
const enc=new TextEncoder();
const digest=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const int=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export type RecoveryCheckpoint=Readonly<{version:1;owner:string;recipient:string;generation:number;createdAtMs:number;schemaDigest:string;backupDigest:string;backupBytes:number;wellnessEpoch:number;documentsEpoch:number;retentionDigest:string;receiptsDigest:string}>;
export async function verifySensitiveCheckpoint(raw:string,signature:Uint8Array,backup:Uint8Array,publicKey:CryptoKey,expected:Readonly<{owner:string;recipient:string;generation:number;schemaDigest:string;minWellnessEpoch:number;minDocumentsEpoch:number;latestDigest:string;nowMs:number}>):Promise<RecoveryCheckpoint|null>{
 try{
  if(typeof raw!=='string'||raw.length>4096||signature.length!==64||backup.length<1||backup.length>4*1024*1024||publicKey.type!=='public'||publicKey.algorithm.name!=='ECDSA'||(publicKey.algorithm as EcKeyAlgorithm).namedCurve!=='P-256'||!publicKey.usages.includes('verify')||!hex(expected.latestDigest)||!int(expected.nowMs)||!int(expected.minWellnessEpoch)||!int(expected.minDocumentsEpoch))return null;
  // Snapshot mutable caller buffers and external expectations before awaiting.
  const pinned=Object.freeze({...expected}),backupCopy=new Uint8Array(backup),signatureCopy=new Uint8Array(signature);
  const p:unknown=JSON.parse(raw);
  if(!exact(p,['version','owner','recipient','generation','createdAtMs','schemaDigest','backupDigest','backupBytes','wellnessEpoch','documentsEpoch','retentionDigest','receiptsDigest'])||p.version!==1||p.owner!==pinned.owner||p.recipient!==pinned.recipient||p.generation!==pinned.generation||!int(p.generation)||p.generation<1||!int(p.createdAtMs)||p.createdAtMs>pinned.nowMs||p.schemaDigest!==pinned.schemaDigest||!hex(p.schemaDigest)||!hex(p.backupDigest)||p.backupBytes!==backupCopy.length||!int(p.wellnessEpoch)||p.wellnessEpoch<pinned.minWellnessEpoch||!int(p.documentsEpoch)||p.documentsEpoch<pinned.minDocumentsEpoch||!hex(p.retentionDigest)||!hex(p.receiptsDigest)||JSON.stringify(p)!==raw)return null;
  const bytes=enc.encode(raw);
  if(await digest(bytes)!==pinned.latestDigest||await digest(backupCopy)!==p.backupDigest||!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,signatureCopy,bytes))return null;
  return Object.freeze({...p}) as RecoveryCheckpoint;
 }catch{return null;}
}
