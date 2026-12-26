// How far the background saving is, and the question when a record was changed elsewhere.
import React from 'react';
import type {Keeper} from './workout-keeper';
const refusal=(status:number)=>status===409?'Not saved. There is no room for more in this record.':'Not saved. Check the values you entered, and the date and time of this device.';
export function SaveLine<T>({keeper}:{keeper:Keeper<T>}){
 const {phase,refusal:status}=keeper.getSnapshot(),trouble=phase==='waiting'?'Not saved yet':phase==='refused'?refusal(status):'';
 // Only trouble is announced: "Saved" after every set would talk over the person.
 return <span className="wk-saving"><span role="status">{trouble}</span>{!trouble&&(phase==='saving'?'Saving':keeper.unsaved()||phase==='changed'?'Not saved yet':'Saved')}{trouble&&<button type="button" className="wellness-quiet" onClick={()=>keeper.retry()}>Try now</button>}</span>;
}
// `onOther` hears that the screen now shows the other version.
export function SaveChoice<T>({keeper,what,describe,onOther}:{keeper:Keeper<T>;what:string;describe:(data:T|null)=>string;onOther?:(data:T|null)=>void}){
 const {phase,theirs,data}=keeper.getSnapshot();
 if(phase!=='changed')return null;
 if(!theirs)return <div className="wellness-confirm" role="alert"><p>{what} changed on another device, so saving has stopped. Nothing on this screen is lost.</p><div className="wellness-actions"><button type="button" onClick={()=>keeper.retry()}>Compare the two versions</button></div></div>;
 return <div className="wellness-confirm" role="alert"><p>{what} changed on another device, so saving has stopped. Which version do you want to keep?</p><p>Saved there: {describe(theirs.data)}. On this screen: {describe(data)}.</p><div className="wellness-actions"><button type="button" onClick={()=>keeper.choose('mine')}>Keep this screen</button><button type="button" onClick={()=>{keeper.choose('theirs');onOther?.(theirs.data);}}>Use the other version</button></div></div>;
}
