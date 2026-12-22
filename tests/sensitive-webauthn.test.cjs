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
async function authority(t,domain='wellness'){
 const f=fixture(),db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['0001_auth.sql','0002_scope_preferences.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8'));
 db.exec(fs.readFileSync(path.join(__dirname,'sensitive-primary-proposed.sql'),'utf8'));
 const now=Date.now(),owner='fixture-owner',recipient='fixture-recipient',session='s'.repeat(43),subject='fixture-subject',issuer='https://huggingface.co',issued=now-60000,expiry=issued+28800000;
 const ch=await newSensitiveChallenge(),c=await verifySensitiveRegistration(origin,ch.hash,f.registration(ch.challenge));a.ok(c);
 const config={mode:'owner-read-only',origin,clientId:origin+'/.well-known/oauth-cimd',ownerId:owner,recipient,subject,authorityEpoch:1,recoveryEpoch:2,configRevision:3};
 const principal=deriveOwnerPrincipal({ownerId:owner,sessionId:session,issuer,subject,authorityEpoch:1,issuedAtMs:issued,expiresAtMs:expiry,revoked:false,csrf:'x'.repeat(43)},{ownerId:owner,issuer,subject,authorityEpoch:1,active:true},null,now);a.ok(principal);
 const ctx={principal,recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,scopeExpiresAtMs:expiry,requestNowMs:now};
 const policy=JSON.stringify({mode:'sensitive-primary-v1',origin,ownerId:owner,recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,recoveryGeneration:4,revision:5,validUntilMs:now+86400000,recoveryHold:false,domains:{wellness:domain==='wellness',documents:domain==='documents'},allowedKeyVersions:{wellness:domain==='wellness'?[1]:[],documents:domain==='documents'?[1]:[]},enrolledFingerprints:[c.fingerprint]});
 const insert=(table,args)=>db.prepare('INSERT INTO '+table+' VALUES('+args.map(()=>'?').join(',')+')').run(...args);
 insert('auth_owner_authority',[owner,issuer,subject,1,1,1]);insert('app_owner_scope',[owner,recipient,1,2,3,1,1]);insert('auth_session',['t'.repeat(43),session,owner,issuer,subject,1,issued,expiry,'fixture',0]);
 insert('pcc_sensitive_credential',[owner,recipient,c.fingerprint,4,c.publicKey,c.counter,0,c.id]);
 insert('pcc_sensitive_authority',[owner,recipient,domain,4,1,2,3,5,7,1,1]);
 insert('pcc_sensitive_consent',[owner,recipient,domain,'self',4,2,'self','e'.repeat(32),now-2000,now+600000,1,1,domain==='wellness'?1:0,0]);
 insert('pcc_sensitive_selection',[owner,recipient,domain,session,'self',4,3,2,now+600000,0]);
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
 const begin=(purpose='read',r=req())=>port.begin(r,ctx,domain,'self',c.fingerprint,purpose,resolve);
 const finish=(challenge,opts={},purpose='read',r=req())=>port.finish(r,ctx,domain,'self',c.fingerprint,purpose,challenge.challengeId,f.assertion(challenge.challenge,opts),resolve);
 return {f,db,DB,ctx,policy,config,resolve,begin,finish,req,mutation:(grant,purpose)=>createSensitivePrimaryReadAdmission(DB,policy,config).admitMutation(req(),ctx,domain,'self',grant,purpose,resolve,new AbortController().signal),revoke:id=>port.revokeConsent(req(),ctx,domain,'self',c.fingerprint,id,resolve),sabotage:x=>{sabotage=x},drop:()=>{dropAck=true},admit:id=>createSensitivePrimaryReadAdmission(DB,policy,config).admitRead(ctx,domain,'self',id,resolve,new AbortController().signal)};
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

async function grantFor(q,purpose){
 const challenge=await q.begin(purpose);a.ok(challenge);const counter=q.db.prepare('SELECT sign_count FROM pcc_sensitive_credential').get().sign_count+1,g=await q.finish(challenge,{counter},purpose);a.ok(g);return g.grantId;
}
test('real purpose-gated encrypted note storage, wrapped key persistence, original receipt and tombstone',async t=>{
 const q=await authority(t,'documents'),signal=new AbortController().signal;
 for(const n of ['0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])q.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8'));
 q.db.exec(fs.readFileSync(path.join(__dirname,'sensitive-note-source-proposed.sql'),'utf8'));
 const {createSensitiveDocumentStorage}=require('../.build/apps/api/src/core/sensitive-document-storage'),{importSensitiveReceiptKey}=require('../.build/apps/api/src/core/sensitive-mutation-executor'),{newWrappedDocumentKey,unlockDocumentKeys}=require('../.build/apps/web/src/modules/productivity/document-keyring'),{sealNote,openNote}=require('../.build/apps/web/src/modules/productivity/notes-client');
 const key=await importSensitiveReceiptKey(randomBytes(32).toString('hex')),store=createSensitiveDocumentStorage(q.DB,key,2),read=await grantFor(q,'read'),keyGrant=await grantFor(q,'key-recovery');
 a.equal(await q.mutation(read,'write'),null);a.equal(await q.mutation(keyGrant,'write'),null);
 const m=await q.mutation(keyGrant,'key-recovery');a.ok(m);
 const scope={ownerScope:q.ctx.principal.ownerId,recipient:q.ctx.recipientScope,profileId:'self',generation:4,instanceKey:'test'},secret=randomBytes(32),wrapped=await newWrappedDocumentKey(scope,secret,1,async()=>true);a.ok(wrapped);
 a.equal((await store.addWrappedKey(m,'wrapped1',wrapped,signal)).state,'committed');
 const ra=await q.admit(read);a.ok(ra);const ring=await store.keyring(ra,signal);a.deepEqual(ring,[wrapped]);
 const keys=await unlockDocumentKeys(scope,secret,ring,[1],wrapped.keyRef,async()=>true),dek=await keys.write({ownerScope:scope.ownerScope,instanceKey:scope.instanceKey});
 const write=await grantFor(q,'write'),port=store.open(await q.admit(read),await q.mutation(write,'write'),wrapped.keyRef);a.ok(port);
 const alloc=await port.allocate(signal),text={kind:'prompt',title:'Test',body:'  exact prompt bytes  ',folder:'Work'},cipher=await sealNote({ownerScope:scope.ownerScope,id:alloc.noteId,revision:1},text,dek);
 a.deepEqual(await port.submit({op:'create',id:alloc.noteId,sealed:cipher},alloc.allocationId,null,signal),{id:alloc.noteId,revision:1});
 a.equal(q.db.prepare('SELECT COUNT(*) n FROM note_source').get().n,1);a.ok(!q.db.prepare('SELECT sealed FROM note_source').get().sealed.includes(text.body));
 const listed=store.open(await q.admit(read),null,null);const page=await listed.list(null,signal);a.deepEqual(await openNote({ownerScope:scope.ownerScope,id:alloc.noteId,revision:1},page.items[0].sealed,dek),text);
 a.deepEqual(await listed.reconcile(alloc.allocationId,signal),{id:alloc.noteId,revision:1});
 const edit=store.open(await q.admit(read),await q.mutation(write,'write'),wrapped.keyRef),updated=await sealNote({ownerScope:scope.ownerScope,id:alloc.noteId,revision:2},{...text,body:'changed'},dek);
 q.drop();await a.rejects(edit.submit({op:'replace',id:alloc.noteId,sealed:updated},'edit1',1,signal));
 const current=store.open(await q.admit(read),null,null);a.deepEqual(await current.reconcile('edit1',signal),{id:alloc.noteId,revision:2});
 const del=await grantFor(q,'delete'),remove=store.open(await q.admit(read),await q.mutation(del,'delete'),null);a.deepEqual(await remove.submit({op:'delete',id:alloc.noteId},'delete1',2,signal),{id:alloc.noteId,revision:3});
 a.deepEqual({...q.db.prepare('SELECT sealed,deleted FROM note_source').get()},{sealed:null,deleted:1});a.equal(q.db.prepare('SELECT allowed FROM tx_retention').get().allowed,0);a.equal((await store.open(await q.admit(read),null,null).list(null,signal)).items.length,0);secret.fill(0);
});
test('real Wellness writes and Pacer import use S04 ciphertext, duplicate/conflict preservation and shared receipts',async t=>{
 const q=await authority(t),signal=new AbortController().signal,{createSensitiveWellnessWriter}=require('../.build/apps/api/src/core/sensitive-wellness-writer'),{importSensitiveReceiptKey}=require('../.build/apps/api/src/core/sensitive-mutation-executor'),{createSensitiveWellnessReader}=require('../.build/apps/api/src/core/sensitive-wellness-custody');
 q.db.exec(fs.readFileSync(path.join(__dirname,'sensitive-wellness-encrypted-proposed.sql'),'utf8'));
 const owner=q.ctx.principal.ownerId,recipient=q.ctx.recipientScope,today=new Date(Date.now()+19800000).toISOString().slice(0,10),raw=JSON.stringify({mode:'wellness-keyring-v1',ownerId:owner,recipient,generation:4,roots:[{version:1,rootHex:randomBytes(32).toString('hex')}]});
 q.db.prepare('INSERT INTO pcc_sensitive_key_version VALUES(?,?,?,?,?,?,?,?,1,0)').run(owner,recipient,'wellness','self',4,2,1,'wellness-1');
 const key=await importSensitiveReceiptKey(randomBytes(32).toString('hex')),write=await grantFor(q,'write');
 const writer=async(grant,purpose)=>{const m=await q.mutation(grant,purpose);a.ok(m);const w=await createSensitiveWellnessWriter(q.DB,m,raw,key,1,today);a.ok(w);return w;};
 const native={status:'unavailable',refreshCoverage:'unknown',lastSuccessfulAt:null},settings={heightMm:null,goals:{steps:null,waterMl:null,startWeightG:null,targetWeightG:null},nativeActivity:{steps:native,distanceMm:native}};
 a.equal((await (await writer(write,'write')).initialize('initialize1',settings,signal)).state,'committed');
 a.equal((await (await writer(write,'write')).writeObservation('manual1',today,'weightG',95000,null,0,signal)).state,'committed');
 const imp=await grantFor(q,'import'),s=await (await writer(imp,'import')).approveImportScope('Asia/Kolkata',today,today,signal);a.ok(s);
 const rows=[{date:today,metric:'steps',value:15000},{date:today,metric:'weightG',value:96000}],first=await (await writer(imp,'import')).importPacer(s.scopeId,{key:'pacer1',expectedDataEpoch:1,rows},signal);
 a.deepEqual(first,{state:'committed',receipt:{key:'pacer1',profileId:'self',inserted:1,duplicate:0,conflicts:1,dataEpoch:2}});
 const next=await (await writer(imp,'import')).importPacer(s.scopeId,{key:'pacer2',expectedDataEpoch:2,rows},signal);a.deepEqual(next,{state:'committed',receipt:{key:'pacer2',profileId:'self',inserted:0,duplicate:1,conflicts:1,dataEpoch:2}});
 const read=await grantFor(q,'read'),admission=await q.admit(read),reader=await createSensitiveWellnessReader(q.DB,admission,q.ctx,raw,4,today);a.ok(reader);
 a.deepEqual((await reader.observations(today,today)).map(x=>[x.metric,x.value,x.source]),[['steps',15000,'pacer'],['weightG',95000,'manual']]);a.equal(q.db.prepare("SELECT COUNT(*) n FROM pcc_sensitive_attempt WHERE state='committed'").get().n,4);
 q.db.exec('UPDATE pcc_sensitive_key_version SET revoked=1');await a.rejects(reader.settings());
});

test('mounted primary-sensitive HTTP task note CRUD isolates task, library and retention',async t=>{
 const q=await authority(t,'documents');
 for(const n of ['0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])q.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8'));
 q.db.exec(fs.readFileSync(path.join(__dirname,'sensitive-note-source-proposed.sql'),'utf8'));
 const {createSensitiveHostedRoutes}=require('../.build/apps/api/src/core/sensitive-hosted-routes'),{newWrappedDocumentKey,unlockDocumentKeys}=require('../.build/apps/web/src/modules/productivity/document-keyring'),{sealNote,openNote}=require('../.build/apps/web/src/modules/productivity/notes-client');
 const owner=q.ctx.principal.ownerId,recipient=q.ctx.recipientScope,opts={db:q.DB,config:q.config,policy:q.policy,receiptKey:randomBytes(32).toString('hex')},mount=createSensitiveHostedRoutes(opts,q.resolve);
 a.equal(createSensitiveHostedRoutes({...opts,policy:undefined},q.resolve),null);a.ok(mount.documents);a.ok(mount.matches('/api/v1/notes'));
 const read=await grantFor(q,'read'),keyGrant=await grantFor(q,'key-recovery'),write=await grantFor(q,'write'),scope={ownerScope:owner,recipient,profileId:'self',generation:4,instanceKey:'test'},secret=randomBytes(32),wrapped=await newWrappedDocumentKey(scope,secret,1,async()=>true);a.ok(wrapped);
 const task='task-one',source=JSON.stringify([owner,'task',task]),payload=JSON.stringify({ownerScope:owner,id:task,kind:'task',deleted:false});
 q.db.prepare("INSERT INTO tx_source VALUES(?,?,'task',?,1,NULL,?)").run(source,owner,task,payload);
 q.db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,1)').run(source,owner,recipient,2);
 const call=async(method,p,body,extra={},status=200)=>{
  const r=new Request(origin+p,{method,headers:{Origin:origin,'X-CSRF-Token':q.ctx.principal.csrf,'X-PCC-Sensitive-Read':read,'X-PCC-Sensitive-Write':write,'X-PCC-Key-Ref':wrapped.keyRef,...(body===undefined?{}:{'Content-Type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}),res=await mount.handle(r,await q.resolve(),'test');
  a.equal(res.status,status,method+' '+p);return (await res.json()).data;
 };
 await call('POST','/api/v1/sensitive/documents/keyring',{key:'hosted-key',wrapped},{'X-PCC-Sensitive-Write':keyGrant,'X-CSRF-Token':'bad'},403);
 await call('POST','/api/v1/sensitive/documents/keyring',{key:'hosted-key',wrapped},{'X-PCC-Sensitive-Write':keyGrant});
 const ring=await call('GET','/api/v1/sensitive/documents/keyring'),keys=await unlockDocumentKeys(scope,secret,ring,[1],wrapped.keyRef,async()=>true),dek=await keys.write({ownerScope:owner,instanceKey:'test'});
 const th={'X-PCC-Task-Note':task},allocation=await call('POST','/api/v1/notes/create-target',{},th),content={kind:'task-note',title:'Task notes',body:'synthetic private task details',taskId:task},sealed=await sealNote({ownerScope:owner,id:allocation.noteId,revision:1},content,dek);
 await call('POST','/api/v1/notes',{op:'create',id:allocation.noteId,sealed},{...th,'Idempotency-Key':allocation.allocationId},201);
 const page=await call('GET','/api/v1/notes?limit=10',undefined,th);a.equal(page.items.length,1);a.equal(page.nextCursor,null);a.deepEqual(await openNote({ownerScope:owner,id:allocation.noteId,revision:1},page.items[0].sealed,dek),content);
 a.equal((await call('GET','/api/v1/notes?limit=10')).items.length,0);
 a.equal(q.db.prepare('SELECT payload FROM tx_source WHERE source_key=?').get(source).payload,payload);
 q.db.prepare("UPDATE tx_retention SET allowed=0 WHERE source_key=?").run(source);
 await call('GET','/api/v1/notes?limit=10',undefined,th,503);
 secret.fill(0);
});
test('profile re-selection revokes previous grants and read-only consent cannot change keys',async t=>{
 const q=await authority(t),g=await grantFor(q,'read'),a0=await q.admit(g);a.ok(a0);
 const {selectSensitiveProfile}=require('../.build/apps/api/src/core/sensitive-profile-selection');
 const s=await selectSensitiveProfile(q.DB,q.policy,q.config,q.req(),q.ctx,'wellness','self',q.resolve);a.equal(s.consentRevision,2);a.equal(s.selectionRevision,4);a.equal(await a0.current(),false);
 q.db.exec('UPDATE pcc_sensitive_consent SET write_allowed=0,import_allowed=0');a.equal(await q.begin('key-recovery'),null);a.equal(await q.begin('write'),null);
});

test('owner-attended self renewal reuses exact enrolled credential, leaves domain held and denies delegation',async t=>{
 const q=await authority(t),{createSensitiveEnrolment}=require('../.build/apps/api/src/core/sensitive-enrolment');
 q.db.exec('UPDATE pcc_sensitive_authority SET enabled=0');
 const ticket=await newSensitiveChallenge(),now=Date.now(),fp=q.db.prepare('SELECT fingerprint FROM pcc_sensitive_credential').get().fingerprint;
 const p={mode:'sensitive-self-renewal-v1',origin,owner:q.ctx.principal.ownerId,recipient:q.ctx.recipientScope,authorityEpoch:1,recoveryEpoch:2,configRevision:3,generation:4,policyRevision:5,domain:'wellness',profileId:'self',ticketHash:ticket.hash,validUntilMs:now+120000,consentUntilMs:now+86400000,write:true,import:true,fingerprint:fp,expectedConsentRevision:2,expectedMutationEpoch:7};
 const consent={domain:p.domain,profileId:'self',read:true,write:true,import:true,expiresAtMs:p.consentUntilMs,accept:true},port=createSensitiveEnrolment(q.DB,JSON.stringify(p),q.config);
 a.equal(await port.begin(q.req(),q.ctx,ticket.challenge,{...consent,profileId:'mother'},q.resolve),null);
 const ch=await port.begin(q.req(),q.ctx,ticket.challenge,consent,q.resolve);a.equal(ch.credentialId,q.f.id);
 a.equal(await port.finish(q.req(),q.ctx,ticket.challenge,consent,ch.challengeId,q.f.assertion(ch.challenge,{corrupt:true}),q.resolve),null);
 const done=await port.finish(q.req(),q.ctx,ticket.challenge,consent,ch.challengeId,q.f.assertion(ch.challenge),q.resolve);
 a.equal(done.consentRevision,3);a.equal(done.enabled,false);a.equal(q.db.prepare('SELECT COUNT(*) n FROM pcc_sensitive_credential').get().n,1);
 a.deepEqual({...q.db.prepare('SELECT enabled,mutation_epoch FROM pcc_sensitive_authority').get()},{enabled:0,mutation_epoch:8});a.equal(await port.finish(q.req(),q.ctx,ticket.challenge,consent,ch.challengeId,q.f.assertion(ch.challenge,{counter:2}),q.resolve),null);
});

test('signed encrypted SQLite recovery actually restores a new held local copy and refuses stale retention',async t=>{
 const q=await authority(t),os=require('node:os'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-held-restore-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const n of ['0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])q.db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',n),'utf8'));
 for(const n of ['sensitive-note-source-proposed.sql','sensitive-wellness-encrypted-proposed.sql'])q.db.exec(fs.readFileSync(path.join(__dirname,n),'utf8'));
 const {inspectSnapshot,sealRecoveryBytes,restoreHeldCopy}=require('../scripts/sensitive-recovery-restore.cjs'),owner=q.ctx.principal.ownerId,recipient=q.ctx.recipientScope,meta=inspectSnapshot(q.db,owner,recipient,4);
 const source=path.join(dir,'source.db');q.db.prepare('VACUUM INTO ?').run(source);
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']),key=randomBytes(32),p={version:1,owner,recipient,generation:4,createdAtMs:Date.now(),...meta};
 const sealed=sealRecoveryBytes(fs.readFileSync(source),key,p),checkpoint=JSON.stringify({...p,backupDigest:hash(sealed).toString('hex'),backupBytes:sealed.length}),sig=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys.privateKey,Buffer.from(checkpoint))),expected={owner,recipient,generation:4,schemaDigest:p.schemaDigest,minWellnessEpoch:p.wellnessEpoch,minDocumentsEpoch:p.documentsEpoch,latestDigest:hash(checkpoint).toString('hex'),nowMs:Date.now()};
 const opts={root:fs.realpathSync(dir),output:'held.db',checkpoint,signature:sig,backup:sealed,publicKey:keys.publicKey,key,expected,retentionDigest:p.retentionDigest,receiptsDigest:p.receiptsDigest};
 await a.rejects(restoreHeldCopy({...opts,retentionDigest:'f'.repeat(64)}));a.equal(fs.existsSync(path.join(dir,'held.db')),false);
 const result=await restoreHeldCopy(opts);a.equal(result.status,'PCC_SENSITIVE_RESTORED_HELD');a.equal(result.activationAllowed,false);
 const held=new DatabaseSync(path.join(dir,'held.db'));try{a.deepEqual({...held.prepare('SELECT enabled,reconciled,mutation_epoch FROM pcc_sensitive_authority').get()},{enabled:0,reconciled:0,mutation_epoch:8});a.equal(held.prepare('SELECT revoked FROM pcc_sensitive_consent').get().revoked,1);a.equal(held.prepare('SELECT revoked FROM pcc_sensitive_credential').get().revoked,1);}finally{held.close();}
 a.equal(q.db.prepare('SELECT enabled FROM pcc_sensitive_authority').get().enabled,1);await a.rejects(restoreHeldCopy(opts));key.fill(0);
});

test('actual hosted primary medical CRUD uses encrypted retained rows, exact receipts and separate kind',async t=>{
 const q=await authority(t),owner=q.ctx.principal.ownerId,recipient=q.ctx.recipientScope;
 const {createSensitiveHostedRoutes}=require('../.build/apps/api/src/core/sensitive-hosted-routes');
 q.db.prepare('INSERT INTO pcc_sensitive_key_version VALUES(?,?,?,?,?,?,?,?,1,0)').run(owner,recipient,'wellness','self',4,2,1,'wellness-1');
 const ring=JSON.stringify({mode:'wellness-keyring-v1',ownerId:owner,recipient,generation:4,roots:[{version:1,rootHex:randomBytes(32).toString('hex')}]});
 const mount=createSensitiveHostedRoutes({db:q.DB,config:q.config,policy:q.policy,receiptKey:randomBytes(32).toString('hex'),wellnessRing:ring,writeVersion:'1'},q.resolve);
 const read=await grantFor(q,'read'),write=await grantFor(q,'write'),base='/api/v1/health/self/medical/';
 async function request(p,method='GET',body,headers={},status=200){
  const r=new Request(origin+base+p,{method,headers:{Origin:origin,'X-CSRF-Token':q.ctx.principal.csrf,'X-PCC-Sensitive-Read':read,'X-PCC-Sensitive-Write':write,...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const res=await mount.handle(r,await q.resolve(),'medical-test');a.equal(res.status,status,p);return (await res.json()).data;
 }
 const data={name:'Synthetic ailment',onset:null,status:'active',notes:'Synthetic notes'},allocation=await request('allocateAilment','POST',{});
 a.deepEqual(await request('addAilment','POST',{id:allocation.id,allocationId:allocation.allocationId,data},{'Idempotency-Key':'medical-create','If-None-Match':'*'}),{id:allocation.id,revision:1});
 a.ok(!JSON.stringify(q.db.prepare('SELECT * FROM health_medical_record').get()).includes(data.name));
 a.deepEqual((await request('getAilments?limit=10')).items,[{id:allocation.id,revision:1,data}]);
 a.deepEqual((await request('getMedicines?limit=10')).items,[]);
 const edited={...data,status:'resolved'};
 a.deepEqual(await request('updateAilment/'+allocation.id,'PATCH',{data:edited},{'Idempotency-Key':'medical-edit','If-Match':'"1"'}),{id:allocation.id,revision:2});
 a.deepEqual(await request('reconcileAilmentWrite','POST',{key:'medical-edit'}),{key:'medical-edit',receipt:{id:allocation.id,revision:2}});
 await request('reconcileMedicineWrite','POST',{key:'medical-edit'},{},503);
 const del=await grantFor(q,'delete');
 await request('deleteAilment/'+allocation.id,'DELETE',undefined,{'Idempotency-Key':'medical-delete-wrong','If-Match':'"2"'},403);
 a.deepEqual(await request('deleteAilment/'+allocation.id,'DELETE',undefined,{'Idempotency-Key':'medical-delete','If-Match':'"2"','X-PCC-Sensitive-Write':del}),{id:allocation.id,revision:3});
 a.deepEqual((await request('getAilments?limit=10')).items,[]);
 a.deepEqual({...q.db.prepare('SELECT deleted,ciphertext FROM health_medical_record').get()},{deleted:1,ciphertext:null});
});
