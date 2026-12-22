'use strict';
// Owner-local recovery only. No provider calls, SQL import or in-place replace.
// Restore authenticated SQLite bytes into a NEW isolated held copy on existing
// encrypted owner storage. Never publish this copy as production or re-enable it.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const fail=()=>{throw Error('PCC_SENSITIVE_RESTORE_DENIED')},check=x=>{if(!x)fail();};
const digest=x=>crypto.createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),opaque=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x),pos=x=>Number.isSafeInteger(x)&&x>0;
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const cap=4*1024*1024,magic=Buffer.from('PCCSR1'),aad=p=>Buffer.from(JSON.stringify(['pcc-sensitive-restore-v1',p.owner,p.recipient,p.generation,p.schemaDigest,p.retentionDigest,p.receiptsDigest,p.wellnessEpoch,p.documentsEpoch,p.createdAtMs]));
const scalar=v=>v===null?['null']:typeof v==='bigint'?['integer',String(v)]:typeof v==='number'&&Number.isFinite(v)?['real',String(v)]:typeof v==='string'?['text',v]:v instanceof Uint8Array?['blob',Buffer.from(v).toString('hex')]:fail();
function records(db,sql,args=[]){
 const s=db.prepare(sql);s.setReadBigInts(true);const rows=s.all(...args);check(rows.length<=100000);
 return rows.map(r=>JSON.stringify(Object.entries(r).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,scalar(v)]))).sort();
}
function tableDigest(db,queries){return digest(JSON.stringify(queries.map(([name,sql,args])=>[name,records(db,sql,args)])));}
function inspectSnapshot(db,owner,recipient,generation){
 check(opaque(owner)&&opaque(recipient)&&pos(generation));
 check(db.prepare('PRAGMA integrity_check').get()?.integrity_check==='ok'&&db.prepare('PRAGMA foreign_key_check').all().length===0);
 const tableNames=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(x=>x.name);
 const required=['pcc_sensitive_authority','pcc_sensitive_consent','pcc_sensitive_credential','pcc_sensitive_selection','pcc_sensitive_challenge','pcc_sensitive_stepup','pcc_sensitive_batch_guard','pcc_sensitive_key_version','pcc_sensitive_enrolment','pcc_sensitive_attempt','pcc_sensitive_document_keyring','pcc_sensitive_note_allocation','pcc_sensitive_health_epoch','pcc_sensitive_import_scope','pcc_sensitive_task_note_link','pcc_sensitive_medical_allocation','health_medical_record','health_settings','health_observation','health_receipt','note_source','tx_source','tx_retention','tx_receipt','tx_attempt'];
 check(required.every(x=>tableNames.includes(x)));
 const count=(sql,args=[])=>db.prepare(sql).get(...args).n;
 for(const t of required.filter(t=>t.startsWith('pcc_sensitive_')&&t!=='pcc_sensitive_batch_guard'))check(count('SELECT COUNT(*) n FROM '+t+' WHERE owner<>? OR recipient<>? OR generation<>?',[owner,recipient,generation])===0);
 for(const t of ['health_settings','health_observation','health_receipt'])check(count('SELECT COUNT(*) n FROM '+t+' WHERE owner_id<>?',[owner])===0);
 check(count('SELECT COUNT(*) n FROM health_medical_record WHERE owner_id<>? OR recipient<>?',[owner,recipient])===0);
 check(count('SELECT COUNT(*) n FROM note_source WHERE owner<>?',[owner])===0);
 check(count('SELECT COUNT(*) n FROM pcc_sensitive_batch_guard')===0&&count("SELECT COUNT(*) n FROM pcc_sensitive_attempt WHERE state<>'committed'")===0&&count("SELECT COUNT(*) n FROM tx_attempt WHERE state='open'")===0);
 const a=db.prepare('SELECT domain,mutation_epoch FROM pcc_sensitive_authority ORDER BY domain').all();check(a.length>=1&&a.length<=2&&a.every(x=>['wellness','documents'].includes(x.domain)&&Number.isSafeInteger(x.mutation_epoch)&&x.mutation_epoch>=0&&x.mutation_epoch<Number.MAX_SAFE_INTEGER));
 // Exact source and retention proof for every restored note, including tombstones.
 check(count("SELECT COUNT(*) n FROM note_source d WHERE NOT EXISTS(SELECT 1 FROM tx_source s WHERE s.source_key=d.source_key AND s.owner=d.owner AND s.kind='note' AND s.id=d.id AND s.revision=d.revision) OR NOT EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=d.source_key AND t.owner=d.owner AND t.recipient=? AND t.allowed=CASE WHEN d.deleted=1 THEN 0 ELSE 1 END)",[recipient])===0);
 check(count("SELECT COUNT(*) n FROM pcc_sensitive_task_note_link l WHERE NOT EXISTS(SELECT 1 FROM note_source d WHERE d.owner=l.owner AND d.id=l.note_id AND d.deleted=1-l.active)")===0);
 check(count("SELECT COUNT(*) n FROM note_source d WHERE d.deleted=0 AND NOT EXISTS(SELECT 1 FROM pcc_sensitive_document_keyring k JOIN pcc_sensitive_key_version v ON v.owner=k.owner AND v.recipient=k.recipient AND v.generation=k.generation AND v.profile_id=k.profile_id AND v.consent_revision=k.consent_revision AND v.key_version=k.key_version AND v.key_ref=k.key_ref AND v.domain='documents' WHERE k.owner=d.owner AND k.recipient=? AND k.generation=? AND k.key_ref=json_extract(d.sealed,'$.keyRef'))",[recipient,generation])===0);
 check(count("SELECT COUNT(*) n FROM health_medical_record d WHERE d.deleted=0 AND NOT EXISTS(SELECT 1 FROM pcc_sensitive_key_version v WHERE v.owner=d.owner_id AND v.recipient=d.recipient AND v.generation=? AND v.domain='wellness' AND v.profile_id=d.profile_id AND v.key_ref=d.key_ref)",[generation])===0);
 for(const [table,col] of [['health_settings','settings_json'],['health_observation','value']])check(count("SELECT COUNT(*) n FROM "+table+" d WHERE NOT EXISTS(SELECT 1 FROM pcc_sensitive_key_version v WHERE v.owner=d.owner_id AND v.recipient=? AND v.generation=? AND v.domain='wellness' AND v.profile_id=d.profile_id AND v.consent_revision=json_extract(d."+col+",'$.consentEpoch') AND v.key_version=json_extract(d."+col+",'$.envelope.keyVersion'))",[recipient,generation])===0);
 const retention=['tx_retention','pcc_sensitive_consent','pcc_sensitive_credential','pcc_sensitive_key_version','pcc_sensitive_task_note_link','health_medical_record','note_source','health_settings','health_observation','pcc_sensitive_document_keyring','pcc_sensitive_health_epoch','tx_source'];
 const receipts=['pcc_sensitive_attempt','health_receipt','tx_receipt','tx_attempt','pcc_sensitive_enrolment','pcc_sensitive_note_allocation','pcc_sensitive_import_scope','pcc_sensitive_medical_allocation'];
 return Object.freeze({schemaDigest:tableDigest(db,[['schema',"SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'",[]]]),retentionDigest:tableDigest(db,retention.map(t=>[t,'SELECT * FROM '+t,[]])),receiptsDigest:tableDigest(db,receipts.map(t=>[t,'SELECT * FROM '+t,[]])),wellnessEpoch:a.find(x=>x.domain==='wellness')?.mutation_epoch??0,documentsEpoch:a.find(x=>x.domain==='documents')?.mutation_epoch??0});
}
function sealRecoveryBytes(bytes,key,metadata){
 check(Buffer.isBuffer(bytes)&&bytes.length>=100&&bytes.length+34<=cap&&Buffer.isBuffer(key)&&key.length===32&&key.some(x=>x!==0));
 const nonce=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,nonce);c.setAAD(aad(metadata));
 return Buffer.concat([magic,nonce,c.update(bytes),c.final(),c.getAuthTag()]);
}
function rootPath(root){const r=fs.realpathSync(root);check(path.resolve(root)===r&&fs.lstatSync(root).isDirectory()&&!fs.lstatSync(root).isSymbolicLink());return r;}
const child=(root,name)=>{check(typeof name==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,100}$/.test(name)&&!name.includes('..'));return path.join(root,name);};
function readFile(root,name,limit){const p=child(root,name),s=fs.lstatSync(p);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size>0&&s.size<=limit&&fs.realpathSync(p)===p);const b=fs.readFileSync(p);check(b.length===s.size);return b;}
async function restoreHeldCopy({root,output,checkpoint,signature,backup,publicKey,key,expected,retentionDigest,receiptsDigest}){
 const dir=rootPath(root),dest=child(dir,output);check(['','-journal','-wal','-shm'].every(s=>!fs.existsSync(dest+s))&&hex(retentionDigest)&&hex(receiptsDigest));
 const encrypted=Buffer.from(backup),sig=Buffer.from(signature),secret=Buffer.from(key),pinned=Object.freeze({...expected});let quarantine=null,db=null,plain=null;
 try{
  check(encrypted.length>=134&&encrypted.length<=cap&&encrypted.subarray(0,6).equals(magic)&&secret.length===32&&secret.some(x=>x!==0));
  const {verifySensitiveCheckpoint}=require('../.build/apps/api/src/core/sensitive-recovery-checkpoint.js');
  const p=await verifySensitiveCheckpoint(checkpoint,sig,encrypted,publicKey,pinned);check(p&&p.retentionDigest===retentionDigest&&p.receiptsDigest===receiptsDigest);
  const d=crypto.createDecipheriv('aes-256-gcm',secret,encrypted.subarray(6,18));d.setAAD(aad(p));d.setAuthTag(encrypted.subarray(-16));plain=Buffer.concat([d.update(encrypted.subarray(18,-16)),d.final()]);check(plain.subarray(0,16).equals(Buffer.from('SQLite format 3\0')));
  // A crash before the hold transaction leaves only an unmistakably quarantined
  // file, never a final restored database. Publish the held copy by exclusive link.
  quarantine=fs.mkdtempSync(path.join(dir,'.pcc-sensitive-UNVERIFIED-QUARANTINE-'));const pending=path.join(quarantine,'DO-NOT-RESTORE.sqlite');
  fs.writeFileSync(path.join(quarantine,'UNVERIFIED.txt'),'Quarantine only. Never deploy or open as production.\n',{flag:'wx',mode:0o600});
  const fd=fs.openSync(pending,'wx',0o600);try{fs.writeFileSync(fd,plain);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  db=new DatabaseSync(pending,{enableForeignKeyConstraints:true,allowExtension:false});db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;');
  const inspected=inspectSnapshot(db,p.owner,p.recipient,p.generation);for(const k of Object.keys(inspected))check(inspected[k]===p[k]);
  db.exec('BEGIN IMMEDIATE');
  try{
   db.exec('UPDATE pcc_sensitive_authority SET enabled=0,reconciled=0,mutation_epoch=mutation_epoch+1; UPDATE pcc_sensitive_consent SET revoked=1; UPDATE pcc_sensitive_credential SET revoked=1; UPDATE pcc_sensitive_selection SET revoked=1; UPDATE pcc_sensitive_stepup SET revoked=1;');
   for(const [t,w] of [['pcc_sensitive_authority','enabled<>0 OR reconciled<>0'],['pcc_sensitive_consent','revoked<>1'],['pcc_sensitive_credential','revoked<>1'],['pcc_sensitive_selection','revoked<>1'],['pcc_sensitive_stepup','revoked<>1']])check(db.prepare('SELECT COUNT(*) n FROM '+t+' WHERE '+w).get().n===0);
   check(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok'&&db.prepare('PRAGMA foreign_key_check').all().length===0);db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  db.close();db=null;
  check(['-journal','-wal','-shm'].every(s=>!fs.existsSync(pending+s))&&['','-journal','-wal','-shm'].every(s=>!fs.existsSync(dest+s)));
  const heldFd=fs.openSync(pending,'r+');try{fs.fsyncSync(heldFd);}finally{fs.closeSync(heldFd);}
  const outputDigest=digest(fs.readFileSync(pending));
  // linkSync is atomic and refuses an existing destination (unlike replace/rename).
  fs.linkSync(pending,dest);check(digest(fs.readFileSync(dest))===outputDigest);
  return Object.freeze({status:'PCC_SENSITIVE_RESTORED_HELD',generation:p.generation,checkpointDigest:pinned.latestDigest,outputDigest,activationAllowed:false});
 }finally{db?.close();plain?.fill(0);secret.fill(0);if(quarantine)fs.rmSync(quarantine,{recursive:true,force:true});}
}
async function main(){
 check(process.argv.length===4);const root=rootPath(process.argv[2]),m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(readFile(root,process.argv[3],8192)));
 check(exact(m,['version','output','checkpoint','signature','backup','publicKey','publicKeyDigest','key','expected','retentionDigest','receiptsDigest'])&&m.version===1&&hex(m.publicKeyDigest));
 const pem=readFile(root,m.publicKey,4096),spki=crypto.createPublicKey(pem).export({type:'spki',format:'der'});check(digest(spki)===m.publicKeyDigest);
 const publicKey=await crypto.webcrypto.subtle.importKey('spki',spki,{name:'ECDSA',namedCurve:'P-256'},false,['verify']),keyText=readFile(root,m.key,64);check(hex(keyText.toString('ascii')));const key=Buffer.from(keyText.toString('ascii'),'hex');keyText.fill(0);
 try{const result=await restoreHeldCopy({root,output:m.output,checkpoint:new TextDecoder('utf-8',{fatal:true}).decode(readFile(root,m.checkpoint,4096)),signature:readFile(root,m.signature,64),backup:readFile(root,m.backup,cap),publicKey,key,expected:m.expected,retentionDigest:m.retentionDigest,receiptsDigest:m.receiptsDigest});console.log(JSON.stringify(result));}finally{key.fill(0);}
}
module.exports={inspectSnapshot,sealRecoveryBytes,restoreHeldCopy};
if(require.main===module)main().catch(()=>{console.error('PCC_SENSITIVE_RESTORE_DENIED');process.exitCode=1;});
