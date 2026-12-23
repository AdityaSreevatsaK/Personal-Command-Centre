// Real SQLite file-backed SQL reader and effect descriptors. Guard is test-only.
const {test}=require('node:test');const a=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');const {mkdtempSync,readFileSync,rmSync}=require('node:fs');const {tmpdir}=require('node:os');const {join}=require('node:path');
const {createGatewayStorage,gatewayEffectStatement}=require('../.build/apps/api/src/modules/gateway/storage');
const {bindingIdentity}=require('../.build/apps/api/src/modules/gateway/primary-read');
const {createGatewayTransport}=require('../.build/apps/web/src/modules/gateway/transport');
const S=Object.freeze({ownerId:'owner-a',viewKey:'view-a',authorityEpoch:1,visibility:'approved'});
const schema=readFileSync(join(__dirname,'../packages/testing/fixtures/gateway-directory.sql'),'utf8');
const cat={kind:'createCategory',label:'Reference',order:1};
const cap=(key,command,allocatedId=null,scope=S)=>({scope,recipientScope:'recipient-a',recoveryEpoch:1,configRevision:1,attemptKey:key,commandDigest:'a'.repeat(64),command,allocatedId});
const emptyProjection=(scope=S)=>({scope,complete:true,categories:[],links:[]});
function harness(){const folder=mkdtempSync(join(tmpdir(),'gateway-'));const file=join(folder,'db.sqlite');let sql=new DatabaseSync(file);sql.exec('PRAGMA foreign_keys=ON;'+schema);let current=S,admission='clear',calls=0,throwAfter=false;const outcomes=new Map();
 // Isolated fixture-only canonical authority and retention. NOT production approval.
 const now=Date.now(),expiresAtMs=now+600000,scopeExpiresAtMs=expiresAtMs-1000;
 sql.exec("CREATE TABLE auth_session(owner,session_id,issuer,subject,epoch,expires_at,revoked,issued_at);CREATE TABLE auth_owner_authority(owner,issuer,subject,epoch,active,reconciled);CREATE TABLE app_owner_scope(owner,recipient,authority_epoch,recovery_epoch,config_revision,enabled,reconciled);CREATE TABLE tx_retention(source_key,owner,recipient,recovery_epoch,allowed);");
 sql.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?)').run('owner-a','session-a','issuer','subject',1,expiresAtMs,0,now-1000);
 sql.exec("INSERT INTO auth_owner_authority VALUES('owner-a','issuer','subject',1,1,1);INSERT INTO app_owner_scope VALUES('owner-a','recipient-a',1,1,1,1,1);CREATE TRIGGER fixture_retention AFTER INSERT ON gateway_directory_rows BEGIN INSERT INTO tx_retention VALUES(json_array(NEW.owner_id,'gateway-'||NEW.kind,NEW.id),NEW.owner_id,'recipient-a',1,1); END;");
 const binding=()=>({principal:{kind:'owner',ownerId:current.ownerId,sessionId:'session-a',issuer:'issuer',subject:'subject',expiresAtMs,revoked:false},recipientScope:'recipient-a',authorityEpoch:current.authorityEpoch,recoveryEpoch:1,configRevision:1,requestNowMs:now,scopeExpiresAtMs,viewKey:current.viewKey});
 const db={prepare(query){return {bind(...params){return {all:async()=>({results:sql.prepare(query).all(...params)})}}}}};
 const guard={admission:async()=>admission,commit:async(plan)=>{calls++;const effect=gatewayEffectStatement(plan);sql.exec('BEGIN IMMEDIATE');try{if(effect)a.equal(sql.prepare(effect.sql).run(...effect.bindings).changes,1);sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}
  const receipt={attemptKey:plan.capture.attemptKey,outcome:'committed'};outcomes.set(receipt.attemptKey,receipt);if(throwAfter)throw Error('lost response');return receipt;},reconcile:async(scope,key)=>outcomes.get(key)??{attemptKey:key,outcome:'unresolved'}};
 // Controlled independent port for tests only; no actual authority claim.
 const retention={verify:async(b,targets)=>({bindingKey:bindingIdentity(b),targets,allowed:true,observedAtMs:Date.now(),validUntilMs:b.scopeExpiresAtMs})};
 const service=createGatewayStorage(db,{current:async()=>binding()},guard,Date.now,retention);
 return {service,guard,db,sql:()=>sql,calls:()=>calls,scope:s=>current=s,admission:v=>admission=v,lose:()=>throwAfter=true,reopen:()=>{sql.close();sql=new DatabaseSync(file);sql.exec('PRAGMA foreign_keys=ON');},close:()=>{sql.close();rmSync(folder,{recursive:true,force:true});}};
}
test('file-backed gateway SQL CRUD, reopen, no-op and exact revision planning',async()=>{const h=harness();try{
 const p=await h.service.plan(cap('one',cat,'cat1'));a.equal(p.ok,true);a.equal(p.plan.effect.kind,'insert');a.ok(Object.isFrozen(p.plan.before));a.ok(Object.isFrozen(p.plan.capture.command));
 a.equal((await h.service.submit(cap('one',cat,'cat1'))).outcome,'committed');
 const link={kind:'createLink',categoryId:'cat1',label:'Example',url:'https://EXAMPLE.invalid/',order:2};a.equal((await h.service.submit(cap('two',link,'link1'))).outcome,'committed');h.reopen();
 const read=await h.service.read();a.equal(read.projection.categories.length,1);a.equal(read.projection.links[0].url,'https://example.invalid/');
 a.deepEqual(await h.service.plan(cap('three',{kind:'deleteCategory',id:'cat1',revision:1})),{ok:false,code:'CONFLICT'});
 const edit={kind:'editLink',id:'link1',revision:1,categoryId:'cat1',label:'Updated',url:'https://example.invalid/',order:3};a.equal((await h.service.submit(cap('four',edit))).outcome,'committed');
 a.deepEqual(await h.service.plan(cap('five',{kind:'deleteLink',id:'link1',revision:1})),{ok:false,code:'PRECONDITION_FAILED'});
 const noop=await h.service.plan(cap('six',{...edit,revision:2}));a.equal(noop.plan.effect.kind,'noop');a.equal(gatewayEffectStatement(noop.plan),null);
 a.equal((await h.service.submit(cap('seven',{kind:'deleteLink',id:'link1',revision:2}))).outcome,'committed');a.equal((await h.service.submit(cap('eight',{kind:'deleteCategory',id:'cat1',revision:1}))).outcome,'committed');
 h.reopen();a.deepEqual((await h.service.read()).projection,emptyProjection());a.equal(h.calls(),5);
 }finally{h.close();}});
test('owner isolation, hidden row, noncanonical URL and oversized owner snapshot fail closed',async()=>{const h=harness();try{
 const insert=h.sql().prepare('INSERT INTO gateway_directory_rows VALUES(?,?,?,?,?,?,?,?,?)');insert.run('other','other-cat','category','approved','Other',1,1,null,null);
 a.deepEqual((await h.service.read()).projection,emptyProjection());insert.run('owner-a','cat1','category','blocked','Hidden',1,1,null,null);a.equal(await h.service.read(),null);
 h.sql().prepare('UPDATE gateway_directory_rows SET visibility=? WHERE owner_id=?').run('approved','owner-a');insert.run('owner-a','link1','link','approved','Link',1,1,'cat1','https://EXAMPLE.invalid/');a.equal(await h.service.read(),null);
 h.sql().prepare('DELETE FROM gateway_directory_rows WHERE id=?').run('link1');for(let i=0;i<330;i++)insert.run('owner-a','link'+i,'link','approved','L',1,1,'cat1','https://example.invalid/');a.equal(await h.service.read(),null);
 a.equal((await h.service.submit(cap('blocked',cat,'cat2'))).outcome,'unresolved');a.equal(h.calls(),0);
 }finally{h.close();}});
test('guard-only effects, lost response and exact reconciliation; failed plan never manufactures finality',async()=>{const h=harness();try{
 h.lose();a.deepEqual(await h.service.submit(cap('lost',cat,'cat1')),{attemptKey:'lost',outcome:'unresolved'});a.equal(h.calls(),1);a.equal((await h.service.read()).projection.categories.length,1);
 h.admission('blocked');const result=await h.service.reconcile('lost');a.equal(result.outcome,'committed');a.equal(result.snapshot.writeAdmission,'blocked');
 a.deepEqual(await h.service.reconcile('missing'),{attemptKey:'missing',outcome:'unresolved'});a.deepEqual(await h.service.submit(cap('bad',{kind:'createCategory',label:'',order:1},'cat2')),{attemptKey:'bad',outcome:'unresolved'});a.equal(h.calls(),1);
 h.scope({...S,viewKey:'view-b'});a.deepEqual(await h.service.submit(cap('old',cat,'cat2')),{attemptKey:'old',outcome:'unresolved'});a.equal(h.calls(),1);
 }finally{h.close();}});
test('fixed row CAS rejects changed preimage; complete pre/post image available for core guard',async()=>{const h=harness();try{await h.service.submit(cap('one',cat,'cat1'));
 const p=await h.service.plan(cap('two',{kind:'editCategory',id:'cat1',revision:1,label:'New',order:2}));a.equal(p.ok,true);a.equal(p.plan.before[0].label,'Reference');a.equal(p.plan.after[0].label,'New');
 h.sql().prepare('UPDATE gateway_directory_rows SET label=? WHERE owner_id=? AND id=?').run('Concurrent','owner-a','cat1');const effect=gatewayEffectStatement(p.plan);a.equal(h.sql().prepare(effect.sql).run(...effect.bindings).changes,0);
 a.equal((await h.service.read()).projection.categories[0].label,'Concurrent');
 }finally{h.close();}});
const snapshot={scope:S,projection:emptyProjection(),writeAdmission:'clear'};
const envelope=data=>Response.json({ok:true,data});
test('gateway transport uses exact same-origin methods, CSRF, attempt and revision headers; no owner fields',async()=>{
 let current=S,invalidated=false;const calls=[];const binding={currentScope:()=>current,subscribeScope:()=>()=>{},verifyCurrent:async()=>true,csrfFor:()=> 'csrf-token',invalidate:()=>{invalidated=true;current=null;}};
 const transport=async(path,init)=>{calls.push({path,init});a.equal(init.credentials,'same-origin');a.equal(init.cache,'no-store');a.equal(init.redirect,'error');if(path==='/api/v1/launcher/getApplicationDirectory')return envelope(snapshot);
  const key=init.headers.get('Idempotency-Key')??JSON.parse(init.body).attemptKey;return envelope({attemptKey:key,outcome:'committed',snapshot});};
 const client=createGatewayTransport(binding,transport),signal=new AbortController().signal;
 a.deepEqual(await client.read(signal),snapshot);a.equal((await client.submit('one',cat,signal)).outcome,'committed');a.equal(calls[1].path,'/api/v1/launcher/categories');a.equal(calls[1].init.method,'POST');a.equal(calls[1].init.headers.get('X-CSRF-Token'),'csrf-token');a.equal(calls[1].init.headers.get('Idempotency-Key'),'one');a.deepEqual(JSON.parse(calls[1].init.body),{label:'Reference',order:1});
 const edit={kind:'editLink',id:'link1',revision:7,categoryId:'cat1',url:'https://example.invalid/',label:'Example',order:2};await client.submit('two',edit,signal);a.equal(calls[2].path,'/api/v1/launcher/links/link1');a.equal(calls[2].init.method,'PATCH');a.equal(calls[2].init.headers.get('If-Match'),'"7"');
 await client.submit('three',{kind:'deleteLink',id:'link1',revision:8},signal);a.equal(calls[3].init.method,'DELETE');a.equal(calls[3].init.body,undefined);
 await client.reconcile('one',signal);a.equal(calls[4].path,'/api/v1/launcher/reconcile');a.deepEqual(JSON.parse(calls[4].init.body),{attemptKey:'one'});a.equal(calls[4].init.headers.get('Idempotency-Key'),null);a.equal(invalidated,false);
});
test('transport wrong receipt, invalid scope and auth loss are unresolved, never retried',async()=>{
 let current=S,calls=0,mode='wrong',invalidated=0;const binding={currentScope:()=>current,subscribeScope:()=>()=>{},verifyCurrent:async()=>true,csrfFor:()=> 'csrf-token',invalidate:()=>{invalidated++;current=null;}};
 const client=createGatewayTransport(binding,async()=>{calls++;if(mode==='wrong')return envelope({attemptKey:'other',outcome:'committed',snapshot});if(mode==='partial')return envelope({...snapshot,projection:{...snapshot.projection,complete:false}});if(mode==='revoked')return new Response(null,{status:401});current={...S,viewKey:'new'};return envelope({attemptKey:'one',outcome:'committed',snapshot});});const signal=new AbortController().signal;
 a.deepEqual(await client.submit('one',cat,signal),{attemptKey:'one',outcome:'unresolved'});mode='partial';await a.rejects(client.read(signal));mode='change';a.deepEqual(await client.submit('one',cat,signal),{attemptKey:'one',outcome:'unresolved'});
 current=S;mode='revoked';a.deepEqual(await client.reconcile('one',signal),{attemptKey:'one',outcome:'unresolved'});a.equal(invalidated,1);a.equal(calls,4);a.deepEqual(await client.submit('bad/key',cat,signal),{attemptKey:'bad/key',outcome:'unresolved'});a.equal(calls,4);
});
