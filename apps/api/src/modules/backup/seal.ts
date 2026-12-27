// Seals a backup to the owner's public key as a standard JWE (RFC 7516, compact form):
// ECDH-ES on P-256 with a fresh key pair per file, Concat KDF (RFC 7518, 4.6.2), and
// A256GCM. The Worker never holds the recovery key, so it cannot open what it wrote.
const encoder=new TextEncoder(),CURVE={name:'ECDH',namedCurve:'P-256'} as const;
// Spaces up to the next step hide the exact size. JSON ignores them.
const SIZE_STEP=256*1024;
// One step in base64url. Anything shorter cannot be a backup.
export const MIN_SEALED_LENGTH=Math.ceil(SIZE_STEP*4/3);
// The sealed text must stay below the 10 MB that Hugging Face takes as an ordinary file.
export const MAX_BACKUP_BYTES=7*1024*1024;
// The built-in encoder needs far less CPU time, which the free plan
// limits. The loop is for a runtime without it.
function base64url(bytes:Uint8Array):string{
 const native=(bytes as Uint8Array&{toBase64?:(options:Readonly<{alphabet:'base64url';omitPadding:true}>)=>string}).toBase64;
 if(native)return native.call(bytes,{alphabet:'base64url',omitPadding:true});
 let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192) as unknown as number[]);
 return btoa(text).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
// An uncompressed P-256 point in hexadecimal. Import refuses a point off the curve.
export async function readBackupPublicKey(raw:unknown):Promise<CryptoKey|null>{
 if(typeof raw!=='string'||!/^04[0-9a-f]{128}$/.test(raw))return null;
 try{return await crypto.subtle.importKey('raw',Uint8Array.from(raw.match(/../g)!,x=>parseInt(x,16)),CURVE,false,[]);}catch{return null;}
}
async function contentKey(secret:ArrayBuffer):Promise<CryptoKey>{
 const name=encoder.encode('A256GCM'),input=new Uint8Array(4+32+4+name.length+4+4+4),view=new DataView(input.buffer);
 view.setUint32(0,1);input.set(new Uint8Array(secret),4);view.setUint32(36,name.length);input.set(name,40);
 // No party information, then the key length in bits.
 view.setUint32(input.length-4,256);
 return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',input),'AES-GCM',false,['encrypt']);
}
export async function sealForOwner(text:string,owner:CryptoKey):Promise<string>{
 const content=encoder.encode(text),size=Math.ceil(content.length/SIZE_STEP)*SIZE_STEP;
 if(!content.length||size>MAX_BACKUP_BYTES)throw Error('BACKUP_SIZE');
 const plain=new Uint8Array(size).fill(32);plain.set(content);
 const once=await crypto.subtle.generateKey(CURVE,true,['deriveBits']) as CryptoKeyPair;
 const {x,y}=await crypto.subtle.exportKey('jwk',once.publicKey);
 const header=base64url(encoder.encode(JSON.stringify({alg:'ECDH-ES',enc:'A256GCM',epk:{kty:'EC',crv:'P-256',x,y}})));
 const key=await contentKey(await crypto.subtle.deriveBits({name:'ECDH',public:owner},once.privateKey,256));
 const iv=crypto.getRandomValues(new Uint8Array(12)),sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(header),tagLength:128},key,plain));
 // The empty second part is the wrapped key, which direct key agreement does not have.
 return [header,'',base64url(iv),base64url(sealed.subarray(0,-16)),base64url(sealed.subarray(-16))].join('.');
}
