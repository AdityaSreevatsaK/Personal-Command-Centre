// Proposed wellness-only ciphertext codec. No admission, consent or key provisioning.
export type WellnessBinding=Readonly<{ownerId:string;profileId:string;domain:'observation'|'medical'|'settings'|'receipt';recordId:string;revision:number;consentEpoch:number;keyVersion:number}>;
export type WellnessCiphertext=Readonly<{version:1;keyVersion:number;nonce:string;ciphertext:string}>;
const enc=new TextEncoder();
const opaque=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const valid=(b:WellnessBinding)=>opaque(b.ownerId)&&opaque(b.profileId)&&opaque(b.recordId)&&['observation','medical','settings','receipt'].includes(b.domain)&&integer(b.revision)&&integer(b.consentEpoch)&&integer(b.keyVersion);
const hex=(x:Uint8Array)=>Array.from(x,v=>v.toString(16).padStart(2,'0')).join('');
const unhex=(x:string)=>Uint8Array.from(x.match(/../g)??[],v=>parseInt(v,16));
const aad=(b:WellnessBinding)=>enc.encode(JSON.stringify(['pcc-wellness-v1',b.ownerId,b.profileId,b.domain,b.recordId,b.revision,b.consentEpoch,b.keyVersion]));
// Master is a separate non-extractable HKDF key from reviewed wellness custody.
// Never import auth, OAuth, task cursor or provider API keys here.
async function derive(master:CryptoKey,b:WellnessBinding):Promise<CryptoKey>{
 if(!valid(b)||master.type!=='secret'||master.extractable||master.algorithm.name!=='HKDF'||!master.usages.includes('deriveKey'))throw Error('WELLNESS_CRYPTO_DENIED');
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('pcc-wellness-profile-key-v1'),info:enc.encode(JSON.stringify([b.ownerId,b.profileId,b.domain,b.keyVersion]))},master,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function sealWellness(master:CryptoKey,binding:WellnessBinding,bytes:Uint8Array):Promise<WellnessCiphertext|null>{
 try{const b=structuredClone(binding);if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>4096)return null;const input=new Uint8Array(bytes);try{const key=await derive(master,b),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(b),tagLength:128},key,input);return Object.freeze({version:1,keyVersion:b.keyVersion,nonce:hex(iv),ciphertext:hex(new Uint8Array(cipher))});}finally{input.fill(0);}}catch{return null;}
}
export async function openWellness(master:CryptoKey,binding:WellnessBinding,envelope:unknown):Promise<Uint8Array|null>{
 try{const b=structuredClone(binding),e=structuredClone(envelope);if(!e||typeof e!=='object'||Array.isArray(e))return null;const x=e as Record<string,unknown>;
 if(Object.keys(x).length!==4||x.version!==1||x.keyVersion!==b.keyVersion||typeof x.nonce!=='string'||!/^[0-9a-f]{24}$/.test(x.nonce)||typeof x.ciphertext!=='string'||x.ciphertext.length<34||x.ciphertext.length>8224||x.ciphertext.length%2!==0||!/^[0-9a-f]+$/.test(x.ciphertext))return null;
 const key=await derive(master,b),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(x.nonce),additionalData:aad(b),tagLength:128},key,unhex(x.ciphertext));return new Uint8Array(plain);
 }catch{return null;}
}
