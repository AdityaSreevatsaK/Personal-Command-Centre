import type {Database,Statement,Value as SqlValue} from '../../core/productivity-d1-batch';
import type {Principal} from '../../auth/context';
import type {ErrorCode} from '../../../../../packages/shared-core/contracts';
import type {HealthPort,Grant,CommitInput,Receipt} from './service';
import {date,metric,opaque,validValue,utc,type Observation,type Settings,type Metric} from './domain';

type Result<T>={ok:true;data:T}|{ok:false;code:ErrorCode};
type Predicate=Readonly<{sql:string;args:readonly SqlValue[]}>;
type AdmissionSnapshot=Readonly<{before:Predicate;execute:Predicate;replay:Predicate;after:Predicate;effects:readonly Statement[]}>;
/** S01-owned trusted admission: no SQL or authority comes from HTTP input.
 * Predicates MUST bind current session/profile consent, field/feature policy,
 * local day/zone, expiry at database clock, recovery/retention and owner epoch.
 * before checks current authority for both snapshot and replay. For writes execute
 * must prove exact unconsumed owner-wide admission bound to the full command;
 * replay must prove exact retained committed terminal state, not receipt absence.
 * effects consume execution, persist terminal evidence and advance shared epoch;
 * shared checked guard markers 3 and 4 attest execution before/after effects;
 * after verifies all those postconditions and current authority. Core owns them.
 * Implementations must be reviewed with S02; absent admission fails closed. */
export interface HealthAdmission {
 grant(principal:Extract<Principal,{kind:'owner'}>,profileId:string,now:number):Promise<Grant|null>;
 prepare(grant:Grant,mode:'read'|'write',command?:CommitInput):Promise<AdmissionSnapshot|null>;
 /** Required by mounted shared writer: renew independent exact held proof after planning and before D1 batch. Isolated fixtures are not live admission. */
 refresh?(grant:Grant,command:CommitInput):Promise<AdmissionSnapshot|null>;
}
const fail=(code:ErrorCode):Result<never>=>({ok:false,code});
const ok=<T>(data:T):Result<T>=>({ok:true,data});
const bind=(db:Database,sql:string,args:readonly SqlValue[]=[])=>db.prepare(sql).bind(...args);
const scope=(g:Grant)=>[g.ownerId,g.profileId];
const where='owner_id=? AND profile_id=?';
const target=(g:Grant,day:string,m:Metric)=>[...scope(g),day,m];
const obsWhere=where+' AND local_date=? AND metric=?';
const receiptWhere=obsWhere+' AND request_key=?';
const guard=(db:Database,id:number,p:Predicate)=>bind(db,`INSERT INTO tx_batch_guard(id,ok) VALUES(${id},CASE WHEN (${p.sql}) THEN 1 ELSE 0 END)`,p.args);
const all=(...ps:Predicate[]):Predicate=>({sql:ps.map(p=>`(${p.sql})`).join(' AND '),args:ps.flatMap(p=>p.args)});
const validRev=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
const row=(x:unknown):Record<string,unknown>=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('row');return x as Record<string,unknown>};
function results(r:readonly {success:boolean;results?:unknown[]}[],n:number){if(r.length!==n||r.some(x=>x.success!==true||!Array.isArray(x.results)))throw Error('batch');return r.map(x=>x.results!);}
function one(xs:unknown[]){if(xs.length>1)throw Error('cardinality');return xs.length?row(xs[0]):null;}
function allowed(xs:unknown[]){return one(xs)?.ok===1;}
function decodeObservation(x:Record<string,unknown>,g:Grant):Observation{
 if(x.owner_id!==g.ownerId||x.profile_id!==g.profileId||!date(x.local_date)||!metric(x.metric)||!validRev(x.revision)||!['manual','native'].includes(String(x.source))||!utc(x.observed_at)||!utc(x.imported_at)||x.observed_at>x.imported_at||(x.source==='native'&&x.metric!=='steps'&&x.metric!=='distanceMm')||!Number.isSafeInteger(x.value))throw Error('observation');
 if(x.metric==='supplement'?(x.value!==0&&x.value!==1):!validValue(x.metric,x.value))throw Error('value');
 return {ownerId:g.ownerId,profileId:g.profileId,date:x.local_date,metric:x.metric as Metric,value:x.metric==='supplement'?x.value===1:x.value as number,revision:x.revision,source:x.source as Observation['source'],observedAt:x.observed_at,importedAt:x.imported_at};
}
const fields='owner_id,profile_id,local_date,metric,value,revision,source,observed_at,imported_at';
const values=(o:Observation):SqlValue[]=>[o.ownerId,o.profileId,o.date,o.metric,typeof o.value==='boolean'?Number(o.value):o.value,o.revision,o.source,o.observedAt,o.importedAt];
const exact=(o:Observation):Predicate=>({sql:`EXISTS(SELECT 1 FROM health_observation WHERE ${obsWhere} AND value IS ? AND revision IS ? AND source IS ? AND observed_at IS ? AND imported_at IS ?)`,args:values(o)});
const missing=(g:Grant,d:string,m:Metric):Predicate=>({sql:`NOT EXISTS(SELECT 1 FROM health_observation WHERE ${obsWhere})`,args:target(g,d,m)});
const receipt=(g:Grant,i:CommitInput)=>({sql:`SELECT digest,revision FROM health_receipt WHERE ${receiptWhere}`,args:[...target(g,i.day,i.metric),i.key]});
const guardSelect=(db:Database,p:Predicate)=>bind(db,`SELECT CASE WHEN (${p.sql}) THEN 1 ELSE 0 END AS ok`,p.args);
const clear=(db:Database)=>bind(db,'DELETE FROM tx_batch_guard WHERE id IN(1,2,3,4)');
// SQL schema names are a proposed S01 integration contract, not an allocated migration.
// One D1 batch is the transaction. No interactive BEGIN, blind retries or partial effects.
export function createHealthPersistence(db:Database,admission:HealthAdmission):HealthPort{
 return {
  grant:(p,id,now)=>admission.grant(p,id,now),
  async read(g,from,to){try{
   if(!date(from)||!date(to)||from>=to||Date.parse(to)-Date.parse(from)>30*86400000||!opaque(g.ownerId)||!opaque(g.profileId))return fail('INVALID_INPUT');
   const a=await admission.prepare(g,'read');if(!a)return fail('FORBIDDEN');
   const rows=results(await db.batch([guardSelect(db,a.before),bind(db,`SELECT settings_json FROM health_settings WHERE ${where} AND (${a.before.sql})`,[...scope(g),...a.before.args]),bind(db,`SELECT ${fields} FROM health_observation WHERE ${where} AND local_date>=? AND local_date<? AND (${a.before.sql}) ORDER BY local_date,metric LIMIT 151`,[...scope(g),from,to,...a.before.args]),guardSelect(db,a.before)]),4);
   if(!allowed(rows[0]!)||!allowed(rows[3]!))return fail('FORBIDDEN');const settings=one(rows[1]!);if(!settings||typeof settings.settings_json!=='string'||settings.settings_json.length>4096||rows[2]!.length>150)return fail('UNAVAILABLE');
   return ok({settings:JSON.parse(settings.settings_json) as Settings,rows:rows[2]!.map(x=>decodeObservation(row(x),g))});
  }catch{return fail('UNAVAILABLE')}},
  async commit(i,plan){try{
   const g=i.grant;if(i.day!==g.today||g.readAllowed!==true||g.writeAllowed!==true||!opaque(g.ownerId)||!opaque(g.profileId)||!opaque(i.key)||!date(i.day)||!metric(i.metric)||(i.expected!==null&&!validRev(i.expected))||i.digest.length!==64||/[^0-9a-f]/.test(i.digest))return fail('INVALID_INPUT');
   let a=await admission.prepare(g,'write',i);if(!a||a.effects.length<1||a.effects.length>8)return fail('FORBIDDEN');const r=receipt(g,i);
   const rows=results(await db.batch([guardSelect(db,a.before),bind(db,`${r.sql} AND (${a.before.sql})`,[...r.args,...a.before.args]),bind(db,`SELECT ${fields} FROM health_observation WHERE ${obsWhere} AND (${a.before.sql})`,[...target(g,i.day,i.metric),...a.before.args])]),3);
   if(!allowed(rows[0]!))return fail('FORBIDDEN');
   const prior=one(rows[1]!);const makeReceipt=(revision:number):Receipt=>({profileId:g.profileId,date:i.day,metric:i.metric,revision});
   if(prior){if(prior.digest!==i.digest)return fail('CONFLICT');if(!validRev(prior.revision)||prior.revision!==(i.expected??0)+1)return fail('UNAVAILABLE');
    const proof=all(a.before,a.replay,{sql:`EXISTS(${r.sql} AND digest=? AND revision=?)`,args:[...r.args,i.digest,prior.revision]});
    const checked=results(await db.batch([guardSelect(db,proof)]),1);return allowed(checked[0]!)?ok(makeReceipt(prior.revision)):fail('UNAVAILABLE');}
   const raw=one(rows[2]!);const current=raw?decodeObservation(raw,g):null;
   if((current?.revision??null)!==i.expected)return fail('PRECONDITION_FAILED');if(current?.source==='native')return fail('CONFLICT');
   const planned=plan(current?{...current}:null);if(!planned.ok)return planned;const o=planned.data;
   if(o.ownerId!==g.ownerId||o.profileId!==g.profileId||o.date!==i.day||o.metric!==i.metric||o.source!=='manual'||!validRev(o.revision)||o.revision!==(i.expected??0)+1||!validValue(o.metric,o.value)||!utc(o.observedAt)||!utc(o.importedAt)||o.observedAt>o.importedAt)return fail('UNAVAILABLE');
   if(admission.refresh){const refreshed=await admission.refresh(g,i);if(!refreshed||refreshed.effects.length<1||refreshed.effects.length>8)return fail('FORBIDDEN');a=refreshed;}
   const noReceipt:Predicate={sql:`NOT EXISTS(${r.sql})`,args:r.args};const before=all(a.before,a.execute,current?exact(current):missing(g,i.day,i.metric),noReceipt);
   const write=current?bind(db,`UPDATE health_observation SET value=?,revision=?,source=?,observed_at=?,imported_at=? WHERE ${obsWhere}`, [...values(o).slice(4),...target(g,i.day,i.metric)]):bind(db,`INSERT INTO health_observation(${fields}) VALUES(?,?,?,?,?,?,?,?,?)`,values(o));
   const putReceipt=bind(db,'INSERT INTO health_receipt(owner_id,profile_id,local_date,metric,request_key,digest,revision) VALUES(?,?,?,?,?,?,?)',[...r.args,i.digest,o.revision]);
   const after=all(a.after,{sql:'(SELECT COUNT(*) FROM tx_batch_guard WHERE id IN(1,3,4) AND ok=1)=3',args:[]},exact(o),{sql:`EXISTS(${r.sql} AND digest=? AND revision=?)`,args:[...r.args,i.digest,o.revision]});
   const writes=[guard(db,1,before),write,putReceipt,...a.effects,guard(db,2,after),clear(db)];
   const applied=await db.batch(writes);if(applied.length!==writes.length||applied.some(x=>x.success!==true))return fail('UNAVAILABLE');return ok(makeReceipt(o.revision));
  }catch{return fail('UNAVAILABLE')}}
 };
}
