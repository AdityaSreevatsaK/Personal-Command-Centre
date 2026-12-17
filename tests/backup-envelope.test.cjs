const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {sealBackup,openBackup,rotateBackup}=require('../.build/apps/api/src/security/backup-envelope');
const {DatabaseSync}=require('node:sqlite');
const binding={owner:'synthetic-owner',generation:1,schemaVersion:1,recoveryEpoch:1,keyVersion:1};
const keys=Promise.all([1,2].map(()=>crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])));
async function custody(activeVersion=1){const ks=await keys;return {activeVersion,resolve:async v=>ks[v-1]??null};}
const raw=Buffer.from('synthetic private record'), hash=async b=>Buffer.from(await crypto.subtle.digest('SHA-256',b)).toString('hex');
test('actual encrypted SQLite export, persisted ciphertext and restored readback',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-backup-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const src=path.join(dir,'src.db'),db=new DatabaseSync(src);db.exec("CREATE TABLE task(id TEXT PRIMARY KEY,title TEXT); INSERT INTO task VALUES('1','synthetic private record')");db.close();
 const original=fs.readFileSync(src),caller=Buffer.from(original),c=await custody(),sealed=await sealBackup(caller,binding,c),dest=path.join(dir,'encrypted.json');fs.writeFileSync(dest,sealed.bytes,{mode:0o600});a.equal(Buffer.from(sealed.bytes).includes(raw),false);a.deepEqual(caller,original);
 const recovered=await openBackup(fs.readFileSync(dest),sealed.witness,c);a.ok(recovered);a.deepEqual(Buffer.from(recovered),original);const target=path.join(dir,'staged.db');fs.writeFileSync(target,recovered,{mode:0o600});recovered.fill(0);const check=new DatabaseSync(target,{readOnly:true});try{a.equal(check.prepare('SELECT title FROM task').get().title,'synthetic private record');a.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok');}finally{check.close();}
});
test('reject altered envelope, foreign scope, wrong generation, missing key and wrong key',async()=>{const c=await custody(),s=await sealBackup(raw,binding,c);for(const change of [{owner:'foreign'},{generation:2},{schemaVersion:2},{recoveryEpoch:2},{keyVersion:2}])a.equal(await openBackup(s.bytes,{...s.witness,...change},c),null);const bad=s.bytes.slice();bad[bad.length-8]^=1;a.equal(await openBackup(bad,s.witness,c),null);a.equal(await openBackup(bad,{...s.witness,digest:await hash(bad)},c),null);a.equal(await openBackup(s.bytes,s.witness,{activeVersion:1,resolve:async()=>null}),null);const k=(await keys)[1];a.equal(await openBackup(s.bytes,s.witness,{activeVersion:1,resolve:async()=>k}),null)});
test('key rotation re-encrypts verified historical backup; stale witness cannot restore new generation',async()=>{const c=await custody(2),s=await sealBackup(raw,binding,await custody()),next={...binding,generation:2,keyVersion:2};const n=await rotateBackup(s.bytes,s.witness,next,c);a.notEqual(n.witness.digest,s.witness.digest);a.deepEqual(Buffer.from(await openBackup(n.bytes,n.witness,c)),Buffer.from('synthetic private record'));a.deepEqual(raw,Buffer.from('synthetic private record'));a.equal(await openBackup(s.bytes,n.witness,c),null);a.equal(await openBackup(n.bytes,s.witness,c),null);await a.rejects(rotateBackup(s.bytes,s.witness,{...next,generation:1},c));await a.rejects(sealBackup(raw,binding,c));});
test('reject extractable keys, oversize and invalid metadata; random IVs produce different ciphertext',async()=>{const c=await custody();const s=await sealBackup(raw,binding,c),n=await sealBackup(raw,binding,c);a.notEqual(s.witness.digest,n.witness.digest);await a.rejects(sealBackup(new Uint8Array(4*1024*1024+1),binding,c));await a.rejects(sealBackup(raw,{...binding,generation:0},c));const k=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);await a.rejects(sealBackup(raw,binding,{activeVersion:1,resolve:async()=>k}));});

test('Buffer export is owned before await; caller unchanged unless caller modifies it',async()=>{
 const c=await custody(),original=Buffer.from('independent original payload'),caller=Buffer.from(original);
 const s=await sealBackup(caller,binding,c);a.deepEqual(caller,original);
 const later=Buffer.from(original),pending=sealBackup(later,binding,{activeVersion:1,async resolve(v){later.fill(99);return c.resolve(v)}});
 const saved=await pending;a.deepEqual(later,Buffer.alloc(original.length,99));a.deepEqual(Buffer.from(await openBackup(saved.bytes,saved.witness,c)),original);
 a.deepEqual(Buffer.from(await openBackup(s.bytes,s.witness,c)),original);
});
test('Buffer restore snapshot cannot change across digest or key await',async()=>{
 const c=await custody(),original=Buffer.from('witnessed payload'),a1=await sealBackup(original,binding,c),a2=await sealBackup(Buffer.from('different payload'),binding,c);
 const caller=Buffer.from(a1.bytes),originalEnvelope=Buffer.from(caller);
 a.deepEqual(Buffer.from(await openBackup(caller,a1.witness,c)),original);a.deepEqual(caller,originalEnvelope);
 const race=Buffer.from(a1.bytes),pending=openBackup(race,a1.witness,c);race.fill(0);a.deepEqual(Buffer.from(await pending),original);
 const keyRace=Buffer.from(a1.bytes),result=await openBackup(keyRace,a1.witness,{activeVersion:1,async resolve(v){keyRace.fill(0);return c.resolve(v)}});
 a.deepEqual(Buffer.from(result),original);a.equal(await openBackup(Buffer.from(a2.bytes),a1.witness,c),null);
});
