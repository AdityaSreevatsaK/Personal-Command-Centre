// Server-only wrapped backup data keys. Independent witness and root custody are supplied by the host.
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const pos=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function bytes(s:unknown,n:number){if(typeof s!=='string'||s.length!==Math.ceil(n*4/3)||!/^[A-Za-z0-9_-]+$/.test(s))throw Error('encoding');const x=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));if(x.length!==n||b64(x)!==s)throw Error('encoding');return x;}
const digest=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
export type KeyringBinding=Readonly<{owner:string;rootVersion:number;generation:number;activeVersion:number}>;
export type KeyringWitness=Readonly<KeyringBinding&{digest:string}>;
export type WrappedKeyring=Readonly<{bytes:Uint8Array;witness:KeyringWitness}>;
type Entry=readonly [number,string,string];
const MAX_KEYS=32,MAX_BYTES=8192;
function valid(b:KeyringBinding){return id(b.owner)&&pos(b.rootVersion)&&pos(b.generation)&&pos(b.activeVersion)&&b.activeVersion<=MAX_KEYS&&b.generation===b.activeVersion;}
function rootValid(k:CryptoKey){return k.type==='secret'&&!k.extractable&&k.algorithm.name==='AES-GCM'&&(k.algorithm as AesKeyAlgorithm).length===256&&k.usages.includes('encrypt')&&k.usages.includes('decrypt');}
const aad=(b:KeyringBinding,v:number)=>enc.encode(JSON.stringify(['pcc-backup-key-wrap-v1',b.owner,b.rootVersion,v]));
const serial=(b:KeyringBinding,e:readonly Entry[])=>JSON.stringify(['pcc-backup-keyring-v1',b.owner,b.rootVersion,b.generation,b.activeVersion,e]);
async function wrap(b:KeyringBinding,root:CryptoKey):Promise<Entry>{const raw=crypto.getRandomValues(new Uint8Array(32)),iv=crypto.getRandomValues(new Uint8Array(12));try{const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(b,b.activeVersion),tagLength:128},root,raw));return [b.activeVersion,b64(iv),b64(cipher)];}finally{raw.fill(0);}}
async function unwrap(b:KeyringBinding,e:Entry,root:CryptoKey){const raw=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(e[1],12),additionalData:aad(b,e[0]),tagLength:128},root,bytes(e[2],48)));try{if(raw.length!==32)throw Error('key');return await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);}finally{raw.fill(0);}}
async function packageRing(b:KeyringBinding,e:readonly Entry[]):Promise<WrappedKeyring>{const data=enc.encode(serial(b,e));return Object.freeze({bytes:data,witness:Object.freeze({...b,digest:await digest(data)})});}
async function verified(input:Uint8Array,witness:KeyringWitness,root:CryptoKey){const b=Object.freeze({...witness});if(!valid(b)||!hex(b.digest)||!rootValid(root)||input.length<1||input.length>MAX_BYTES)throw Error('binding');const copy=Uint8Array.from(input);if(await digest(copy)!==b.digest)throw Error('witness');const text=dec.decode(copy),v:unknown=JSON.parse(text);if(!Array.isArray(v)||v.length!==6||v[0]!=='pcc-backup-keyring-v1'||v[1]!==b.owner||v[2]!==b.rootVersion||v[3]!==b.generation||v[4]!==b.activeVersion||!Array.isArray(v[5])||v[5].length!==b.activeVersion)throw Error('shape');const entries:Entry[]=[],keys=new Map<number,CryptoKey>();for(const [i,e] of v[5].entries()){if(!Array.isArray(e)||e.length!==3||e[0]!==i+1||typeof e[1]!=='string'||typeof e[2]!=='string')throw Error('entry');const entry:Entry=[i+1,e[1],e[2]];entries.push(entry);keys.set(i+1,await unwrap(b,entry,root));}if(serial(b,entries)!==text)throw Error('canonical');return {b,entries,keys};}
// First enrolment only; the host must independently prove no existing ring and atomically admit the witness.
export async function createBackupKeyring(owner:string,rootVersion:number,root:CryptoKey):Promise<WrappedKeyring>{const b={owner,rootVersion,generation:1,activeVersion:1};if(!valid(b)||!rootValid(root))throw Error('binding');return packageRing(b,[await wrap(b,root)]);}
// Only the independently retained current witness is accepted. Returned candidate is not a durable receipt.
export async function rotateBackupKeyring(input:Uint8Array,witness:KeyringWitness,root:CryptoKey):Promise<WrappedKeyring>{const old=await verified(input,witness,root);const b={owner:old.b.owner,rootVersion:old.b.rootVersion,generation:old.b.generation+1,activeVersion:old.b.activeVersion+1};if(!valid(b))throw Error('rotation');return packageRing(b,[...old.entries,await wrap(b,root)]);}
export async function openBackupKeyring(input:Uint8Array,witness:KeyringWitness,root:CryptoKey){try{const {b,keys}=await verified(input,witness,root);return Object.freeze({activeVersion:b.activeVersion,async resolve(version:number){return pos(version)?keys.get(version)??null:null;}});}catch{return null;}}
