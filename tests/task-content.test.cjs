// The production write and read path of the owner's planner over SQLite, before
// and after task text sealing is switched on. All data is synthetic.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {deriveOwnerPrincipal}=require('../.build/apps/api/src/security/session-guard');
const {createPrivateRecordBox}=require('../.build/apps/api/src/core/private-records');
const {createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
const owner='fixture-owner',recipient='fixture-recipient',origin='https://fixture.pages.dev',csrf='synthetic-csrf-012345678901234567890123456789';
const sql=n=>fs.readFileSync(path.join(__dirname,'../migrations',n),'utf8');
async function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('PRAGMA foreign_keys=ON');
 for(const n of ['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql'])db.exec(sql('hosted-pilot/'+n));
 const now=Date.now(),expiry=now+600000,authority={ownerId:owner,issuer:'fixture-issuer',subject:'fixture-subject',authorityEpoch:7,active:true},session={...authority,sessionId:'fixture-session',csrf,issuedAtMs:expiry-28800000,expiresAtMs:expiry,revoked:false};
 const principal=deriveOwnerPrincipal(session,authority,null,now);
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,authority.issuer,authority.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',session.sessionId,owner,authority.issuer,authority.subject,7,session.issuedAtMs,expiry,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner,recipient,null,null,7,3,2,0,1,1);
 const D1={prepare:text=>({bind:(...args)=>({text,args})}),async batch(list){db.exec('BEGIN IMMEDIATE');try{const out=list.map(({text,args})=>{const q=db.prepare(text);return /^\s*SELECT/i.test(text)?{success:true,results:q.all(...args)}:{success:true,meta:{changes:Number(q.run(...args).changes)}};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const config={mode:'owner-read-only',origin,ownerId:owner,recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2};
 const policy=parseOwnerPrimaryPolicy(JSON.stringify({...config,mode:'owner-primary-tasks-v1',cursorKeyHex:'12'.repeat(32)}),config),cursor=await ownerPrimaryCursorKey(policy);
 // Slightly in the past: the SQLite clock can trail Date.now by a few milliseconds.
 const clock=()=>Date.now()-50;
 const context=()=>({principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:clock(),scopeExpiresAtMs:expiry});
 const planner=box=>{
  const handler=createOwnerPrimaryProductivity(D1,policy,cursor,async()=>context(),clock,box);
  const call=async(method,target,{body,match,key}={})=>{const r=await (method==='GET'?handler.read:handler.mutate)(new Request(origin+'/api/v1/'+target,{method,headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key??crypto.randomUUID(),...(match?{'If-Match':'"'+match+'"'}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}),context(),'fixture-correlation');return {status:r.status,data:(await r.json()).data};};
  return call;
 };
 const stored=()=>db.prepare('SELECT payload FROM tx_source ORDER BY rowid').all().map(x=>x.payload);
 const attempts=()=>db.prepare('SELECT state,digest FROM tx_attempt ORDER BY rowid').all();
 return {db,planner,stored,attempts,box:await createPrivateRecordBox('ab'.repeat(32))};
}
const task=title=>({title,due:'2027-01-05T10:00:00.000Z',priority:'high',category:'Synthetic category'});
test('task text is plain until the switch, then only ciphertext, and old rows stay until changed',async t=>{
 const f=await fixture(t),call=f.planner(f.box);
 const old=(await call('POST','tasks',{body:task('Earlier synthetic task')})).data;
 const untouched=(await call('POST','tasks',{body:task('Untouched synthetic task')})).data;
 a.match(f.stored()[0],/Earlier synthetic task/,'a key alone changes nothing');
 f.db.exec(sql('optional/0014_task_sealing.sql'));
 const fresh=(await call('POST','tasks',{body:task('Later synthetic task')})).data;
 const goal=(await call('POST','goals',{body:task('Later synthetic goal')})).data;
 a.equal((await call('PATCH','goals/'+goal.id,{match:1,body:{op:'milestone',id:'m1',title:'Synthetic milestone',done:false}})).status,200);
 a.equal((await call('PATCH','tasks/'+old.id,{match:1,body:{op:'complete'}})).status,200);
 const rows=f.stored(),sealed=rows.filter(x=>x.includes('"sealed"'));
 a.equal(sealed.length,3);for(const row of sealed){a.doesNotMatch(row,/synthetic|Synthetic|milestone/);a.match(row,/"due":"2027-01-05T10:00:00.000Z","priority":"high"/);}
 a.match(rows[1],/Untouched synthetic task/,'no automatic conversion');
 const list=(await call('GET','tasks?limit=25')).data.items;
 a.deepEqual(Object.fromEntries(list.map(x=>[x.id,x.title])),{[old.id]:'Earlier synthetic task',[untouched.id]:'Untouched synthetic task',[fresh.id]:'Later synthetic task'});
 a.equal((await call('GET','goals/'+goal.id)).data.milestones[0].title,'Synthetic milestone');
 a.ok(f.attempts().every(x=>x.state==='committed'));
});
test('without the key nothing is written in plain text and no attempt is left open',async t=>{
 const f=await fixture(t),withKey=f.planner(f.box),without=f.planner(null);
 const plain=(await without('POST','tasks',{body:task('Before any key')})).data;a.ok(plain,'the planner works before key and switch');
 f.db.exec(sql('optional/0014_task_sealing.sql'));
 const before=f.attempts().length;
 a.notEqual((await without('POST','tasks',{body:task('Refused')})).status,201);
 a.notEqual((await without('PATCH','tasks/'+plain.id,{match:1,body:{op:'complete'}})).status,200);
 a.equal(f.attempts().length,before,'refused before anything was reserved');a.equal(f.stored().length,1);
 a.equal((await without('GET','tasks?limit=25')).status,200,'older rows stay readable');
 a.equal((await withKey('PATCH','tasks/'+plain.id,{match:1,body:{op:'complete'}})).status,200);
 // A sealed row is unavailable, never shown partly or overwritten, without its key.
 for(const call of [without,f.planner(await createPrivateRecordBox('cd'.repeat(32)))]){
  a.notEqual((await call('GET','tasks?limit=25')).status,200);
  a.notEqual((await call('PATCH','tasks/'+plain.id,{match:2,body:{op:'reopen'}})).status,200);
 }
 a.ok(f.attempts().every(x=>x.state==='committed'));
 f.db.exec('DROP TABLE task_sealing');
 a.equal((await withKey('PATCH','tasks/'+plain.id,{match:2,body:{op:'reopen'}})).status,200);
 a.match(f.stored()[0],/"sealed"/,'a sealed row stays sealed');a.doesNotMatch(f.stored()[0],/Before any key/);
});
