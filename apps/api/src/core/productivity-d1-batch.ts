import {earliestDbTime} from './clock-tolerance';
import {admissionStatements,type ExecutionAdmission} from './productivity-admission-batch';
// Inactive synthetic D1 transaction boundary. Only a trusted decoder/planner may call it.
// A D1 batch is the transaction: a CHECK failure aborts the entire batch, unlike zero-row CAS.
export type Value=string|number|null;
export type Row=Readonly<Record<string,Value>>;
export interface Statement {bind(...values:Value[]):Statement}
export interface Database {prepare(sql:string):Statement;batch(statements:Statement[]):Promise<readonly {success:boolean;results?:unknown[]}[]>}
const cols={authority:['owner','recipient','session','authority','authority_epoch','recovery_epoch','config_revision','mutation_epoch','enabled','reconciled'],retention:['source_key','owner','recipient','recovery_epoch','allowed'],source:['source_key','owner','kind','id','revision','generation','payload'],occurrence:['record_key','source_key','owner','recipient','generation','revision','state','payload'],receipt:['record_key','owner','recipient','source_key','digest','payload'],event:['owner','epoch','source_key','payload'],outbox:['owner','epoch','source_key']} as const;
type Table=keyof typeof cols;
type Query=Readonly<{table:Table;where:string;args:readonly Value[];order?:string}>;
type Predicate=Readonly<{sql:string;args:readonly Value[]}>;
const q=(table:Table,where:string,args:readonly Value[],order?:string):Query=>({table,where,args,...(order?{order}:{})});
const select=(x:Query,fields:string)=>`SELECT ${fields} FROM tx_${x.table} WHERE ${x.where}${x.order?' '+x.order:''} LIMIT 1`;
const bind=(db:Database,sql:string,args:readonly Value[]=[])=>db.prepare(sql).bind(...args);
function validRow(table:Table,row:unknown):row is Row {
 return row!==null&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).length===cols[table].length&&cols[table].every(k=>Object.hasOwn(row,k)&&((row as Row)[k]===null||typeof (row as Row)[k]==='string'||Number.isSafeInteger((row as Row)[k])));
}
function rowValues(table:Table,row:Row):Value[]{if(!validRow(table,row))throw Error('row shape');return cols[table].map(k=>row[k]!);}
type Results=Awaited<ReturnType<Database['batch']>>;
const prepareRead=(db:Database,queries:readonly Query[]):Statement[]=>queries.map(x=>bind(db,select(x,cols[x.table].join(',')),x.args));
const read=async(db:Database,queries:readonly Query[])=>decodeRead(queries,await db.batch(prepareRead(db,queries)));
function decodeRead(queries:readonly Query[],results:Results):(Row|null)[] {
 if(results.length!==queries.length)throw Error('batch length');
 return results.map((r,i)=>{const query=queries[i]!;if(!r.success||!Array.isArray(r.results)||r.results.length>1)throw Error('read');const row=r.results[0];if(row===undefined)return null;if(!validRow(query.table,row))throw Error('shape');return Object.freeze({...row});});
}
// Compare full, bounded stored rows (including payload, revision and owner), not just generation.
function matches(query:Query,row:Row|null):Predicate {
 const fields=cols[query.table];
 if(row===null)return {sql:`NOT EXISTS(${select(query,'1')})`,args:query.args};
 return {sql:`EXISTS(SELECT 1 FROM (${select(query,fields.join(',') )}) AS exact_row WHERE ${fields.map(k=>`exact_row.${k} IS ?`).join(' AND ')})`,args:[...query.args,...rowValues(query.table,row)]};
}
const combine=(parts:readonly Predicate[]):Predicate=>({sql:parts.map(x=>`(${x.sql})`).join(' AND '),args:parts.flatMap(x=>x.args)});
const dbNow="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
function timeGuard(notBefore:number,expires:number,due:number|null):Predicate {
 if(!Number.isSafeInteger(notBefore)||!Number.isSafeInteger(expires)||notBefore<0||expires<=notBefore||(due!==null&&!Number.isSafeInteger(due)))throw Error('clock');
 return {sql:`${dbNow}>=? AND ${dbNow}<?${due===null?'':` AND ${dbNow}<=?`}`,args:due===null?[earliestDbTime(notBefore),expires]:[earliestDbTime(notBefore),expires,due]};
}
export type Scope=Readonly<{owner:string;recipient:string;receiptKey:string;sourceKey:string;recoveryEpoch:number;canonical?:Predicate}>;
export type Rows=Readonly<{authority:Row;retention:Row|null;receipt:Row|null;source:Row|null;latest:Row|null;active:Row|null}>;
const queries=(s:Scope)=>({authority:q('authority','owner=?',[s.owner]),retention:q('retention','source_key=? AND owner=? AND recipient=? AND recovery_epoch=?',[s.sourceKey,s.owner,s.recipient,s.recoveryEpoch]),receipt:q('receipt','record_key=?',[s.receiptKey]),source:q('source','source_key=?',[s.sourceKey]),latest:q('occurrence','source_key=? AND recipient=?',[s.sourceKey,s.recipient],'ORDER BY generation DESC'),active:q('occurrence',"source_key=? AND recipient=? AND state IN('pending','claimed')",[s.sourceKey,s.recipient])});
export async function readAuthorityReceipt(db:Database,owner:string,receiptKey:string){const [authority,receipt]=await read(db,[q('authority','owner=?',[owner]),q('receipt','record_key=?',[receiptKey])]);return {authority:authority??null,receipt:receipt??null};}
export async function readRetention(db:Database,s:Scope){const [retention]=await read(db,[queries(s).retention]);return retention??null;}
export type TargetRows=Omit<Rows,'authority'|'receipt'>;
const targetQueries=(s:Scope)=>{const k=queries(s);return [k.retention,k.source,k.latest,k.active];};
const targetRows=([retention,source,latest,active]:readonly (Row|null)[]):TargetRows=>({retention:retention??null,source:source??null,latest:latest??null,active:active??null});
export const readTarget=async(db:Database,s:Scope):Promise<TargetRows>=>targetRows(await read(db,targetQueries(s)));
// The same read for a caller to put in its own batch.
export const targetRead=(db:Database,s:Scope):Readonly<{statements:Statement[];decode:(results:Results)=>TargetRows}>=>({statements:prepareRead(db,targetQueries(s)),decode:results=>targetRows(decodeRead(targetQueries(s),results))});
// Everything a commit is planned from, in one snapshot, for the batch that reserves the attempt.
export function rowsRead(db:Database,s:Scope):Readonly<{statements:Statement[];decode:(results:Results)=>TargetRows&Readonly<{authority:Row|null;receipt:Row|null}>}>{
 const k=queries(s),all=[k.authority,k.receipt,...targetQueries(s)];
 return {statements:prepareRead(db,all),decode(results){const [authority,receipt,...target]=decodeRead(all,results);return {authority:authority??null,receipt:receipt??null,...targetRows(target)};}};
}
function baseGuard(s:Scope,r:Rows,notBefore:number,expires:number,due:number|null,replay:boolean):Predicate {
 const k=queries(s);
 const common=[matches(k.authority,r.authority),matches(k.retention,r.retention),matches(k.receipt,r.receipt),timeGuard(notBefore,expires,due),...(s.canonical?[s.canonical]:[])];
 if(r.authority.owner!==s.owner||r.authority.recipient!==s.recipient||r.authority.recovery_epoch!==s.recoveryEpoch||r.authority.enabled!==1||r.authority.reconciled!==1||r.retention?.allowed!==1||r.retention.owner!==s.owner||r.retention.recipient!==s.recipient||r.retention.source_key!==s.sourceKey||r.retention.recovery_epoch!==s.recoveryEpoch)throw Error('authority');
 if(replay){if(!r.receipt||r.receipt.owner!==s.owner||r.receipt.recipient!==s.recipient||r.receipt.source_key!==s.sourceKey||r.receipt.record_key!==s.receiptKey)throw Error('receipt');return combine(common);}
 if(r.receipt!==null)throw Error('receipt exists');
 if(r.source&&(r.source.owner!==s.owner||r.source.source_key!==s.sourceKey))throw Error('source scope');
 const generation=r.source?.generation??null;
 if(generation===null?r.latest!==null:(!r.latest||r.latest.generation!==generation))throw Error('latest generation');
 if(r.latest&&(r.latest.owner!==s.owner||r.latest.recipient!==s.recipient||r.latest.source_key!==s.sourceKey))throw Error('latest scope');
 if(r.active&&r.active.record_key!==r.latest?.record_key)throw Error('active orphan');
 return combine([...common,matches(k.source,r.source),matches(k.latest,r.latest),matches(k.active,r.active)]);
}
export async function guardReplay(db:Database,s:Scope,r:Rows,notBefore:number,expires:number):Promise<boolean>{
 try{const g=baseGuard(s,r,notBefore,expires,null,true);const result=await db.batch([bind(db,`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END AS ok`,g.args)]);return result.length===1&&result[0]?.success===true&&Array.isArray(result[0].results)&&result[0].results.length===1&&(result[0].results[0] as {ok?:unknown})?.ok===1;}catch{return false;}
}
export type Write=Readonly<{source:Row;notifications:readonly Row[];receipt:Row;event:Row;outbox:Row;epoch:number}>;
function insert(db:Database,table:Table,row:Row){return bind(db,`INSERT INTO tx_${table}(${cols[table].join(',')}) VALUES(${cols[table].map(()=>'?').join(',')})`,rowValues(table,row));}
function update(db:Database,table:Table,row:Row,key:string,keyValue:Value){const fields=cols[table];return bind(db,`UPDATE tx_${table} SET ${fields.map(k=>`${k}=?`).join(',')} WHERE ${key}=?`,[...rowValues(table,row),keyValue]);}
function assertScope(s:Scope,row:Row,notification=false){if(row.owner!==s.owner||row.source_key!==s.sourceKey||(notification&&row.recipient!==s.recipient))throw Error('write scope');}
// No arbitrary SQL comes from the caller. Every table, column and key is fixed here.
// The wrapper must validate the plan, canonical payloads, session and independent retention first.
async function commitBatch(db:Database,s:Scope,r:Rows,w:Write,notBefore:number,expires:number,due:number|null,admission?:ExecutionAdmission):Promise<boolean>{
 try{
  // Consume the positive in-process acknowledgement before any validation or I/O.
  const execution=admission===undefined?null:admissionStatements(db,s,r,w,admission);
  const first=baseGuard(s,r,notBefore,expires,due,false);const k=queries(s);
  if(!Number.isSafeInteger(w.epoch)||typeof r.authority.mutation_epoch!=='number'||w.epoch!==r.authority.mutation_epoch+1||w.notifications.length>2)throw Error('epoch/size');
  assertScope(s,w.source);assertScope(s,w.receipt,true);assertScope(s,w.event);assertScope(s,w.outbox);
  if(w.receipt.record_key!==s.receiptKey||w.event.epoch!==w.epoch||w.outbox.epoch!==w.epoch)throw Error('effect scope');
  const newAuthority={...r.authority,mutation_epoch:w.epoch};
  const statements=[bind(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(1,CASE WHEN ${first.sql} THEN 1 ELSE 0 END)`,first.args),...(execution?.before??[]),r.source?update(db,'source',w.source,'source_key',s.sourceKey):insert(db,'source',w.source)];
  const post:Predicate[]=[matches(k.source,w.source)];const keys=new Set<Value>();
  for(const n of w.notifications){assertScope(s,n,true);const key=n.record_key;if(typeof key!=='string'||keys.has(key))throw Error('notification key');keys.add(key);statements.push(r.latest?.record_key===key?update(db,'occurrence',n,'record_key',key):insert(db,'occurrence',n));post.push(matches(q('occurrence','record_key=?',[key]),n));}
  statements.push(insert(db,'receipt',w.receipt),insert(db,'event',w.event),insert(db,'outbox',w.outbox),update(db,'authority',newAuthority,'owner',s.owner));
  post.push(matches(k.receipt,w.receipt),matches(q('event','owner=? AND epoch=?',[s.owner,w.epoch]),w.event),matches(q('outbox','owner=? AND epoch=?',[s.owner,w.epoch]),w.outbox),matches(k.authority,newAuthority),matches(k.retention,r.retention),timeGuard(notBefore,expires,due),...(s.canonical?[s.canonical]:[]),{sql:'EXISTS(SELECT 1 FROM tx_batch_guard WHERE id=1 AND ok=1)',args:[]});
  if(execution){statements.push(...execution.after);post.push({sql:'(SELECT COUNT(*) FROM tx_batch_guard WHERE id IN(3,4) AND ok=1)=2',args:[]});}
  const final=combine(post);statements.push(bind(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(2,CASE WHEN ${final.sql} THEN 1 ELSE 0 END)`,final.args),bind(db,'DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)'));
  const results=await db.batch(statements);return results.length===statements.length&&results.every(x=>x.success===true);
 }catch{return false;}
}

// Legacy direct-write fixture only: never a route or admission-aware executor.
export function commitGuarded(db:Database,s:Scope,r:Rows,w:Write,notBefore:number,expires:number,due:number|null):Promise<boolean>{return commitBatch(db,s,r,w,notBefore,expires,due);}
// The actual inactive executor must use this mandatory one-use boundary.
export function commitAdmitted(db:Database,s:Scope,r:Rows,w:Write,notBefore:number,expires:number,due:number|null,admission:ExecutionAdmission):Promise<boolean>{
 if(!admission)return Promise.resolve(false);
 return commitBatch(db,s,r,w,notBefore,expires,due,admission);
}
