import {canonicalCommand,type Command} from './durable.js';
import {bindingIdentity,opaque,validBinding,validReceipt,type Binding,type Receipt} from './authority.js';
import type {Draft,Ledger} from './commitments.js';
import {exact,ledgerWire,reviewWire,responseText,type Review} from './wire.js';
export type {Review} from './wire.js';
type Result<T>={ok:true;data:T}|{ok:false;code:string};
export interface FinanceHttpOperations {
 // Synchronous last check of the request-local, non-extending independent proof deadline.
 acknowledgementCurrent():boolean;
 read(b:Binding):Promise<Result<Ledger>>;
 status(b:Binding):Promise<'clear'|'blocked'>;
 reviewNormalized(b:Binding,entries:readonly Draft[]):Promise<Result<Review>>;
 // Core owns exact capture, one-use admission, actual guarded storage and receipt.
 submit(b:Binding,key:string,command:Command):Promise<Result<Receipt>>;
 reconcile(b:Binding,key:string,command:Command):Promise<Result<Receipt>>;
}
export type Scope=Readonly<{binding:Binding;csrf:string}>;
export interface FinanceHttpHost {
 origin:string;resolve(r:Request):Promise<Scope|null>;
 open(b:Binding,signal:AbortSignal):FinanceHttpOperations;
 clock?:()=>number;syntheticReview?:true;
}
export function normalizedEntries(x:unknown):readonly Draft[]{
 if(!exact(x,['entries'])||!Array.isArray(x.entries)||x.entries.length<1||x.entries.length>100)throw Error('INVALID_INPUT');
 const c=canonicalCommand({expected:0,action:{kind:'import',entries:x.entries,reviewDigest:'0'.repeat(64),confirmReview:false}});
 if(c.action.kind!=='import')throw Error('INVALID_INPUT');return c.action.entries;
}
const codes:Readonly<Record<string,number>>=Object.freeze({INVALID_INPUT:400,UNAUTHENTICATED:401,FORBIDDEN:403,NOT_FOUND:404,CONFLICT:409,PRECONDITION_FAILED:412,UNAVAILABLE:503});
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
function fail(code:string,id:string){const safe=Object.hasOwn(codes,code)?code:'UNAVAILABLE';return Response.json({ok:false,error:{code:safe,correlationId:id}},{status:codes[safe]!,headers});}
const success=(data:unknown)=>new Response(responseText(data),{headers:{...headers,'Content-Type':'application/json'}});
const MAX=65536;
async function body(r:Request):Promise<{raw:string;value:unknown}>{
 if(r.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json'||!r.body)throw Error('INVALID_INPUT');const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};r.signal.addEventListener('abort',cancel,{once:true});
 try{if(r.signal.aborted){cancel();throw Error('UNAVAILABLE');}for(;;){const x=await reader.read();if(r.signal.aborted)throw Error('UNAVAILABLE');if(x.done)break;size+=x.value.byteLength;if(size>MAX){cancel();throw Error('INVALID_INPUT');}chunks.push(x.value);}}finally{r.signal.removeEventListener('abort',cancel);reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const x of chunks){bytes.set(x,at);at+=x.length;}try{const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);return {raw,value:JSON.parse(raw)};}catch{throw Error('INVALID_INPUT');}
}
function sameScope(a:Scope,b:Scope){return a.csrf===b.csrf&&bindingIdentity({...a.binding,requestNowMs:0})===bindingIdentity({...b.binding,requestNowMs:0})&&b.binding.requestNowMs>=a.binding.requestNowMs;}
// Exact route adapter. Never mounts itself or grants authority; review is opt-in
// for the synthetic fixture until S01 ratifies the separate non-mutating route.
export function createFinanceHttp(host:FinanceHttpHost){
 const origin=new URL(host.origin);if(origin.protocol!=='https:'||origin.origin!==host.origin)throw Error('Invalid origin');const clock=host.clock??Date.now;
 return async(r:Request,id:string):Promise<Response>=>{try{
  const u=new URL(r.url),site=r.headers.get('Sec-Fetch-Site'),o=r.headers.get('Origin');if(u.origin!==host.origin||(o!==null&&o!==host.origin)||(site!==null&&site!=='same-origin'&&site!=='none'))return fail('FORBIDDEN',id);
  const p=u.pathname,read=p==='/api/v1/finance/ledger'||p==='/api/v1/finance/write-status',review=p==='/api/v1/finance/review',submit=p==='/api/v1/finance/commands',reconcile=p==='/api/v1/finance/reconcile';
  if(!read&&!submit&&!reconcile&&!(review&&host.syntheticReview===true))return fail('NOT_FOUND',id);
  if(u.search||r.method!==(read?'GET':'POST')||(read&&r.body!==null))return fail('INVALID_INPUT',id);
  const raw=await host.resolve(r);if(!raw)return fail('UNAUTHENTICATED',id);const scope=structuredClone(raw),b=scope.binding;let last=b.requestNowMs;
  function current(s:Scope){const n=clock();if(!validBinding(s.binding)||!opaque(s.csrf)||s.csrf.length<32||!Number.isSafeInteger(n)||n<last||n<s.binding.requestNowMs||n>=s.binding.scopeExpiresAtMs||r.signal.aborted)return false;last=n;return true;}
  async function fresh(){const next=await host.resolve(r);return !!next&&current(scope)&&current(next)&&sameScope(scope,next);}
  if(!current(scope))return fail('FORBIDDEN',id);if(!read&&(o!==host.origin||r.headers.get('X-CSRF-Token')!==scope.csrf))return fail('FORBIDDEN',id);
  const key=r.headers.get('Idempotency-Key');if((submit||reconcile)?!opaque(key):key!==null)return fail('INVALID_INPUT',id);
  let command:Command|undefined,entries:readonly Draft[]|undefined;
  if(!read){try{const x=await body(r);if(review){entries=normalizedEntries(x.value);if(x.raw!==JSON.stringify({entries}))throw Error('INVALID_INPUT');}else{command=canonicalCommand(x.value);if(x.raw!==JSON.stringify(command))throw Error('INVALID_INPUT');}}catch{return fail(r.signal.aborted?'UNAVAILABLE':'INVALID_INPUT',id);}}
  if(!await fresh())return fail('UNAVAILABLE',id);const op=host.open(Object.freeze(b),r.signal);
  if(p.endsWith('/write-status')){const status=await op.status(b);if(!await fresh()||!['clear','blocked'].includes(status)||(status==='clear'&&!op.acknowledgementCurrent()))return fail('UNAVAILABLE',id);return success({status});}
  if(p.endsWith('/ledger')){const result=await op.read(b),data=result.ok?ledgerWire(result.data):null;if(!await fresh()||(result.ok&&!op.acknowledgementCurrent()))return fail('UNAVAILABLE',id);return result.ok?success(data):fail(result.code,id);}
  if(review){const result=await op.reviewNormalized(b,entries!),data=result.ok?await reviewWire(result.data,entries!):null;if(!await fresh()||(result.ok&&!op.acknowledgementCurrent()))return fail('UNAVAILABLE',id);return result.ok?success(data):fail(result.code,id);}
  const result=await (submit?op.submit(b,key!,command!):op.reconcile(b,key!,command!));if(!await fresh())return fail('UNAVAILABLE',id);if(!result.ok)return fail(result.code,id);
  if(!validReceipt(result.data)||result.data.revision!==command!.expected+1||!op.acknowledgementCurrent())return fail('UNAVAILABLE',id);return success({revision:result.data.revision,affected:[...result.data.affected]});
 }catch{return fail('UNAVAILABLE',id);}};
}
