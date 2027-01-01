// Encrypted owner records in the existing D1. Each write is one conditional
// statement in one batch, so there is no open attempt that could hold back
// tasks: afterwards it either happened under its write key or it did not.
import {canonicalProductivityGuard} from './productivity-canonical-guard';
import type {AdmissionDatabase} from './productivity-admission';
import type {ApplicationContext} from './application';
import type {PrivateRecordBox,PrivateRecordKind} from './private-records';
export type StoredKind=Extract<PrivateRecordKind,'note'|'prompt'|'task-note'|'bill'|'outing'|'learning'|'expense'>;
// Bills (0016) and small pages such as Outings, Learning corner and Expenses (0021) have tables of their own with the same columns and guards.
export type RecordTable='private_record'|'bill_record'|'page_record';
export type RecordStamp=Readonly<{id:string;revision:number;createdAt:string;updatedAt:string}>;
export type RecordPage=Readonly<{items:readonly (RecordStamp&Readonly<{value:unknown|null}>)[];nextCursor:string|null}>;
export type RecordWrite=Readonly<{kind:StoredKind;id:string;key:string}>&(Readonly<{op:'create';value:unknown}>|Readonly<{op:'replace';expected:number;value:unknown}>|Readonly<{op:'delete';expected:number}>);
// changed: this revision is no longer current, or the id is already used.
export type WriteResult=Readonly<{state:'saved';stamp:RecordStamp}>|Readonly<{state:'changed'|'full'}>;
type Row=Record<string,unknown>;
// Sealed text is ASCII, so characters are bytes. One large record always fits.
const PAGE_BYTES=1_000_000;
const unavailable=()=>Error('UNAVAILABLE');
const whole=(v:unknown,min:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
function stamp(id:string,r:Row):RecordStamp{
 if(!whole(r.revision,1)||!whole(r.created_at,1)||!whole(r.updated_at,r.created_at))throw unavailable();
 return Object.freeze({id,revision:r.revision,createdAt:new Date(r.created_at).toISOString(),updatedAt:new Date(r.updated_at).toISOString()});
}
export function createPrivateRecordStore(db:AdmissionDatabase,box:PrivateRecordBox,limits:Readonly<{records:number;page:number;bytes?:number}>,clock:()=>number=Date.now,table:RecordTable='private_record'){
 async function run(statements:Parameters<AdmissionDatabase['batch']>[0]){
  const out=await db.batch(statements);if(out.length!==statements.length||out.some(r=>r?.success!==true))throw unavailable();return out;
 }
 const single=(rows:unknown):Row=>{if(!Array.isArray(rows)||rows.length!==1||!rows[0]||typeof rows[0]!=='object'||(rows[0] as Row).current!==1)throw unavailable();return rows[0] as Row;};
 return Object.freeze({
  // False until the reviewed migration has been applied. A trip of its own, so only a read that failed asks.
  async ready(c:ApplicationContext,deadline:number):Promise<boolean>{
   const g=canonicalProductivityGuard(c,deadline);
   const [r]=await run([db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS current,(SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name=?) AS n`).bind(...g.args,table)]);
   return single(r!.results).n===1;
  },
  // This and the calls below repeat the planner's session and scope check in SQL.
  // Ids from after to until, or to the end: '~' sorts behind every character an id may hold.
  async list(c:ApplicationContext,kind:StoredKind,after:string|null,deadline:number,until:string|null=null):Promise<RecordPage>{
   const owner=c.principal.ownerId,g=canonicalProductivityGuard(c,deadline);
   const [r]=await run([db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS current,COALESCE(s.found,0) AS found,r.id,r.revision,r.created_at,r.updated_at,r.sealed FROM (SELECT 1) one
 LEFT JOIN (SELECT id,ROW_NUMBER() OVER (ORDER BY id) AS place,SUM(size) OVER (ORDER BY id ROWS UNBOUNDED PRECEDING) AS total,COUNT(*) OVER () AS found FROM (SELECT id,length(sealed) AS size FROM ${table} WHERE owner=? AND kind=? AND deleted=0 AND id>? AND id<=? ORDER BY id LIMIT ?)) s ON s.place<=? AND (s.place=1 OR s.total<=?)
 LEFT JOIN ${table} r ON r.owner=? AND r.kind=? AND r.id=s.id ORDER BY s.id`).bind(...g.args,owner,kind,after??'',until??'~',limits.page+1,limits.page,limits.bytes??PAGE_BYTES,owner,kind)]);
   const rows=(r!.results??[]) as Row[];if(rows.length<1||rows.length>limits.page)throw unavailable();
   for(const row of rows)single([row]);
   const found=rows[0]!.found;if(!whole(found,0))throw unavailable();
   if(found===0)return {items:[],nextCursor:null};
   const items=await Promise.all(rows.map(async row=>{
    if(typeof row.id!=='string'||typeof row.sealed!=='string')throw unavailable();
    const s=stamp(row.id,row);return {...s,value:await box.open({owner,kind,id:s.id,revision:s.revision},row.sealed)};
   }));
   return {items,nextCursor:items.length<found?items[items.length-1]!.id:null};
  },
  // The id that ends each full page, so that the rest can be read side by side.
  async marks(c:ApplicationContext,kind:StoredKind,deadline:number):Promise<readonly string[]>{
   const g=canonicalProductivityGuard(c,deadline);
   const [r]=await run([db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS current,m.id FROM (SELECT 1) one LEFT JOIN (SELECT id,ROW_NUMBER() OVER (ORDER BY id) AS place FROM ${table} WHERE owner=? AND kind=? AND deleted=0) m ON m.place%?=0 ORDER BY m.id`).bind(...g.args,c.principal.ownerId,kind,limits.page)]);
   const rows=(r!.results??[]) as Row[];if(rows.length<1)throw unavailable();
   for(const row of rows)single([row]);
   return rows[0]!.id===null?[]:rows.map(({id})=>{if(typeof id!=='string')throw unavailable();return id;});
  },
  async get(c:ApplicationContext,kind:StoredKind,id:string,deadline:number):Promise<(RecordStamp&Readonly<{value:unknown|null}>)|null>{
   const owner=c.principal.ownerId,g=canonicalProductivityGuard(c,deadline);
   const [r]=await run([db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS current,r.id,r.revision,r.created_at,r.updated_at,r.sealed FROM (SELECT 1) one LEFT JOIN ${table} r ON r.owner=? AND r.kind=? AND r.id=? AND r.deleted=0`).bind(...g.args,owner,kind,id)]);
   const row=single(r!.results);if(row.id===null)return null;
   if(row.id!==id||typeof row.sealed!=='string')throw unavailable();
   const s=stamp(id,row);return {...s,value:await box.open({owner,kind,id,revision:s.revision},row.sealed)};
  },
  // Ids only, of records sealed to more than this many characters. Nothing is opened.
  async longer(c:ApplicationContext,kind:StoredKind,sealed:number,deadline:number):Promise<readonly string[]>{
   const g=canonicalProductivityGuard(c,deadline);
   const [r]=await run([db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS current,r.id FROM (SELECT 1) one LEFT JOIN ${table} r ON r.owner=? AND r.kind=? AND r.deleted=0 AND length(r.sealed)>? ORDER BY r.id LIMIT ?`).bind(...g.args,c.principal.ownerId,kind,sealed,limits.records)]);
   const rows=(r!.results??[]) as Row[];if(rows.length<1)throw unavailable();
   for(const row of rows)single([row]);
   if(rows[0]!.id===null)return [];
   return rows.map(({id})=>{if(typeof id!=='string')throw unavailable();return id;});
  },
  async write(c:ApplicationContext,command:RecordWrite,deadline:number):Promise<WriteResult>{
   const {kind,id,key,op}=command,owner=c.principal.ownerId,g=canonicalProductivityGuard(c,deadline),now=clock();
   const revision=op==='create'?1:command.expected+1,sealed=op==='delete'?null:await box.seal({owner,kind,id,revision},command.value);
   const change=op==='create'
    ?db.prepare(`INSERT INTO ${table}(owner,kind,id,revision,created_at,updated_at,deleted,write_key,sealed) SELECT ?,?,?,1,?,?,0,?,? WHERE ${g.sql} AND NOT EXISTS(SELECT 1 FROM ${table} WHERE owner=? AND kind=? AND id=?) AND (SELECT COUNT(*) FROM ${table} WHERE owner=? AND kind=? AND deleted=0)<?`).bind(owner,kind,id,now,now,key,sealed,...g.args,owner,kind,id,owner,kind,limits.records)
    :db.prepare(`UPDATE ${table} SET revision=?,updated_at=MAX(updated_at,?),deleted=?,write_key=?,sealed=? WHERE owner=? AND kind=? AND id=? AND revision=? AND deleted=0 AND ${g.sql}`).bind(revision,now,op==='delete'?1:0,key,sealed,owner,kind,id,command.expected,...g.args);
   const [effect,after]=await run([change,db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS current,r.id,r.revision,r.created_at,r.updated_at,r.write_key FROM (SELECT 1) one LEFT JOIN ${table} r ON r.owner=? AND r.kind=? AND r.id=?`).bind(...g.args,owner,kind,id)]);
   const row=single(after!.results);
   if(effect!.meta?.changes===1){
    if(row.id!==id||row.revision!==revision||row.write_key!==key)throw unavailable();
    return {state:'saved',stamp:stamp(id,row)};
   }
   if(effect!.meta?.changes!==0)throw unavailable();
   return {state:op==='create'&&row.id===null?'full':'changed'};
  },
  // Read-only answer to "did this write happen?", by its original key.
  async find(c:ApplicationContext,kind:StoredKind,id:string,key:string,deadline:number):Promise<RecordStamp|null>{
   const g=canonicalProductivityGuard(c,deadline);
   const [r]=await run([db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS current,r.id,r.revision,r.created_at,r.updated_at FROM (SELECT 1) one LEFT JOIN ${table} r ON r.owner=? AND r.kind=? AND r.id=? AND r.write_key=?`).bind(...g.args,c.principal.ownerId,kind,id,key)]);
   const row=single(r!.results);return row.id===id?stamp(id,row):null;
  }
 });
}
export type PrivateRecordStore=ReturnType<typeof createPrivateRecordStore>;
