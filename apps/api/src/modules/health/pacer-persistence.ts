import type {Database,Statement,Value} from '../../core/productivity-d1-batch';
import type {Grant} from './service';
import type {Observation} from './domain';
import type {HealthRecordProtection,ObservationMetadata} from './record-protection';
import {MAX_BATCH,planPacerBatch,validImportRow,type ImportRow,type ExistingRow} from './pacer-import';
type Predicate=Readonly<{sql:string;args:readonly Value[]}>;
export type ImportCommand=Readonly<{key:string;expectedDataEpoch:number;rows:readonly ImportRow[]}>;
export type ImportScope=Readonly<{grant:Grant;zone:string;from:string;to:string;dataEpoch:number;current():boolean}>;
export type ImportReceipt=Readonly<{key:string;profileId:string;inserted:number;duplicate:number;conflicts:number;dataEpoch:number}>;
type Expected=Readonly<{inserted:number;duplicate:number;conflicts:number;dataEpoch:number}>;
/** Trusted server adapter, never supplied by browser. Exact reservation and keyed
 * command fingerprint use the existing independent shared ledger, not a new ledger.
 * Predicates bind current session, step-up, profile, consent, approved zone/range,
 * data epoch, DB-clock deadline, retention and recovery. Effects consume execution,
 * write retained receipt (no values/raw CSV/unkeyed hash), and advance applicable
 * epochs atomically; markers 3/4 attest execution. Confirm checks independent
 * terminal proof and current consent. Ambiguous outcomes are held, never replayed. */
export interface PacerImportAuthority {
 read(scope:ImportScope,command:ImportCommand,signal:AbortSignal):Promise<Predicate|null>;
 renew(scope:ImportScope,command:ImportCommand,expected:Expected,signal:AbortSignal):Promise<Readonly<{before:Predicate;execute:Predicate;after:Predicate;effects:readonly Statement[]}>|null>;
 confirm(scope:ImportScope,command:ImportCommand,expected:Expected,signal:AbortSignal):Promise<ImportReceipt|null>;
}
const held=()=>Error('IMPORT_HELD');
const opaque=(s:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(s);
const fields='owner_id,profile_id,local_date,metric,value,revision,source,observed_at,imported_at';
const where='owner_id=? AND profile_id=? AND local_date=? AND metric=?';
const and=(...p:Predicate[]):Predicate=>({sql:p.map(x=>'('+x.sql+')').join(' AND '),args:p.flatMap(x=>x.args)});
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const allowed=(x:unknown)=>object(x)&&x.ok===1;
const id=(r:ImportRow)=>r.date+'_'+r.metric;
/** Fresh reserved attempt only. The host must resolve exact terminal replay/held
 * status before entry. No direct route, plaintext storage or permissive fallback. */
export async function prepareEncryptedPacerBatch(db:Database,protection:HealthRecordProtection,read:Predicate,scope:ImportScope,input:ImportCommand,signal:AbortSignal,clock:()=>number=Date.now){
 const g=Object.freeze({...scope.grant});const live=()=>!signal.aborted&&scope.current()&&clock()<g.expiresAtMs;
 if(!live()||!g.readAllowed||!g.writeAllowed||!opaque(g.ownerId)||!opaque(g.profileId)||!opaque(input.key)||!Number.isSafeInteger(scope.dataEpoch)||scope.dataEpoch<0||scope.dataEpoch>=Number.MAX_SAFE_INTEGER||input.expectedDataEpoch!==scope.dataEpoch||!input.rows.length||input.rows.length>MAX_BATCH||!input.rows.every(r=>validImportRow(r)&&r.date>=scope.from&&r.date<=scope.to&&r.date<=g.today)||new Set(input.rows.map(id)).size!==input.rows.length)throw held();
 const command=Object.freeze({key:input.key,expectedDataEpoch:input.expectedDataEpoch,rows:Object.freeze(input.rows.map(r=>Object.freeze({...r})).sort((a,b)=>id(a)<id(b)?-1:id(a)>id(b)?1:0))});
 const bind=(sql:string,args:readonly Value[]=[])=>{if(args.length>100)throw held();return db.prepare(sql).bind(...args);};
 const target=(r:ImportRow):Value[]=>[g.ownerId,g.profileId,r.date,r.metric];
 const check=(p:Predicate)=>bind('SELECT CASE WHEN ('+p.sql+') THEN 1 ELSE 0 END AS ok',p.args);
 const guard=(n:number,p:Predicate)=>bind('INSERT INTO tx_batch_guard(id,ok) VALUES('+n+',CASE WHEN ('+p.sql+') THEN 1 ELSE 0 END)',p.args);
 const exact=(r:ImportRow,values:readonly Value[]|null):Predicate=>values===null?{sql:'NOT EXISTS(SELECT 1 FROM health_observation WHERE '+where+')',args:target(r)}:{sql:'EXISTS(SELECT 1 FROM health_observation WHERE '+where+' AND value IS ? AND revision IS ? AND source IS ? AND observed_at IS ? AND imported_at IS ?)',args:[...target(r),...values]};
 if(!read||!live())throw held();
 const records=await protection.open(g,'write');if(!records||!records.current(g)||!live())throw held();
 const result=await db.batch([check(read),...command.rows.map(r=>bind('SELECT '+fields+' FROM health_observation WHERE '+where+' AND ('+read.sql+')',[...target(r),...read.args])),check(read)]);
 if(result.length!==command.rows.length+2||result.some(x=>!x.success||!Array.isArray(x.results))||!allowed(result[0]?.results?.[0])||!allowed(result.at(-1)?.results?.[0])||!live())throw held();
 const existing:ExistingRow[]=[],before:Predicate[]=[],after:Predicate[]=[],writes:Statement[]=[];
 for(let i=0;i<command.rows.length;i++){
  const r=command.rows[i]!,xs=result[i+1]!.results!;if(xs.length>1)throw held();const x=xs[0];
  if(x===undefined){before.push(exact(r,null));continue;}
  if(!object(x)||x.owner_id!==g.ownerId||x.profile_id!==g.profileId||x.local_date!==r.date||x.metric!==r.metric||typeof x.value!=='string'||typeof x.revision!=='number'||!Number.isSafeInteger(x.revision)||x.revision<1||!(x.source==='manual'||x.source==='native'||x.source==='pacer')||typeof x.observed_at!=='string'||typeof x.imported_at!=='string')throw held();
  const m:ObservationMetadata={ownerId:g.ownerId,profileId:g.profileId,date:r.date,metric:r.metric,source:x.source,revision:x.revision,observedAt:x.observed_at,importedAt:x.imported_at};
  const o=await records.openObservation(m,x.value);if(o.ownerId!==g.ownerId||o.profileId!==g.profileId||o.date!==r.date||o.metric!==r.metric||o.source!==m.source||o.revision!==m.revision||typeof o.value!=='number')throw held();
  existing.push({date:r.date,metric:r.metric,value:o.value,source:o.source,revision:o.revision});const predicate=exact(r,[x.value,x.revision,x.source,x.observed_at,x.imported_at]);before.push(predicate);after.push(predicate);
 }
 const plan=planPacerBatch(command.rows,existing);const importedAt=new Date(clock()).toISOString();
 for(const r of plan.insert){
  // Pacer daily totals carry date-only precision; timestamps here denote ingestion,
  // not an invented measurement instant. Approved export zone is bound in receipt.
  const o:Observation={ownerId:g.ownerId,profileId:g.profileId,date:r.date,metric:r.metric,value:r.value,revision:1,source:'pacer',observedAt:importedAt,importedAt};
  const cipher=await records.sealObservation(o);if(typeof cipher!=='string'||!cipher||cipher.length>9000)throw held();
  const data:Value[]=[cipher,1,'pacer',importedAt,importedAt];writes.push(bind('INSERT INTO health_observation('+fields+') VALUES(?,?,?,?,?,?,?,?,?)',[...target(r),...data]));after.push(exact(r,data));
 }
 const expected=Object.freeze({inserted:plan.insert.length,duplicate:plan.duplicate.length,conflicts:plan.conflicts.length,dataEpoch:scope.dataEpoch+(plan.insert.length?1:0)});
 return {command,expected,before,after,writes,records,g,live,bind,guard};
}
export async function executeEncryptedPacerBatch(db:Database,protection:HealthRecordProtection,authority:PacerImportAuthority,scope:ImportScope,input:ImportCommand,signal:AbortSignal,clock:()=>number=Date.now):Promise<ImportReceipt>{
 const read=await authority.read(scope,input,signal);if(!read)throw held();
 const {command,expected,before,after,writes,records,g,live,bind,guard}=await prepareEncryptedPacerBatch(db,protection,read,scope,input,signal,clock);
 const proof=await authority.renew(scope,command,expected,signal);if(!proof||proof.effects.length<2||proof.effects.length>16||!live()||!records.current(g))throw held();
 const statements=[guard(1,and(proof.before,proof.execute,...before)),...writes,...proof.effects,guard(2,and(proof.after,{sql:'(SELECT COUNT(*) FROM tx_batch_guard WHERE id IN(1,3,4) AND ok=1)=3',args:[]},...after)),bind('DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)')];
 if(statements.length>30)throw held();const applied=await db.batch(statements);if(applied.length!==statements.length||applied.some(x=>!x.success)||!live()||!records.current(g))throw held();
 const receipt=await authority.confirm(scope,command,expected,signal);if(!receipt||!live()||!records.current(g)||receipt.key!==command.key||receipt.profileId!==g.profileId||receipt.inserted!==expected.inserted||receipt.duplicate!==expected.duplicate||receipt.conflicts!==expected.conflicts||receipt.dataEpoch!==expected.dataEpoch)throw held();return Object.freeze({...receipt});
}
