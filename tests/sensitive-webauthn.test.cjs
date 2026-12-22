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

const fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite'),{createSensitivePrimaryStepup}=require('../.build/apps/api/src/core/sensitive-primary-stepup'),{createSensitivePrimaryReadAdmission}=require('../.build/apps/api/src/core/sensitive-primary-read-admission'),{deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
async function authority(t){
 const f=fixture(),db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['0001_auth.sql','0002_scope_preferences.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8'));
 db.exec(fs.readFileSync(path.join(__dirname,'sensitive-primary-proposed.sql'),'utf8'));
 const now=Date.now(),owner='fixture-owner',recipient='fixture-recipient',session='s'.repeat(43),subject='fixture-subject',issuer='https://huggingface.co',issued=now-60000,expiry=issued+28800000;
 const ch=await newSensitiveChallenge(),c=await verifySensitiveRegistration(origin,ch.hash,f.registration(ch.challenge));a.ok(c);
 const config={mode:'owner-read-only',origin,clientId:origin+'/.well-known/oauth-cimd',ownerId:owner,recipient,subject,authorityEpoch:1,recoveryEpoch:2,configRevision:3};
 const principal=deriveOwnerPrincipal({ownerId:owner,sessionId:session,issuer,subject,authorityEpoch:1,issuedAtMs:issued,expiresAtMs:expiry,revoked:false,csrf:'x'.repeat(43)},{ownerId:owner,issuer,subject,authorityEpoch:1,active:true},null,now);a.ok(principal);
 const ctx={principal,recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,scopeExpiresAtMs:expiry,requestNowMs:now};
 const policy=JSON.stringify({mode:'sensitive-primary-v1',origin,ownerId:owner,recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,recoveryGeneration:4,revision:5,validUntilMs:now+86400000,recoveryHold:false,domains:{wellness:true,documents:false},allowedKeyVersions:{wellness:[1],documents:[]},enrolledFingerprints:[c.fingerprint]});
 const insert=(table,args)=>db.prepare('INSERT INTO '+table+' VALUES('+args.map(()=>'?').join(',')+')').run(...args);
 insert('auth_owner_authority',[owner,issuer,subject,1,1,1]);insert('app_owner_scope',[owner,recipient,1,2,3,1,1]);insert('auth_session',['t'.repeat(43),session,owner,issuer,subject,1,issued,expiry,'fixture',0]);
 insert('pcc_sensitive_credential',[owner,recipient,c.fingerprint,4,c.publicKey,c.counter,0,c.id]);
 insert('pcc_sensitive_authority',[owner,recipient,'wellness',4,1,2,3,5,7,1,1]);
 insert('pcc_sensitive_consent',[owner,recipient,'wellness','self',4,2,'self','e'.repeat(32),now-2000,now+600000,1,1,1,0]);
 insert('pcc_sensitive_selection',[owner,recipient,'wellness',session,'self',4,3,2,now+600000,0]);
 let sabotage=null,dropAck=false;
 const DB={prepare(sql){return {bind(...args){return {sql,args};}}},async batch(stmts){
  if(stmts.length>1&&sabotage){const f=sabotage;sabotage=null;f();}
  db.exec('BEGIN IMMEDIATE');try{
   const out=stmts.map(s=>{const stmt=db.prepare(s.sql);if(/^SELECT\b/i.test(s.sql))return {success:true,results:stmt.all(...s.args),meta:{changes:0}};return {success:true,results:[],meta:{changes:Number(stmt.run(...s.args).changes)}};});
   db.exec('COMMIT');if(stmts.length>1&&dropAck){dropAck=false;throw Error('unknown acknowledgement');}return out;
  }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}
 }};
 const resolve=async()=>({...ctx,requestNowMs:Date.now()});
 const req=(csrf=principal.csrf)=>new Request(origin+'/api/v1/sensitive/stepup',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':csrf}});
 const port=createSensitivePrimaryStepup(DB,policy,config);
 const begin=(purpose='read',r=req())=>port.begin(r,ctx,'wellness','self',c.fingerprint,purpose,resolve);
 const finish=(challenge,opts={},purpose='read',r=req())=>port.finish(r,ctx,'wellness','self',c.fingerprint,purpose,challenge.challengeId,f.assertion(challenge.challenge,opts),resolve);
 return {f,db,DB,ctx,policy,config,resolve,begin,finish,req,sabotage:x=>{sabotage=x},drop:()=>{dropAck=true},admit:id=>createSensitivePrimaryReadAdmission(DB,policy,config).admitRead(ctx,'wellness','self',id,resolve,new AbortController().signal)};
}
test('actual assertion consumes exact challenge and issues a single D1 step-up, replay and CSRF denied',async t=>{
 const q=await authority(t);a.equal(await q.begin('read',q.req('bad')),null);
 const h=await q.begin();a.ok(h);a.equal(h.userVerification,'required');
 a.equal(await q.finish(h,{flags:1}),null);a.equal(q.db.prepare('SELECT consumed_ms FROM pcc_sensitive_challenge').get().consumed_ms,null);
 const g=await q.finish(h);a.ok(g);a.equal(q.db.prepare('SELECT sign_count FROM pcc_sensitive_credential').get().sign_count,1);a.equal(q.db.prepare('SELECT COUNT(*) n FROM pcc_sensitive_stepup').get().n,1);a.equal(q.db.prepare('SELECT COUNT(*) n FROM pcc_sensitive_batch_guard').get().n,0);
 a.ok(await q.admit(g.grantId));a.equal(await q.finish(h,{counter:2}),null);
});
test('atomic step-up aborts after changed consent and never replays unknown acknowledgement',async t=>{
 const q=await authority(t),h=await q.begin();a.ok(h);
 q.sabotage(()=>q.db.exec('UPDATE pcc_sensitive_consent SET revoked=1'));
 a.equal(await q.finish(h),null);a.equal(q.db.prepare('SELECT COUNT(*) n FROM pcc_sensitive_stepup').get().n,0);a.equal(q.db.prepare('SELECT sign_count FROM pcc_sensitive_credential').get().sign_count,0);
 a.equal(q.db.prepare('SELECT consumed_ms FROM pcc_sensitive_challenge').get().consumed_ms,null);
 const r=await authority(t),j=await r.begin();r.drop();a.equal(await r.finish(j),null);a.equal(r.db.prepare('SELECT COUNT(*) n FROM pcc_sensitive_stepup').get().n,1);a.equal(await r.finish(j,{counter:2}),null);
});
