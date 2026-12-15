import React, {useState} from 'react';
import './auth.css';

export type AuthPreviewProps={signedIn?:boolean;onSessionChange?:(signedIn:boolean)=>void};
/** Synthetic presentation only. Host callback is display state, NEVER authentication. */
export default function AuthPreview({signedIn:controlled,onSessionChange}:AuthPreviewProps={}){
 const [local,setSignedIn]=useState(false);
 const signedIn=controlled??local;
 const [confirm,setConfirm]=useState(false);
 const [notice,setNotice]=useState('');
 function change(next:boolean){setSignedIn(next);setConfirm(false);setNotice(next?'Synthetic session started.':'Synthetic session ended.');onSessionChange?.(next);}
 return <section className="pcc-auth-preview" aria-labelledby="pcc-auth-title">
  <header><span className="pcc-auth-kicker">ACCOUNT &amp; ACCESS / PREVIEW</span><h1 id="pcc-auth-title">Your session</h1><p>Try the sign-in and sign-out experience without connecting an account.</p></header>
  <div className="pcc-auth-banner">Synthetic demonstration. No Hugging Face request, real credentials, persistent storage or protected access.</div>
  <div className="pcc-auth-card"><div className="pcc-auth-mark" aria-hidden="true">{signedIn?'✓':'○'}</div><div><h2>{signedIn?'Demo owner':'Sign in to the preview'}</h2><p>{signedIn?'Local demonstration session only.':'Explore a fictional owner session. No password is needed.'}</p></div><span className="pcc-auth-status">{signedIn?'Demo active':'Signed out'}</span>
   {!signedIn?<button className="pcc-auth-primary" type="button" onClick={()=>change(true)}>Start demo session</button>:<><dl><div><dt>Identity</dt><dd>Fictional owner</dd></div><div><dt>Provider</dt><dd>Not connected</dd></div><div><dt>Storage</dt><dd>Memory only</dd></div><div><dt>Production access</dt><dd>None</dd></div></dl>{confirm?<div className="pcc-auth-confirm"><p>End this demonstration session?</p><button type="button" className="pcc-auth-primary" onClick={()=>change(false)}>Confirm sign out</button><button type="button" onClick={()=>setConfirm(false)}>Cancel</button></div>:<button type="button" onClick={()=>setConfirm(true)}>Sign out</button>}</>}
  </div><p role="status" aria-live="polite" className="pcc-auth-notice">{notice||(signedIn?'Synthetic session active.':'No demo session is active.')}</p>
  <aside><h2>Real account connection</h2><p>Hugging Face OAuth and secure session storage are not connected in this preview. Real sign-in requires verified provider support and server-side configuration.</p></aside>
 </section>;
}
