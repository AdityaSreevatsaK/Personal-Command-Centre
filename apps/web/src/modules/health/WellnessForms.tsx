import React,{useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import type {WellnessClient,WellnessWrite} from './wellness-client';
// Moves focus to a form or question when it opens, so keyboard users land in it.
export function useOpeningFocus<T extends HTMLElement>(){const target=useRef<T>(null);useEffect(()=>{target.current?.focus();},[]);return target;}
export const blocked=(write:WellnessWrite)=>write.phase!=='idle'&&write.phase!=='refused';
export function WriteNotice({client,write}:{client:WellnessClient;write:WellnessWrite}){
 return <div className="wellness-notice" data-phase={write.phase} data-empty={!write.notice}><p role="status">{write.notice}</p>{write.phase==='unconfirmed'&&<button type="button" className="wellness-primary" onClick={()=>void client.check()}>Check whether it was saved</button>}</div>;
}
export function ConfirmDelete({question,label,busy,onDelete,onCancel}:{question:ReactNode;label:string;busy:boolean;onDelete:()=>void;onCancel:()=>void}){
 const keep=useOpeningFocus<HTMLButtonElement>();
 return <div className="wellness-confirm" role="group" aria-label={label}><p>{question}</p><div className="wellness-actions"><button type="button" className="wellness-danger" disabled={busy} onClick={onDelete}>{label}</button><button ref={keep} type="button" onClick={onCancel}>Keep it</button></div></div>;
}
export function ProfileForm({slot,name='',busy,onSave,onCancel}:{slot:1|2;name?:string;busy:boolean;onSave:(name:string)=>void;onCancel?:(()=>void)|undefined}){
 const [value,setValue]=useState(name),field=useOpeningFocus<HTMLInputElement>();
 const submit=(event:FormEvent)=>{event.preventDefault();if(value.trim())onSave(value.trim());};
 return <form className="wellness-form wellness-profile-form" onSubmit={submit}><label>Name for profile {slot}<input ref={field} value={value} maxLength={60} required placeholder={'Profile '+slot} autoComplete="off" onChange={event=>setValue(event.target.value)}/></label><div className="wellness-actions"><button type="submit" className="wellness-primary" disabled={busy||!value.trim()}>Save name</button>{onCancel&&<button type="button" onClick={onCancel}>Cancel</button>}</div></form>;
}
