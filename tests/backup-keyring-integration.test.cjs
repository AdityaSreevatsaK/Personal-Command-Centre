// Real SQLite export, wrapped keyring and encrypted backup survive independent file reopen.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {createBackupKeyring,rotateBackupKeyring,openBackupKeyring}=require('../.build/apps/api/src/security/backup-keyring');
const {sealBackup,openBackup,rotateBackup}=require('../.build/apps/api/src/security/backup-envelope');
test('composed wrapped keyring and encrypted SQLite backup: reopen, rotate and restore',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-composed-backup-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const root=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const owner='synthetic-owner',dbPath=path.join(dir,'synthetic.db'),ringPath=path.join(dir,'ring.json'),backupPath=path.join(dir,'backup.json'),nextPath=path.join(dir,'backup-v2.json');
 const db=new DatabaseSync(dbPath);db.exec("CREATE TABLE task(id TEXT PRIMARY KEY,title TEXT); INSERT INTO task VALUES('1','Synthetic persistent task')");db.close();
 const original=fs.readFileSync(dbPath),first=await createBackupKeyring(owner,1,root);
 fs.writeFileSync(ringPath,first.bytes,{mode:0o600});
 const custody=await openBackupKeyring(fs.readFileSync(ringPath),first.witness,root);a.ok(custody);
 const binding={owner,generation:1,schemaVersion:1,recoveryEpoch:1,keyVersion:1};
 const sealed=await sealBackup(original,binding,custody);fs.writeFileSync(backupPath,sealed.bytes,{mode:0o600});
 a.equal(fs.readFileSync(backupPath).includes(Buffer.from('Synthetic persistent task')),false);
 const second=await rotateBackupKeyring(fs.readFileSync(ringPath),first.witness,root);fs.writeFileSync(ringPath,second.bytes,{mode:0o600});
 const reopened=await openBackupKeyring(fs.readFileSync(ringPath),second.witness,root);a.ok(reopened);a.equal(reopened.activeVersion,2);
 const old=await openBackup(fs.readFileSync(backupPath),sealed.witness,reopened);a.deepEqual(Buffer.from(old),original);old.fill(0);
 const updated=await rotateBackup(fs.readFileSync(backupPath),sealed.witness,{...binding,generation:2,keyVersion:2},reopened);fs.writeFileSync(nextPath,updated.bytes,{mode:0o600});
 const fresh=await openBackupKeyring(fs.readFileSync(ringPath),second.witness,root);a.ok(fresh);
 const restored=await openBackup(fs.readFileSync(nextPath),updated.witness,fresh);a.ok(restored);a.deepEqual(Buffer.from(restored),original);
 const target=path.join(dir,'restore-staging.db');fs.writeFileSync(target,restored,{mode:0o600});restored.fill(0);
 const read=new DatabaseSync(target,{readOnly:true});try{a.equal(read.prepare('PRAGMA integrity_check').get().integrity_check,'ok');a.equal(read.prepare("SELECT title FROM task WHERE id='1'").get().title,'Synthetic persistent task');}finally{read.close();}
 a.equal(await openBackup(fs.readFileSync(nextPath),sealed.witness,fresh),null);
 a.equal(await openBackupKeyring(fs.readFileSync(ringPath),first.witness,root),null);
 // Old ciphertext remains until a separately witnessed durable receipt permits retirement.
 a.ok(fs.existsSync(backupPath));
});
