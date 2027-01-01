import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import test from 'node:test';import assert from 'node:assert/strict';import {prefix,schemaEqual,ready,gatewayReady,readReply,initialOnly,migrationPins,pinnedFiles,referenceSchema,verifyCompatibleSchema,retainedDiagnosticDDL,schemaSQL,diagnosticEmptySQL,readD1,policyNames,verifyRemote,optionalMigrationPins,pinnedOptionalFiles,historySQL,readySQL,gatewaySQL} from '../scripts/pcc-production-schema-gate.mjs';
test('exact P0/P1/P2 history and deny gap/extra/duplicate',()=>{const n=migrationPins.map(x=>x.name);for(const k of [7,8,9,10])assert.equal(prefix(n.slice(0,k),migrationPins),k);for(const x of [n.filter((_,i)=>i!==4),[n[0],n[0]],[...n,'0010.sql']])assert.throws(()=>prefix(x,migrationPins));});
test('full locked migration schema construction with FK on',()=>{const f=pinnedFiles('migrations/hosted-pilot',fs.readdirSync('migrations/hosted-pilot').filter(n=>n.endsWith('.sql')).length);for(const n of [2,7,8,9,10].filter(n=>n<=f.length)){const s=referenceSchema(f,n);assert.equal(schemaEqual(s,s),true);assert.throws(()=>schemaEqual(s.slice(1),s));} });
test('pinned files that are links or oversized are refused',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-pinned-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const names=migrationPins.slice(0,7).map(x=>x.name),source=n=>path.resolve('migrations/hosted-pilot',n),first=path.join(dir,names[0]);
 for(const n of names)fs.copyFileSync(source(n),path.join(dir,n));
 assert.equal(pinnedFiles(dir,7).length,7);
 fs.writeFileSync(first,'x'.repeat(200001));assert.throws(()=>pinnedFiles(dir,7),/PCC_DENIED/);
 fs.rmSync(first);
 try{fs.symlinkSync(source(names[0]),first,'file');}catch(e){if(e.code!=='EPERM')throw e;t.diagnostic('symlink case not run: this account cannot create links');return;}
 // Identical bytes through a link: refused by the open itself where O_NOFOLLOW exists, else by the gate.
 assert.throws(()=>pinnedFiles(dir,7),/PCC_DENIED|ELOOP/);
});
test('read-only, current authority, Gateway retention, initial emptiness',()=>{assert.equal(ready({authorities:1,current:1,open_attempts:0,guards:0}),true);assert.throws(()=>ready({authorities:1,current:1,open_attempts:1,guards:0}));assert.throws(()=>readReply({success:true,result:[{success:true,results:[],meta:{changed_db:true}}]}));assert.throws(()=>gatewayReady({gateway:1,retained:0}));assert.throws(()=>initialOnly({n:1}));});

test('only exact retained empty historical callback table admitted, full schema preserved',async()=>{const db=new DatabaseSync(':memory:');try{db.exec('CREATE TABLE ordinary(id INTEGER PRIMARY KEY)');const base=db.prepare(schemaSQL).all(),read=async sql=>db.prepare(sql).all();assert.equal((await verifyCompatibleSchema(read,base)).retainedDiagnostic,false);db.exec(retainedDiagnosticDDL);const accepted=await verifyCompatibleSchema(read,base);assert.equal(accepted.retainedDiagnostic,true);assert.equal(accepted.schema.length,base.length+1);assert.equal((await verifyCompatibleSchema(read,base,true)).retainedDiagnostic,true);await assert.rejects(verifyCompatibleSchema(read,base,false),/PCC_DIAGNOSTIC_RETENTION_DRIFT/);db.exec("INSERT INTO pcc_callback_diagnostic VALUES(1,'ARMED')");await assert.rejects(verifyCompatibleSchema(read,base),/PCC_DIAGNOSTIC_NOT_EMPTY/);db.exec('DELETE FROM pcc_callback_diagnostic; CREATE INDEX unexpected_diag_index ON pcc_callback_diagnostic(stage)');await assert.rejects(verifyCompatibleSchema(read,base),/PCC_SCHEMA_DRIFT/);db.exec('DROP INDEX unexpected_diag_index; CREATE TABLE unrelated(id INT)');await assert.rejects(verifyCompatibleSchema(read,base),/PCC_SCHEMA_DRIFT/);db.exec('DROP TABLE unrelated; DROP TABLE pcc_callback_diagnostic; CREATE TABLE pcc_callback_diagnostic(slot INTEGER PRIMARY KEY,stage TEXT)');await assert.rejects(verifyCompatibleSchema(read,base),/PCC_SCHEMA_DRIFT/);db.exec('DROP TABLE pcc_callback_diagnostic');await assert.rejects(verifyCompatibleSchema(read,base,true),/PCC_DIAGNOSTIC_RETENTION_DRIFT/);assert.equal((await verifyCompatibleSchema(read,base)).retainedDiagnostic,false);}finally{db.close();}});

test('retained diagnostic persists across actual stage 2 to 9 locked migrations and exact scratch schema',async()=>{const files=pinnedFiles('migrations/hosted-pilot',9),db=new DatabaseSync(':memory:');try{db.exec('PRAGMA foreign_keys=ON');for(let i=0;i<9;i++){if(i===2)db.exec(retainedDiagnosticDDL);if(i===8)db.exec("INSERT INTO tx_authority VALUES('schema-fixture','schema-recipient',NULL,NULL,1,1,1,0,0,0)");db.exec(files[i].sql);if([1,6,7,8].includes(i)){const reference=referenceSchema(files,i+1);const read=async sql=>db.prepare(sql).all();const result=await verifyCompatibleSchema(read,reference,i!==1);assert.equal(result.retainedDiagnostic,i!==1);if(i===1){db.exec(retainedDiagnosticDDL);assert.equal((await verifyCompatibleSchema(read,reference,true)).schema.length,reference.length+1);db.exec('DROP TABLE pcc_callback_diagnostic');}}}assert.equal(db.prepare(diagnosticEmptySQL).get().n,0);assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);}finally{db.close();}});
test('restricted D1 port admits fixed aggregate only, never stage values or writes',async()=>{const calls=[],read=readD1(async(route,method,body)=>{calls.push(body.sql);return {success:true,result:[{success:true,results:[{n:0}],meta:{changed_db:false}}]}},'01234567-0123-0123-0123-0123456789ab');assert.deepEqual(await read(diagnosticEmptySQL),[{n:0}]);await assert.rejects(read('SELECT stage FROM pcc_callback_diagnostic'),/PCC_READ_ONLY_SQL_DENIED/);await assert.rejects(read('DELETE FROM pcc_callback_diagnostic'),/PCC_READ_ONLY_SQL_DENIED/);assert.deepEqual(calls,[diagnosticEmptySQL]);});
for(const name of ['PCC_OWNER_PRESENTATION','PCC_WEATHER_LOCATION','PCC_GOOGLE_CALENDAR_ICS_URL','PCC_PRIVATE_DATA_KEY','PCC_NEWS_SCHEDULER_TOKEN','PCC_BACKUP_DATASET','PCC_BACKUP_HF_TOKEN','PCC_BACKUP_PUBLIC_KEY','PCC_BACKUP_SCHEDULER_TOKEN','PCC_TASK_EMAIL_SCHEDULER_TOKEN','PCC_TASK_EMAIL_SENDER','PCC_TASK_EMAIL_APP_PASSWORD','PCC_TASK_EMAIL_RECIPIENT'])test(name+' is an optional encrypted production secret, never required, plaintext or preview',async()=>{
 const db='01234567-0123-0123-0123-0123456789ab',secret={type:'secret_text'};
 // Drives the real gate; reaching the D1 port proves the Pages target was admitted.
 const gate=(stage,extra={},preview={})=>verifyRemote({stage,files:[],db,
  pagesRequest:async()=>({result:{name:'taiyou-home',subdomain:'taiyou-home.pages.dev',production_branch:'release-pilot-verified',deployment_configs:{production:{compatibility_date:'2025-12-01',compatibility_flags:['fetch_redirect_error'],fail_open:false,d1_databases:{DB:{id:db}},env_vars:{...Object.fromEntries(policyNames(stage).map(k=>[k,secret])),...extra}},preview:{env_vars:preview}}}}),
  d1Request:async()=>{throw Error('TARGET_ADMITTED');}});
 for(const stage of [9,10]){
  await assert.rejects(gate(stage),/TARGET_ADMITTED/);
  await assert.rejects(gate(stage,{[name]:secret}),/TARGET_ADMITTED/);
  await assert.rejects(gate(stage,{[name]:{type:'plain_text'}}),/PCC_POLICY_DENIED/);
  await assert.rejects(gate(stage,{},{[name]:secret}),/PCC_TARGET_DENIED/);
  await assert.rejects(gate(stage,{[name]:secret,PCC_UNKNOWN:secret}),/PCC_POLICY_DENIED/);
 }
 await assert.rejects(gate(8,{[name]:secret}),/PCC_POLICY_DENIED/);
 await assert.rejects(gate(9,{PCC_PUBLIC_AI_POLICY:secret}),/PCC_POLICY_DENIED/);
});
test('stage 9 passes with any set of the optional tables, and only when history matches the schema',async()=>{
 const files=pinnedFiles('migrations/hosted-pilot',9),optional=pinnedOptionalFiles(),[records,wellness,news,icons,bills,link]=optional,[workouts,sealing,slot,pages]=optional.slice(-4),db='01234567-0123-0123-0123-0123456789ab',secret={type:'secret_text'};
 assert.deepEqual(optional.map(x=>x.name),optionalMigrationPins.map(x=>x.name));
 const run=(applied,{history=applied.map(x=>x.name),key=false}={})=>{
  const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
  files.forEach((f,i)=>{if(i===8)sql.exec("INSERT INTO tx_authority VALUES('schema-fixture','schema-recipient',NULL,NULL,1,1,1,0,0,0)");sql.exec(f.sql);});
  for(const f of applied)sql.exec(f.sql);
  const names=[...files.map(x=>x.name),...history],rows={[historySQL]:()=>names.map(name=>({name})),[schemaSQL]:()=>sql.prepare(schemaSQL).all(),[readySQL]:()=>[{authorities:1,current:1,open_attempts:0,guards:0}],[gatewaySQL]:()=>[{gateway:1,retained:1}]};
  return verifyRemote({stage:9,files,db,
   pagesRequest:async()=>({result:{name:'taiyou-home',subdomain:'taiyou-home.pages.dev',production_branch:'release-pilot-verified',deployment_configs:{production:{compatibility_date:'2025-12-01',compatibility_flags:['fetch_redirect_error'],fail_open:false,d1_databases:{DB:{id:db}},env_vars:Object.fromEntries([...policyNames(9),...(key?['PCC_PRIVATE_DATA_KEY']:[])].map(k=>[k,secret]))},preview:{}}}}),
   d1Request:async(route,method,body)=>route.endsWith('/query')?{success:true,result:[{success:true,results:rows[body.sql](),meta:{changed_db:false}}]}:{result:{uuid:db,name:'pcc-hosted-synthetic-pilot-db'}}}).finally(()=>sql.close());
 };
 // Production has these. The email, planner encryption and the second computer add a table each, in any order, and a release must pass before and after each.
 const live=[records,wellness,icons,bills,workouts,pages];assert.deepEqual([...live,sealing,slot,link].map(x=>x.name.slice(0,4)),['0011','0012','0015','0016','0018','0021','0019','0020','0017']);
 for(const applied of [[],[records],[wellness],[news],[records,wellness],optional.slice(0,-1),[wellness,workouts],live,[...live,slot],[...live,sealing],[...live,slot,sealing],[...live,sealing,slot],[...live,link],[...live,slot,sealing,link],[pages],optional])for(const key of [false,true])assert.equal(await run(applied,{key}),true);
 await assert.rejects(run([wellness,workouts],{history:[wellness.name]}),/PCC_SCHEMA_DRIFT/,'the workouts table applied outside the migration history');
 await assert.rejects(run(live,{history:live.slice(0,-1).map(x=>x.name)}),/PCC_SCHEMA_DRIFT/,'the page table applied outside the migration history');
 await assert.rejects(run([records],{history:[]}),/PCC_SCHEMA_DRIFT/,'table applied outside the migration history');
 await assert.rejects(run([],{history:[records.name]}),/PCC_SCHEMA_DRIFT/,'history without its table');
 await assert.rejects(run([records],{history:[records.name,records.name]}),/PCC_HISTORY_DENIED/);
 await assert.rejects(run([],{history:['0014_unknown.sql']}),/PCC_HISTORY_DENIED/);
});
