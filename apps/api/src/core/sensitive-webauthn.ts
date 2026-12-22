// Actual maintained WebAuthn verifier for sensitive-primary-v1. No default
// credential, no identity/elevation from browser claims, no network attestation.
// The shared authority must bind the expected challenge and atomically consume
// it with the credential CAS; these pure verification functions do not grant access.
// The locked asn1js declaration graph has upstream TS2611 errors under TS5.8.
// Use a deliberately narrow, runtime-validated CommonJS boundary to the
// actual installed package. Keep all application/other library type checks;
// do not use skipLibCheck, a substitute verifier, or a dynamic module name.
type Expected={response:unknown;expectedChallenge:(value:string)=>Promise<boolean>;expectedOrigin:string;expectedRPID:string;expectedType:string;requireUserVerification:true};
type RegistrationResult={verified:boolean;registrationInfo?:{origin:string;rpID:string;userVerified:boolean;credential:{id:string;publicKey:Uint8Array;counter:number}}};
type AuthenticationResult={verified:boolean;authenticationInfo:{origin:string;rpID:string;credentialID:string;userVerified:boolean;newCounter:number}};
declare function require(name:'@simplewebauthn/server'):{verifyAuthenticationResponse:(o:Expected&{credential:{id:string;publicKey:Uint8Array;counter:number}})=>Promise<AuthenticationResult>;verifyRegistrationResponse:(o:Expected&{requireUserPresence:true;supportedAlgorithmIDs:readonly number[]})=>Promise<RegistrationResult>};
declare function require(name:'@simplewebauthn/server/helpers'):{decodeAttestationObject:(b:Uint8Array)=>Map<string,unknown>;decodeCredentialPublicKey:(b:Uint8Array)=>Map<number,unknown>;isoBase64URL:{toBuffer:(x:string)=>Uint8Array;fromBuffer:(x:Uint8Array)=>string}};
const {verifyAuthenticationResponse,verifyRegistrationResponse}=require('@simplewebauthn/server');
const {decodeAttestationObject,decodeCredentialPublicKey,isoBase64URL}=require('@simplewebauthn/server/helpers');
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const hex=(x:ArrayBuffer)=>Array.from(new Uint8Array(x),b=>b.toString(16).padStart(2,'0')).join('');
const digest=async(bytes:Uint8Array)=>hex(await crypto.subtle.digest('SHA-256',bytes));
const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=4294967295;
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const encode64=(x:Uint8Array)=>isoBase64URL.fromBuffer(x);
function bytes(x:unknown,min:number,max:number):Uint8Array|null{
 if(typeof x!=='string'||x.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(x))return null;
 try{const v=isoBase64URL.toBuffer(x);return v.length>=min&&v.length<=max&&encode64(v)===x?v:null;}catch{return null;}
}
function rp(origin:string):string|null{try{const u=new URL(origin);return u.origin===origin&&u.protocol==='https:'&&u.port===''&&/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(u.hostname)?u.hostname:null;}catch{return null;}}
export async function sensitiveChallengeHash(challenge:string){const b=bytes(challenge,32,32);if(!b)throw Error('SENSITIVE_UNAVAILABLE');return digest(b);}
export async function newSensitiveChallenge(){const challenge=encode64(crypto.getRandomValues(new Uint8Array(32)));return Object.freeze({challenge,hash:await sensitiveChallengeHash(challenge)});}
export async function sensitiveUserHandle(owner:string,recipient:string){return encode64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(['pcc-webauthn-user-v1',owner,recipient])))));}
export type SensitiveCredential=Readonly<{id:string;publicKey:string;fingerprint:string;counter:number}>;
export async function credentialFingerprint(id:string,publicKey:string):Promise<string>{
 if(!bytes(id,16,1024)||!bytes(publicKey,1,2048))throw Error('SENSITIVE_UNAVAILABLE');
 return digest(encoder.encode(JSON.stringify(['pcc-webauthn-credential-v1',id,publicKey])));
}
function clientOK(raw:unknown,origin:string,type:'webauthn.create'|'webauthn.get'){
 const v=bytes(raw,1,2048);if(!v)return false;const c:unknown=JSON.parse(decoder.decode(v));
 return object(c)&&c.type===type&&c.origin===origin&&(!Object.hasOwn(c,'crossOrigin')||c.crossOrigin===false)&&!Object.hasOwn(c,'topOrigin')&&bytes(c.challenge,32,32)!==null;
}
function responseOK(x:unknown):x is Record<string,unknown>&{id:string;rawId:string;response:Record<string,unknown>}{
 return object(x)&&x.type==='public-key'&&typeof x.id==='string'&&x.rawId===x.id&&bytes(x.id,16,1024)!==null&&object(x.response)&&object(x.clientExtensionResults)&&Object.keys(x.clientExtensionResults).length===0&&JSON.stringify(x).length<=18000;
}
// Initial enrollment permits ES256 only and no attestation trust chain/network.
// Bootstrap authorisation is separate and mandatory before using this verifier.
export async function verifySensitiveRegistration(origin:string,expectedHash:string,input:unknown):Promise<SensitiveCredential|null>{
 try{
  const rpID=rp(origin),x=structuredClone(input);if(!rpID||!hash(expectedHash)||!responseOK(x)||!clientOK(x.response.clientDataJSON,origin,'webauthn.create'))return null;
  const att=bytes(x.response.attestationObject,1,8192);if(!att)return null;
  const decoded=decodeAttestationObject(att);if(decoded.get('fmt')!=='none'||!(decoded.get('attStmt') instanceof Map)||(decoded.get('attStmt') as Map<unknown,unknown>).size!==0)return null;
  const verified=await verifyRegistrationResponse({response:x,expectedChallenge:async c=>await sensitiveChallengeHash(c)===expectedHash,expectedOrigin:origin,expectedRPID:rpID,expectedType:'webauthn.create',requireUserVerification:true,requireUserPresence:true,supportedAlgorithmIDs:[-7]});
  const v=verified.registrationInfo;if(verified.verified!==true||!v||v.origin!==origin||v.rpID!==rpID||v.userVerified!==true||v.credential.id!==x.id||!count(v.credential.counter))return null;
  const publicKey=encode64(v.credential.publicKey);
  return Object.freeze({id:x.id,publicKey,fingerprint:await credentialFingerprint(x.id,publicKey),counter:v.credential.counter});
 }catch{return null;}
}
export async function verifySensitiveAssertion(origin:string,expectedHash:string,expectedUserHandle:string,credential:SensitiveCredential,input:unknown):Promise<number|null>{
 try{
  const rpID=rp(origin),x=structuredClone(input),c=structuredClone(credential);
  if(!rpID||!hash(expectedHash)||!bytes(expectedUserHandle,32,32)||!count(c.counter)||!hash(c.fingerprint)||c.fingerprint!==await credentialFingerprint(c.id,c.publicKey)||!responseOK(x)||x.id!==c.id||!clientOK(x.response.clientDataJSON,origin,'webauthn.get'))return null;
  const authData=bytes(x.response.authenticatorData,37,1024),sig=bytes(x.response.signature,1,1024),key=bytes(c.publicKey,1,2048);
  if(!authData||!sig||!key||((authData[32]??0)&5)!==5||decodeCredentialPublicKey(key).get(3)!==-7)return null;
  if(x.response.userHandle!==undefined&&x.response.userHandle!==null&&x.response.userHandle!==expectedUserHandle)return null;
  const v=await verifyAuthenticationResponse({response:x,expectedChallenge:async challenge=>await sensitiveChallengeHash(challenge)===expectedHash,expectedOrigin:origin,expectedRPID:rpID,expectedType:'webauthn.get',requireUserVerification:true,credential:{id:c.id,publicKey:key,counter:c.counter}});
  const i=v.authenticationInfo;
  return v.verified===true&&i.userVerified===true&&i.origin===origin&&i.rpID===rpID&&i.credentialID===c.id&&count(i.newCounter)&&((i.newCounter===0&&c.counter===0)||i.newCounter>c.counter)?i.newCounter:null;
 }catch{return null;}
}
