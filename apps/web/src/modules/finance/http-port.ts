import {canonicalCommand,type Command} from '../../../../api/src/modules/finance/durable.js';
import {opaque,validReceipt,type Receipt} from '../../../../api/src/modules/finance/authority.js';
import type {Draft} from '../../../../api/src/modules/finance/commitments.js';
import {exact,ledgerWire,reviewWire,MAX_RESPONSE_BYTES,type Review} from '../../../../api/src/modules/finance/wire.js';
export interface FinanceGate {verify(signal:AbortSignal):Promise<boolean>;csrf():string|null;invalidate():void}
// FinancePort for the existing connected client. No auto retry or persistence fallback.
export function createFinanceHttpPort(gate:FinanceGate,transport:typeof fetch=fetch,syntheticReview=false){
 async function send(path:'ledger'|'write-status'|'commands'|'reconcile'|'review',input:unknown,key:string|null,outer:AbortSignal,accept?:(value:unknown)=>Promise<unknown>):Promise<unknown>{
  if(path==='review'&&!syntheticReview)throw Error('UNAVAILABLE');const post=input!==null,signal=AbortSignal.any([outer,AbortSignal.timeout(15000)]);
  const raw=post?JSON.stringify(input):null;if(raw!==null&&new TextEncoder().encode(raw).length>65536)throw Error('INVALID_INPUT');
  if(signal.aborted||!await gate.verify(signal)||signal.aborted)throw Error('UNAVAILABLE');const csrf=gate.csrf();if(!opaque(csrf)||csrf.length<32)throw Error('UNAVAILABLE');
  const h=new Headers();if(post){h.set('Content-Type','application/json');h.set('X-CSRF-Token',csrf);}if(key!==null){if(!opaque(key))throw Error('INVALID_INPUT');h.set('Idempotency-Key',key);}
  const r=await transport('/api/v1/finance/'+path,{method:post?'POST':'GET',headers:h,...(raw!==null?{body:raw}:{}),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
  if(r.status===401||r.status===403)gate.invalidate();if(!r.ok||!r.body||r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||signal.aborted)throw Error('UNAVAILABLE');
  const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>MAX_RESPONSE_BYTES||signal.aborted){await reader.cancel();throw Error('UNAVAILABLE');}chunks.push(x.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const x of chunks){bytes.set(x,at);at+=x.length;}const x:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!exact(x,['ok','data'])||x.ok!==true||signal.aborted||!await gate.verify(signal)||signal.aborted||gate.csrf()!==csrf)throw Error('UNAVAILABLE');
  if(!accept)return x.data;const accepted=await accept(x.data);
  // The same request scope/token must survive the asynchronous validation itself.
  if(signal.aborted||!await gate.verify(signal)||signal.aborted||gate.csrf()!==csrf)throw Error('UNAVAILABLE');return accepted;
 }
 async function receipt(path:'commands'|'reconcile',key:string,command:Command,s:AbortSignal):Promise<Receipt>{const c=canonicalCommand(command),r=await send(path,c,key,s);if(!validReceipt(r)||r.revision!==c.expected+1)throw Error('UNAVAILABLE');return r;}
 return {async read(s:AbortSignal){return ledgerWire(await send('ledger',null,null,s));},
 async status(s:AbortSignal){const r=await send('write-status',null,null,s);if(!exact(r,['status'])||(r.status!=='clear'&&r.status!=='blocked'))throw Error('UNAVAILABLE');return r.status as 'clear'|'blocked';},
 async review(entries:readonly Draft[],s:AbortSignal){const captured=structuredClone(entries);return await send('review',{entries:captured},null,s,r=>reviewWire(r,captured)) as Review;},
 submit:(key:string,command:Command,s:AbortSignal)=>receipt('commands',key,command,s),reconcile:(key:string,command:Command,s:AbortSignal)=>receipt('reconcile',key,command,s)};
}
