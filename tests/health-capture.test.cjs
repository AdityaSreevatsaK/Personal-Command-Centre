const {test}=require('node:test');
const a=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const {captureManualHealth,commitCapturedManualHealth,handleHealth}=require('../.build/apps/api/src/modules/health/service');
const {createHealthPersistence}=require('../.build/apps/api/src/modules/health/storage');
const origin='https://fixture.invalid',today='2026-12-17',now=Date.parse(today+'T12:00:00.000Z');
const principal={kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',expiresAtMs:now+60000,revoked:false,issuer:'fixture',subject:'fixture',csrf:'fixture-csrf',elevation:null};
const grant={ownerId:principal.ownerId,profileId:'fixture-a',sessionId:principal.sessionId,authorityVersion:1,expiresAtMs:principal.expiresAtMs,today,readAllowed:true,writeAllowed:true};
const hash=(m,v,e)=>createHash('sha256').update(JSON.stringify([today,m,v,e])).digest('hex');
function request(body='{"value":81000}',options={}){
 const {metric='weightG',profile='fixture-a',key='command-a',expected=null,headers={},signal}=options;
 return new Request(origin+'/api/v1/health/'+profile+'/manual/'+today+'/'+metric,{method:'PUT',headers:{'Content-Type':'application/json','Origin':origin,'X-CSRF-Token':principal.csrf,'Idempotency-Key':key,...(expected===null?{'If-None-Match':'*'}:{'If-Match':'"'+expected+'"'}),...headers},body,signal});
}
// Synthetic admission only. Uses the actual published health persistence SQL;
// no production authority, shared ledger, D1 execution or alternative migration.
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'pcc-capture-')),file=join(dir,'fixture.db');let sql=new DatabaseSync(file);
 sql.exec(`CREATE TABLE fixture_authority(owner TEXT,profile TEXT,session TEXT,version INTEGER,allowed INTEGER,epoch INTEGER,PRIMARY KEY(owner,profile));
 CREATE TABLE fixture_ticket(owner TEXT,profile TEXT,day TEXT,metric TEXT,key TEXT,digest TEXT,expected INTEGER,terminal INTEGER,PRIMARY KEY(owner,key));
 CREATE TABLE health_settings(owner_id TEXT,profile_id TEXT,settings_json TEXT,PRIMARY KEY(owner_id,profile_id));
 CREATE TABLE health_observation(owner_id TEXT,profile_id TEXT,local_date TEXT,metric TEXT,value INTEGER,revision INTEGER,source TEXT,observed_at TEXT,imported_at TEXT,PRIMARY KEY(owner_id,profile_id,local_date,metric));
 CREATE TABLE health_receipt(owner_id TEXT,profile_id TEXT,local_date TEXT,metric TEXT,request_key TEXT,digest TEXT,revision INTEGER,PRIMARY KEY(owner_id,profile_id,local_date,metric,request_key));
 CREATE TABLE tx_batch_guard(id INTEGER PRIMARY KEY,ok INTEGER NOT NULL CHECK(ok=1));`);
 sql.prepare('INSERT INTO fixture_authority VALUES(?,?,?,1,1,0)').run(grant.ownerId,grant.profileId,grant.sessionId);
 sql.prepare('INSERT INTO health_settings VALUES(?,?,?)').run(grant.ownerId,grant.profileId,JSON.stringify({heightMm:1800,goals:{steps:null,waterMl:null,startWeightG:null,targetWeightG:null},nativeActivity:Object.fromEntries(['steps','distanceMm'].map(m=>[m,{status:'unavailable',refreshCoverage:'unknown',lastSuccessfulAt:null}]))}));
 const db={prepare(text){return {text,args:[],bind(...args){return {...this,args}}}},async batch(st){sql.exec('BEGIN IMMEDIATE');try{const rows=st.map(s=>{const p=sql.prepare(s.text);if(/^SELECT\s/i.test(s.text))return {success:true,results:p.all(...s.args)};p.run(...s.args);return {success:true,results:[]}});sql.exec('COMMIT');return rows}catch(e){sql.exec('ROLLBACK');throw e}}};
 const admission={async grant(p,id){return sql.prepare('SELECT 1 FROM fixture_authority WHERE owner=? AND profile=? AND session=? AND allowed=1').get(p.ownerId,id,p.sessionId)?{...grant}:null},async prepare(g,mode,i){const row=sql.prepare('SELECT epoch FROM fixture_authority WHERE owner=? AND profile=?').get(g.ownerId,g.profileId);if(!row)return null;
  const pred='EXISTS(SELECT 1 FROM fixture_authority WHERE owner=? AND profile=? AND session=? AND version=? AND allowed=1 AND epoch=?)';const args=[g.ownerId,g.profileId,g.sessionId,g.authorityVersion,row.epoch],before={sql:pred,args};
  if(mode==='read')return {before,execute:{sql:'0',args:[]},replay:{sql:'0',args:[]},after:before,effects:[]};
  const cmd=[g.ownerId,g.profileId,i.day,i.metric,i.key,i.digest,i.expected],match='owner=? AND profile=? AND day=? AND metric=? AND key=? AND digest=? AND expected IS ?';const execute={sql:'EXISTS(SELECT 1 FROM fixture_ticket WHERE '+match+' AND terminal=0)',args:cmd},replay={sql:'EXISTS(SELECT 1 FROM fixture_ticket WHERE '+match+' AND terminal=1)',args:cmd};
  return {before,execute,replay,after:{sql:pred+' AND '+replay.sql,args:[...args.slice(0,-1),row.epoch+1,...cmd]},effects:[db.prepare('INSERT INTO tx_batch_guard(id,ok) VALUES(3,CASE WHEN ('+execute.sql+') THEN 1 ELSE 0 END)').bind(...cmd),db.prepare('UPDATE fixture_authority SET epoch=epoch+1 WHERE owner=? AND profile=? AND epoch=?').bind(g.ownerId,g.profileId,row.epoch),db.prepare('UPDATE fixture_ticket SET terminal=1 WHERE '+match+' AND terminal=0').bind(...cmd),db.prepare('INSERT INTO tx_batch_guard(id,ok) VALUES(4,CASE WHEN ('+replay.sql+') THEN 1 ELSE 0 END)').bind(...cmd)]};
 }};
 const port=createHealthPersistence(db,admission);
 return {port,reserve(i){sql.prepare('INSERT INTO fixture_ticket VALUES(?,?,?,?,?,?,?,0)').run(i.grant.ownerId,i.grant.profileId,i.day,i.metric,i.key,i.digest,i.expected)},reopen(){sql.close();sql=new DatabaseSync(file)},revoke(){sql.exec('UPDATE fixture_authority SET allowed=0')},counts(){return [sql.prepare('SELECT count(*) n FROM health_observation').get().n,sql.prepare('SELECT count(*) n FROM health_receipt').get().n,sql.prepare('SELECT epoch FROM fixture_authority').get().epoch]},close(){sql.close();rmSync(dir,{recursive:true,force:true})}};
}
test('single captured immutable request executes exact admitted planner in actual SQLite storage',async()=>{
 const f=fixture();try{const req=request(),r=await captureManualHealth(req,principal,now,f.port);a.equal(r.ok,true);const c=r.data;
 a.equal(req.bodyUsed,true);a.ok(Object.isFrozen(c)&&Object.isFrozen(c.input)&&Object.isFrozen(c.input.grant));a.equal(c.input.digest,hash('weightG',81000,null));a.equal(c.plan(null).data.value,81000);a.equal(c.plan(null).data.profileId,'fixture-a');a.equal((await captureManualHealth(req,principal,now,f.port)).ok,false);
 f.reserve(c.input);const response=await commitCapturedManualHealth(c,'fixture-correlation',f.port);a.equal(response.status,201);a.equal((await response.json()).data.revision,1);f.reopen();
 // Exact retained committed receipt, not a second effect or new measurement.
 a.equal((await commitCapturedManualHealth(c,'fixture-correlation',f.port)).status,201);a.deepEqual(f.counts(),[1,1,1]);
 const edit=request('{"value":80500}',{key:'command-b',expected:1});f.reserve({...c.input,key:'command-b',expected:1,digest:hash('weightG',80500,1)});a.equal((await handleHealth(edit,principal,now,'fixture-correlation',f.port)).status,200);f.reopen();
 const report=await handleHealth(new Request(origin+'/api/v1/health/fixture-a/summary?days=7'),principal,now,'fixture-correlation',f.port);a.equal(report.status,200);const body=await report.json();a.equal(body.data.days.at(-1).metrics.weightG.value,80500);a.equal(body.data.days.at(-1).metrics.weightG.revision,2);a.equal(body.data.days.at(-1).bmi,24.8);a.deepEqual(f.counts(),[1,2,2]);
 console.log('OBSERVED exact captured 81 kg then edited 80.5 kg/BMI 24.8; two durable receipts/epochs, identical replay no additional effect.');
 }finally{f.close()}
});
test('ambiguous or noncanonical commands cannot obtain a captured planner',async()=>{
 const auth={grant:async()=>({...grant})};for(const body of ['{"value":81000,"value":82000}','{"\\u0076alue":81000}','{"value":81e3}','{"value":81000.0}','{"value":-0}','{"value":81000,"profileId":"fixture-b"}','{"value":1000001}','{"value":0}','{"value":'+ '1'.repeat(257)+'}']){const r=await captureManualHealth(request(body),principal,now,auth);a.equal(r.ok,false);a.equal(r.code,'INVALID_INPUT');}
 a.equal((await captureManualHealth(request('{"value":81000}',{expected:Number.MAX_SAFE_INTEGER}),principal,now,auth)).code,'CONFLICT');
 const ok=await captureManualHealth(request(' { "value" : false } ',{metric:'supplement'}),principal,now,auth);a.equal(ok.ok,true);a.equal(ok.data.input.digest,hash('supplement',false,null));a.equal(ok.data.plan(null).data.value,false);
});
test('captured plan is not admission; absent ticket and revocation deny all effects',async()=>{
 const f=fixture();try{const r=await captureManualHealth(request(),principal,now,f.port);a.equal(r.ok,true);a.equal((await commitCapturedManualHealth(r.data,'fixture-correlation',f.port)).ok,false);a.deepEqual(f.counts(),[0,0,0]);f.reserve(r.data.input);f.revoke();a.equal((await commitCapturedManualHealth(r.data,'fixture-correlation',f.port)).ok,false);a.deepEqual(f.counts(),[0,0,0]);
 }finally{f.close()}
});
test('capture snapshots request and principal before asynchronous grant and denies aborted work',async()=>{
 const p={...principal},g={...grant};let resume;const wait=new Promise(resolve=>{resume=resolve});const req=request();const running=captureManualHealth(req,p,now,{grant:async()=>{await wait;return g}});req.headers.set('Idempotency-Key','changed');p.csrf='changed';resume();const r=await running;a.equal(r.ok,true);g.profileId='changed';a.equal(r.data.input.key,'command-a');a.equal(r.data.plan(null).data.profileId,'fixture-a');
 const abort=new AbortController();let release;const block=new Promise(resolve=>{release=resolve});const pending=captureManualHealth(request('{"value":81000}',{signal:abort.signal}),principal,now,{grant:async()=>{await block;return {...grant}}});abort.abort();release();a.equal((await pending).ok,false);
});
