const {test}=require('node:test');
const a=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const {handleHealth}=require('../.build/apps/api/src/modules/health/service');
const {createHealthPersistence}=require('../.build/apps/api/src/modules/health/storage');
const {createHealthClient}=require('../.build/apps/web/src/modules/health/client');
const {parseMeasurement,hydrationAndSupplement}=require('../.build/apps/web/src/modules/health/manual-entry');
const origin='https://fixture.invalid',today='2026-12-16',now=Date.parse(today+'T12:00:00.000Z');
// Synthetic test-only authority and transaction adapter. Not a production admission,
// migration, Cloudflare D1 proof or route mount. Actual feature service/client/storage are reused.
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'pcc-manual-journey-')),file=join(dir,'fixture.db');let sql=new DatabaseSync(file);
 sql.exec(`CREATE TABLE authority(owner TEXT,profile TEXT,session TEXT,version INTEGER,allowed INTEGER,PRIMARY KEY(owner,profile));
 CREATE TABLE epoch(owner TEXT PRIMARY KEY,revision INTEGER);
 CREATE TABLE ticket(owner TEXT,profile TEXT,day TEXT,metric TEXT,key TEXT,digest TEXT,expected INTEGER,terminal INTEGER,PRIMARY KEY(owner,key));
 CREATE TABLE health_settings(owner_id TEXT,profile_id TEXT,settings_json TEXT,PRIMARY KEY(owner_id,profile_id));
 CREATE TABLE health_observation(owner_id TEXT,profile_id TEXT,local_date TEXT,metric TEXT,value INTEGER,revision INTEGER,source TEXT,observed_at TEXT,imported_at TEXT,PRIMARY KEY(owner_id,profile_id,local_date,metric));
 CREATE TABLE health_receipt(owner_id TEXT,profile_id TEXT,local_date TEXT,metric TEXT,request_key TEXT,digest TEXT,revision INTEGER,PRIMARY KEY(owner_id,profile_id,local_date,metric,request_key));
 CREATE TABLE tx_batch_guard(id INTEGER PRIMARY KEY,ok INTEGER NOT NULL CHECK(ok=1));`);
 const principal={kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'fixture',subject:'fixture',csrf:'fixture-csrf',revoked:false,expiresAtMs:now+60000,elevation:null};
 sql.prepare('INSERT INTO epoch VALUES(?,0)').run(principal.ownerId);
 for(const [profile,heightMm] of [['profile-a',1800],['profile-b',1600]]){
  sql.prepare('INSERT INTO authority VALUES(?,?,?,1,1)').run(principal.ownerId,profile,principal.sessionId);
  sql.prepare('INSERT INTO health_settings VALUES(?,?,?)').run(principal.ownerId,profile,JSON.stringify({heightMm,goals:{steps:null,waterMl:null,startWeightG:null,targetWeightG:null},nativeActivity:{steps:{status:'unavailable',refreshCoverage:'unknown',lastSuccessfulAt:null},distanceMm:{status:'unavailable',refreshCoverage:'unknown',lastSuccessfulAt:null}}}));
 }
 // Recorded synthetic historical observations for chart/readback; today's records are not seeded.
 const seed=sql.prepare('INSERT INTO health_observation VALUES(?,?,?,?,?,?,?,?,?)');
 for(const [d,m,v] of [['2026-12-14','weightG',82000],['2026-12-14','waterMl',1200],['2026-12-14','supplement',1]])seed.run(principal.ownerId,'profile-a',d,m,v,1,'manual',d+'T12:00:00.000Z',d+'T12:00:00.000Z');
 const db={prepare(text){return {text,args:[],bind(...args){return {...this,args}}}},async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const result=statements.map(s=>{const p=sql.prepare(s.text);if(/^SELECT\s/i.test(s.text))return {success:true,results:p.all(...s.args)};p.run(...s.args);return {success:true,results:[]}});sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
 const admission={async grant(p,id){const row=sql.prepare('SELECT version FROM authority WHERE owner=? AND profile=? AND session=? AND allowed=1').get(p.ownerId,id,p.sessionId);return row?{ownerId:p.ownerId,profileId:id,sessionId:p.sessionId,authorityVersion:row.version,expiresAtMs:p.expiresAtMs,today,readAllowed:true,writeAllowed:true}:null},async prepare(g,mode,i){
  const epoch=sql.prepare('SELECT revision FROM epoch WHERE owner=?').get(g.ownerId)?.revision;if(epoch===undefined)return null;
  const predicate='EXISTS(SELECT 1 FROM authority WHERE owner=? AND profile=? AND session=? AND version=? AND allowed=1) AND EXISTS(SELECT 1 FROM epoch WHERE owner=? AND revision=?)';
  const args=[g.ownerId,g.profileId,g.sessionId,g.authorityVersion,g.ownerId,epoch],before={sql:predicate,args};
  if(mode==='read')return {before,execute:{sql:'0',args:[]},replay:{sql:'0',args:[]},after:before,effects:[]};
  const command=[g.ownerId,g.profileId,i.day,i.metric,i.key,i.digest,i.expected],match='owner=? AND profile=? AND day=? AND metric=? AND key=? AND digest=? AND expected IS ?';
  const execute={sql:'EXISTS(SELECT 1 FROM ticket WHERE '+match+' AND terminal=0)',args:command},replay={sql:'EXISTS(SELECT 1 FROM ticket WHERE '+match+' AND terminal=1)',args:command};
  return {before,execute,replay,after:{sql:predicate+' AND '+replay.sql,args:[...args.slice(0,-1),epoch+1,...command]},effects:[
   db.prepare('INSERT INTO tx_batch_guard(id,ok) VALUES(3,CASE WHEN ('+execute.sql+') THEN 1 ELSE 0 END)').bind(...command),
   db.prepare('UPDATE epoch SET revision=revision+1 WHERE owner=? AND revision=?').bind(g.ownerId,epoch),
   db.prepare('UPDATE ticket SET terminal=1 WHERE '+match+' AND terminal=0').bind(...command),
   db.prepare('INSERT INTO tx_batch_guard(id,ok) VALUES(4,CASE WHEN ('+replay.sql+') THEN 1 ELSE 0 END)').bind(...command)]};
 }};
 const port=createHealthPersistence(db,admission);
 const request=(path,init={},p=principal)=>handleHealth(new Request(origin+path,init),p,now,'fixture-correlation',port);
 let sequence=0,submits=0;
 const grantWrite={async status(){return sql.prepare('SELECT count(*) AS n FROM ticket WHERE terminal=0').get().n===0?'ready':'held'},async reconcile(){return this.status()},async submit(c){
  submits++;const key='fixture-command-'+(++sequence),digest=createHash('sha256').update(JSON.stringify([c.day,c.metric,c.value,c.expected])).digest('hex');
  // The fixture issues a single exact ticket outside the service's HTTP request.
  sql.prepare('INSERT INTO ticket VALUES(?,?,?,?,?,?,?,0)').run(principal.ownerId,c.profileId,c.day,c.metric,key,digest,c.expected);
  const headers={'Content-Type':'application/json','Origin':origin,'X-CSRF-Token':principal.csrf,'Idempotency-Key':key,...(c.expected===null?{'If-None-Match':'*'}:{'If-Match':'"'+c.expected+'"'})};
  const response=await request('/api/v1/health/'+c.profileId+'/manual/'+c.day+'/'+c.metric,{method:'PUT',headers,body:JSON.stringify({value:c.value})});const b=await response.json();if(!response.ok||!b.ok)throw Error('WRITE_HELD');return b.data;
 }};
 const client=()=>createHealthClient(grantWrite,(path,init)=>request(path,init));
 return {client,request,principal,get sql(){return sql},get submits(){return submits},reopen(){sql.close();sql=new DatabaseSync(file)},close(){sql.close();rmSync(dir,{recursive:true,force:true})}};
}
test('manual entry decimal conversion rejects invalid drafts before admission',()=>{
 for(const [metric,input,expected] of [['weightG','81.250',81250],['weightG','0.001',1],['weightG','1000',1000000],['waterMl','0',0],['distanceMm','0.000001',1],['steps','1000000',1000000]])a.equal(parseMeasurement(metric,input),expected);
 for(const [metric,input] of [['weightG','0'],['weightG','1000.001'],['weightG','1.2345'],['weightG','1e2'],['weightG','-1'],['weightG','0x50'],['waterMl','1.1'],['waterMl','100001'],['steps',''],['steps','+1'],['distanceMm','1000.000001']])a.equal(parseMeasurement(metric,input),null);
});
test('actual manual client -> HTTP handler -> transaction adapter -> SQLite -> readback and trends',async()=>{
 const f=fixture();try{let c=f.client();const signal=new AbortController().signal;const first=await c.read('profile-a',7,signal);a.equal(first.days.at(-1).metrics.weightG,null);
  a.equal(await c.writeStatus(),'ready');
  for(const [metric,value] of [['weightG',parseMeasurement('weightG','81.25')],['waterMl',parseMeasurement('waterMl','0')],['supplement',false]])a.equal((await c.record('profile-a',today,metric,value,null)).revision,1);
  a.equal((await c.record('profile-a',today,'waterMl',parseMeasurement('waterMl','1750'),1)).revision,2);
  a.equal((await c.record('profile-b',today,'weightG',parseMeasurement('weightG','64'),null)).revision,1);
  f.reopen();c=f.client();const report=await c.read('profile-a',7,signal),other=await c.read('profile-b',30,signal);
  const latest=report.days.at(-1),series=hydrationAndSupplement(report);a.equal(latest.metrics.weightG.value,81250);a.equal(latest.bmi,25.1);a.equal(latest.metrics.waterMl.value,1750);a.equal(latest.metrics.waterMl.revision,2);a.equal(latest.metrics.supplement.value,false);a.equal(report.weightChangeG,-750);a.equal(report.averageWaterMl,1475);a.equal(report.supplementCompleted,1);a.equal(report.coverage.supplement,2);a.equal(series.at(-2).waterMl,null);a.equal(series.at(-2).supplement,null);a.equal(series.at(-1).supplement,false);a.equal(other.days.at(-1).bmi,25);a.equal(other.days.at(-1).metrics.waterMl,null);a.equal(other.days.at(-1).metrics.supplement,null);a.equal(f.sql.prepare('SELECT revision FROM epoch').get().revision,5);a.equal(f.sql.prepare('SELECT count(*) n FROM health_receipt').get().n,5);a.equal(f.submits,5);
  console.log('OBSERVED synthetic A: 81.25 kg, BMI 25.1, 1750 mL, supplement not completed, 7-day weight change -0.75 kg, average water 1475 mL, supplement 1/2 recorded; synthetic B: 64 kg, BMI 25.0, water and supplement unavailable. 5 durable receipts.');
 }finally{f.close()}
});
test('missing scope, invalid HTTP entry and read-only client cannot write',async()=>{const f=fixture();try{const c=f.client(),signal=new AbortController().signal;await a.rejects(c.read('unknown',7,signal));const denied=await f.request('/api/v1/health/profile-a/summary?days=7',{},null);a.equal(denied.status,401);const readOnly=createHealthClient(null,(path,init)=>f.request(path,init));a.equal(await readOnly.writeStatus(),'unavailable');await a.rejects(readOnly.record('profile-a',today,'weightG',80000,null));const bad=await f.request('/api/v1/health/profile-a/manual/'+today+'/waterMl',{method:'PUT',headers:{'Content-Type':'application/json','Origin':origin,'X-CSRF-Token':'fixture-csrf','Idempotency-Key':'invalid-fixture','If-None-Match':'*'},body:'{"value":100001}'});a.equal(bad.status,400);a.equal(f.sql.prepare('SELECT count(*) n FROM health_receipt').get().n,0);a.equal(f.submits,0)}finally{f.close()}});
