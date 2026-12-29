import React,{useEffect,useMemo,useSyncExternalStore} from 'react';
import {backupLine,createBackupReading} from './backup-client';
import './backup.css';
export function BackupNotice({read,current}:{read:typeof fetch;current:()=>boolean}){
 const reading=useMemo(()=>createBackupReading(read,current),[read,current]),{data}=useSyncExternalStore(reading.subscribe,reading.getSnapshot);
 useEffect(()=>{reading.load();return reading.cancel;},[reading]);
 const line=data&&backupLine(data);
 return line?<p className="pcc-backup" role={line.alert?'alert':undefined}>{line.text}</p>:null;
}
