import {envelopeBytes,exact,opaque,positive,type SealedNote} from './note-envelope';
// Domain-only adapter. The shared executor owns admission, atomic effects and durable receipts.
export type Binding=Readonly<{owner:string;recipient:string;sessionId:string;issuer:string;subject:string;authorityEpoch:number;recoveryEpoch:number;configRevision:number;sessionExpiresAtMs:number;scopeExpiresAtMs:number}>;
export type Row=Readonly<{id:string;revision:number;createdAt:string;updatedAt:string;sealed:SealedNote|null;deleted:boolean}>;
export type Command=Readonly<{op:'create'|'replace';id:string;sealed:SealedNote}>|Readonly<{op:'delete';id:string}>;
export type Receipt=Readonly<{id:string;revision:number}>;
export type Attempt=Readonly<{key:string;id:string;revision:number}>;
export type Status=Readonly<{state:'clear'|'blocked';pending:Attempt|null}>;
export type Capture=Readonly<{domain:'notes';owner:string;recipient:string;id:string;key:string;digest:string;expected:number|null;operation:'create'|'replace'|'delete';retentionKey:string}>;
export type Effect=Readonly<{before:Row|null;after:Row;event:Readonly<{type:'note.create'|'note.replace'|'note.delete';sourceId:string;sourceRevision:number;safeLabel:'Note updated'}>}>;
// This is an integration proposal, not a replacement for the shared owner-wide ledger.
// Guard must derive actual snapshot under retention, call planner once with it,
// compare exact before image and independently fresh key/authority/retention predicates,
// commit source + receipt + epoch/event/outbox atomically, and verify durable finality.
export interface Guard{
 statusSnapshot(b:Binding,deadlineMs:number,signal:AbortSignal):Promise<Status>;
 commit(b:Binding,c:Capture,plan:(row:Row|null)=>Effect|null,deadlineMs:number,signal:AbortSignal):Promise<Receipt|null>;
 // Resolve the exact retained receipt even if the clearance response was lost.
 reconcile(b:Binding,key:string,deadlineMs:number,signal:AbortSignal):Promise<{attempt:Attempt;receipt:Receipt}|null>;
}
export type PageQuery=Readonly<{after:string|null;limit:10}>;
export type Target=Readonly<{id:string;revision:number;digest:string}>;
export interface Authority{
 current(b:Binding):Promise<boolean>;
 // Independent exact ordered retained page including lookahead; empty only on complete proof.
 expected(b:Binding,q:PageQuery,key:string,signal:AbortSignal):Promise<{key:string;targets:readonly Target[];validUntilMs:number}|null>;
 // Independent terminal evidence checks exact capture/receipt, retention, device key and current authority.
 finalReceipt(b:Binding,a:Attempt,c:Capture|null,deadlineMs:number,signal:AbortSignal):Promise<boolean>;
 keyAllowed(b:Binding,id:string,revision:number,keyRef:string,mode:'read'|'write'):boolean;
}
type Value=string|number|null;
interface Stmt{bind(...args:Value[]):Stmt}
export interface DB{prepare(sql:string):Stmt;batch(s:Stmt[]):Promise<readonly {success:boolean;results?:unknown[]}[]>}
const time=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const record=(r:unknown):r is Row=>exact(r,['id','revision','createdAt','updatedAt','sealed','deleted'])&&opaque(r.id)&&positive(r.revision)&&time(r.createdAt)&&time(r.updatedAt)&&r.createdAt<=r.updatedAt&&typeof r.deleted==='boolean'&&(r.deleted?r.sealed===null:!!envelopeBytes(r.sealed));
const receipt=(r:unknown,a:Attempt):r is Receipt=>exact(r,['id','revision'])&&r.id===a.id&&r.revision===a.revision;
const attempt=(r:unknown):r is Attempt=>exact(r,['key','id','revision'])&&opaque(r.key)&&opaque(r.id)&&positive(r.revision);
const nowSql="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
// Existing canonical session/scope tables; no bearer token, CSRF or private text selected.
const sql=`WITH candidates AS MATERIALIZED (SELECT id FROM note_source INDEXED BY note_source_owner_id WHERE owner=? AND id>? ORDER BY id LIMIT 65),
 eligible AS MATERIALIZED (SELECT n.owner,n.source_key,n.id,n.revision,n.created_at,n.updated_at,length(CAST(n.sealed AS BLOB)) AS sealed_bytes,CASE WHEN length(CAST(n.sealed AS BLOB))<=16384 THEN n.sealed ELSE NULL END AS sealed FROM candidates c CROSS JOIN note_source n ON n.owner=? AND n.id=c.id AND n.source_key=json_array(n.owner,'note',n.id) AND n.deleted=0 AND EXISTS(SELECT 1 FROM tx_retention t WHERE t.source_key=n.source_key AND t.owner=n.owner AND t.recipient=? AND t.recovery_epoch=? AND t.allowed=1) ORDER BY c.id LIMIT 11)
SELECT h.owner,h.session_id,h.issuer,h.subject,h.epoch,h.expires_at,b.recipient,b.recovery_epoch,b.config_revision,${nowSql} AS now_ms,(SELECT count(*) FROM candidates) AS scanned,n.source_key,n.id,n.revision,n.created_at,n.updated_at,n.sealed_bytes,n.sealed
FROM auth_session h JOIN auth_owner_authority a ON a.owner=h.owner AND a.issuer=h.issuer AND a.subject=h.subject AND a.epoch=h.epoch AND a.active=1 AND a.reconciled=1
JOIN app_owner_scope b ON b.owner=h.owner AND b.authority_epoch=h.epoch AND b.enabled=1 AND b.reconciled=1
LEFT JOIN eligible n ON n.owner=h.owner
WHERE h.owner=? AND h.session_id=? AND h.issuer=? AND h.subject=? AND h.epoch=? AND h.expires_at=? AND h.revoked=0 AND h.issued_at<=${nowSql} AND b.recipient=? AND b.recovery_epoch=? AND b.config_revision=? AND ${nowSql}>=? AND ${nowSql}<h.expires_at AND ${nowSql}<? ORDER BY n.id LIMIT 11`;
export function createDurableNotes(db:DB,guard:Guard,authority:Authority,raw:Binding,clock:()=>number=Date.now,requestDeadlineMs:number=raw.scopeExpiresAtMs){
 const {owner,recipient,sessionId,issuer,subject,authorityEpoch,recoveryEpoch,configRevision,sessionExpiresAtMs,scopeExpiresAtMs}=raw;
 const b=Object.freeze({owner,recipient,sessionId,issuer,subject,authorityEpoch,recoveryEpoch,configRevision,sessionExpiresAtMs,scopeExpiresAtMs}),deadlineMs=Math.min(requestDeadlineMs,b.scopeExpiresAtMs),valid=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<deadlineMs&&b.scopeExpiresAtMs<=b.sessionExpiresAtMs;
 const wellBound=opaque(b.owner)&&opaque(b.recipient)&&opaque(b.sessionId)&&typeof b.issuer==='string'&&b.issuer.length>0&&typeof b.subject==='string'&&b.subject.length>0&&[b.authorityEpoch,b.recoveryEpoch,b.configRevision,b.scopeExpiresAtMs,b.sessionExpiresAtMs].every(positive);
 async function current(signal:AbortSignal){const before=clock();return wellBound&&!signal.aborted&&valid(before)&&await authority.current(b)===true&&!signal.aborted&&valid(clock())&&clock()>=before;}
 async function rows(q:PageQuery,signal:AbortSignal):Promise<Row[]>{
  if(!await current(signal))throw Error('UNAVAILABLE');const before=clock(),r=await db.batch([db.prepare(sql).bind(b.owner,q.after??'',b.owner,b.recipient,b.recoveryEpoch,b.owner,b.sessionId,b.issuer,b.subject,b.authorityEpoch,b.sessionExpiresAtMs,b.recipient,b.recoveryEpoch,b.configRevision,before,deadlineMs)]),out=r[0];
  if(r.length!==1||out?.success!==true||!Array.isArray(out.results)||out.results.length<1||out.results.length>11||!await current(signal))throw Error('UNAVAILABLE');let last=q.after??'';const result:Row[]=[];let scanned:number|null=null;
  for(const x of out.results){if(!x||typeof x!=='object')throw Error('UNAVAILABLE');const v=x as Record<string,unknown>;
   if(typeof v.scanned!=='number'||!Number.isSafeInteger(v.scanned)||v.scanned<0||v.scanned>65||(scanned!==null&&scanned!==v.scanned))throw Error('UNAVAILABLE');scanned=v.scanned;
   if(v.owner!==b.owner||v.session_id!==b.sessionId||v.issuer!==b.issuer||v.subject!==b.subject||v.epoch!==b.authorityEpoch||v.expires_at!==b.sessionExpiresAtMs||v.recipient!==b.recipient||v.recovery_epoch!==b.recoveryEpoch||v.config_revision!==b.configRevision||!positive(v.now_ms)||v.now_ms<before||v.now_ms>=deadlineMs)throw Error('UNAVAILABLE');
   if(v.id===null){if(out.results.length!==1||v.source_key!==null||v.revision!==null||v.created_at!==null||v.updated_at!==null||v.sealed_bytes!==null||v.sealed!==null)throw Error('UNAVAILABLE');continue;}
   if(!opaque(v.id)||v.id<=last||v.source_key!==JSON.stringify([b.owner,'note',v.id])||!positive(v.sealed_bytes)||v.sealed_bytes>16384||typeof v.sealed!=='string'||new TextEncoder().encode(v.sealed).length!==v.sealed_bytes)throw Error('UNAVAILABLE');const row={id:v.id,revision:v.revision,createdAt:v.created_at,updatedAt:v.updated_at,sealed:JSON.parse(v.sealed),deleted:false};
   if(!record(row)||!row.sealed||!authority.keyAllowed(b,row.id,row.revision,row.sealed.keyRef,'read'))throw Error('UNAVAILABLE');result.push(row);last=row.id;
  }if(scanned===65&&result.length<11)throw Error('UNAVAILABLE');return result;
 }
 async function expected(q:PageQuery,key:string,targets:Target[],signal:AbortSignal){const p=await authority.expected(b,q,key,signal);if(!p||p.key!==key||!positive(p.validUntilMs)||p.validUntilMs>b.scopeExpiresAtMs||p.validUntilMs<=clock()||JSON.stringify(p.targets)!==JSON.stringify(targets))throw Error('UNAVAILABLE');return p.validUntilMs;}
 async function list(after:string|null,signal:AbortSignal){try{if(after!==null&&!opaque(after))throw Error('UNAVAILABLE');const q:PageQuery={after,limit:10},key=JSON.stringify(['pcc-notes-page-v1',b,q]),first=await rows(q,signal),targets=await Promise.all(first.map(async r=>({id:r.id,revision:r.revision,digest:await sha(JSON.stringify(r))}))),initial=await expected(q,key,targets,signal),second=await rows(q,signal);if(JSON.stringify(first)!==JSON.stringify(second)||!await current(signal)||clock()>=initial)throw Error('UNAVAILABLE');const final=await expected(q,key,targets,signal);if(signal.aborted||!valid(clock())||clock()>=Math.min(initial,final)||second.some(r=>!r.sealed||!authority.keyAllowed(b,r.id,r.revision,r.sealed.keyRef,'read')))throw Error('UNAVAILABLE');return {items:second.slice(0,10).map(({id,revision,createdAt,updatedAt,sealed})=>({id,revision,createdAt,updatedAt,sealed:sealed!})),nextCursor:second.length===11?second[9]!.id:null};}catch{throw Error('NOTE_UNAVAILABLE');}}
 async function statusSnapshot(signal:AbortSignal):Promise<Status>{if(!await current(signal))throw Error('NOTE_UNAVAILABLE');const s=structuredClone(await guard.statusSnapshot(b,deadlineMs,signal));if(!exact(s,['state','pending'])||(s.state!=='clear'&&s.state!=='blocked')||!(s.pending===null||attempt(s.pending))||(s.state==='clear'&&s.pending!==null)||!await current(signal))throw Error('NOTE_UNAVAILABLE');return s as Status;}
 async function submit(input:Command,key:string,expected:number|null,signal:AbortSignal):Promise<Receipt>{
  if(!opaque(key)||!input||!opaque(input.id)||!['create','replace','delete'].includes(input.op)||(input.op==='create'?expected!==null:!positive(expected)||expected===Number.MAX_SAFE_INTEGER)||!exact(input,input.op==='delete'?['op','id']:['op','id','sealed'])||(input.op!=='delete'&&!envelopeBytes(input.sealed)))throw Error('NOTE_UNAVAILABLE');
  const cmd=structuredClone(input),revision=expected===null?1:expected+1;
  if(!await current(signal)||(await statusSnapshot(signal)).state!=='clear'||!await current(signal)||cmd.op!=='delete'&&!authority.keyAllowed(b,cmd.id,revision,cmd.sealed.keyRef,'write'))throw Error('NOTE_UNAVAILABLE');
  const digest=await sha(JSON.stringify(['pcc-note-command-v1',b.owner,b.recipient,cmd.op,cmd.id,expected,cmd.op==='delete'?null:[cmd.sealed.version,cmd.sealed.keyRef,cmd.sealed.payload]]));
  if(!await current(signal))throw Error('NOTE_UNAVAILABLE');const capture:Capture=Object.freeze({domain:'notes',owner:b.owner,recipient:b.recipient,id:cmd.id,key,digest,expected,operation:cmd.op,retentionKey:JSON.stringify([b.owner,'note',cmd.id])});
  const out=await guard.commit(b,capture,old=>{const n=clock();if(!valid(n)||signal.aborted||(cmd.op==='create'?old!==null:!record(old)||old.id!==cmd.id||old.deleted||old.revision!==expected)||cmd.op!=='delete'&&!authority.keyAllowed(b,cmd.id,revision,cmd.sealed.keyRef,'write'))return null;const stamp=new Date(n).toISOString();if(old&&stamp<old.updatedAt)return null;return {before:old===null?null:structuredClone(old),after:{id:cmd.id,revision,createdAt:old?.createdAt??stamp,updatedAt:stamp,sealed:cmd.op==='delete'?null:cmd.sealed,deleted:cmd.op==='delete'},event:{type:`note.${cmd.op}`,sourceId:cmd.id,sourceRevision:revision,safeLabel:'Note updated'}};},deadlineMs,signal);
  const a={key,id:cmd.id,revision};if(!receipt(out,a)||!await current(signal)||!await authority.finalReceipt(b,a,capture,deadlineMs,signal)||signal.aborted||!valid(clock())||(cmd.op!=='delete'&&!authority.keyAllowed(b,cmd.id,revision,cmd.sealed.keyRef,'write')))throw Error('NOTE_UNAVAILABLE');return out;
 }
 return Object.freeze({list,submit,statusSnapshot,async status(signal:AbortSignal){return (await statusSnapshot(signal)).state;},async pendingNote(signal:AbortSignal){return (await statusSnapshot(signal)).pending;},async reconcile(key:string,signal:AbortSignal){if(!opaque(key)||!await current(signal))return null;const out=structuredClone(await guard.reconcile(b,key,deadlineMs,signal));return out&&exact(out,['attempt','receipt'])&&attempt(out.attempt)&&out.attempt.key===key&&receipt(out.receipt,out.attempt)&&await current(signal)&&await authority.finalReceipt(b,out.attempt,null,deadlineMs,signal)&&!signal.aborted&&valid(clock())?out.receipt:null;}});
}
