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
 return {f,db,DB,ctx,policy,config,resolve,begin,finish,req,revoke:id=>port.revokeConsent(req(),ctx,'wellness','self',c.fingerprint,id,resolve),sabotage:x=>{sabotage=x},drop:()=>{dropAck=true},admit:id=>createSensitivePrimaryReadAdmission(DB,policy,config).admitRead(ctx,'wellness','self',id,resolve,new AbortController().signal)};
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

test('fresh consent-purpose assertion revokes existing consent and invalidates prior reads',async t=>{
 const q=await authority(t),h=await q.begin(),g=await q.finish(h);a.ok(g);const old=await q.admit(g.grantId);a.ok(old);
 a.equal(await q.revoke(g.grantId),false);
 const ch=await q.begin('consent'),grant=await q.finish(ch,{counter:2},'consent');a.ok(grant);a.equal(await q.revoke(grant.grantId),true);a.equal(await old.current(),false);a.equal(await q.begin(),null);a.equal(await q.revoke(grant.grantId),false);
 a.deepEqual({...q.db.prepare("SELECT revoked,revision FROM pcc_sensitive_consent").get()},{revoked:1,revision:3});
});
test('scoped actual S04 ciphertext reader enforces retained key version and profile',async t=>{
 const q=await authority(t),ch=await q.begin(),g=await q.finish(ch);a.ok(g);const admission=await q.admit(g.grantId);a.ok(admission);
 const {sealWellness}=require('../.build/apps/api/src/modules/health/wellness-crypto'),{createSensitiveWellnessReader}=require('../.build/apps/api/src/core/sensitive-wellness-custody');
 const root=randomBytes(32),master=await crypto.subtle.importKey('raw',root,'HKDF',false,['deriveKey']),raw=JSON.stringify({mode:'wellness-keyring-v1',ownerId:admission.ownerId,recipient:admission.recipient,generation:4,roots:[{version:1,rootHex:root.toString('hex')}]});
 root.fill(0);q.db.exec(fs.readFileSync(path.join(__dirname,'sensitive-wellness-encrypted-proposed.sql'),'utf8'));
 q.db.prepare('INSERT INTO pcc_sensitive_key_version VALUES(?,?,?,?,?,?,?,?,1,0)').run(admission.ownerId,admission.recipient,'wellness','self',4,2,1,'wellness-1');
 const at=new Date().toISOString(),today=new Date(Date.now()+19800000).toISOString().slice(0,10);
 const native={status:'unavailable',refreshCoverage:'unknown',lastSuccessfulAt:null};
 const settings={heightMm:null,goals:{steps:null,waterMl:null,startWeightG:null,targetWeightG:null},nativeActivity:{steps:native,distanceMm:native}};
 async function seal(domain,id,value){const recordId=hash(JSON.stringify(['pcc-wellness-record-v1',admission.recipient,domain,id])).toString('hex'),e=await sealWellness(master,{ownerId:admission.ownerId,profileId:'self',domain,recordId,revision:1,consentEpoch:2,keyVersion:1},Buffer.from(JSON.stringify(value)));a.ok(e);return JSON.stringify({revision:1,consentEpoch:2,envelope:e});}
 const setting=await seal('settings','settings',settings);q.db.prepare('INSERT INTO health_settings VALUES(?,?,?)').run(admission.ownerId,'self',setting);
 const value=await seal('observation',today+'_steps',{date:today,metric:'steps',source:'pacer',observedAt:at,importedAt:at,value:1000});
 q.db.prepare('INSERT INTO health_observation VALUES(?,?,?,?,?,?,?,?,?)').run(admission.ownerId,'self',today,'steps',value,1,'pacer',at,at);
 a.equal(await createSensitiveWellnessReader(q.DB,admission,q.ctx,raw,5,today),null);
 const reader=await createSensitiveWellnessReader(q.DB,admission,q.ctx,raw,4,today);a.ok(reader);a.deepEqual(await reader.settings(),settings);a.equal((await reader.observations(today,today))[0].value,1000);
 q.db.exec('UPDATE pcc_sensitive_key_version SET revoked=1');await a.rejects(reader.observations(today,today));a.equal(await createSensitiveWellnessReader(q.DB,admission,q.ctx,raw,4,today),null);
});
test('existing NotesClient key interface uses wrapped local DEK, rejects wrong scope/secret and retires',async()=>{
 const {newWrappedDocumentKey,unlockDocumentKeys}=require('../.build/apps/web/src/modules/productivity/document-keyring'),{sealNote,openNote}=require('../.build/apps/web/src/modules/productivity/notes-client');
 const secret=randomBytes(32),s={ownerScope:'owner',recipient:'recipient',profileId:'self',generation:1,instanceKey:'instance'},client={ownerScope:s.ownerScope,instanceKey:s.instanceKey};let live=true;const current=async()=>live;
 const row=await newWrappedDocumentKey(s,secret,1,current);a.ok(row);
 a.equal(await unlockDocumentKeys({...s,profileId:'other'},secret,[row],[1],row.keyRef,current),null);
 a.equal(await unlockDocumentKeys(s,randomBytes(32),[row],[1],row.keyRef,current),null);
 const keys=await unlockDocumentKeys(s,secret,[row],[1],row.keyRef,current);a.ok(keys);const k=await keys.write(client);a.ok(k&&!k.key.extractable);
 const scope={ownerScope:s.ownerScope,id:'note',revision:1},text={kind:'note',title:'Synthetic',body:'  exact\nbytes  '};const sealed=await sealNote(scope,text,k);a.deepEqual(await openNote(scope,sealed,await keys.read(client,row.keyRef)),text);
 live=false;a.equal(await keys.read(client,row.keyRef),null);live=true;a.equal(await keys.write(client),null);secret.fill(0);
});
test('external signed recovery checkpoint rejects changed backup, signature, generation and stale epoch',async()=>{
 const {verifySensitiveCheckpoint}=require('../.build/apps/api/src/core/sensitive-recovery-checkpoint');const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']),backup=randomBytes(48),now=Date.now();
 const p={version:1,owner:'owner',recipient:'recipient',generation:4,createdAtMs:now,schemaDigest:'a'.repeat(64),backupDigest:hash(backup).toString('hex'),backupBytes:backup.length,wellnessEpoch:8,documentsEpoch:9,retentionDigest:'b'.repeat(64),receiptsDigest:'c'.repeat(64)},raw=JSON.stringify(p),sig=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,Buffer.from(raw))),expected={owner:p.owner,recipient:p.recipient,generation:4,schemaDigest:p.schemaDigest,minWellnessEpoch:8,minDocumentsEpoch:9,latestDigest:hash(raw).toString('hex'),nowMs:now};
 a.deepEqual(await verifySensitiveCheckpoint(raw,sig,backup,keys.publicKey,expected),p);
 for(const bad of [{generation:5},{minWellnessEpoch:9},{latestDigest:'d'.repeat(64)}])a.equal(await verifySensitiveCheckpoint(raw,sig,backup,keys.publicKey,{...expected,...bad}),null);
 a.equal(await verifySensitiveCheckpoint(raw,sig,randomBytes(48),keys.publicKey,expected),null);a.equal(await verifySensitiveCheckpoint(raw,new Uint8Array(64),backup,keys.publicKey,expected),null);
});

test('one-use local enrolment authorisation atomically issues self-consent but no runtime enablement',async t=>{
 const q=await authority(t),{createSensitiveEnrolment}=require('../.build/apps/api/src/core/sensitive-enrolment');
 // Use the existing canonical session with a second, disabled empty domain.
 q.db.prepare('INSERT INTO pcc_sensitive_authority VALUES(?,?,?,?,?,?,?,?,0,0,1)').run(q.ctx.principal.ownerId,q.ctx.recipientScope,'documents',4,1,2,3,5);
 const ticket=await newSensitiveChallenge(),at=Date.now(),p={mode:'sensitive-enrolment-v1',origin,owner:q.ctx.principal.ownerId,recipient:q.ctx.recipientScope,authorityEpoch:1,recoveryEpoch:2,configRevision:3,generation:4,policyRevision:5,domain:'documents',profileId:'self',ticketHash:ticket.hash,validUntilMs:at+120000,consentUntilMs:at+86400000,write:true,import:false};
 const consent={domain:p.domain,profileId:'self',read:true,write:true,import:false,expiresAtMs:p.consentUntilMs,accept:true};
 const port=createSensitiveEnrolment(q.DB,JSON.stringify(p),q.config),begin=(c=consent,r=q.req(),key=ticket.challenge)=>port.begin(r,q.ctx,key,c,q.resolve);
 a.equal(await begin({...consent,profileId:'mother'}),null);
 a.equal(await begin({...consent,accept:false}),null);
 a.equal(await begin(consent,q.req('wrong')),null);
 a.equal(await begin(consent,q.req(),(await newSensitiveChallenge()).challenge),null);
 const h=await begin();a.ok(h);a.equal(await begin(),null);
 const f=fixture(),finish=(response,c=consent)=>port.finish(q.req(),q.ctx,ticket.challenge,c,h.challengeId,response,q.resolve);
 a.equal(await finish(f.registration(h.challenge,{flags:0x41})),null);
 a.equal(await finish(f.registration(h.challenge),{...consent,write:false}),null);
 const result=await finish(f.registration(h.challenge));a.ok(result);a.equal(result.enabled,false);a.equal(await finish(f.registration(h.challenge)),null);
 a.deepEqual({...q.db.prepare("SELECT kind,revision,read_allowed,write_allowed,import_allowed FROM pcc_sensitive_consent WHERE domain='documents'").get()},{kind:'self',revision:1,read_allowed:1,write_allowed:1,import_allowed:0});
 a.equal(q.db.prepare("SELECT enabled FROM pcc_sensitive_authority WHERE domain='documents'").get().enabled,0);
 a.equal(q.db.prepare("SELECT COUNT(*) n FROM pcc_sensitive_selection WHERE domain='documents'").get().n,0);
});
