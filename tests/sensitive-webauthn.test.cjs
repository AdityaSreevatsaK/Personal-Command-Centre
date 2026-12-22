const test=require('node:test'),a=require('node:assert/strict'),{generateKeyPairSync,randomBytes,createHash,sign}=require('node:crypto');
const {verifySensitiveRegistration,verifySensitiveAssertion,sensitiveChallengeHash,sensitiveUserHandle,credentialFingerprint,newSensitiveChallenge}=require('../.build/apps/api/src/core/sensitive-webauthn');
const b64=b=>Buffer.from(b).toString('base64url'),hash=b=>createHash('sha256').update(b).digest(),origin='https://fixture-pcc.pages.dev',rp=new URL(origin).hostname;
// Credential and CBOR assembly is fixture-only. Signature verification always
// executes the locked library, not a mocked success or fixture bypass.
function fixture(){
 const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=pair.publicKey.export({format:'jwk'}),id=randomBytes(32),x=Buffer.from(jwk.x,'base64url'),y=Buffer.from(jwk.y,'base64url');
 const cose=Buffer.concat([Buffer.from([0xa5,1,2,3,0x26,0x20,1,0x21,0x58,0x20]),x,Buffer.from([0x22,0x58,0x20]),y]);
 const auth=(flags,counter,domain=rp)=>{const n=Buffer.alloc(5);n[0]=flags;n.writeUInt32BE(counter,1);return Buffer.concat([hash(domain),n]);};
 const client=(type,challenge,site=origin,crossOrigin=false)=>Buffer.from(JSON.stringify({type,challenge,origin:site,crossOrigin}));
 function registration(challenge,{flags=0x45,counter=0,domain=rp,site=origin,fmt='none',crossOrigin=false}={}){
  const data=Buffer.concat([auth(flags,counter,domain),Buffer.alloc(16),Buffer.from([0,id.length]),id,cose]);
  const fmtBytes=Buffer.from(fmt),obj=Buffer.concat([Buffer.from('a363666d74','hex'),Buffer.from([0x60+fmtBytes.length]),fmtBytes,Buffer.from('6761747453746d74a068617574684461746158','hex'),Buffer.from([data.length]),data]);
  return {id:b64(id),rawId:b64(id),type:'public-key',response:{clientDataJSON:b64(client('webauthn.create',challenge,site,crossOrigin)),attestationObject:b64(obj)},clientExtensionResults:{}};
 }
 function assertion(challenge,{flags=5,counter=1,domain=rp,site=origin,crossOrigin=false,userHandle,corrupt=false}={}){
  const data=auth(flags,counter,domain),c=client('webauthn.get',challenge,site,crossOrigin),sig=sign('sha256',Buffer.concat([data,hash(c)]),pair.privateKey);
  if(corrupt)sig[sig.length-1]^=1;
  return {id:b64(id),rawId:b64(id),type:'public-key',response:{clientDataJSON:b64(c),authenticatorData:b64(data),signature:b64(sig),...(userHandle===undefined?{}:{userHandle})},clientExtensionResults:{}};
 }
 return {registration,assertion,id:b64(id),key:b64(cose)};
}
test('actual ES256 registration and assertion use pinned maintained verifier',async()=>{
 const f=fixture(),challenge=await newSensitiveChallenge(),handle=await sensitiveUserHandle('owner','recipient');
 const c=await verifySensitiveRegistration(origin,challenge.hash,f.registration(challenge.challenge));
 a.ok(c);a.deepEqual(c,{id:f.id,publicKey:f.key,fingerprint:await credentialFingerprint(f.id,f.key),counter:0});
 const next=await newSensitiveChallenge();a.equal(await verifySensitiveAssertion(origin,next.hash,handle,c,f.assertion(next.challenge,{userHandle:handle})),1);
 a.equal(await verifySensitiveAssertion(origin,next.hash,handle,c,f.assertion(next.challenge,{counter:0})),0);
 a.equal(await verifySensitiveAssertion(origin,next.hash,handle,{...c,counter:1},f.assertion(next.challenge)),null);
});
test('registration refuses missing UV/UP, other origins/RP, cross-origin, external attestation and wrong challenge',async()=>{
 const f=fixture(),ch=await newSensitiveChallenge();
 for(const p of [{flags:0x41},{flags:0x44},{domain:'other.pages.dev'},{site:'https://other.pages.dev'},{crossOrigin:true},{fmt:'packed'}])a.equal(await verifySensitiveRegistration(origin,ch.hash,f.registration(ch.challenge,p)),null);
 a.equal(await verifySensitiveRegistration(origin,ch.hash,f.registration((await newSensitiveChallenge()).challenge)),null);
});
test('assertion refuses wrong signature, challenge, origin/RP/UV/UP, counter and credential/user binding',async()=>{
 const f=fixture(),ch=await newSensitiveChallenge(),handle=await sensitiveUserHandle('owner','recipient'),c={id:f.id,publicKey:f.key,fingerprint:await credentialFingerprint(f.id,f.key),counter:0};
 for(const p of [{flags:1},{flags:4},{domain:'other.pages.dev'},{site:'https://other.pages.dev'},{crossOrigin:true},{corrupt:true},{userHandle:await sensitiveUserHandle('other','recipient')}])a.equal(await verifySensitiveAssertion(origin,ch.hash,handle,c,f.assertion(ch.challenge,p)),null);
 a.equal(await verifySensitiveAssertion(origin,ch.hash,handle,c,f.assertion((await newSensitiveChallenge()).challenge)),null);
 a.equal(await verifySensitiveAssertion(origin,ch.hash,handle,{...c,fingerprint:'0'.repeat(64)},f.assertion(ch.challenge)),null);
 a.equal(await verifySensitiveAssertion(origin,ch.hash,handle,c,fixture().assertion(ch.challenge)),null);
});
