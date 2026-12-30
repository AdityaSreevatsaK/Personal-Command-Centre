// Inactive persistent read adapter; S01 owns route, schema and primary DB binding.
import {earliestDbTime} from '../../core/clock-tolerance';
import type {CurrentBinding,ReadDatabase} from '../../core/productivity-reconciliation';
import {isUtcInstant,type Page} from '../../../../../packages/shared-core/contracts';
import {validRepeat,type Item,type Kind,type Result} from './domain';
import type {Scope} from './handler';
import type {PrivateRecordBox} from '../../core/private-records';
import {isSealed,openTask,sealedFields} from '../../core/task-content';
export type ProductivityReadBinding=Readonly<Omit<CurrentBinding,'principal'>&{principal:Readonly<Pick<CurrentBinding['principal'],'kind'|'ownerId'|'sessionId'|'issuer'|'subject'|'expiresAtMs'|'revoked'>>;scopeExpiresAtMs:number}>;
export type RoundGuard=Readonly<{statements:Parameters<ReadDatabase['batch']>[0];accept:(results:Awaited<ReturnType<ReadDatabase['batch']>>)=>boolean}>;
const bad=(code:'INVALID_INPUT'|'UNAVAILABLE'|'FORBIDDEN'):Result<never>=>({ok:false,code});
const ok=<T>(data:T):Result<T>=>({ok:true,data});
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
const identity=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=512&&!/[\u0000-\u0020\u007f-\u009f]/u.test(v);
const integer=(v:unknown,min=1):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const line=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const encoder=new TextEncoder();
function json(v:unknown,max:number):unknown{if(typeof v!=='string'||encoder.encode(v).length>max)throw Error('bounded JSON');return JSON.parse(v);}
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
// LEFT JOIN distinguishes a current owner with no visible records from no current authority.
// Canonical encrypted-session metadata and current independent scope mirror are checked
// in the same statement. Never select bearer hashes, sealed CSRF or session JSON.
// Return size is bounded; production must measure retained projection scan costs.
const select=(single:boolean)=>`SELECT h.owner AS auth_owner,h.session_id,h.issuer,h.subject,h.epoch AS authority_epoch,h.expires_at,h.issued_at,h.revoked,a.active AS auth_active,a.reconciled AS auth_reconciled,b.recipient,b.recovery_epoch,b.config_revision,b.enabled,b.reconciled AS scope_reconciled,${dbNow} AS now_ms,
 s.source_key,s.owner AS source_owner,s.kind,s.id,s.revision,s.generation,s.payload
 FROM auth_session h JOIN auth_owner_authority a ON a.owner=h.owner AND a.issuer=h.issuer AND a.subject=h.subject AND a.epoch=h.epoch
 JOIN app_owner_scope b ON b.owner=h.owner AND b.authority_epoch=h.epoch
 LEFT JOIN tx_source s ON s.owner=h.owner AND s.kind=? AND s.id ${single?'=':'>'} ? COLLATE BINARY
 AND json_type(s.payload,'$.deleted') IS NOT 'true'
 AND EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=s.source_key AND t.owner=h.owner AND t.recipient=b.recipient AND t.recovery_epoch=b.recovery_epoch AND t.allowed=1)
 WHERE h.owner=? AND h.session_id=? AND h.issuer=? AND h.subject=? AND h.epoch=? AND h.expires_at=? AND h.revoked=0 AND h.issued_at>=0 AND h.issued_at<=${dbNow}
 AND a.active=1 AND a.reconciled=1 AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND b.enabled=1 AND b.reconciled=1
 AND ${dbNow}>=? AND ${dbNow}<h.expires_at AND ${dbNow}<? ORDER BY s.id COLLATE BINARY LIMIT ?`;
/** Sealed items whose text is not opened yet, each with the way to open it. Until then the
 * text is blank, so an item listed here may be counted or sorted but never shown. */
export type SealedItems=Map<Item,()=>Promise<Item>>;
const readable=['ownerScope','id','kind','due','priority','status','deleted','revision','createdAt','updatedAt','generation'] as const;
type Readable=Pick<Item,typeof readable[number]>;
function readableFields(x:Record<string,unknown>,r:Record<string,unknown>,owner:string,kind:Kind):Readable{
 if(r.source_owner!==owner||r.kind!==kind||x.ownerScope!==owner||x.kind!==kind||!opaque(x.id)||r.id!==x.id||r.source_key!==JSON.stringify([owner,kind,x.id])||!(x.due===null||isUtcInstant(x.due))||!(x.priority==='low'||x.priority==='normal'||x.priority==='high')||!(x.status==='open'||x.status==='complete')||x.deleted!==false||!integer(x.revision)||r.revision!==x.revision||!isUtcInstant(x.createdAt)||!isUtcInstant(x.updatedAt)||x.updatedAt<x.createdAt||!(x.generation===null||integer(x.generation,0))||r.generation!==x.generation)throw Error('stored item');
 return {ownerScope:owner,id:x.id,kind,due:x.due,priority:x.priority,status:x.status,deleted:false,revision:x.revision,createdAt:x.createdAt,updatedAt:x.updatedAt,generation:x.generation};
}
// With `sealed`, a sealed row is only checked and noted there, for the caller to open if needed.
async function decodeSource(r:Record<string,unknown>,owner:string,kind:Kind,box:PrivateRecordBox|null,sealed?:SealedItems):Promise<Item>{
 const stored=json(r.payload,65536);
 if(!sealed||!isSealed(stored))return decodeItem(await openTask(stored,box),r,owner,kind);
 const fields=await sealedFields(stored,box);if(!exact(fields,readable))throw Error('stored item');
 const item:Item={...readableFields(fields,r,owner,kind),title:'',category:null,milestones:[]};
 sealed.set(item,async()=>decodeItem(await openTask(stored,box),r,owner,kind));return item;
}
function decodeItem(x:unknown,r:Record<string,unknown>,owner:string,kind:Kind):Item{
 if(!record(x)||!validRepeat(x)||!exact(Object.fromEntries(Object.entries(x).filter(([k])=>k!=='repeat')),[...readable,'title','category','milestones'])||!line(x.title,200)||!(x.category===null||line(x.category,64))||!Array.isArray(x.milestones)||x.milestones.length>50||(kind==='task'&&x.milestones.length!==0))throw Error('stored item');
 const fields=readableFields(x,r,owner,kind);
 const ids=new Set<string>();const milestones=x.milestones.map((m:unknown)=>{if(!record(m)||!exact(m,['id','title','done'])||!opaque(m.id)||ids.has(m.id)||!line(m.title,200)||typeof m.done!=='boolean')throw Error('stored milestone');ids.add(m.id);return {id:m.id,title:m.title,done:m.done};});
 return {...fields,title:x.title,category:x.category,milestones,...(typeof x.repeat==='string'?{repeat:x.repeat}:{})};
}
/** Trusted core must inject a current verified binding, primary DB and independent
 * cursor signing key. No default secret, client-supplied scope or mutation method. */
export function createPersistentProductivityRead(db:ReadDatabase,binding:ProductivityReadBinding,cursorKey:CryptoKey,clock:()=>number,box:PrivateRecordBox|null=null){
 // Copy only the canonical metadata; do not retain the caller's raw CSRF.
 const {kind,ownerId:owner,sessionId,issuer,subject,expiresAtMs,revoked}=binding.principal;
 const p={kind,ownerId:owner,sessionId,issuer,subject,expiresAtMs,revoked};
 const b={recipientScope:binding.recipientScope,authorityEpoch:binding.authorityEpoch,recoveryEpoch:binding.recoveryEpoch,configRevision:binding.configRevision,requestNowMs:binding.requestNowMs,scopeExpiresAtMs:binding.scopeExpiresAtMs};
 if(cursorKey.type!=='secret'||cursorKey.algorithm.name!=='HMAC'||(cursorKey.algorithm as HmacKeyAlgorithm).hash.name!=='SHA-256'||(cursorKey.algorithm as HmacKeyAlgorithm).length<256||!cursorKey.usages.includes('sign')||!cursorKey.usages.includes('verify'))throw Error('cursor key');
 const validTime=(now:number)=>integer(now,0)&&integer(b.requestNowMs,0)&&b.requestNowMs<=now&&p.kind==='owner'&&p.revoked===false&&integer(p.expiresAtMs)&&integer(b.scopeExpiresAtMs)&&b.scopeExpiresAtMs<=p.expiresAtMs&&now<b.scopeExpiresAtMs;
 const validScope=(s:Scope)=>s.ownerScope===owner&&opaque(owner)&&opaque(b.recipientScope)&&opaque(p.sessionId)&&identity(p.issuer)&&identity(p.subject)&&integer(b.authorityEpoch)&&integer(b.recoveryEpoch)&&integer(b.configRevision)&&(s.kind==='task'||s.kind==='goal');
 const message=(kind:Kind,id:string)=>encoder.encode(JSON.stringify(['pcc-productivity-page-v1',owner,b.recipientScope,p.sessionId,b.authorityEpoch,b.recoveryEpoch,b.configRevision,kind,id]));
 async function cursor(kind:Kind,id:string){const sig=await crypto.subtle.sign('HMAC',cursorKey,message(kind,id));return id+'.'+Array.from(new Uint8Array(sig),n=>n.toString(16).padStart(2,'0')).join('');}
 async function fromCursor(kind:Kind,value:string|null):Promise<string|null>{
  if(value===null)return '';if(typeof value!=='string'||value.length>193)return null;
  const parts=value.split('.'),id=parts[0],sig=parts[1];if(parts.length!==2||!opaque(id)||typeof sig!=='string'||sig.length!==64||/[^a-f0-9]/.test(sig))return null;
  const bytes=Uint8Array.from(sig.match(/../g)??[],v=>parseInt(v,16));return await crypto.subtle.verify('HMAC',cursorKey,bytes,message(kind,id))?id:null;
 }
 // Keep each original guarded SELECT and strict row decoder, but execute up to
 // two kind-specific pages in one primary D1 transaction. No new SQL shape.
 // The D1 clock is bounded below by the verified request time, less the shared
 // tolerance for skew between the two clocks.
 // Optional leading guard statements share the transaction and must be accepted
 // before any row is decoded.
 type PageQuery=Readonly<{kind:Kind;id:string;limit:number;single:boolean}>;
 async function queryMany(queries:readonly PageQuery[],guard?:RoundGuard,sealed?:SealedItems):Promise<readonly {items:Item[];observedAtMs:number}[]>{
  const now=clock();if(!validTime(now)||queries.length<1||queries.length>2)throw Error('authority');
  const leading=guard?.statements??[];
  const batch=await db.batch([...leading,...queries.map(({kind,id,limit,single})=>db.prepare(select(single)).bind(kind,id,owner,p.sessionId,p.issuer,p.subject,b.authorityEpoch,p.expiresAtMs,b.recipientScope,b.recoveryEpoch,b.configRevision,earliestDbTime(b.requestNowMs),b.scopeExpiresAtMs,limit))]);
  const after=clock();if(batch.length!==leading.length+queries.length||!validTime(after)||after<now)throw Error('read');
  if(guard&&!guard.accept(batch.slice(0,leading.length)))throw Error('guard');
  return Promise.all(queries.map(async({kind,id,limit,single},index)=>{
   const out=batch[leading.length+index];if(out?.success!==true||!Array.isArray(out.results)||out.results.length<1||out.results.length>limit)throw Error('read');
  const items:Item[]=[];let previous=single?'':id;
  for(const r of out.results){if(!record(r)||r.auth_owner!==owner||r.session_id!==p.sessionId||r.issuer!==p.issuer||r.subject!==p.subject||r.authority_epoch!==b.authorityEpoch||r.expires_at!==p.expiresAtMs||r.revoked!==0||r.auth_active!==1||r.auth_reconciled!==1||r.recipient!==b.recipientScope||r.recovery_epoch!==b.recoveryEpoch||r.config_revision!==b.configRevision||r.enabled!==1||r.scope_reconciled!==1||!integer(r.now_ms,0)||r.now_ms<earliestDbTime(b.requestNowMs)||r.now_ms>=b.scopeExpiresAtMs||!integer(r.issued_at,0)||r.issued_at>r.now_ms)throw Error('authority');
   if(r.source_key===null){if(out.results.length!==1||r.id!==null||r.payload!==null)throw Error('empty');continue;}
   const item=await decodeSource(r,owner,kind,box,sealed);if((single&&item.id!==id)||item.id<=previous)throw Error('order');previous=item.id;items.push(item);
  }
   return {items,observedAtMs:after};
  }));
 }
 async function query(kind:Kind,id:string,limit:number,single:boolean,guard?:RoundGuard):Promise<{items:Item[];observedAtMs:number}>{
  const result=(await queryMany([{kind,id,limit,single}],guard))[0];if(!result)throw Error('read');return result;
 }
 function finalTime(observed:number){const end=clock();return validTime(end)&&end>=observed;}
 async function listWindowAt(scope:Scope,limit:number,next:string|null,max:25|75,guard?:RoundGuard):Promise<Result<{items:Item[];nextCursor:string|null;after:string|null}>>{try{const s=structuredClone(scope);if(!validScope(s))return bad('FORBIDDEN');if(!integer(limit)||limit>max)return bad('INVALID_INPUT');const id=await fromCursor(s.kind,next);if(id===null)return bad('INVALID_INPUT');const result=await query(s.kind,id,limit+1,false,guard),last=result.items[limit-1];const nextCursor=result.items.length>limit&&last?await cursor(s.kind,last.id):null;if(!finalTime(result.observedAtMs))return bad('UNAVAILABLE');return ok({items:result.items,nextCursor,after:id||null});}catch{return bad('UNAVAILABLE');}}
 const listWindow=(scope:Scope,limit:number,next:string|null,guard?:RoundGuard)=>listWindowAt(scope,limit,next,25,guard);
 return Object.freeze({
  listWindow,
  // Only the internal ordinary-attention scan may use a two-kind round. It passes `sealed`
  // and opens what it shows; without it every item is opened here.
  async reminderRound(requests:readonly {scope:Scope;next:string|null}[],guard?:RoundGuard,sealed?:SealedItems):Promise<Result<readonly {kind:Kind;page:Page<Item>}[]>>{try{
   const input=structuredClone(requests);if(input.length<1||input.length>2||new Set(input.map(x=>x.scope.kind)).size!==input.length||input.some(x=>!validScope(x.scope)))return bad('FORBIDDEN');
   const queries:PageQuery[]=[];
   for(const {scope,next} of input){const id=await fromCursor(scope.kind,next);if(id===null)return bad('INVALID_INPUT');queries.push({kind:scope.kind,id,limit:76,single:false});}
   const results=await queryMany(queries,guard,sealed),pages:{kind:Kind;page:Page<Item>}[]=[];
   for(const [i,{scope}] of input.entries()){const result=results[i];if(!result)return bad('UNAVAILABLE');const last=result.items[74],nextCursor=result.items.length>75&&last?await cursor(scope.kind,last.id):null;if(!finalTime(result.observedAtMs))return bad('UNAVAILABLE');pages.push({kind:scope.kind,page:{items:result.items.slice(0,75),nextCursor}});}
   return ok(pages);
  }catch{return bad('UNAVAILABLE');}},
  // Internal-only derived reminder scan. No public limit or route change.
  async reminderWindow(scope:Scope,next:string|null):Promise<Result<Page<Item>>>{const r=await listWindowAt(scope,75,next,75);return r.ok?ok({items:r.data.items.slice(0,75),nextCursor:r.data.nextCursor}):r;},
  async read(scope:Scope,id:string,guard?:RoundGuard):Promise<Result<Item|null>>{try{const s=structuredClone(scope);if(!validScope(s))return bad('FORBIDDEN');if(!opaque(id))return bad('INVALID_INPUT');const result=await query(s.kind,id,1,true,guard);return finalTime(result.observedAtMs)?ok(result.items[0]??null):bad('UNAVAILABLE');}catch{return bad('UNAVAILABLE');}},
  async list(scope:Scope,limit:number,next:string|null,guard?:RoundGuard):Promise<Result<Page<Item>>>{const r=await listWindow(scope,limit,next,guard);return r.ok?ok({items:r.data.items.slice(0,limit),nextCursor:r.data.nextCursor}):r;}
 });
}
/** The open tasks and goals due before the instant `before`, for the unattended task email, which
 * has no session. The text of a sealed one is blank until the caller passes it to `open`, so only
 * those it shows are opened. One of these rows that cannot be read, or needs another key, still
 * fails the whole read. The caller's guard proves the current owner scope in the same transaction.
 * If it does not hold this throws, so a lost scope is never mistaken for an empty list. */
export async function readDueWithoutSession(db:ReadDatabase,scope:Readonly<{ownerId:string;recipient:string;recoveryEpoch:number}>,guard:Readonly<{sql:string;args:readonly (string|number)[]}>,box:PrivateRecordBox|null,before:string):Promise<Readonly<{items:readonly Item[];open:(item:Item)=>Promise<Item>}>>{
 // The planner keeps at most 200 of each kind; one more would mean the list is incomplete.
 // A sealed row holds its readable fields under `item`.
 const max=400,field=(name:string)=>`COALESCE(json_extract(s.payload,'$.item.${name}'),json_extract(s.payload,'$.${name}'))`,out=await db.batch([
  db.prepare('SELECT 1 AS ok WHERE '+guard.sql).bind(...guard.args),
  db.prepare(`SELECT s.source_key,s.owner AS source_owner,s.kind,s.id,s.revision,s.generation,s.payload FROM tx_source s WHERE s.owner=? AND s.kind IN('task','goal') AND json_type(s.payload,'$.deleted') IS NOT 'true' AND ${field('status')} IS NOT 'complete' AND ${field('due')}<? AND EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=s.source_key AND t.owner=s.owner AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1) LIMIT ?`).bind(scope.ownerId,before,scope.recipient,scope.recoveryEpoch,max+1)
 ]);
 const [held,rows]=out;
 if(out.length!==2||held?.success!==true||held.results?.length!==1||rows?.success!==true||!Array.isArray(rows.results)||rows.results.length>max)throw Error('read');
 const sealed:SealedItems=new Map();
 const items=await Promise.all(rows.results.map(r=>{if(!record(r)||(r.kind!=='task'&&r.kind!=='goal'))throw Error('read');return decodeSource(r,scope.ownerId,r.kind,box,sealed);}));
 return {items,open:async item=>sealed.get(item)?.()??item};
}
