// Focused acceptance of the published health read service through the real SQL adapter.
// SQLite is local test infrastructure, not D1. No production consent or ingest authority.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHealthPersistence}=require('../.build/apps/api/src/modules/health/storage.js');
const {handleHealth}=require('../.build/apps/api/src/modules/health/service.js');
const {windowFor}=require('../.build/apps/api/src/modules/health/domain.js');
const origin='https://example.invalid',ownerId='owner-a',profileId='profile-a',sessionId='session-a';
const today='2026-12-15',iso='2026-12-15T12:00:00.000Z',now=Date.parse(iso),expiry=now+60000;
const principal={kind:'owner',ownerId,sessionId,expiresAtMs:expiry,revoked:false,issuer:'fixture',subject:'fixture',csrf:'fixture-token',elevation:null};
const settings={heightMm:null,goals:{steps:null,waterMl:null,startWeightG:null,targetWeightG:null},nativeActivity:{steps:{status:'stale',refreshCoverage:'partial',lastSuccessfulAt:iso},distanceMm:{status:'fresh',refreshCoverage:'complete',lastSuccessfulAt:iso}}};
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(`CREATE TABLE health_settings(owner_id TEXT,profile_id TEXT,settings_json TEXT,PRIMARY KEY(owner_id,profile_id));
 CREATE TABLE health_observation(owner_id TEXT,profile_id TEXT,local_date TEXT,metric TEXT,value INTEGER,revision INTEGER,source TEXT,observed_at TEXT,imported_at TEXT,PRIMARY KEY(owner_id,profile_id,local_date,metric));
 CREATE TABLE fixture_health_authority(owner_id TEXT,profile_id TEXT,session_id TEXT,version INTEGER,allowed INTEGER,retained INTEGER,expires_at INTEGER,PRIMARY KEY(owner_id,profile_id));`);
 for(const [o,p] of [[ownerId,profileId],[ownerId,'profile-b'],['owner-b',profileId]]){
  sql.prepare('INSERT INTO health_settings VALUES(?,?,?)').run(o,p,JSON.stringify(settings));
  sql.prepare('INSERT INTO fixture_health_authority VALUES(?,?,?,1,1,1,?)').run(o,p,sessionId,expiry);
 }
 // Independent synthetic admission state is NOT derived from the selected rows or restored SQL mirror.
 let independentRetention=true,hook=null,grantOverride={},dbNow=now,batches=0;
 const db={prepare(text){return {text,args:[],bind(...args){return {...this,args}}}},async batch(statements){batches++;if(hook){const h=hook;hook=null;h();}sql.exec('BEGIN');try{const result=statements.map(s=>({success:true,results:sql.prepare(s.text).all(...s.args)}));sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const admission={async grant(p,id){return {...{ownerId:p.ownerId,profileId:id,sessionId:p.sessionId,authorityVersion:1,expiresAtMs:expiry,today,readAllowed:true,writeAllowed:false},...grantOverride};},async prepare(g,mode){if(mode!=='read'||!independentRetention)return null;const before={sql:'EXISTS(SELECT 1 FROM fixture_health_authority WHERE owner_id=? AND profile_id=? AND session_id=? AND version=? AND allowed=1 AND retained=1 AND expires_at=? AND expires_at>?)',args:[g.ownerId,g.profileId,g.sessionId,g.authorityVersion,g.expiresAtMs,dbNow]};return {before,after:before,execute:{sql:'0',args:[]},replay:{sql:'0',args:[]},effects:[]};}};
 const port=createHealthPersistence(db,admission);
 const seed=(d,m,v,s='manual',o=ownerId,p=profileId)=>sql.prepare('INSERT INTO health_observation VALUES(?,?,?,?,?,1,?,?,?)').run(o,p,d,m,v,s,iso,iso);
 const req=(p=profileId,days=7,actor=principal)=>handleHealth(new Request(origin+'/api/v1/health/'+p+'/summary?days='+days),actor,now,'test-correlation',port);
 return {sql,port,seed,req,hook:h=>hook=h,denyRetention:()=>independentRetention=false,override:v=>grantOverride=v,expire:()=>dbNow=expiry,batches:()=>batches};
}
async function ok(r){assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store');const b=await r.json();assert.equal(b.ok,true);return b.data;}
async function denied(r,status){assert.equal(r.status,status);const b=await r.json();assert.equal(b.ok,false);assert.equal(Object.hasOwn(b,'data'),false);}
test('real SQL read: half-open local day window, mm preserved, native freshness, zero distinct from missing, foreign rows excluded',async t=>{
 const f=fixture(t);f.seed('2026-12-08','distanceMm',999999999,'native');f.seed('2026-12-09','distanceMm',1250000,'native');f.seed(today,'distanceMm',0,'native');f.seed(today,'steps',0,'native');f.seed(today,'supplement',0);f.seed('2026-12-16','distanceMm',888888888,'native');f.seed(today,'distanceMm',777777777,'native',ownerId,'profile-b');f.seed(today,'distanceMm',666666666,'native','owner-b',profileId);
 const w=await ok(await f.req());assert.deepEqual(w.window,{from:'2026-12-09',to:'2026-12-16',days:7});assert.equal(w.totalDistanceMm,1250000);assert.equal(w.totalDistanceMm/1000000,1.25);assert.equal(w.averageSteps,0);assert.equal(w.supplementCompleted,0);assert.equal(w.coverage.distanceMm,2);assert.equal(w.coverage.steps,1);assert.equal(w.coverage.supplement,1);assert.equal(w.coverage.waterMl,0);assert.equal(w.averageWaterMl,null);assert.equal(w.days[1].metrics.steps,null);assert.equal(w.days.at(-1).metrics.steps.value,0);assert.equal(w.days.at(-1).metrics.supplement.value,false);assert.equal(w.settings.nativeActivity.steps.status,'stale');assert.equal(w.settings.nativeActivity.distanceMm.status,'fresh');assert.equal(Object.hasOwn(w.days.at(-1).metrics.distanceMm,'ownerId'),false);assert.equal(Object.hasOwn(w.days.at(-1).metrics.distanceMm,'profileId'),false);
 const month=await ok(await f.req(profileId,30));assert.equal(month.totalDistanceMm,1001249999);assert.equal(month.coverage.distanceMm,3);
});
test('consent, retention and version changes after grant but before SQL selection deny without payload',async t=>{
 const f=fixture(t);f.seed(today,'waterMl',250);for(const change of ['allowed=0','retained=0','version=2']){
  f.sql.exec('UPDATE fixture_health_authority SET allowed=1,retained=1,version=1');f.hook(()=>f.sql.exec('UPDATE fixture_health_authority SET '+change+' WHERE owner_id=\'owner-a\' AND profile_id=\'profile-a\''));await denied(await f.req(),403);
 }
 f.sql.exec('UPDATE fixture_health_authority SET allowed=1,retained=1,version=1');assert.equal((await ok(await f.req())).averageWaterMl,250);
});
test('independent retention denial is not overridden by restored permissive primary mirror',async t=>{
 const f=fixture(t);f.seed(today,'waterMl',250);assert.equal((await ok(await f.req())).averageWaterMl,250);f.denyRetention();f.sql.exec('UPDATE fixture_health_authority SET allowed=1,retained=1,version=1');const before=f.batches();await denied(await f.req(),403);assert.equal(f.batches(),before);
});
test('mismatched profile/session/owner grant and expired or revoked principal fail before SQL',async t=>{
 const f=fixture(t);f.seed(today,'waterMl',250);for(const override of [{profileId:'profile-b'},{ownerId:'owner-b'},{sessionId:'foreign-session'}]){f.override(override);await denied(await f.req(),404);}
 f.override({expiresAtMs:now});await denied(await f.req(),403);f.override({});await denied(await f.req(profileId,7,{...principal,revoked:true}),401);await denied(await f.req(profileId,7,{...principal,expiresAtMs:now}),401);assert.equal(f.batches(),0);
});
test('expiry at storage admission boundary blocks selected rows even while request principal is current',async t=>{
 const f=fixture(t);f.seed(today,'waterMl',250);f.expire();await denied(await f.req(),403);assert.equal(f.batches(),1);
});
test('bad persisted native metric or incomplete fresh activity fails closed; 1900 date floor retained',async t=>{
 const f=fixture(t);f.seed(today,'weightG',70000,'native');await denied(await f.req(),503);f.sql.exec('DELETE FROM health_observation');f.seed(today,'distanceMm',1000001,'native');f.sql.prepare('UPDATE health_settings SET settings_json=? WHERE owner_id=? AND profile_id=?').run(JSON.stringify({...settings,nativeActivity:{...settings.nativeActivity,distanceMm:{status:'fresh',refreshCoverage:'partial',lastSuccessfulAt:iso}}}),ownerId,profileId);await denied(await f.req(),503);assert.throws(()=>windowFor('1899-12-31',7));assert.deepEqual(windowFor('1900-01-07',7),{from:'1900-01-01',to:'1900-01-08',days:7});
});
