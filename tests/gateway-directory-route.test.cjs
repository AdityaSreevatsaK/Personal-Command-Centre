// New actual route + existing storage/decoder/domain + file-backed SQLite.
// Synthetic issuer and guard only; never a production authority or new ledger.
const {test}=require('node:test'),a=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os'),{join}=require('node:path');
const {createMountedDirectoryRoute}=require('../.build/apps/api/src/modules/gateway/directory-route');
const {gatewayEffectStatement}=require('../.build/apps/api/src/modules/gateway/storage');
const {bindingIdentity}=require('../.build/apps/api/src/modules/gateway/primary-read');
const origin='https://app.invalid',csrf='s'.repeat(32),owner='owner-a',recipient='recipient-a';
const schema=readFileSync(join(__dirname,'../packages/testing/fixtures/gateway-directory.sql'),'utf8');
function fixture(t){
 const folder=mkdtempSync(join(tmpdir(),'gateway-directory-route-')),file=join(folder,'fixture.sqlite');
 let sql=new DatabaseSync(file);sql.exec('PRAGMA foreign_keys=ON;'+schema);
 t.after(()=>{sql.close();rmSync(folder,{recursive:true,force:true});});
 const now=Date.now(),expiresAtMs=now+600000,scopeExpiresAtMs=expiresAtMs-1000;
 const context={principal:{kind:'owner',ownerId:owner,sessionId:'session-a',issuer:'issuer',subject:'subject',expiresAtMs,revoked:false,csrf,elevation:null},recipientScope:recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs};
 sql.exec('CREATE TABLE auth_session(owner,session_id,issuer,subject,epoch,expires_at,revoked,issued_at);CREATE TABLE auth_owner_authority(owner,issuer,subject,epoch,active,reconciled);CREATE TABLE app_owner_scope(owner,recipient,authority_epoch,recovery_epoch,config_revision,enabled,reconciled);CREATE TABLE tx_retention(source_key,owner,recipient,recovery_epoch,allowed);CREATE TABLE fixture_receipt(attempt_key TEXT PRIMARY KEY);');
 sql.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?)').run(owner,'session-a','issuer','subject',1,expiresAtMs,0,now-1000);
 sql.exec("INSERT INTO auth_owner_authority VALUES('owner-a','issuer','subject',1,1,1);INSERT INTO app_owner_scope VALUES('owner-a','recipient-a',1,1,1,1,1);CREATE TRIGGER fixture_retention AFTER INSERT ON gateway_directory_rows BEGIN INSERT INTO tx_retention VALUES(json_array(NEW.owner_id,'gateway-'||NEW.kind,NEW.id),NEW.owner_id,'recipient-a',1,1); END;CREATE TRIGGER fixture_retirement AFTER DELETE ON gateway_directory_rows BEGIN DELETE FROM tx_retention WHERE source_key=json_array(OLD.owner_id,'gateway-'||OLD.kind,OLD.id);END;");
 const db={prepare(query){return {bind(...args){return {all:async()=>({results:sql.prepare(query).all(...args)})}}}}};
 let view='view-a',active=true,admission='clear',prepared=0,committed=0,reconciled=0,lose=false,afterPrepare=()=>{};
 // Independently declared test inventory, never generated from the primary SELECT.
 const inventory=new Map();
 const targets=()=>[...inventory].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([id,v])=>({sourceKey:JSON.stringify([owner,'gateway-'+v.kind,id]),revision:v.revision}));
 const read={db,viewKey:async()=>view,retention:{verify:async(b,actual)=>JSON.stringify(actual)===JSON.stringify(targets())?{bindingKey:bindingIdentity(b),targets:targets(),allowed:true,observedAtMs:Date.now(),validUntilMs:b.scopeExpiresAtMs}:null}};
 const write={db,prepare:async(_b,k,command)=>{prepared++;afterPrepare();return {commandDigest:'a'.repeat(64),allocatedId:command.kind.startsWith('create')?(command.kind==='createCategory'?'cat1':'link1'):null};},
 guard:(_b,current,signal,deadline)=>({admission:async()=>admission,commit:async(plan)=>{
  if(signal.aborted||Date.now()>=deadline||!await current())return {attemptKey:plan.capture.attemptKey,outcome:'unresolved'};
  const key=plan.capture.attemptKey;committed++;
  const effect=gatewayEffectStatement(plan);sql.exec('BEGIN IMMEDIATE');try{
   if(effect)a.equal(sql.prepare(effect.sql).run(...effect.bindings).changes,1);
   sql.prepare('INSERT INTO fixture_receipt VALUES(?)').run(key);sql.exec('COMMIT');
  }catch(e){sql.exec('ROLLBACK');throw e;}
  if(plan.effect.after)inventory.set(plan.effect.after.id,{kind:plan.effect.after.kind,revision:plan.effect.after.revision});
  else if(plan.effect.before)inventory.delete(plan.effect.before.id);
  if(lose){lose=false;throw Error('synthetic lost response');}
  return {attemptKey:key,outcome:'committed'};
 },reconcile:async(_b,k)=>{reconciled++;return {attemptKey:k,outcome:sql.prepare('SELECT 1 FROM fixture_receipt WHERE attempt_key=?').get(k)?'committed':'unresolved'};}})};
 const route=createMountedDirectoryRoute(read,write,async()=>active?context:null,origin);
 const call=async(path,method='GET',body,key,revision,token=csrf)=>{
  const headers={};if(method!=='GET'){headers.Origin=origin;headers['X-CSRF-Token']=token;}
  if(body!==undefined)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;if(revision!==undefined)headers['If-Match']='"'+revision+'"';
  const r=await route(new Request(origin+'/api/v1/launcher/'+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{})}),context,'synthetic-correlation');
  return {status:r.status,body:await r.json()};
 };
 return {call,counts:()=>[prepared,committed,reconciled],lose:()=>{lose=true;},block:()=>{admission='blocked';},change:()=>{afterPrepare=()=>{view='view-b';};},revoke:()=>{afterPrepare=()=>{active=false;};},reopen:()=>{sql.close();sql=new DatabaseSync(file);sql.exec('PRAGMA foreign_keys=ON');}};
}
test('mounted directory create edit delete and persistent readback through actual storage',async t=>{
 const h=fixture(t);const send=async(...args)=>{const r=await h.call(...args);a.equal(r.status,200);a.equal(r.body.data.outcome,'committed');return r.body.data.snapshot;};
 a.equal((await h.call('directory')).body.data.projection.categories.length,0);
 await send('categories','POST',{label:'Reference',order:1},'create-category');
 await send('links','POST',{label:'Example',url:'https://example.invalid/',order:2,categoryId:'cat1'},'create-link');
 h.reopen();a.equal((await h.call('directory')).body.data.projection.links[0].revision,1);
 await send('categories/cat1','PATCH',{label:'Updated category',order:1},'edit-category',1);
 await send('links/link1','PATCH',{label:'Updated link',url:'https://example.invalid/',order:3,categoryId:'cat1'},'edit-link',1);
 const stale=await h.call('links/link1','DELETE',undefined,'stale-delete',1);a.equal(stale.body.data.outcome,'unresolved');a.equal(h.counts()[1],4);
 await send('links/link1','DELETE',undefined,'delete-link',2);
 await send('categories/cat1','DELETE',undefined,'delete-category',2);
 h.reopen();const result=(await h.call('directory')).body.data.projection;a.deepEqual(result.categories,[]);a.deepEqual(result.links,[]);a.equal(h.counts()[1],6);
});
test('lost reply original-key recovery, no replay, blocked admission',async t=>{
 const h=fixture(t);h.lose();const result=await h.call('categories','POST',{label:'Reference',order:1},'original');a.equal(result.body.data.outcome,'unresolved');h.reopen();h.block();
 a.equal((await h.call('categories','POST',{label:'Other',order:1},'other')).body.data.outcome,'unresolved');
 a.equal((await h.call('reconcile','POST',{attemptKey:'wrong'})).body.data.outcome,'unresolved');
 const terminal=await h.call('reconcile','POST',{attemptKey:'original'});a.equal(terminal.body.data.outcome,'committed');a.equal(terminal.body.data.snapshot.projection.categories.length,1);a.deepEqual(h.counts(),[1,1,2]);
});
test('wrong CSRF and changed view or revoked session never commit',async t=>{
 const h=fixture(t);a.equal((await h.call('categories','POST',{label:'Reference',order:1},'bad',undefined,'bad')).status,403);a.deepEqual(h.counts(),[0,0,0]);
 h.change();const result=await h.call('categories','POST',{label:'Reference',order:1},'view-changed');a.equal(result.body.data.outcome,'unresolved');a.deepEqual(h.counts(),[1,0,0]);
 const other=fixture(t);other.revoke();await other.call('categories','POST',{label:'Reference',order:1},'revoked');a.deepEqual(other.counts(),[1,0,0]);
});
