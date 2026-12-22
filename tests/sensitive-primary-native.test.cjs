const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {readSensitivePrimaryPolicy,createSensitivePrimaryReadAdmission}=require('../.build/apps/api/src/core/sensitive-primary-read-admission');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_auth.sql','0002_scope_preferences.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../migrations/hosted-pilot',f),'utf8'));
 db.exec(fs.readFileSync(path.join(__dirname,'sensitive-primary-proposed.sql'),'utf8'));
 const at=Date.now(),owner='fixture-owner',recipient='fixture-recipient',session='s'.repeat(43),fingerprint='a'.repeat(64),subject='fixture-subject',issuer='https://huggingface.co',issued=at-60000,expiry=issued+28800000;
 const config={mode:'owner-read-only',origin:'https://fixture-pcc.pages.dev',clientId:'https://fixture-pcc.pages.dev/.well-known/oauth-cimd',ownerId:owner,recipient,subject,authorityEpoch:1,recoveryEpoch:2,configRevision:3};
 const principal=deriveOwnerPrincipal({ownerId:owner,sessionId:session,issuer,subject,authorityEpoch:1,issuedAtMs:issued,expiresAtMs:expiry,revoked:false,csrf:'x'.repeat(43)},{ownerId:owner,issuer,subject,authorityEpoch:1,active:true},null,at);assert.ok(principal);
 const ctx={principal,recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,scopeExpiresAtMs:expiry,requestNowMs:at};
 const policy={mode:'sensitive-primary-v1',origin:config.origin,ownerId:owner,recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,recoveryGeneration:4,revision:5,validUntilMs:at+86400000,recoveryHold:false,domains:{wellness:true,documents:true},allowedKeyVersions:{wellness:[1],documents:[1]},enrolledFingerprints:[fingerprint]};
 const insert=(table,args)=>db.prepare('INSERT INTO '+table+' VALUES('+args.map(()=>'?').join(',')+')').run(...args);
 insert('auth_owner_authority',[owner,issuer,subject,1,1,1]);insert('app_owner_scope',[owner,recipient,1,2,3,1,1]);insert('auth_session',['t'.repeat(43),session,owner,issuer,subject,1,issued,expiry,'synthetic-not-a-token',0]);
 insert('pcc_sensitive_credential',[owner,recipient,fingerprint,4,'synthetic-public-key-fixture',0,0,'k'.repeat(43)]);
 function seed(domain,profile,ch){
  const id=ch.repeat(32),challenge=('h'+ch).repeat(16),hash=(ch==='b'?'b':'c').repeat(64);
  insert('pcc_sensitive_authority',[owner,recipient,domain,4,1,2,3,5,7,1,1]);
  insert('pcc_sensitive_consent',[owner,recipient,domain,profile,4,2,'self','e'.repeat(32),at-2000,at+600000,1,0,0,0]);
  insert('pcc_sensitive_selection',[owner,recipient,domain,session,profile,4,3,2,at+600000,0]);
  insert('pcc_sensitive_challenge',[challenge,hash,owner,recipient,domain,profile,session,4,5,2,3,'read',at-1000,at+59000,at-500,fingerprint]);
  insert('pcc_sensitive_stepup',[id,challenge,owner,recipient,domain,profile,session,4,5,2,3,fingerprint,'read',1,at-500,at+599500,0]);
  return id;
 }
 const wellness=seed('wellness','self','b'),documents=seed('documents','self','c');
 let current=ctx,calls=0;const DB={prepare(sql){return {bind(...args){return {sql,args};}}},async batch(stmts){calls++;db.exec('BEGIN');try{const result=stmts.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const resolve=async()=>current?{...current,requestNowMs:Date.now()}:null;
 const adapter=(p=policy,dbPort=DB)=>createSensitivePrimaryReadAdmission(dbPort,JSON.stringify(p),config);
 const admit=(domain='wellness',profile='self',id=wellness,p=policy,signal=new AbortController().signal)=>adapter(p).admitRead(ctx,domain,profile,id,resolve,signal);
 return {db,DB,ctx,config,policy,resolve,adapter,admit,wellness,documents,at,setCurrent:x=>{current=x},calls:()=>calls};
}
test('shared primary admission binds each domain, selected profile, current consent and exact UV grant',async t=>{
 const f=fixture(t);const w=await f.admit(),d=await f.admit('documents','self',f.documents);
 assert.ok(w&&d);assert.equal(w.domain,'wellness');assert.equal(d.domain,'documents');assert.equal(w.selectionRevision,3);assert.equal(w.consentRevision,2);assert.equal(w.mutationEpoch,7);assert.ok(Object.isFrozen(w)&&Object.isFrozen(w.readPredicate.args));assert.ok(w.readPredicate.args.length<=100);assert.equal(await w.current(),true);assert.equal(await d.current(),true);
 assert.equal(f.db.prepare('SELECT 1 AS admitted WHERE '+w.readPredicate.sql).get(...w.readPredicate.args).admitted,1);
 assert.equal(await f.admit('documents','self',f.wellness),null);assert.equal(await f.admit('wellness','other-profile',f.wellness),null);
});
test('invalid and disabled runtime policies cannot grant a sensitive domain',async t=>{
 const f=fixture(t),p=f.policy;
 assert.ok(readSensitivePrimaryPolicy(JSON.stringify(p),f.config,Date.now()));
 for(const patch of [{origin:'https://foreign.pages.dev'},{ownerId:'other'},{configRevision:9},{validUntilMs:f.at-1},{validUntilMs:f.at+91*86400000},{extra:true},{domains:{wellness:true}},{allowedKeyVersions:{wellness:[1,1],documents:[1]}},{enrolledFingerprints:[]}]){
  assert.equal(readSensitivePrimaryPolicy(JSON.stringify({...p,...patch}),f.config,Date.now()),null);
 }
 for(const patch of [{recoveryHold:true},{domains:{wellness:false,documents:true}},{recoveryGeneration:5},{revision:6},{enrolledFingerprints:['d'.repeat(64)]}]){
  assert.equal(await f.admit('wellness','self',f.wellness,{...p,...patch}),null);
 }
 assert.equal(await createSensitivePrimaryReadAdmission(f.DB,undefined,f.config).admitRead(f.ctx,'wellness','self',f.wellness,f.resolve,new AbortController().signal),null);
});
test('canonical session revocation, scope change and request cancellation retire captured reads',async t=>{
 const f=fixture(t),a=new AbortController(),grant=await f.admit('wellness','self',f.wellness,f.policy,a.signal);assert.ok(grant);
 f.setCurrent({...f.ctx,configRevision:4});assert.equal(await grant.current(),false);f.setCurrent(f.ctx);assert.equal(await grant.current(),false);const fresh=await f.admit('wellness','self',f.wellness,f.policy,a.signal);assert.ok(fresh);assert.equal(await fresh.current(),true);
 f.db.exec('UPDATE auth_session SET revoked=1');assert.equal(await fresh.current(),false);assert.equal(await f.admit(),null);
 f.db.exec('UPDATE auth_session SET revoked=0');assert.equal(await fresh.current(),false);const next=await f.admit('wellness','self',f.wellness,f.policy,a.signal);assert.ok(next);a.abort();assert.equal(await next.current(),false);
});
test('consent, profile selection, recovery generation and mutation epoch fence exact captured SQL',async t=>{
 const f=fixture(t),grant=await f.admit();assert.ok(grant);
 const read=()=>f.db.prepare('SELECT 1 AS admitted WHERE '+grant.readPredicate.sql).get(...grant.readPredicate.args);
 f.db.exec("UPDATE pcc_sensitive_authority SET mutation_epoch=8 WHERE domain='wellness'");assert.equal(read(),undefined);assert.equal(await grant.current(),false);
 const next=await f.admit();assert.equal(next.mutationEpoch,8);
 f.db.exec("UPDATE pcc_sensitive_selection SET revision=4 WHERE domain='wellness'");assert.equal(await next.current(),false);assert.equal(await f.admit(),null);
 f.db.exec("UPDATE pcc_sensitive_selection SET revision=3 WHERE domain='wellness'; UPDATE pcc_sensitive_consent SET revoked=1 WHERE domain='wellness'");assert.equal(await f.admit(),null);
 f.db.exec("UPDATE pcc_sensitive_consent SET revoked=0 WHERE domain='wellness'; UPDATE pcc_sensitive_authority SET generation=5 WHERE domain='wellness'");assert.equal(await f.admit(),null);
});
test('consumed matching challenge, correct purpose and active enrolled credential are mandatory',async t=>{
 const f=fixture(t);f.db.exec("UPDATE pcc_sensitive_challenge SET consumed_ms=NULL WHERE domain='wellness'");assert.equal(await f.admit(),null);
 f.db.prepare("UPDATE pcc_sensitive_challenge SET consumed_ms=? WHERE domain='wellness'").run(f.at-500);assert.ok(await f.admit());
 f.db.exec("UPDATE pcc_sensitive_stepup SET purpose='write' WHERE domain='wellness'");assert.equal(await f.admit(),null);
 f.db.exec("UPDATE pcc_sensitive_stepup SET purpose='read' WHERE domain='wellness'; UPDATE pcc_sensitive_credential SET revoked=1");assert.equal(await f.admit(),null);
});
test('expired grant and consent, unverified scope, malformed/missing persistence fail closed',async t=>{
 const f=fixture(t);
 f.db.prepare("UPDATE pcc_sensitive_stepup SET expires_ms=? WHERE domain='wellness'").run(f.at-1);assert.equal(await f.admit(),null);
 f.setCurrent(null);assert.equal(await f.admit('documents','self',f.documents),null);
 f.setCurrent(f.ctx);
 const broken={...f.DB,batch:async()=>[{success:true,results:[{},{}]}]};assert.equal(await f.adapter(f.policy,broken).admitRead(f.ctx,'wellness','self',f.wellness,f.resolve,new AbortController().signal),null);
 f.db.exec('DROP TABLE pcc_sensitive_stepup');assert.equal(await f.admit('documents','self',f.documents),null);
});
test('schema forbids duplicate challenge consumption and overlong destructive step-up',t=>{
 const f=fixture(t);
 assert.throws(()=>f.db.exec("INSERT INTO pcc_sensitive_stepup SELECT 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz',challenge_id,owner,recipient,domain,profile_id,session_id,generation,policy_revision,consent_revision,selection_revision,fingerprint,purpose,uv,issued_ms,expires_ms,revoked FROM pcc_sensitive_stepup WHERE domain='wellness'"),/UNIQUE/);
 assert.throws(()=>f.db.exec("UPDATE pcc_sensitive_stepup SET purpose='delete' WHERE domain='wellness'"),/CHECK/);
 assert.equal(f.db.prepare('PRAGMA foreign_key_check').all().length,0);
});
