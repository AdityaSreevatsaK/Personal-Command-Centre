import {canonicalCommand,decodeSnapshot,digest,encode,initial,plan,reviewCsv,reviewEntries,type Receipt} from './durable.js';
import {createFinanceBoundary,hashText,opaque,sameReceipt,validReceipt,type Binding as BoundBinding,type IndependentFinanceAuthority,type FinanceBoundary,type Source,type CommandRef,type RollbackRef} from './authority.js';
type Value=string|number|null;
export interface Statement{bind(...args:Value[]):Statement}
export interface Database{prepare(sql:string):Statement;batch(s:Statement[]):Promise<readonly {success:boolean;results?:unknown[]}[]>}
type Predicate=Readonly<{sql:string;args:readonly Value[]}>;
// Legacy shape is for the inactive synthetic fixture only. A mounted route must
// use BoundBinding and createBoundFinanceStorage, never the fixture constructor.
export type Binding=Readonly<{owner:string;recipient:string;session:string;authorityEpoch:number;recoveryEpoch:number}>;
export type Fingerprint<B extends Binding=Binding>=Readonly<{binding:B;key:string;digest:string;expected:number}>;
// S01 owns the single shared admission/receipt/epoch ledger and one-use capability.
export interface SharedAdmission<B extends Binding=Binding> {
 read(binding:B):Promise<Predicate|null>;
 execution(fingerprint:Fingerprint<B>,receipt:Receipt):Promise<Readonly<{before:Predicate;execute:Predicate;effects:readonly Statement[];after:Predicate}>|null>;
 reconcile(fingerprint:Fingerprint<B>):Promise<Receipt|null>;
 // Exact retained original import terminal receipt and absence of linked effects,
 // proven in the same owner/recipient/recovery scope and atomic batch.
 rollbackProof?(binding:B,importKey:string,importRevision:number):Promise<Readonly<{receipt:Receipt;before:Predicate;after:Predicate}>|null>;
}
const valid=(b:Binding)=>opaque(b.owner)&&opaque(b.recipient)&&opaque(b.session)&&Number.isSafeInteger(b.authorityEpoch)&&b.authorityEpoch>0&&Number.isSafeInteger(b.recoveryEpoch)&&b.recoveryEpoch>0;
const bind=(db:Database,sql:string,args:readonly Value[]=[])=>{if(args.length>100)throw Error('UNAVAILABLE');return db.prepare(sql).bind(...args);};
// Shallow balanced conjunction, preserving leaf and argument order. Core-supplied
// predicate depth and effect statement budgets remain independently reviewed.
function combine(...p:Predicate[]):Predicate{if(p.length===0)throw Error('UNAVAILABLE');if(p.length===1)return p[0]!;const half=Math.floor(p.length/2),l=combine(...p.slice(0,half)),r=combine(...p.slice(half));return {sql:`((${l.sql}) AND (${r.sql}))`,args:[...l.args,...r.args]};}
const check=(db:Database,id:number,p:Predicate)=>bind(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(${id},CASE WHEN (${p.sql}) THEN 1 ELSE 0 END)`,p.args);
const fail=(code:string)=>({ok:false as const,code});const ok=<T>(data:T)=>({ok:true as const,data});
function rows(result:readonly {success:boolean;results?:unknown[]}[],length:number){if(result.length!==length||result.some(x=>x.success!==true||!Array.isArray(x.results)))throw Error('UNAVAILABLE');return result.map(x=>x.results!);}
const one=(r:unknown[])=>{if(r.length>1)throw Error('UNAVAILABLE');return r[0] as Record<string,unknown>|undefined;};
const match=(b:Binding,revision:number,raw:string):Predicate=>({sql:'EXISTS(SELECT 1 FROM finance_source WHERE owner=? AND revision=? AND payload=?)',args:[b.owner,revision,raw]});
const selectGuard=(db:Database,p:Predicate)=>bind(db,`SELECT CASE WHEN (${p.sql}) THEN 1 ELSE 0 END AS allowed`,p.args);
// Fixture table is not a migration. Actual mounted route needs approved protected
// source storage; the synthetic plaintext snapshot is not production-ready.
function createStorage<B extends Binding>(db:Database,admission:SharedAdmission<B>,boundary?:(b:B)=>FinanceBoundary){
 function open(input:B){if(!valid(input))throw Error('FORBIDDEN');const b=Object.freeze(structuredClone(input)) as B,g=boundary?.(b);return {b,g};}
 async function assertSql(p:Predicate,g:FinanceBoundary){const r=rows(await db.batch([selectGuard(db,p)]),1);g.current();if(one(r[0]!)?.allowed!==1)throw Error('UNAVAILABLE');}
 async function sourceProof(b:B,g:FinanceBoundary,raw:string,source:Source){const target={kind:'source' as const,source},p=await g.prove(target);await assertSql(combine(p.before,p.after,match(b,source.revision,raw)),g);await g.prove(target);g.current();}
 async function snapshot(b:B,g:FinanceBoundary|undefined){
  const scoped=g?await g.prove({kind:'scope'}):null,p=await admission.read(b);g?.current();if(!p)throw Error('FORBIDDEN');
  const before=scoped?combine(p,scoped.before):p,after=scoped?combine(p,scoped.after):p;
  const r=rows(await db.batch([selectGuard(db,before),bind(db,`SELECT revision,payload FROM finance_source WHERE owner=? AND (${before.sql})`,[b.owner,...before.args]),selectGuard(db,after)]),3);g?.current();
  if(one(r[0]!)?.allowed!==1||one(r[2]!)?.allowed!==1)throw Error('FORBIDDEN');const row=one(r[1]!);if(!row||typeof row.payload!=='string')throw Error('UNAVAILABLE');const state=decodeSnapshot(row.payload);if(row.revision!==state.ledger.revision)throw Error('UNAVAILABLE');
  const source={revision:state.ledger.revision,digest:g?await hashText(row.payload):''};if(g)await sourceProof(b,g,row.payload,source);return {raw:row.payload,state,source};
 }
 async function terminal(g:FinanceBoundary,command:CommandRef,receipt:Receipt){const target={kind:'terminal' as const,command,receipt},p=await g.prove(target);const r=rows(await db.batch([selectGuard(db,p.before),selectGuard(db,p.after)]),2);g.current();if(r.some(v=>one(v)?.allowed!==1))throw Error('UNAVAILABLE');await g.prove(target);g.current();}
 const safe=(e:unknown)=>fail(e instanceof Error&&['FORBIDDEN','UNAVAILABLE','PRECONDITION_FAILED','INVALID_INPUT','CONFLICT'].includes(e.message)?e.message:'UNAVAILABLE');
 return {
  async read(input:B){try{const {b,g}=open(input),s=await snapshot(b,g);g?.current();return ok(s.state.ledger);}catch(e){return safe(e);}},
  async review(input:B,csv:string){try{const {b,g}=open(input);if(g)return fail('INVALID_INPUT');return ok(await reviewCsv((await snapshot(b,g)).state,csv));}catch(e){return safe(e);}},
  async reviewNormalized(input:B,entries:Parameters<typeof reviewEntries>[1]){try{const {b,g}=open(input),captured=structuredClone(entries),s=await snapshot(b,g),review=await reviewEntries(s.state,captured);if(g)await sourceProof(b,g,s.raw,s.source);g?.current();return ok(review);}catch(e){return safe(e);}},
  async execute(input:B,key:string,rawCommand:unknown){try{
   const {b,g}=open(input);if(!opaque(key))return fail('FORBIDDEN');const command=canonicalCommand(structuredClone(rawCommand)),ref={key,digest:await digest(command),expected:command.expected},fingerprint={binding:b,...ref};g?.current();
   const before=await snapshot(b,g),action=command.action,proof=action.kind==='rollback-import'?await admission.rollbackProof?.(b,action.importKey,action.importRevision):null;g?.current();if(action.kind==='rollback-import'&&!proof)return fail('UNAVAILABLE');
   const original=proof?structuredClone(proof.receipt):undefined,p=await plan(before.state,command,original),next=encode(p.next);g?.current();
   const rollback:RollbackRef|null=action.kind==='rollback-import'&&original?{importKey:action.importKey,importRevision:action.importRevision,receipt:original}:null;
   const bound=g?await g.prove({kind:'execute',source:before.source,next:{revision:p.receipt.revision,digest:await hashText(next)},command:ref,receipt:p.receipt,rollback}):null;
   const a=await admission.execution(fingerprint,structuredClone(p.receipt));g?.current();if(!a||a.effects.length<1||a.effects.length>8)return fail('UNAVAILABLE');
   const pre=combine(a.before,a.execute,match(b,before.state.ledger.revision,before.raw),...(proof?[proof.before]:[]),...(bound?[bound.before]:[]));
   const post=combine(a.after,...(proof?[proof.after]:[]),...(bound?[bound.after]:[]),match(b,p.receipt.revision,next),{sql:'(SELECT COUNT(*) FROM tx_batch_guard WHERE id IN(1,3,4) AND ok=1)=3',args:[]});
   const stmts=[check(db,1,pre),bind(db,'UPDATE finance_source SET revision=?,payload=? WHERE owner=? AND revision=?',[p.receipt.revision,next,b.owner,command.expected]),...a.effects,check(db,2,post),bind(db,'DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)')];
   const r=await db.batch(stmts);g?.current();if(r.length!==stmts.length||r.some(x=>x.success!==true))return fail('UNAVAILABLE');
   if(g){const retained=await admission.reconcile(fingerprint);g.current();if(!sameReceipt(retained,p.receipt))return fail('UNAVAILABLE');await terminal(g,ref,p.receipt);g.current();}
   return ok(p.receipt);
  }catch(e){return safe(e);}},
  async reconcile(input:B,key:string,rawCommand:unknown){try{
   const {b,g}=open(input);if(!opaque(key))return fail('FORBIDDEN');const c=canonicalCommand(structuredClone(rawCommand)),ref={key,digest:await digest(c),expected:c.expected};if(g)await g.prove({kind:'scope'});
   const r=await admission.reconcile({binding:b,...ref});g?.current();if(!validReceipt(r)||r.revision!==c.expected+1)return fail('UNAVAILABLE');const receipt={revision:r.revision,affected:[...r.affected]};if(g)await terminal(g,ref,receipt);g?.current();return ok(receipt);
  }catch(e){return safe(e);}}
 };
}
// Inactive local fixture only. No production route may use this export.
export function createFinanceStorage(db:Database,admission:SharedAdmission){return createStorage(db,admission);}
// Full binding and independent proof are mandatory for the future actual route.
// Signal is supplied by the verified request. Still requires S01/S02 real guard,
// field protection, retention, restoration and measured D1 execution acceptance.
export function createBoundFinanceStorage(db:Database,admission:SharedAdmission<BoundBinding>,authority:IndependentFinanceAuthority,signal:AbortSignal,clock:()=>number=Date.now){return createStorage<BoundBinding>(db,admission,b=>createFinanceBoundary(b,authority,signal,clock));}
export const emptySource=()=>encode(initial());
