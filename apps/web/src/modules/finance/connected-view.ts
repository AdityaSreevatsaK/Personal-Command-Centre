import {draft,formatMinor,totals,type Commitment,type Ledger} from '../../../../api/src/modules/finance/commitments.js';
import type {Action} from '../../../../api/src/modules/finance/durable.js';
import {createFinanceClient,type FinancePort} from './connected-client.js';
import {showToast} from '../../core/toast-store.js';
// Uses the reviewed finance style and real injected read/submit/reconcile port.
// Mount only in an authorised synthetic scope until production admission is cleared.
export function mountConnectedFinance(root:HTMLElement,today:string,port:FinancePort,key:()=>string){
 const client=createFinanceClient(port,key),abort=new AbortController(),signal=abort.signal;
 let ledger:Ledger|null=null,editing:Commitment|null=null,busy=false,writable=false;
 root.classList.add('finance-feature');
 root.innerHTML='<h1>Finance &amp; deadlines</h1><p class="fin-note">Authorised synthetic records only. No payment or currency conversion.</p><p role="status" aria-live="polite" class="fin-status"></p><button type="button" data-refresh>Refresh records</button><button type="button" data-reconcile hidden>Check previous operation</button><section class="fin-totals"></section><section class="fin-card"><h2>Bill or subscription</h2><form><label>Type<select name="kind"><option>bill</option><option>subscription</option></select></label><label>Name<input name="label" maxlength="100" required></label><label>Currency<select name="currency"><option>INR</option><option>USD</option></select></label><label>Amount<input name="amount" required inputmode="decimal"></label><label>Due date<input name="due" type="date" required></label><label>Repeats<select name="frequency"><option>once</option><option>monthly</option><option>yearly</option></select></label><button type="submit">Save commitment</button><button type="button" data-cancel>Cancel edit</button></form><div class="fin-list"></div></section><p class="fin-note">Import review is not enabled in this authorised synthetic workspace.</p>';
 const q=<T extends Element>(s:string)=>root.querySelector<T>(s)!;
 const form=q<HTMLFormElement>('form'),status=q<HTMLElement>('.fin-status');
 const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement;
 const node=(tag:string,v:string)=>{const n=document.createElement(tag);n.textContent=v;return n;};
 const blocked=()=>signal.aborted||busy||!ledger||!writable||client.unresolved();
 function controls(){for(const n of root.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement|HTMLTextAreaElement>('input,button,select,textarea'))n.disabled=blocked();q<HTMLButtonElement>('[data-refresh]').disabled=busy||client.unresolved();const r=q<HTMLButtonElement>('[data-reconcile]');r.hidden=!client.unresolved();r.disabled=busy||!client.unresolved();}
 function reset(){editing=null;form.reset();field('due').value=today;}
 function render(){const list=q('.fin-list'),summary=q('.fin-totals');list.replaceChildren();summary.replaceChildren();if(!ledger){summary.append(node('p','Records unavailable.'));controls();return;}
  try{const t=totals(ledger,today);for(const c of ['INR','USD'] as const)summary.append(node('p',c+': overdue '+formatMinor(t[c].overdue,c)+' · next 30 days '+formatMinor(t[c].upcoming,c)));}catch{summary.append(node('p','Totals unavailable.'));}
  const button=(label:string,action:()=>void)=>{const b=node('button',label) as HTMLButtonElement;b.type='button';b.onclick=action;return b;};
  if(!ledger.items.length){const empty=node('p','No bills or subscriptions yet.');empty.className='fin-empty';list.append(empty);}
  for(const x of ledger.items){const row=node('article','');row.className='fin-row';row.append(node('p',x.label+' · '+formatMinor(x.minor,x.currency)+' · '+x.due+' · '+(x.settled?'Settled':x.frequency)));if(!x.settled)row.append(button('Edit',()=>{if(blocked())return;editing=x;for(const name of ['kind','label','currency','due','frequency'] as const)field(name).value=x[name];field('amount').value=(BigInt(x.minor)/100n)+'.'+(BigInt(x.minor)%100n).toString().padStart(2,'0');}),button('Record settled',()=>mutate({kind:'settle',id:x.id,revision:x.revision})));row.append(button('Remove',()=>{if(window.confirm('Remove this commitment?'))mutate({kind:'remove',id:x.id,revision:x.revision});}));list.append(row);}
  controls();}
 async function run(fn:()=>Promise<void>){if(busy||signal.aborted)return;busy=true;controls();try{await fn();}catch{if(!signal.aborted){ledger=null;writable=false;reset();status.textContent=client.unresolved()?'Operation unresolved. Check the previous operation before another change.':'Unavailable. Refresh records before trying again.';}}finally{busy=false;if(!signal.aborted)render();}}
 async function refresh(){writable=false;ledger=await client.read(signal);if(signal.aborted)return;const state=await client.status(signal);if(signal.aborted)return;writable=state==='clear';reset();status.textContent=writable?'Records read from the authorised store.':'Records are read-only while a previous operation is held. Exact recovery is required; no automatic retry.';}
 function mutate(action:Action){if(blocked())return;const expected=ledger!.revision;void run(async()=>{await client.submit({expected,action},signal);if(signal.aborted)return;await refresh();if(!signal.aborted&&writable)showToast('Committed and read back. No payment made.');});}
 form.onsubmit=e=>{e.preventDefault();if(blocked())return;try{const input=Object.fromEntries(new FormData(form)) as Record<string,string>;input.external_id=editing?.externalId??'';const entry=draft(input);mutate(editing?{kind:'edit',id:editing.id,revision:editing.revision,entry}:{kind:'add',entry});}catch{status.textContent='Check commitment fields.';}};
 q<HTMLButtonElement>('[data-cancel]').onclick=reset;q<HTMLButtonElement>('[data-refresh]').onclick=()=>void run(refresh);
 q<HTMLButtonElement>('[data-reconcile]').onclick=()=>void run(async()=>{const r=await client.reconcile(signal);if(signal.aborted)return;if(!r){status.textContent='Still unresolved; no automatic retry.';return;}await refresh();if(!signal.aborted&&writable)showToast('Previous receipt confirmed and records read back.');});
 render();void run(refresh);return ()=>{abort.abort();client.dispose();root.replaceChildren();root.classList.remove('finance-feature');};
}
