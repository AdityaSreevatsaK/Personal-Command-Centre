// Request-scoped bridge to the existing shared owner authority and admission ledger.
// The independent authority is supplied by the core; this module grants nothing.
export type SqlValue=string|number|null;
export type Predicate=Readonly<{sql:string;args:readonly SqlValue[]}>;
export type Binding=Readonly<{owner:string;recipient:string;session:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;requestNowMs:number;sessionExpiresAtMs:number;scopeExpiresAtMs:number}>;
export type Source=Readonly<{revision:number;digest:string}>;
export type Receipt=Readonly<{revision:number;affected:readonly string[]}>;
export type CommandRef=Readonly<{key:string;digest:string;expected:number}>;
export type RollbackRef=Readonly<{importKey:string;importRevision:number;receipt:Receipt}>;
export type Target=Readonly<{kind:'scope'}|{kind:'source';source:Source}|{kind:'execute';source:Source;next:Source;command:CommandRef;receipt:Receipt;rollback:RollbackRef|null}|{kind:'terminal';command:CommandRef;receipt:Receipt}>;
export type Proof=Readonly<{binding:Binding;target:Target;observedAtMs:number;expiresAtMs:number;before:Predicate;after:Predicate}>;
export interface IndependentFinanceAuthority {
 // Verify current session/epochs/config, approved finance field visibility and step-up,
 // independently current retained source and exact command/receipt/rollback identity.
 // An echoed request or restored primary SQL row alone is not evidence. SQL predicates
 // must bind the verified facts to the actual shared batch, including expiry at DB clock.
 prove(binding:Binding,target:Target,signal:AbortSignal):Promise<Proof|null>;
}
const int=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
export const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const hex=(v:unknown)=>typeof v==='string'&&v.length===64&&!/[^0-9a-f]/.test(v);
const keys=(v:unknown,k:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const bindingKeys=['owner','recipient','session','authorityEpoch','recoveryEpoch','configRevision','requestNowMs','sessionExpiresAtMs','scopeExpiresAtMs'];
export function validBinding(b:unknown):b is Binding {
 return keys(b,bindingKeys)&&opaque(b.owner)&&opaque(b.recipient)&&opaque(b.session)&&int(b.authorityEpoch)&&int(b.recoveryEpoch)&&int(b.configRevision)&&int(b.requestNowMs,0)&&int(b.sessionExpiresAtMs)&&int(b.scopeExpiresAtMs)&&b.requestNowMs<b.scopeExpiresAtMs&&b.scopeExpiresAtMs<=b.sessionExpiresAtMs;
}
export const bindingIdentity=(b:Binding)=>JSON.stringify(bindingKeys.map(k=>b[k as keyof Binding]));
const source=(x:unknown):x is Source=>keys(x,['revision','digest'])&&int(x.revision,0)&&hex(x.digest);
const command=(x:unknown):x is CommandRef=>keys(x,['key','digest','expected'])&&opaque(x.key)&&hex(x.digest)&&int(x.expected,0)&&x.expected<Number.MAX_SAFE_INTEGER;
export function validReceipt(x:unknown):x is Receipt{return keys(x,['revision','affected'])&&int(x.revision)&&Array.isArray(x.affected)&&x.affected.length>=1&&x.affected.length<=100&&x.affected.every(id=>typeof id==='string'&&/^c[1-9][0-9]*$/.test(id)&&! /[^0-9]/.test(id.slice(1))&&int(Number(id.slice(1))))&&new Set(x.affected).size===x.affected.length;}
export function sameReceipt(a:unknown,b:unknown){return validReceipt(a)&&validReceipt(b)&&a.revision===b.revision&&a.affected.length===b.affected.length&&a.affected.every((id,i)=>id===b.affected[i]);}
const rkey=(r:Receipt)=>[r.revision,...r.affected];
function targetKey(t:unknown):string|null{
 if(keys(t,['kind'])&&t.kind==='scope')return '["scope"]';
 if(keys(t,['kind','source'])&&t.kind==='source'&&source(t.source))return JSON.stringify(['source',t.source.revision,t.source.digest]);
 if(keys(t,['kind','command','receipt'])&&t.kind==='terminal'&&command(t.command)&&validReceipt(t.receipt)&&t.receipt.revision===t.command.expected+1)return JSON.stringify(['terminal',t.command.key,t.command.digest,t.command.expected,rkey(t.receipt)]);
 if(keys(t,['kind','source','next','command','receipt','rollback'])&&t.kind==='execute'&&source(t.source)&&source(t.next)&&command(t.command)&&validReceipt(t.receipt)&&t.source.revision===t.command.expected&&t.next.revision===t.command.expected+1&&t.receipt.revision===t.next.revision){
  const r=t.rollback;if(r!==null&&(!keys(r,['importKey','importRevision','receipt'])||!opaque(r.importKey)||!int(r.importRevision)||r.importRevision>t.command.expected||!validReceipt(r.receipt)||r.receipt.revision!==r.importRevision||!sameReceipt({revision:t.receipt.revision,affected:r.receipt.affected},t.receipt)))return null;
  const rollback=r as RollbackRef|null;
  return JSON.stringify(['execute',t.source.revision,t.source.digest,t.next.revision,t.next.digest,t.command.key,t.command.digest,t.command.expected,rkey(t.receipt),rollback===null?null:[rollback.importKey,rollback.importRevision,rkey(rollback.receipt)]]);
 }
 return null;
}
function predicate(x:unknown):x is Predicate{return keys(x,['sql','args'])&&typeof x.sql==='string'&&x.sql.length>0&&x.sql.length<=32768&&Array.isArray(x.args)&&x.args.length<=98&&x.args.every(v=>v===null||typeof v==='string'||int(v,Number.MIN_SAFE_INTEGER));}
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
export async function hashText(raw:string){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));return Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');}
// Every operation gets one immutable scope and a non-extending absolute deadline.
export function createFinanceBoundary(input:Binding,authority:IndependentFinanceAuthority,signal:AbortSignal,clock:()=>number=Date.now){
 if(!validBinding(input))throw Error('FORBIDDEN');const binding=Object.freeze(structuredClone(input));let deadline=binding.scopeExpiresAtMs,last=binding.requestNowMs;
 function current(){const now=clock();if(signal.aborted||!int(now,0)||now<last||now>=deadline)throw Error('UNAVAILABLE');last=now;return now;}
 async function prove(target:Target){
  const expected=targetKey(target);if(expected===null)throw Error('UNAVAILABLE');const captured=structuredClone(target),start=current();
  const p=await authority.prove(binding,captured,signal),end=current();
  if(!p||!validBinding(p.binding)||bindingIdentity(p.binding)!==bindingIdentity(binding)||targetKey(p.target)!==expected||!int(p.observedAtMs,0)||p.observedAtMs<start||p.observedAtMs>end||!int(p.expiresAtMs)||p.expiresAtMs<=end||p.expiresAtMs>binding.scopeExpiresAtMs||!predicate(p.before)||!predicate(p.after))throw Error('UNAVAILABLE');
  deadline=Math.min(deadline,p.expiresAtMs);current();
  const bounded=(q:Predicate):Predicate=>Object.freeze({sql:`((${q.sql}) AND (${dbNow}>=? AND ${dbNow}<?))`,args:Object.freeze([...q.args,binding.requestNowMs,deadline])});
  return Object.freeze({before:bounded(p.before),after:bounded(p.after)});
 }
 current();return {binding,prove,current};
}
export type FinanceBoundary=ReturnType<typeof createFinanceBoundary>;
