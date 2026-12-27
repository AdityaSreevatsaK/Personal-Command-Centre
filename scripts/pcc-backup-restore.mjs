// Opens one encrypted backup on the owner's own computer and writes a new SQLite file.
// Uses only Node, nothing from this repository and no network, so a copy kept next to
// the recovery key still works if everything else is gone. It prints no records.
//   node pcc-backup-restore.mjs <backup.jwe> <recovery key file> <new file.sqlite>
import fs from 'node:fs';import path from 'node:path';import {createDecipheriv,createECDH,createHash,randomBytes} from 'node:crypto';
// The guides say to stop at anything they do not describe, so Node's notice that SQLite is
// experimental is left out. Every other warning still shows. SQLite must load after this line.
const warn=process.emitWarning;process.emitWarning=(warning,...rest)=>{if(!/^SQLite is an experimental feature/.test(warning))warn.call(process,warning,...rest);};
const {DatabaseSync}=await import('node:sqlite');
const stop=code=>{throw Error(code);};
const name=x=>typeof x==='string'&&/^[A-Za-z0-9_]{1,128}$/.test(x)?`"${x}"`:stop('PCC_BACKUP_CONTENT');
const uint32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
// JWE compact form (RFC 7516) with ECDH-ES on P-256 (RFC 7518, 4.6) and A256GCM.
function open(sealed,recoveryKey){
 if(!/^[0-9a-f]{64}$/.test(recoveryKey))stop('PCC_BACKUP_RECOVERY_KEY_INVALID');
 try{
  const parts=sealed.split('.'),bytes=text=>Buffer.from(text,'base64url'),[header,wrapped,iv,body,tag]=parts,{alg,enc,epk}=JSON.parse(bytes(header));
  if(parts.length!==5||wrapped!==''||alg!=='ECDH-ES'||enc!=='A256GCM'||epk.kty!=='EC'||epk.crv!=='P-256'||bytes(iv).length!==12||bytes(tag).length!==16)throw Error();
  const own=createECDH('prime256v1');own.setPrivateKey(recoveryKey,'hex');
  const secret=own.computeSecret(Buffer.concat([Buffer.from([4]),bytes(epk.x),bytes(epk.y)]));
  const key=createHash('sha256').update(Buffer.concat([uint32(1),secret,uint32(enc.length),Buffer.from(enc),uint32(0),uint32(0),uint32(256)])).digest();
  const opener=createDecipheriv('aes-256-gcm',key,bytes(iv),{authTagLength:16}).setAAD(Buffer.from(header)).setAuthTag(bytes(tag));
  return Buffer.concat([opener.update(bytes(body)),opener.final()]).toString('utf8');
 }catch{return stop('PCC_BACKUP_WRONG_KEY_OR_DAMAGED_FILE');}
}
// When the backup was made, in India like the date in its name. A renamed file can pass
// for a newer one, so a date in the name must be the date inside.
function madeAt(backup,file){
 if(backup?.format!=='pcc-backup-1')stop('PCC_BACKUP_FORMAT_UNKNOWN');
 const ms=typeof backup.createdAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(backup.createdAt)?Date.parse(backup.createdAt):NaN;
 if(!Number.isFinite(ms))stop('PCC_BACKUP_CONTENT');
 const made=new Date(ms+5.5*3600000).toISOString().slice(0,19)+'+05:30';
 if((path.basename(file).match(/\d{4}-\d{2}-\d{2}/g)??[]).some(day=>day!==made.slice(0,10)))stop('PCC_BACKUP_NAME_HAS_ANOTHER_DATE made='+made);
 return made;
}
// The output is readable, so it must not land in a repository, which may be public.
function insideRepository(file){for(let at=fs.realpathSync(path.dirname(path.resolve(file)));;at=path.dirname(at)){if(fs.existsSync(path.join(at,'.git')))return true;if(path.dirname(at)===at)return false;}}
function restore(backup,db){
 // Rows go in before indexes and triggers. Links between tables are checked at the end.
 db.exec('PRAGMA foreign_keys=OFF;BEGIN');
 // Anyone with the public key can make a file, so only one plain CREATE statement runs per entry.
 // Every run() reports the last row id, and one above 2^53 is an error unless it may be a BigInt.
 const prepare=sql=>{const statement=db.prepare(sql);statement.setReadBigInts(true);return statement;};
 const create=(...types)=>{for(const {type,sql} of backup.schema)if(types.includes(type)){if(!/^CREATE (?:TABLE|INDEX|UNIQUE INDEX|TRIGGER|VIEW)\b/i.test(sql))stop('PCC_BACKUP_CONTENT');prepare(sql).run();}};
 create('table');let rows=0;
 for(const table of backup.tables){
  const target=name(table.name),columns=table.columns.map(name);
  const insert=prepare(`INSERT INTO ${target}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`);
  for(const row of table.rows){if(row.length!==columns.length)stop('PCC_BACKUP_CONTENT');insert.run(...row);}
  if(db.prepare(`SELECT COUNT(*) AS n FROM ${target}`).get().n!==table.rows.length)stop('PCC_BACKUP_CONTENT');
  rows+=table.rows.length;
 }
 // A trigger can belong to a view, so views come first.
 create('index','view');create('trigger');
 // pcc-backup-way-back.mjs shows this moment, in seconds, so that an old file is not taken for a new one.
 db.exec(`PRAGMA user_version=${Math.floor(Date.parse(backup.createdAt)/1000)|0};COMMIT`);
 if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')stop('PCC_BACKUP_RESTORED_FILE_NOT_SOUND');
 // In an emergency a copy with a broken link is better than none, so this only warns.
 return {tables:backup.tables.length,rows,broken:prepare('PRAGMA foreign_key_check').all()};
}
// A whole number keeps every digit; JSON.parse alone would round a large one.
const exact=(_key,value,context)=>typeof value==='number'&&/^-?\d+$/.test(context?.source??'')?BigInt(context.source):value;
// The copy is built under a new private name, so a half-written one is never mistaken for a
// good one. The name ends in .sqlite so that the guide's clean-up finds it after a power cut.
function build(backup,output){
 const partial=output+'.'+randomBytes(8).toString('hex')+'.partial.sqlite';fs.closeSync(fs.openSync(partial,'wx',0o600));
 try{
  const db=new DatabaseSync(partial);let result;
  try{result=restore(backup,db);}finally{db.close();}
  // This, and not the earlier check, decides that no existing file is replaced.
  try{fs.copyFileSync(partial,output,fs.constants.COPYFILE_EXCL);}catch(error){if(error?.code==='EEXIST')outputExists();throw error;}
  return result;
 }finally{fs.rmSync(partial,{force:true,recursive:true,maxRetries:5});}
}
const outputExists=()=>stop('PCC_BACKUP_OUTPUT_EXISTS STOP: that file is from an earlier run. Nothing was restored.');
const [file,keyFile,output,...extra]=process.argv.slice(2);
try{
 if(!output||extra.length)stop('PCC_BACKUP_USAGE: <backup.jwe> <recovery key file> <new file.sqlite>');
 if(fs.existsSync(output))outputExists();
 if(insideRepository(output))stop('PCC_BACKUP_OUTPUT_IS_IN_A_REPOSITORY');
 const text=open(fs.readFileSync(file,'utf8').trim(),fs.readFileSync(keyFile,'utf8').trim());
 const backup=JSON.parse(text,exact),when=madeAt(backup,file),result=build(backup,output);
 console.log('PCC_BACKUP_RESTORED made='+when+' tables='+result.tables+' rows='+result.rows);
 console.log('WARNING: the new file is NOT encrypted. Keep it private and delete it when you no longer need it.');
 if(result.broken.length){console.error('PCC_BACKUP_WARNING_BROKEN_LINKS rows='+result.broken.length+' tables='+[...new Set(result.broken.map(x=>x.table))].join(',')+' The file was kept, but these rows point to rows that are missing.');process.exitCode=2;}
}catch(error){
 const known=/^PCC_BACKUP_/.test(error?.message??'');console.error(known?error.message:error?.code==='ENOENT'?'PCC_BACKUP_FILE_NOT_FOUND':'PCC_BACKUP_RESTORE_FAILED');process.exitCode=1;
}
