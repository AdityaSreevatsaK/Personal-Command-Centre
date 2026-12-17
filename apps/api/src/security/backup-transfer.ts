import {sealBackup,openBackup,type BackupBinding,type BackupWitness,type KeyCustody} from './backup-envelope';
// Server-only, inactive. The existing shared executor owns the held attempt, authority,
// atomic independent receipt/witness and activation. This module never issues a receipt.
export type Transfer=Readonly<{operation:'export'|'restore-stage';owner:string;recipient:string;attemptKey:string;captureDigest:string;fence:number;authorityEpoch:number;recoveryEpoch:number;configRevision:number;mutationEpoch:number;deadlineMs:number;objectRef:string;stageRef:string|null;sourceRevision:number;sourceDigest:string;keyringDigest:string;keyringGeneration:number;backup:BackupBinding;expectedObject:Readonly<{digest:string;size:number}>|null}>;
export type Prepared=Readonly<{status:'prepared';operation:Transfer['operation'];bindingKey:string;objectRef:string;witness:BackupWitness;size:number;sourceRevision:number;sourceDigest:string;stageRef:string|null;deadlineMs:number}>;
// Explicit immutable identity and minimum proof expiry at the irreversible port boundary.
// Host must independently revalidate this context and allocation at actual I/O; it is not authority.
export type TransferIOContext=Readonly<{held:Transfer;bindingKey:string;deadlineMs:number}>;
export interface TransferPorts {
 // Independently current, exact held attempt, allocation, retention, keyring and source/object proof.
 prove(held:Transfer,key:string,signal:AbortSignal):Promise<{bindingKey:string;observedAtMs:number;expiresAtMs:number}|null>;
 custody(held:Transfer,signal:AbortSignal):Promise<{keyringDigest:string;keyringGeneration:number;keys:KeyCustody}|null>;
 // Each read must enforce the supplied cap BEFORE transport. Object writes are ciphertext only,
 // immutable, exclusive and never automatically retried. Restore staging is isolated and protected.
 readSnapshot(held:Transfer,cap:number,signal:AbortSignal):Promise<Uint8Array|null>;
 putObjectIfAbsent(ref:string,bytes:Uint8Array,signal:AbortSignal,context:TransferIOContext):Promise<boolean>;
 readObject(ref:string,cap:number,signal:AbortSignal):Promise<Uint8Array|null>;
 validateSnapshot(held:Transfer,bytes:Uint8Array,signal:AbortSignal):Promise<boolean>;
 stageIfAbsent(held:Transfer,bytes:Uint8Array,signal:AbortSignal,context:TransferIOContext):Promise<boolean>;
 readStage(held:Transfer,cap:number,signal:AbortSignal):Promise<Uint8Array|null>;
}
const MAX=4*1024*1024,OBJECT_MAX=Math.ceil((MAX+16)*4/3)+2048;
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x)&&!/[\r\n]/.test(x);
const hex=(x:unknown):x is string=>typeof x==='string'&&x.length===64&&!/[^a-f0-9]/.test(x);
const int=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
const fields=['operation','owner','recipient','attemptKey','captureDigest','fence','authorityEpoch','recoveryEpoch','configRevision','mutationEpoch','deadlineMs','objectRef','stageRef','sourceRevision','sourceDigest','keyringDigest','keyringGeneration','backup','expectedObject'] as const;
const exact=(x:unknown,keys:readonly string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const backupKey=(b:BackupBinding)=>[b.owner,b.generation,b.schemaVersion,b.recoveryEpoch,b.keyVersion];
export function transferKey(h:Transfer){return JSON.stringify(['pcc-backup-transfer-v1',...fields.map(k=>k==='backup'?backupKey(h.backup):k==='expectedObject'?(h.expectedObject?[h.expectedObject.digest,h.expectedObject.size]:null):h[k])]);}
function valid(h:Transfer){return exact(h,fields)&&['export','restore-stage'].includes(h.operation)&&[h.owner,h.recipient,h.attemptKey,h.objectRef].every(id)&&[h.captureDigest,h.sourceDigest,h.keyringDigest].every(hex)&&[h.fence,h.authorityEpoch,h.recoveryEpoch,h.configRevision,h.deadlineMs,h.sourceRevision,h.keyringGeneration].every(x=>int(x))&&int(h.mutationEpoch,0)&&exact(h.backup,['owner','generation','schemaVersion','recoveryEpoch','keyVersion'])&&h.backup.owner===h.owner&&[h.backup.generation,h.backup.schemaVersion,h.backup.recoveryEpoch,h.backup.keyVersion].every(x=>int(x))&&h.backup.recoveryEpoch<=h.recoveryEpoch&&(h.operation==='export'?h.stageRef===null&&h.expectedObject===null&&h.backup.recoveryEpoch===h.recoveryEpoch:id(h.stageRef)&&h.stageRef!==h.objectRef&&!!h.expectedObject&&exact(h.expectedObject,['digest','size'])&&hex(h.expectedObject.digest)&&int(h.expectedObject.size)&&h.expectedObject.size<=OBJECT_MAX);}
const hash=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
function owned(b:Uint8Array|null,cap:number){if(!(b instanceof Uint8Array)||!b.length||b.length>cap)throw Error('UNAVAILABLE');return Uint8Array.from(b);}
export function createBackupTransfer(ports:TransferPorts,clock:()=>number=Date.now){
 let used=false;
 return async(input:Transfer,signal:AbortSignal):Promise<Prepared|null>=>{
  if(used)return null;used=true;let plain:Uint8Array|null=null;
  try{
   const h=structuredClone(input);if(!valid(h))return null;const key=transferKey(h);let deadline=h.deadlineMs,last=0;
   function now(){const n=clock();if(signal.aborted||!int(n,0)||n<last||n>=deadline)throw Error('UNAVAILABLE');last=n;return n;}
   async function prove(){const start=now(),p=await ports.prove(structuredClone(h),key,signal),end=now();if(!p||p.bindingKey!==key||!int(p.observedAtMs,0)||p.observedAtMs<start||p.observedAtMs>end||!int(p.expiresAtMs)||p.expiresAtMs<=end||p.expiresAtMs>h.deadlineMs)throw Error('UNAVAILABLE');deadline=Math.min(deadline,p.expiresAtMs);now();}
   function ioContext():TransferIOContext{now();const held=Object.freeze({...h,backup:Object.freeze({...h.backup}),expectedObject:h.expectedObject?Object.freeze({...h.expectedObject}):null});return Object.freeze({held,bindingKey:key,deadlineMs:deadline});}
   async function checkPlain(b:Uint8Array){if(await hash(b)!==h.sourceDigest)throw Error('UNAVAILABLE');now();const copy=Uint8Array.from(b);try{if(await ports.validateSnapshot(structuredClone(h),copy,signal)!==true)throw Error('UNAVAILABLE');now();}finally{copy.fill(0);}}
   await prove();const c=await ports.custody(structuredClone(h),signal);now();if(!c||c.keyringDigest!==h.keyringDigest||c.keyringGeneration!==h.keyringGeneration)throw Error('UNAVAILABLE');
   let witness:BackupWitness,size:number;
   if(h.operation==='export'){
    plain=owned(await ports.readSnapshot(structuredClone(h),MAX,signal),MAX);await checkPlain(plain);await prove();
    const sealed=await sealBackup(plain,h.backup,c.keys);now();witness=sealed.witness;size=sealed.bytes.length;
    await prove();if(await ports.putObjectIfAbsent(h.objectRef,Uint8Array.from(sealed.bytes),signal,ioContext())!==true)throw Error('UNAVAILABLE');now();
   }else{witness=Object.freeze({...h.backup,digest:h.expectedObject!.digest});size=h.expectedObject!.size;}
   const encrypted=owned(await ports.readObject(h.objectRef,OBJECT_MAX,signal),OBJECT_MAX);now();if(encrypted.length!==size||await hash(encrypted)!==witness.digest)throw Error('UNAVAILABLE');now();
   if(h.operation==='restore-stage'){
    plain=await openBackup(encrypted,witness,c.keys);if(!plain)throw Error('UNAVAILABLE');await checkPlain(plain);await prove();
    const copy=Uint8Array.from(plain);try{if(await ports.stageIfAbsent(structuredClone(h),copy,signal,ioContext())!==true)throw Error('UNAVAILABLE');}finally{copy.fill(0);}now();
    const staged=owned(await ports.readStage(structuredClone(h),MAX,signal),MAX);try{await checkPlain(staged);}finally{staged.fill(0);}
   }
   await prove();now();return Object.freeze({status:'prepared',operation:h.operation,bindingKey:key,objectRef:h.objectRef,witness,size,sourceRevision:h.sourceRevision,sourceDigest:h.sourceDigest,stageRef:h.stageRef,deadlineMs:deadline});
  }catch{return null;}finally{plain?.fill(0);}
 };
}
