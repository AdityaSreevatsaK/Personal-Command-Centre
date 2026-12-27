// Makes the keys for the encrypted backup on the owner's own computer. It writes three
// files into an existing folder, prints no key and uses no network.
//   node scripts/pcc-backup-keys.mjs <owner-only folder outside repositories and sync>
import fs from 'node:fs';import path from 'node:path';import {createECDH,randomBytes} from 'node:crypto';
const [folder,...extra]=process.argv.slice(2);
function insideRepository(start){for(let at=start;;at=path.dirname(at)){if(fs.existsSync(path.join(at,'.git')))return true;if(path.dirname(at)===at)return false;}}
try{
 if(!folder||extra.length)throw Error('PCC_BACKUP_USAGE: <folder>');
 const target=fs.realpathSync(folder);
 if(insideRepository(target))throw Error('PCC_BACKUP_FOLDER_IS_IN_A_REPOSITORY');
 const pair=createECDH('prime256v1');pair.generateKeys();
 const files={'RECOVERY-KEY-keep-offline.txt':pair.getPrivateKey('hex').padStart(64,'0'),'PCC_BACKUP_PUBLIC_KEY.txt':pair.getPublicKey('hex'),'PCC_BACKUP_SCHEDULER_TOKEN.txt':randomBytes(32).toString('hex')};
 // Replacing a recovery key would make every earlier backup unreadable, and keys of two runs do
 // not fit together. So all three files are created as new before any key is written, and if
 // that fails, only the files of this run are removed.
 const made=[];
 try{
  for(const file of Object.keys(files)){const at=path.join(target,file);made.push({file,at,handle:fs.openSync(at,'wx',0o600)});}
  for(const {file,handle} of made)fs.writeFileSync(handle,files[file]+'\n');
 }catch(error){
  for(const x of made){fs.closeSync(x.handle);fs.rmSync(x.at,{force:true});}
  throw error?.code==='EEXIST'?Error('PCC_BACKUP_KEYS_EXIST'):error;
 }
 for(const {handle} of made)fs.closeSync(handle);
 console.log('PCC_BACKUP_KEYS_WRITTEN '+Object.keys(files).join(' '));
}catch(error){console.error(/^PCC_BACKUP_/.test(error?.message??'')?error.message:'PCC_BACKUP_KEYS_FAILED');process.exitCode=1;}
