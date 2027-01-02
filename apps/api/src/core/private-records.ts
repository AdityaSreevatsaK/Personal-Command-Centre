// Encryption at rest for private records. The key is a Worker secret, so this
// protects a leaked database, not the content from whoever runs the Worker.
export type PrivateRecordKind='note'|'prompt'|'task-note'|'task'|'goal'|'bill'|'outing'|'learning'|'expense'|'health-day'|'health-profile'|'health-condition'|'health-medicine'|'workout-plan'|'workout-exercise'|'workout-session'|'workout-stairs'|'workout-picture'|'workout-step'|'workout-daily'|'workout-amounts'|'workout-times';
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
// Room for the largest workout plan and the largest workout that the rules allow, in any script.
export const MAX_WORKOUT_RECORD_BYTES=400*1024;
// Such a plan once more, and beside it the lists for "Ready for a bit more?".
export const MAX_STEP_RECORD_BYTES=480*1024;
// 110 KB of pictures in base64, with their sizes and texts.
export const MAX_PICTURE_RECORD_BYTES=152*1024;
const FORMAT='pcc1',KEY_VERSION='k1',NONCE_BYTES=12,TAG_BYTES=16;
// The length of the sealed text for this many bytes of JSON.
export const sealedLength=(bytes:number)=>FORMAT.length+KEY_VERSION.length+2+Math.ceil((bytes+NONCE_BYTES+TAG_BYTES)*4/3);
const mostBytes=(kind:PrivateRecordKind)=>kind==='workout-plan'||kind==='workout-session'||kind==='workout-amounts'?MAX_WORKOUT_RECORD_BYTES:kind==='workout-step'?MAX_STEP_RECORD_BYTES:kind==='workout-picture'?MAX_PICTURE_RECORD_BYTES:MAX_PRIVATE_RECORD_BYTES;
const KINDS:readonly string[]=['note','prompt','task-note','task','goal','bill','outing','learning','expense','health-day','health-profile','health-condition','health-medicine','workout-plan','workout-exercise','workout-session','workout-stairs','workout-picture','workout-step','workout-daily','workout-amounts','workout-times'];
const encoder=new TextEncoder();
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const validScope=(s:PrivateRecordScope)=>!!s&&opaque(s.owner)&&KINDS.includes(s.kind)&&opaque(s.id)&&Number.isSafeInteger(s.revision)&&s.revision>=1;
const invalid=()=>Error('PRIVATE_RECORD_INVALID');
const scopeBytes=(s:PrivateRecordScope)=>encoder.encode(JSON.stringify([FORMAT,KEY_VERSION,s.owner,s.kind,s.id,s.revision]));
// The built-in conversion takes a small part of the CPU time, which the free Workers plan limits to
// 10 ms a request. Workers has it and Node 22 does not. Both ways give and accept the same text.
type BuiltIn=Readonly<{fromBase64?:(text:string,options:{alphabet:'base64url'})=>Uint8Array;prototype:{toBase64?:(this:Uint8Array,options:{alphabet:'base64url';omitPadding:true})=>string}}>;
const {fromBase64,prototype:{toBase64}}=Uint8Array as unknown as BuiltIn;
function encode(bytes:Uint8Array):string{
 if(toBase64)return toBase64.call(bytes,{alphabet:'base64url',omitPadding:true});
 let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(text).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function bytesOf(text:string):Uint8Array{
 if(fromBase64)return fromBase64.call(Uint8Array,text,{alphabet:'base64url'});
 const raw=atob(text.replace(/-/g,'+').replace(/_/g,'/')),bytes=new Uint8Array(raw.length);
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
 return bytes;
}
// Only the one form that encode gives is accepted: no padding, white space, other letters or loose bits.
function decode(text:string):Uint8Array{
 const bytes=bytesOf(text);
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
    const plain=encoder.encode(text);if(plain.length>mostBytes(scope.kind))throw invalid();
    const nonce=crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
    const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:scopeBytes(scope)},await keyFor(scope.kind),plain));
    const out=new Uint8Array(NONCE_BYTES+sealed.length);out.set(nonce);out.set(sealed,NONCE_BYTES);
    return FORMAT+'.'+KEY_VERSION+'.'+encode(out);
   }catch{throw invalid();}
  },
  async open(scope:PrivateRecordScope,sealed:string):Promise<unknown|null>{
   try{
    if(!validScope(scope)||typeof sealed!=='string'||sealed.length>sealedLength(mostBytes(scope.kind)))return null;
    const parts=sealed.split('.');if(parts.length!==3||parts[0]!==FORMAT||parts[1]!==KEY_VERSION)return null;
    const bytes=decode(parts[2]!);if(bytes.length<=NONCE_BYTES+TAG_BYTES)return null;
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,NONCE_BYTES),additionalData:scopeBytes(scope)},await keyFor(scope.kind),bytes.subarray(NONCE_BYTES));
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain)) as unknown;
   }catch{return null;}
  }
 });
}
