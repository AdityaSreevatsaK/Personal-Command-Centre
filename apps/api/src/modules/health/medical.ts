import {date,opaque,revision} from './domain';
export type MedicalKind='ailments'|'medicines';
export type Ailment=Readonly<{name:string;onset:string|null;status:'active'|'resolved';notes:string}>;
export type Medicine=Readonly<{name:string;dosage:string;schedule:string;start:string|null;end:string|null;status:'active'|'stopped';notes:string}>;
export type MedicalData=Ailment|Medicine;
export type MedicalScope=Readonly<{ownerId:string;recipient:string;profileId:string;kind:MedicalKind;id:string;revision:number}>;
export type MedicalEnvelope=Readonly<{version:1;keyRef:string;payload:string}>;
export type MedicalItem=Readonly<{id:string;revision:number;data:MedicalData}>;
export const medicalKind=(v:unknown):v is MedicalKind=>v==='ailments'||v==='medicines';
export const medicalId=(v:unknown):v is string=>opaque(v)&&!['write-status','create-target','reconcile'].includes(v);
export const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bytes=(s:string)=>new TextEncoder().encode(s).length;
const text=(v:unknown,min:number,max:number):v is string=>typeof v==='string'&&v.trim()===v&&bytes(v)>=min&&bytes(v)<=max&&!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u.test(v);
const optionalDate=(v:unknown):v is string|null=>v===null||date(v);
export function decodeMedicalData(kind:MedicalKind,v:unknown):MedicalData|null{
 if(kind==='ailments'&&exact(v,['name','onset','status','notes'])&&text(v.name,1,160)&&optionalDate(v.onset)&&(v.status==='active'||v.status==='resolved')&&text(v.notes,0,1200))return Object.freeze({name:v.name,onset:v.onset,status:v.status,notes:v.notes});
 if(kind==='medicines'&&exact(v,['name','dosage','schedule','start','end','status','notes'])&&text(v.name,1,160)&&text(v.dosage,0,160)&&text(v.schedule,0,160)&&optionalDate(v.start)&&optionalDate(v.end)&&(v.start===null||v.end===null||v.start<=v.end)&&(v.status==='active'||v.status==='stopped')&&text(v.notes,0,1200))return Object.freeze({name:v.name,dosage:v.dosage,schedule:v.schedule,start:v.start,end:v.end,status:v.status,notes:v.notes});
 return null;
}
const encode=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const MAX=4096;
function decode(s:unknown):Uint8Array|null{try{if(typeof s!=='string'||s.length<39||s.length>Math.ceil((MAX+28)*4/3)||!/^[A-Za-z0-9_-]+$/.test(s))return null;const b=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0));return b.length>28&&b.length<=MAX+28&&encode(b)===s?b:null;}catch{return null}}
export const validEnvelope=(v:unknown):v is MedicalEnvelope=>exact(v,['version','keyRef','payload'])&&v.version===1&&opaque(v.keyRef)&&decode(v.payload)!==null;
export function medicalAAD(s:MedicalScope,keyRef:string):Uint8Array{
 if(!opaque(s.ownerId)||!opaque(s.recipient)||!opaque(s.profileId)||!medicalKind(s.kind)||!medicalId(s.id)||!revision(s.revision)||!opaque(keyRef))throw Error('UNAVAILABLE');
 return new TextEncoder().encode(JSON.stringify(['pcc-health-medical-v1',s.ownerId,s.recipient,s.profileId,s.kind,s.id,s.revision,keyRef]));
}
function keyAllowed(key:CryptoKey,usage:KeyUsage){return key.type==='secret'&&!key.extractable&&key.algorithm.name==='AES-GCM'&&(key.algorithm as AesKeyAlgorithm).length===256&&key.usages.includes(usage);}
export async function sealMedical(s:MedicalScope,data:unknown,keyRef:string,key:CryptoKey):Promise<MedicalEnvelope>{
 const v=decodeMedicalData(s.kind,data);if(!v||!keyAllowed(key,'encrypt'))throw Error('UNAVAILABLE');
 const raw=new TextEncoder().encode(JSON.stringify(v));if(raw.length>MAX)throw Error('UNAVAILABLE');
 const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:medicalAAD(s,keyRef),tagLength:128},key,raw));
 const joined=new Uint8Array(iv.length+cipher.length);joined.set(iv);joined.set(cipher,iv.length);
 return Object.freeze({version:1,keyRef,payload:encode(joined)});
}
export async function openMedical(s:MedicalScope,envelope:unknown,key:CryptoKey):Promise<MedicalData>{
 if(!validEnvelope(envelope)||!keyAllowed(key,'decrypt'))throw Error('UNAVAILABLE');
 try{const b=decode(envelope.payload)!;const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12),additionalData:medicalAAD(s,envelope.keyRef),tagLength:128},key,b.slice(12)));const data=decodeMedicalData(s.kind,JSON.parse(raw));if(!data||JSON.stringify(data)!==raw)throw Error();return data;}catch{throw Error('UNAVAILABLE');}
}

export type MedicalReceipt=Readonly<{id:string;revision:number}>;
export type MedicalStatus=Readonly<{state:'ready'|'held'|'unavailable';pending:Readonly<{key:string;id:string;revision:number}>|null}>;
export type MedicalList=Readonly<{profileId:string;kind:MedicalKind;items:readonly MedicalItem[];nextCursor:string|null}>;
