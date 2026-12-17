// Inactive server-only encrypted export/restore staging. No provider or live DB writer.
const MAX=4*1024*1024, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const id=(x:unknown):x is string=>typeof x==='string'&&x.length>=1&&x.length<=128&&!/[^A-Za-z0-9_-]/.test(x);
const pos=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const hex=(x:unknown):x is string=>typeof x==='string'&&x.length===64&&!/[^a-f0-9]/.test(x);
const digest=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
const encode=(b:Uint8Array)=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
function decode(s:string,max:number){if(typeof s!=='string'||!s.length||s.length>Math.ceil(max*4/3)||/[^A-Za-z0-9_-]/.test(s)||s.length%4===1)throw Error('encoding');const b=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),x=>x.charCodeAt(0));if(b.length>max||encode(b)!==s)throw Error('encoding');return b;}
export type BackupBinding=Readonly<{owner:string;generation:number;schemaVersion:number;recoveryEpoch:number;keyVersion:number}>;
export type BackupWitness=Readonly<BackupBinding & {digest:string}>;
export type KeyCustody=Readonly<{activeVersion:number;resolve(version:number):Promise<CryptoKey|null>}>;
function header(b:BackupBinding){if(!id(b.owner)||![b.generation,b.schemaVersion,b.recoveryEpoch,b.keyVersion].every(pos))throw Error('binding');return JSON.stringify(['pcc-encrypted-backup-v1',b.owner,b.generation,b.schemaVersion,b.recoveryEpoch,b.keyVersion]);}
async function key(c:KeyCustody,v:number){if(!pos(c.activeVersion)||!pos(v)||v>c.activeVersion)throw Error('version');const k=await c.resolve(v);if(!k||k.type!=='secret'||k.extractable||k.algorithm.name!=='AES-GCM'||(k.algorithm as AesKeyAlgorithm).length!==256||!k.usages.includes('encrypt')||!k.usages.includes('decrypt'))throw Error('custody');return k;}
// Witness must be retained independently of the encrypted object and restored DB.
export async function sealBackup(raw:Uint8Array,b:BackupBinding,c:KeyCustody):Promise<{bytes:Uint8Array;witness:BackupWitness}>{
 const binding=Object.freeze({...b}),aad=header(binding);if(binding.keyVersion!==c.activeVersion||!raw.length||raw.length>MAX)throw Error('bounds');const plain=Uint8Array.from(raw);
 try{const k=await key(c,binding.keyVersion),iv=crypto.getRandomValues(new Uint8Array(12));const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(aad),tagLength:128},k,plain));const bytes=enc.encode(JSON.stringify([aad,encode(iv),encode(cipher)]));return {bytes,witness:Object.freeze({...binding,digest:await digest(bytes)})};}finally{plain.fill(0);}
}
// This only returns staged bytes; caller MUST validate the database/schema and independent restore authority before activation.
export async function openBackup(bytes:Uint8Array,expected:BackupWitness,c:KeyCustody):Promise<Uint8Array|null>{
 try{const w=Object.freeze({...expected}),aad=header(w);if(!hex(w.digest)||!bytes.length||bytes.length>Math.ceil((MAX+16)*4/3)+2048)return null;const copy=Uint8Array.from(bytes);if(await digest(copy)!==w.digest)return null;const text=dec.decode(copy),p:unknown=JSON.parse(text);if(!Array.isArray(p)||p.length!==3||p[0]!==aad||typeof p[1]!=='string'||typeof p[2]!=='string'||JSON.stringify(p)!==text)return null;const iv=decode(p[1],12),cipher=decode(p[2],MAX+16);if(iv.length!==12||cipher.length<=16)return null;const k=await key(c,w.keyVersion);return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:enc.encode(aad),tagLength:128},k,cipher));}catch{return null;}
}
// Re-encrypt only an independently witnessed export, with newer generation and active key version. Retain old copy until verified durable receipt.
export async function rotateBackup(bytes:Uint8Array,old:BackupWitness,next:BackupBinding,c:KeyCustody){
 const o=Object.freeze({...old}),n=Object.freeze({...next});if(n.owner!==o.owner||n.schemaVersion!==o.schemaVersion||n.recoveryEpoch!==o.recoveryEpoch||!pos(n.generation)||n.generation<=o.generation||n.keyVersion<=o.keyVersion||n.keyVersion!==c.activeVersion)throw Error('rotation');const raw=await openBackup(bytes,o,c);if(!raw)throw Error('restore denied');try{return await sealBackup(raw,n,c);}finally{raw.fill(0);}
}
