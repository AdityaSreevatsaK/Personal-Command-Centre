import {DatabaseSync} from 'node:sqlite';import fs from 'node:fs';import test from 'node:test';import assert from 'node:assert/strict';import {prefix,schemaEqual,ready,gatewayReady,readReply,initialOnly,migrationPins,pinnedFiles,referenceSchema,verifyCompatibleSchema,retainedDiagnosticDDL,schemaSQL,diagnosticEmptySQL,readD1} from '../scripts/pcc-production-schema-gate.mjs';
test('exact P0/P1/P2 history and deny gap/extra/duplicate',()=>{const n=migrationPins.map(x=>x.name);for(const k of [7,8,9,10])assert.equal(prefix(n.slice(0,k),migrationPins),k);for(const x of [n.filter((_,i)=>i!==4),[n[0],n[0]],[...n,'0010.sql']])assert.throws(()=>prefix(x,migrationPins));});
test('full locked migration schema construction with FK on',()=>{const f=pinnedFiles('migrations/hosted-pilot',fs.readdirSync('migrations/hosted-pilot').filter(n=>n.endsWith('.sql')).length);for(const n of [2,7,8,9,10].filter(n=>n<=f.length)){const s=referenceSchema(f,n);assert.equal(schemaEqual(s,s),true);assert.throws(()=>schemaEqual(s.slice(1),s));} });
test('read-only, current authority, Gateway retention, initial emptiness',()=>{assert.equal(ready({authorities:1,current:1,open_attempts:0,guards:0}),true);assert.throws(()=>ready({authorities:1,current:1,open_attempts:1,guards:0}));assert.throws(()=>readReply({success:true,result:[{success:true,results:[],meta:{changed_db:true}}]}));assert.throws(()=>gatewayReady({gateway:1,retained:0}));assert.throws(()=>initialOnly({n:1}));});

test('only exact retained empty historical callback table admitted, full schema preserved',async()=>{const db=new DatabaseSync(':memory:');try{db.exec('CREATE TABLE ordinary(id INTEGER PRIMARY KEY)');const base=db.prepare(schemaSQL).all(),read=async sql=>db.prepare(sql).all();assert.equal((await verifyCompatibleSchema(read,base)).retainedDiagnostic,false);db.exec(retainedDiagnosticDDL);const accepted=await verifyCompatibleSchema(read,base);assert.equal(accepted.retainedDiagnostic,true);assert.equal(accepted.schema.length,base.length+1);assert.equal((await verifyCompatibleSchema(read,base,true)).retainedDiagnostic,true);await assert.rejects(verifyCompatibleSchema(read,base,false),/PCC_DIAGNOSTIC_RETENTION_DRIFT/);db.exec("INSERT INTO pcc_callback_diagnostic VALUES(1,'ARMED')");await assert.rejects(verifyCompatibleSchema(read,base),/PCC_DIAGNOSTIC_NOT_EMPTY/);db.exec('DELETE FROM pcc_callback_diagnostic; CREATE INDEX unexpected_diag_index ON pcc_callback_diagnostic(stage)');await assert.rejects(verifyCompatibleSchema(read,base),/PCC_SCHEMA_DRIFT/);db.exec('DROP INDEX unexpected_diag_index; CREATE TABLE unrelated(id INT)');await assert.rejects(verifyCompatibleSchema(read,base),/PCC_SCHEMA_DRIFT/);db.exec('DROP TABLE unrelated; DROP TABLE pcc_callback_diagnostic; CREATE TABLE pcc_callback_diagnostic(slot INTEGER PRIMARY KEY,stage TEXT)');await assert.rejects(verifyCompatibleSchema(read,base),/PCC_SCHEMA_DRIFT/);db.exec('DROP TABLE pcc_callback_diagnostic');await assert.rejects(verifyCompatibleSchema(read,base,true),/PCC_DIAGNOSTIC_RETENTION_DRIFT/);assert.equal((await verifyCompatibleSchema(read,base)).retainedDiagnostic,false);}finally{db.close();}});

test('retained diagnostic persists across every locked migration stage and exact scratch schema',async()=>{
 const dir='migrations/hosted-pilot',stage=fs.readdirSync(dir).filter(n=>n.endsWith('.sql')).length;
 // Validate the complete checked-out migration set. Never ask the strict
 // production pin gate to accept a stage-9 directory containing stage 10.
 const files=pinnedFiles(dir,stage),db=new DatabaseSync(':memory:');
 assert.ok(stage>=9);assert.equal(files.length,stage);
 if(stage===10)assert.throws(()=>pinnedFiles(dir,9),/PCC_FILES_DENIED/);
 try{
  db.exec('PRAGMA foreign_keys=ON');
  for(let i=0;i<files.length;i++){
   if(i===2)db.exec(retainedDiagnosticDDL);
   if(i===8)db.exec("INSERT INTO tx_authority VALUES('schema-fixture','schema-recipient',NULL,NULL,1,1,1,0,0,0)");
   db.exec('BEGIN IMMEDIATE');try{db.exec(files[i].sql);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
   if(i>=1){
    const reference=referenceSchema(files,i+1),read=async sql=>db.prepare(sql).all();
    const result=await verifyCompatibleSchema(read,reference,i!==1);
    assert.equal(result.retainedDiagnostic,i!==1);
    if(i===1){db.exec(retainedDiagnosticDDL);assert.equal((await verifyCompatibleSchema(read,reference,true)).schema.length,reference.length+1);db.exec('DROP TABLE pcc_callback_diagnostic');}
    else assert.equal(db.prepare(diagnosticEmptySQL).get().n,0);
   }
  }
  assert.equal(db.prepare(diagnosticEmptySQL).get().n,0);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{db.close();}
});
test('restricted D1 port admits fixed aggregate only, never stage values or writes',async()=>{const calls=[],read=readD1(async(route,method,body)=>{calls.push(body.sql);return {success:true,result:[{success:true,results:[{n:0}],meta:{changed_db:false}}]}},'01234567-0123-0123-0123-0123456789ab');assert.deepEqual(await read(diagnosticEmptySQL),[{n:0}]);await assert.rejects(read('SELECT stage FROM pcc_callback_diagnostic'),/PCC_READ_ONLY_SQL_DENIED/);await assert.rejects(read('DELETE FROM pcc_callback_diagnostic'),/PCC_READ_ONLY_SQL_DENIED/);assert.deepEqual(calls,[diagnosticEmptySQL]);});
