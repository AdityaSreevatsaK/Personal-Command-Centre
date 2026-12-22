// Browser-only key custody for the existing NotesClient/NoteKeys interface.
// The high entropy unlock secret remains with the owner. Only the wrapped
// envelope is uploadable; plaintext DEKs are never sent to a server.
import type {ClientScope,NoteKey,NoteKeys} from './notes-client';
const enc=new TextEncoder();
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const bytes=(v:unknown,n:number):Uint8Array|null=>typeof v==='string'&&v.length===n*2&&/^[a-f0-9]+$/.test(v)?Uint8Array.from(v.match(/../g)!,x=>parseInt(x,16)):null;
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const pos=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const exact=(x:unknown,keys:readonly string[]):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export type DocumentKeyScope=Readonly<{ownerScope:string;recipient:string;profileId:string;generation:number;instanceKey:string}>;
export type WrappedDocumentKey=Readonly<{version:1;keyVersion:number;keyRef:string;salt:string;iv:string;ciphertext:string}>;
const binding=(s:DocumentKeyScope)=>opaque(s.ownerScope)&&opaque(s.recipient)&&opaque(s.profileId)&&pos(s.generation)&&opaque(s.instanceKey);
const aad=(s:DocumentKeyScope,k:Pick<WrappedDocumentKey,'keyRef'|'keyVersion'>)=>enc.encode(JSON.stringify(['pcc-document-keyring-v1',s.ownerScope,s.recipient,s.profileId,s.generation,k.keyVersion,k.keyRef]));
async function wrapping(secret:Uint8Array,salt:Uint8Array,s:DocumentKeyScope,k:Pick<WrappedDocumentKey,'keyRef'|'keyVersion'>){
 if(secret.length!==32||secret.every(v=>v===0))throw Error('NOTE_UNAVAILABLE');
 const copy=new Uint8Array(secret);
 try{const root=await crypto.subtle.importKey('raw',copy,'HKDF',false,['deriveKey']);return await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:aad(s,k)},root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}finally{copy.fill(0);}
}
export async function newWrappedDocumentKey(scope:DocumentKeyScope,secret:Uint8Array,keyVersion:number,current:()=>Promise<boolean>):Promise<WrappedDocumentKey|null>{
 try{
  const s=Object.freeze({...scope});if(!binding(s)||!pos(keyVersion)||!await current())return null;
  const raw=crypto.getRandomValues(new Uint8Array(32)),salt=crypto.getRandomValues(new Uint8Array(32)),iv=crypto.getRandomValues(new Uint8Array(12)),keyRef=hex(crypto.getRandomValues(new Uint8Array(16))),k={keyRef,keyVersion};
  try{const key=await wrapping(secret,salt,s,k),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128,additionalData:aad(s,k)},key,raw);return await current()?Object.freeze({version:1,...k,salt:hex(salt),iv:hex(iv),ciphertext:hex(new Uint8Array(cipher))}):null;}finally{raw.fill(0);}
 }catch{return null;}
}
export async function unlockDocumentKeys(scope:DocumentKeyScope,secret:Uint8Array,ring:readonly unknown[],allowedVersions:readonly number[],writeRef:string|null,current:()=>Promise<boolean>):Promise<(NoteKeys&{retire():void})|null>{
 const keys=new Map<string,NoteKey>();let retired=false;
 function retire(){retired=true;keys.clear();}
 async function live(){try{if(retired||!await current()){retire();return false;}return !retired;}catch{retire();return false;}}
 try{
  const s=Object.freeze({...scope});if(!binding(s)||ring.length<1||ring.length>8||allowedVersions.length<1||allowedVersions.length>8||!allowedVersions.every(pos)||!await live())return null;
  const refs=new Set<string>(),versions=new Set<number>();
  for(const row of ring){
   if(!exact(row,['version','keyVersion','keyRef','salt','iv','ciphertext'])||row.version!==1||!pos(row.keyVersion)||!allowedVersions.includes(row.keyVersion)||!opaque(row.keyRef)||refs.has(row.keyRef)||versions.has(row.keyVersion))throw Error('NOTE_UNAVAILABLE');
   const salt=bytes(row.salt,32),iv=bytes(row.iv,12),cipher=bytes(row.ciphertext,48);if(!salt||!iv||!cipher)throw Error('NOTE_UNAVAILABLE');
   const k={keyRef:row.keyRef,keyVersion:row.keyVersion},wrap=await wrapping(secret,salt,s,k),plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,tagLength:128,additionalData:aad(s,k)},wrap,cipher));
   try{if(plain.length!==32||!await live())throw Error('NOTE_UNAVAILABLE');const key=await crypto.subtle.importKey('raw',plain,'AES-GCM',false,['encrypt','decrypt']);if(!await live())throw Error('NOTE_UNAVAILABLE');keys.set(k.keyRef,Object.freeze({keyRef:k.keyRef,key}));refs.add(k.keyRef);versions.add(k.keyVersion);}finally{plain.fill(0);}
  }
  if(writeRef!==null&&!keys.has(writeRef))throw Error('NOTE_UNAVAILABLE');
  const match=(c:ClientScope)=>c.ownerScope===s.ownerScope&&c.instanceKey===s.instanceKey;
  return Object.freeze({retire,async write(c:ClientScope){if(!match(c)||!await live()||writeRef===null)return null;return keys.get(writeRef)??null;},async read(c:ClientScope,ref:string){if(!match(c)||!await live())return null;return keys.get(ref)??null;}});
 }catch{retire();return null;}
}
