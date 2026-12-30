import React,{useEffect,useRef,useSyncExternalStore} from 'react';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {showToast} from '../../core/toast-store';
import type {QuickAdd} from './quick-add';
import {plannerFull} from './planner-presentation';
import {addedMessage} from './typed-task';
// A save that failed or was never confirmed, said beside every box that can add a task.
export function QuickAddStatus({port}:{port:QuickAdd}){
 const {phase,last,checked,unreached,full}=useSyncExternalStore(port.subscribe,port.getSnapshot);
 if(phase==='refused')return <p className="home-quick-status" role="alert">{checked?'The task was not saved. Try again.':unreached?'The server could not be reached, so nothing was saved. Try again.':full?plannerFull('task'):'The planner didn’t accept this change. Nothing was saved.'}</p>;
 if(phase!=='unconfirmed'&&phase!=='checking')return null;
 return <div className="home-quick-status" role="alert"><p>{checked&&phase!=='checking'?'Still not confirmed. Look for “'+plainTitle(last?.title??'')+'” in your planner before adding it again. Reloading this page clears this message.':'“'+plainTitle(last?.title??'')+'” was sent, but the planner hasn’t confirmed it. It won’t be sent twice.'}</p><button type="button" disabled={phase==='checking'} onClick={port.check}>{phase==='checking'?'Checking…':'Check if it was saved'}</button></div>;
}
const idle=()=>()=>{},none=()=>0;
// Said once for each save, whichever box sent it and whichever page is open by then.
export function useAddedToast(port:QuickAdd|undefined,closed:(now:number)=>boolean):void{
 const saved=useSyncExternalStore(port?.subscribe??idle,port?()=>port.getSnapshot().saved:none),seen=useRef(saved);
 useEffect(()=>{if(seen.current===saved)return;seen.current=saved;const last=port?.getSnapshot().last;if(last){const now=Date.now();showToast(addedMessage(last,now,closed(now)));}},[port,saved]);
}
