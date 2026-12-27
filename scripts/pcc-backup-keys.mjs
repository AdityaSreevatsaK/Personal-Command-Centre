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
 // Replacing a recovery key would make every earlier backup unreadable.
 if(Object.keys(files).some(file=>fs.existsSync(path.join(target,file))))throw Error('PCC_BACKUP_KEYS_EXIST');
 for(const [file,value] of Object.entries(files))fs.writeFileSync(path.join(target,file),value+'\n',{flag:'wx',mode:0o600});
 console.log('PCC_BACKUP_KEYS_WRITTEN '+Object.keys(files).join(' '));
}catch(error){console.error(/^PCC_BACKUP_/.test(error?.message??'')?error.message:'PCC_BACKUP_KEYS_FAILED');process.exitCode=1;}
