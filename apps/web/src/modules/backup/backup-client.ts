import {BACKUP_STATUS_PATH,decodeBackupStatus,type BackupStatus} from '../../../../../packages/shared-core/backup-status';
import {ReadError} from '../../core/scoped-read';
import {readData} from '../workspace/feature-read';
import {createResilientRead} from '../workspace/resilient-read';
export const isBackupPath=(path:string)=>path===BACKUP_STATUS_PATH;
export const createBackupReading=(read:typeof fetch,current:()=>boolean)=>createResilientRead(async signal=>{const status=decodeBackupStatus(await readData(read,BACKUP_STATUS_PATH,signal));if(!status)throw new ReadError('failed');return status;},current);
const longDay=(day:string)=>new Intl.DateTimeFormat('en-IN',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}).format(new Date(day));
// Nothing until the backup is set up. `alert` marks what the owner should act on.
export function backupLine(status:BackupStatus):Readonly<{text:string;alert:boolean}>|null{
 if(!status.connected)return null;
 const {state,last,kept}=status,alert=(text:string)=>({text,alert:true});
 switch(state){
  case 'ok':return {text:`Last encrypted backup: ${longDay(last!)}. ${kept} kept.`,alert:false};
  case 'late':return alert(`No encrypted backup since ${longDay(last!)}. Open the latest “PCC encrypted backup” run on GitHub.`);
  case 'none':return alert('No encrypted backup has been stored yet.');
  case 'public':return alert('Backups have stopped because the backup dataset is not private. Make it private on Hugging Face.');
  case 'denied':return alert('Backups can’t reach the dataset. It may have been renamed, or the Hugging Face key may have expired or lost access.');
  case 'setting':return alert('Backups are not running, because a backup setting is missing or not valid.');
  // The app keeps no history of checks, so it cannot tell a short outage from a lasting one.
  case 'unavailable':return alert('The backup couldn’t be checked just now. If this message stays, open the latest “PCC encrypted backup” run on GitHub.');
 }
}
