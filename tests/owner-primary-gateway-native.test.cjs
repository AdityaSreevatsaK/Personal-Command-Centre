// Native local D1 batch atomicity of the exact Gateway migration. No remote resource.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {Miniflare,convertV4MiniflareOptions}=require('node:module').createRequire(path.join(__dirname,'../node_modules/wrangler/package.json'))('miniflare');
const root=path.join(__dirname,'../migrations/hosted-pilot'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
const names=['0001_auth.sql','0002_scope_preferences.sql','0003_mvp_read_storage.sql','0004_mvp_write_storage.sql','0005_mvp_intelligence_review.sql','0006_mvp_briefing_acquisition.sql','0007_mvp_public_news_cache.sql','0008_mvp_public_news_expansion.sql'];
function statements(sql){
 // The exact reviewed 0009 file starts every statement at column zero.
 // Trigger body stays one statement; no arbitrary SQL parser or remote input.
 const out=[];let current='';
 for(const line of sql.split('\n')){if(!line.trim()||line.startsWith('--'))continue;
  if(/^(?:INSERT INTO|CREATE TABLE|CREATE (?:UNIQUE )?INDEX|CREATE TRIGGER|DROP TABLE|ALTER TABLE|DELETE FROM) /.test(line)){if(current){a.ok(current.trimEnd().endsWith(';'));out.push(current);}current=line;}
  else{a.ok(current);current+='\n'+line;}
 }
 if(current){a.ok(current.trimEnd().endsWith(';'));out.push(current);}a.ok(out.length>40&&out.length<100);return out;
}
test('native D1 Gateway migration denies active authority, rolls back a failed batch and retains exact task receipts',async t=>{
 const opts=convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2025-12-01',d1Databases:{DB:'00000000-0000-4000-8000-000000000009'}});
 const mf=new Miniflare({...opts,enableDevRegistry:false});t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
 const run=async(sql,...args)=>{const r=await db.prepare(sql).bind(...args).run();a.equal(r.success,true);return r;};
 const catalog=new DatabaseSync(':memory:');try{for(const n of names)catalog.exec(read(n));for(const row of catalog.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all())await run(row.sql);}finally{catalog.close();}
 const origin='https://fixture.pages.dev',owner='fixture-owner',recipient='fixture-recipient',issuer='https://huggingface.co',subject='fixture-subject',sessionId='fixture-session',csrf='s'.repeat(32),now=Date.now(),expiry=now+600000;
 await run('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)',owner,issuer,subject,1,1,1);
 await run('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)','fixture-token-hash',sessionId,owner,issuer,subject,1,expiry-28800000,expiry,'fixture-sealed-csrf',0);
 await run('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)',owner,recipient,1,1,1,1,1);
 await run('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)',owner,recipient,null,null,1,1,1,0,1,1);
 const {createOwnerPrimaryProductivity,parseOwnerPrimaryPolicy,ownerPrimaryCursorKey}=require('../.build/apps/api/src/core/owner-primary-productivity');
 const cfg={mode:'owner-read-only',origin,ownerId:owner,recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1};
 const policy=parseOwnerPrimaryPolicy(JSON.stringify({...cfg,mode:'owner-primary-tasks-v1',cursorKeyHex:'ab'.repeat(32)}),cfg);a.ok(policy);
 const context=()=>({principal:{kind:'owner',ownerId:owner,sessionId,issuer,subject,expiresAtMs:expiry,revoked:false,csrf,elevation:null},recipientScope:recipient,authorityEpoch:1,recoveryEpoch:1,configRevision:1,requestNowMs:Date.now(),scopeExpiresAtMs:expiry});
 const cursor=await ownerPrimaryCursorKey(policy),port=createOwnerPrimaryProductivity(db,policy,cursor,async()=>context(),Date.now);
 const created=await port.mutate(new Request(origin+'/api/v1/tasks',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':'fixture-task','Content-Type':'application/json'},body:JSON.stringify({title:'Retained synthetic task',due:null,priority:'normal',category:null})}),context(),'fixture');a.equal(created.status,201);const item=(await created.json()).data;
 const tables=['tx_source','tx_attempt','tx_retention','tx_receipt','tx_event','tx_outbox'];
 const snapshot=async()=>Promise.all(tables.map(async k=>(await db.prepare('SELECT * FROM '+k+' ORDER BY rowid').all()).results));
 const before=await snapshot(),schema=async()=>(await db.prepare("SELECT name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all()).results,oldSchema=await schema();
 const sql=statements(read('0009_mvp_gateway_primary.sql')),batch=extra=>db.batch([...sql,...extra].map(s=>db.prepare(s)));
 await a.rejects(batch([]));a.deepEqual(await snapshot(),before);a.deepEqual(await schema(),oldSchema);
 a.equal((await run('UPDATE tx_authority SET enabled=0,reconciled=0 WHERE owner=? AND recipient=? AND enabled=1 AND reconciled=1',owner,recipient)).meta.changes,1);
 await a.rejects(batch(['INSERT INTO tx_batch_guard(id,ok) VALUES(1,0);']));a.deepEqual(await snapshot(),before);a.deepEqual(await schema(),oldSchema);
 const migrated=await batch([]);a.ok(migrated.every(x=>x.success===true));a.deepEqual(await snapshot(),before);
 const fk=await db.prepare('PRAGMA foreign_key_check').all();a.deepEqual(fk.results,[]);
 a.equal((await db.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name LIKE 'pcc_gateway_migration_copy_%'").first()).n,0);
 // Re-enable only this synthetic fixture; production recovery is separate.
 a.equal((await run('UPDATE tx_authority SET enabled=1,reconciled=1 WHERE owner=? AND recipient=? AND enabled=0 AND reconciled=0',owner,recipient)).meta.changes,1);
 const reconciled=await port.reconcile(new Request(origin+'/api/v1/productivity/reconcile',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':'fixture-task','X-PCC-Productivity-Operation':'POST:task:collection'}}),context(),'fixture');a.equal(reconciled.status,200);a.deepEqual((await reconciled.json()).data,{id:item.id,kind:'task',revision:1});
 // Exercise the actual Gateway aggregate on native D1 after the atomic schema migration.
 const {ownerPrimaryGatewayOnboarding}=await import('../scripts/owner-primary-onboarding.mjs');
 const seed=ownerPrimaryGatewayOnboarding(JSON.stringify({mode:cfg.mode,origin:cfg.origin,ownerId:cfg.ownerId,subject,recipient:cfg.recipient,authorityEpoch:cfg.authorityEpoch,recoveryEpoch:cfg.recoveryEpoch,configRevision:cfg.configRevision}));
 const seedBatch=seed.initialiseGateway.trim().split('\n').map(s=>db.prepare(s));
 a.ok((await db.batch(seedBatch)).every(x=>x.success===true));a.equal((await db.prepare(seed.verifyGateway).first()).exact_gateway_initial_state,1);
 const {createOwnerPrimaryGateway,parseOwnerPrimaryGatewayPolicy}=require('../.build/apps/api/src/core/owner-primary-gateway');
 const gp=parseOwnerPrimaryGatewayPolicy(JSON.stringify({...JSON.parse(seed.policy),importEnabled:true}),cfg);a.ok(gp);
 const gw=createOwnerPrimaryGateway(db,gp,async()=>context(),Date.now);
 const call=async(p,method='GET',body,key,rev)=>{const headers={};if(method!=='GET'){headers.Origin=origin;headers['X-CSRF-Token']=csrf;}if(body!==undefined)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;if(rev!==undefined)headers['If-Match']='"'+rev+'"';const result=await (p.startsWith('shortcuts')?gw.shortcuts:gw.directory)(new Request(origin+'/api/v1/launcher/'+p,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),context(),'fixture');a.equal(result.status,200);return (await result.json()).data;};
 const saved=async(...args)=>{const r=await call(...args);a.equal(r.outcome,'committed');return r.snapshot;};
 const cat=(await saved('categories','POST',{label:'Reference',order:0},'native-cat')).projection.categories[0];
 const link=(await saved('links','POST',{label:'Public link',url:'https://example.invalid/',order:0,categoryId:cat.id},'native-link')).projection.links[0];
 const preferences=(await call('shortcuts')).preferences;
 await saved('shortcuts','PUT',{kind:'toggle-favourite',link:{id:link.id,revision:link.revision}},'native-pin',preferences.revision);
 a.equal((await call('shortcuts')).preferences.favourites[0].id,link.id);
 const edited=await saved('links/'+link.id,'PATCH',{label:'Edited public link',url:link.url,order:1,categoryId:cat.id},'native-edit',link.revision);
 a.deepEqual((await call('shortcuts')).preferences.favourites,[{id:link.id,revision:2}]);
 const expected=[...edited.projection.categories,...edited.projection.links].map(x=>({id:x.id,revision:x.revision}));
 const portable={version:1,categories:[{label:'Imported',order:1,links:[{label:'Imported link',url:'https://public.invalid/',order:1}]}]};
 await saved('import','POST',{expected,portable},'native-import');
 a.equal((await call('directory')).rollbackKey,'native-import');
 a.equal((await call('reconcile','POST',{attemptKey:'native-import'})).outcome,'committed');
 a.equal((await call('reconcile','POST',{attemptKey:'unrecognised'})).outcome,'unresolved');
 a.equal((await saved('import','POST',{expected,portable},'native-import')).projection.links.length,2);
 a.equal((await saved('import/rollback','POST',{originalKey:'native-import'},'native-undo')).projection.links.length,1);
 await saved('links/'+link.id,'DELETE',undefined,'native-delete-link',2);
 await saved('categories/'+cat.id,'DELETE',undefined,'native-delete-cat',1);
 a.deepEqual((await call('directory')).projection.categories,[]);
 // A planner save that broke off is cleared by the next one, on native D1 with its own limits.
 const task=(key,on=port)=>on.mutate(new Request(origin+'/api/v1/tasks',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':key,'Content-Type':'application/json'},body:JSON.stringify({title:'Synthetic '+key,due:null,priority:'normal',category:null})}),context(),'fixture');
 const breaksAt=start=>createOwnerPrimaryProductivity({prepare:sql=>({bind:(...args)=>({sql,made:db.prepare(sql).bind(...args)})}),batch(list){if(list.some(x=>x.sql.startsWith(start)))throw Error('storage');return db.batch(list.map(x=>x.made));}},policy,cursor,async()=>context(),Date.now);
 for(const [step,used] of [['INSERT INTO tx_receipt(',0],["UPDATE tx_attempt SET state='committed'",1]]){
  a.equal((await task('broken-'+used,breaksAt(step))).status,503);a.deepEqual((await db.prepare("SELECT execution_used FROM tx_attempt WHERE state='open'").all()).results,[{execution_used:used}]);
  a.equal((await call('directory')).writeAdmission,'clear');a.equal((await task('next-'+used)).status,201);
 }
 a.deepEqual((await db.prepare("SELECT idem_key,state FROM tx_attempt WHERE kind='task' ORDER BY rowid").all()).results.map(x=>x.idem_key+' '+x.state),['fixture-task committed','next-0 committed','broken-1 committed','next-1 committed']);
 a.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 a.equal((await db.prepare('SELECT COUNT(*) n FROM tx_batch_guard').first()).n,0);
});
