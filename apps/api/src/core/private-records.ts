// Encryption at rest for private records. The key is a Worker secret, so this
// protects a leaked database, not the content from whoever runs the Worker.
export type PrivateRecordKind='note'|'prompt'|'task-note'|'task'|'goal'|'bill'|'health-day'|'health-profile'|'health-condition'|'health-medicine';
export type PrivateRecordScope=Readonly<{owner:string;kind:PrivateRecordKind;id:string;revision:number}>;
export interface PrivateRecordBox{
 // Throws one fixed error for a bad scope or an oversized or non-JSON value.
 seal(scope:PrivateRecordScope,value:unknown):Promise<string>;
 // Null for anything that is not exactly this record at this revision.
 open(scope:PrivateRecordScope,sealed:string):Promise<unknown|null>;
 // 64 hexadecimal characters, always the same for one text and key, that reveal neither.
 mark(text:string):Promise<string>;
}
// Serialised JSON bytes: a 32 KB note stays within this even when fully escaped.
export const MAX_PRIVATE_RECORD_BYTES=72*1024;
const FORMAT='pcc1',KEY_VERSION='k1',NONCE_BYTES=12,TAG_BYTES=16;
const MAX_SEALED_CHARS=FORMAT.length+KEY_VERSION.length+2+Math.ceil((MAX_PRIVATE_RECORD_BYTES+NONCE_BYTES+TAG_BYTES)*4/3);
const KINDS:readonly string[]=['note','prompt','task-note','task','goal','bill','health-day','health-profile','health-condition','health-medicine'];
const encoder=new TextEncoder();
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const validScope=(s:PrivateRecordScope)=>!!s&&opaque(s.owner)&&KINDS.includes(s.kind)&&opaque(s.id)&&Number.isSafeInteger(s.revision)&&s.revision>=1;
const invalid=()=>Error('PRIVATE_RECORD_INVALID');
const scopeBytes=(s:PrivateRecordScope)=>encoder.encode(JSON.stringify([FORMAT,KEY_VERSION,s.owner,s.kind,s.id,s.revision]));
function encode(bytes:Uint8Array):string{
 let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(text).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function decode(text:string):Uint8Array{
 // A loop, because Uint8Array.from with a callback costs more here than the decryption itself.
 const raw=atob(text.replace(/-/g,'+').replace(/_/g,'/')),bytes=new Uint8Array(raw.length);
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
 if(encode(bytes)!==text)throw invalid();return bytes;
}
export async function createPrivateRecordBox(rawKey:unknown):Promise<PrivateRecordBox|null>{
 if(typeof rawKey!=='string'||!/^[0-9a-f]{64}$/.test(rawKey))return null;
 let master:CryptoKey;
 const raw=Uint8Array.from(rawKey.match(/../g)!,x=>parseInt(x,16));
 try{master=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);}catch{return null;}finally{raw.fill(0);}
 const keys=new Map<PrivateRecordKind,Promise<CryptoKey>>();
 const keyFor=(kind:PrivateRecordKind)=>{
  let key=keys.get(kind);
  if(!key){key=crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('PCC-private-records-v1'),info:encoder.encode(KEY_VERSION+':'+kind)},master,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);keys.set(kind,key);}
  return key;
 };
 const markKey=()=>crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('PCC-private-records-v1'),info:encoder.encode(KEY_VERSION+':mark')},master,{name:'HMAC',hash:'SHA-256',length:256},false,['sign']);
 let marks:Promise<CryptoKey>|undefined;
 return Object.freeze({
  async mark(text:string){
   const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',await (marks??=markKey()),encoder.encode(text)));
   return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  },
  async seal(scope:PrivateRecordScope,value:unknown){
   try{
    // Null is how open reports failure, so it can never be a stored value.
    if(!validScope(scope)||value===null)throw invalid();
    const text=JSON.stringify(value);if(typeof text!=='string')throw invalid();
    const plain=encoder.encode(text);if(plain.length>MAX_PRIVATE_RECORD_BYTES)throw invalid();
    const nonce=crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
    const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:scopeBytes(scope)},await keyFor(scope.kind),plain));
    const out=new Uint8Array(NONCE_BYTES+sealed.length);out.set(nonce);out.set(sealed,NONCE_BYTES);
    return FORMAT+'.'+KEY_VERSION+'.'+encode(out);
   }catch{throw invalid();}
  },
  async open(scope:PrivateRecordScope,sealed:string):Promise<unknown|null>{
   try{
    if(!validScope(scope)||typeof sealed!=='string'||sealed.length>MAX_SEALED_CHARS)return null;
    const parts=sealed.split('.');if(parts.length!==3||parts[0]!==FORMAT||parts[1]!==KEY_VERSION)return null;
    const bytes=decode(parts[2]!);if(bytes.length<=NONCE_BYTES+TAG_BYTES)return null;
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,NONCE_BYTES),additionalData:scopeBytes(scope)},await keyFor(scope.kind),bytes.subarray(NONCE_BYTES));
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain)) as unknown;
   }catch{return null;}
  }
 });
}
