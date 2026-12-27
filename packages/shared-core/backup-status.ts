// Backup status wire contract shared by the Worker and the Notifications page.
// It carries days and a count, never the storage name, a size or an error text.
export const BACKUP_STATUS_PATH='/api/v1/backup-status';
const STATES=['ok','late','none','public','denied','unavailable','setting'] as const;
export type BackupState=typeof STATES[number];
export type BackupStatus=Readonly<{connected:false}>|Readonly<{connected:true;state:BackupState;last:string|null;kept:number}>;
export function decodeBackupStatus(x:unknown):BackupStatus|null{
 if(!x||typeof x!=='object'||Array.isArray(x))return null;
 const {connected,state,last,kept,...rest}=x as Record<string,unknown>;
 if(Object.keys(rest).length)return null;
 if(connected===false)return state===undefined&&last===undefined&&kept===undefined?{connected}:null;
 const known=STATES.find(s=>s===state);
 if(connected!==true||!known||typeof kept!=='number'||!Number.isSafeInteger(kept)||kept<0)return null;
 if(last!==null&&(typeof last!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(last)||!Number.isFinite(Date.parse(last))))return null;
 if((known==='ok'||known==='late')!==(last!==null)||(last!==null)!==(kept>0))return null;
 return {connected,state:known,last,kept};
}
