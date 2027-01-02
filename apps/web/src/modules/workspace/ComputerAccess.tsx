import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {ownerDisplayName} from '../../../../../packages/shared-core/owner-presentation';
import type {Computer} from '../../../../../packages/shared-core/computer-access';
import type {ComputerAccess as Access} from './computer-access';
import './computer-access.css';
const when=(ms:number)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Asia/Kolkata'}).format(new Date(ms));
const ENDED={owner:'Access cancelled.','signed-out':'Signed out on that computer.',copied:'Stopped automatically: an old copy of its sign-in was used, so someone else may have it.',unused:'The link ran out before it was used.',expired:'Access ran out.'} as const;
function standing({state,reason,expiresAtMs,lastUsedAtMs}:Computer):string{
 if(state==='waiting')return 'Link not used yet. It works until '+when(expiresAtMs)+'.';
 if(state==='active')return 'Can open everything. Last signed in '+when(lastUsedAtMs??expiresAtMs)+'.';
 return ENDED[reason??'expired'];
}
function Entry({computer,access,busy,dismiss}:{computer:Computer;access:Access;busy:boolean;dismiss:(id:string)=>void}){
 const [asking,setAsking]=useState(false),name=computer.name??'No name',waiting=computer.state==='waiting';
 return <li><div><strong>{name}</strong><span>{standing(computer)}</span></div>
  {computer.state!=='ended'&&!asking&&<button type="button" disabled={busy} aria-label={(waiting?'Cancel link for ':'Cancel access for ')+name} onClick={()=>{if(waiting)void access.cancel(computer.id);else setAsking(true);}}>{waiting?'Cancel link':'Cancel access'}</button>}
  {computer.state==='ended'&&<button type="button" disabled={busy} aria-label={'Dismiss '+name} onClick={()=>dismiss(computer.id)}>Dismiss</button>}
  {computer.state==='active'&&asking&&<div className="ws-access-ask" role="group" aria-label={'Cancel access for '+name}><p>That computer is signed out at once and needs a new link to come back.</p><div className="ws-access-buttons"><button type="button" autoFocus onClick={()=>setAsking(false)}>Keep access</button><button type="button" disabled={busy} onClick={()=>{setAsking(false);void access.cancel(computer.id);}}>Yes, cancel access</button></div></div>}
 </li>;
}
function NewLink({access,link}:{access:Access;link:Readonly<{link:string;name:string;expiresAtMs:number}>}){
 const [copied,setCopied]=useState(''),box=useRef<HTMLInputElement>(null);
 const copy=()=>{void navigator.clipboard.writeText(link.link).then(()=>setCopied('Copied.'),()=>{box.current?.select();setCopied('It could not be copied. Select the link and copy it yourself.');});};
 return <div className="ws-access-link"><p><strong>Whoever opens this link first gets access to everything.</strong> Send it only to {link.name}. It works once, until {when(link.expiresAtMs)}, and is not shown again.</p>
  <input ref={box} readOnly value={link.link} aria-label={'Link for '+link.name} onFocus={event=>event.currentTarget.select()}/>
  <div className="ws-access-buttons"><button type="button" className="ws-apply" autoFocus onClick={copy}>Copy link</button><button type="button" onClick={access.putAway}>Done</button><span role="status">{copied}</span></div></div>;
}
// Shown to the owner only, and only once the feature is set up. `open` is the settings dialog.
export function ComputerAccess({access,open}:{access:Access;open:boolean}){
 const {reply,failed,busy,link,notice}=useSyncExternalStore(access.subscribe,access.getSnapshot,access.getSnapshot),[name,setName]=useState(''),[problem,setProblem]=useState('');
 const note=useRef<HTMLParagraphElement>(null),dismissing=useRef(false);
 useEffect(()=>{if(open)void access.load();},[open,access]);
 // The pressed button is gone by then. Its focus goes to the message, unless it has moved on.
 useEffect(()=>{if(busy||!dismissing.current)return;dismissing.current=false;const at=document.activeElement;if(!at||at===document.body||at.matches(':disabled'))note.current?.focus();},[busy]);
 const dismiss=(id:string)=>{dismissing.current=true;void access.dismiss(id);};
 if(failed)return <section className="ws-access" aria-label="Second computer"><p>Access for a second computer could not be checked.</p><button type="button" onClick={()=>void access.load(true)}>Check again</button></section>;
 if(!reply?.available)return null;
 const send=(event:React.FormEvent)=>{event.preventDefault();const typed=name.trim();if(ownerDisplayName(typed)===null){setProblem('Type a name of up to 40 letters.');return;}setProblem('');void access.create(typed).then(made=>{if(made)setName('');});};
 return <section className="ws-access" aria-labelledby="ws-access-title"><h3 id="ws-access-title">Second computer</h3>
  <p>Let one person you trust open Taiyou Home on their own computer without signing in each time. They can see and change everything, as you can.</p>
  {link?<NewLink access={access} link={link}/>:reply.recent?<form onSubmit={send}><label htmlFor="ws-access-name">Their name, shown in their greeting</label><div className="ws-access-buttons"><input id="ws-access-name" value={name} disabled={busy} maxLength={40} autoComplete="off" aria-invalid={problem!==''} aria-describedby="ws-access-note" onChange={event=>setName(event.target.value)}/><button type="submit" className="ws-apply" disabled={busy}>{busy?'Please wait…':'Make a link'}</button></div></form>:<p className="ws-access-hint">To make a link, first sign out and sign in again. Then you have 15 minutes to make it.</p>}
  <p ref={note} tabIndex={-1} id="ws-access-note" className="ws-access-note" role="status">{problem||notice}</p>
  {reply.computers.length>0&&<><ul>{reply.computers.map(computer=><Entry key={computer.id} computer={computer} access={access} busy={busy} dismiss={dismiss}/>)}</ul><button type="button" disabled={busy} onClick={()=>void access.load(true)}>Refresh list</button></>}
 </section>;
}
// On a remembered computer signing out also ends its access, so it asks first.
export function SignOut({remembered,signOut}:{remembered:boolean;signOut:()=>void}){
 const [asking,setAsking]=useState(false);
 if(!remembered||!asking)return <button type="button" onClick={()=>{if(remembered)setAsking(true);else signOut();}}>Sign out</button>;
 return <div className="ws-access-ask" role="group" aria-label="Sign out"><p><strong>You will need a new link to come back.</strong> If you only want to stop for now, close the window instead.</p><div className="ws-access-buttons"><button type="button" autoFocus onClick={()=>setAsking(false)}>Stay signed in</button><button type="button" onClick={signOut}>Yes, sign out</button></div></div>;
}
