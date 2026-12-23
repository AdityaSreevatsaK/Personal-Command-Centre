import React,{useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import type {WellnessCommand} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient,WellnessWrite} from './wellness-client';
// Moves focus to a form or question when it opens, so keyboard users land in it.
export function useOpeningFocus<T extends HTMLElement>(){const target=useRef<T>(null);useEffect(()=>{target.current?.focus();},[]);return target;}
export const blocked=(write:WellnessWrite)=>write.phase!=='idle'&&write.phase!=='refused';
// A save whose reply was lost leaves its form open. This closes it once a check
// finds the change was saved, so the same entry cannot be sent a second time.
export function useCheckedSave(client:WellnessClient,write:WellnessWrite,onDone:()=>void){
 const waiting=useRef(false);
 useEffect(()=>{if(!waiting.current)return;if(write.phase==='idle')onDone();else if(write.phase==='refused')waiting.current=false;},[write.phase]);
 return async(command:WellnessCommand)=>{if(await client.write(command))onDone();else waiting.current=client.getSnapshot().write.phase==='unconfirmed';};
}
// Shown when the record behind an open form changed. The typed text stays until
// the person chooses, and Save waits for that choice.
export function ChangedNotice({saved,onLoad,onKeep}:{saved:string;onLoad:()=>void;onKeep:()=>void}){
 return <div className="wellness-confirm" role="alert"><p>This changed after you opened it. Saved now: {saved}</p><div className="wellness-actions"><button type="button" onClick={onLoad}>Use the saved values</button><button type="button" onClick={onKeep}>Keep what I typed</button></div></div>;
}
export function WriteNotice({client,write}:{client:WellnessClient;write:WellnessWrite}){
 return <div className="wellness-notice" data-phase={write.phase} data-empty={!write.notice}><p role="status">{write.notice}</p>{write.phase==='unconfirmed'&&<button type="button" className="wellness-primary" onClick={()=>void client.check()}>Check whether it was saved</button>}</div>;
}
export function ConfirmDelete({question,label,busy,onDelete,onCancel}:{question:ReactNode;label:string;busy:boolean;onDelete:()=>void;onCancel:()=>void}){
 const keep=useOpeningFocus<HTMLButtonElement>();
 return <div className="wellness-confirm" role="group" aria-label={label}><p>{question}</p><div className="wellness-actions"><button type="button" className="wellness-danger" disabled={busy} onClick={onDelete}>{label}</button><button ref={keep} type="button" onClick={onCancel}>Keep it</button></div></div>;
}
export function ProfileForm({slot,name='',busy,onSave,onCancel,changed}:{slot:1|2;name?:string;busy:boolean;onSave:(name:string)=>void;onCancel?:(()=>void)|undefined;changed?:ReactNode}){
 const [value,setValue]=useState(name),field=useOpeningFocus<HTMLInputElement>();
 const submit=(event:FormEvent)=>{event.preventDefault();if(!changed&&value.trim())onSave(value.trim());};
 return <form className="wellness-form wellness-profile-form" onSubmit={submit}><label>Name for profile {slot}<input ref={field} value={value} maxLength={60} required placeholder={'Profile '+slot} autoComplete="off" onChange={event=>setValue(event.target.value)}/></label>{changed}<div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={busy||!!changed||!value.trim()}>Save name</button>{onCancel&&<button type="button" onClick={onCancel}>Cancel</button>}</div></form>;
}
