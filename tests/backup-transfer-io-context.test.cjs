const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{DatabaseSync}=require('node:sqlite'),{createHash}=require('node:crypto');
const {createBackupTransfer,transferKey}=require('../.build/apps/api/src/security/backup-transfer');
const sha=b=>createHash('sha256').update(b).digest('hex');
test('irreversible backup ports receive exact frozen held binding and minimum proof deadline',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-io-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const source=path.join(dir,'source'),obj=path.join(dir,'ciphertext'),stage=path.join(dir,'stage');const db=new DatabaseSync(source);db.exec('CREATE TABLE synthetic(id INTEGER PRIMARY KEY); INSERT INTO synthetic VALUES(1)');db.close();
 const raw=fs.readFileSync(source),key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const h={operation:'export',owner:'owner',recipient:'recipient',attemptKey:'export',captureDigest:'a'.repeat(64),fence:1,authorityEpoch:1,recoveryEpoch:1,configRevision:1,mutationEpoch:0,deadlineMs:2000,objectRef:'ciphertext',stageRef:null,sourceRevision:1,sourceDigest:sha(raw),keyringDigest:'b'.repeat(64),keyringGeneration:1,backup:{owner:'owner',generation:1,schemaVersion:1,recoveryEpoch:1,keyVersion:1},expectedObject:null};
 let now=1000,proofs=0,seen=[];const signal=new AbortController().signal;
 function verify(ctx,held){a.ok(Object.isFrozen(ctx)&&Object.isFrozen(ctx.held)&&Object.isFrozen(ctx.held.backup));if(held.expectedObject)a.ok(Object.isFrozen(ctx.held.expectedObject));a.deepEqual(ctx.held,held);a.equal(ctx.bindingKey,transferKey(held));a.equal(ctx.deadlineMs,1500);seen.push(ctx.held.operation);return now<ctx.deadlineMs;}
 const ports={async prove(x,bindingKey){return {bindingKey,observedAtMs:now,expiresAtMs:++proofs===1?1500:1900}},async custody(){return {keyringDigest:h.keyringDigest,keyringGeneration:1,keys:{activeVersion:1,resolve:async()=>key}}},async readSnapshot(){return raw},async putObjectIfAbsent(ref,bytes,s,ctx){a.equal(s,signal);a.equal(ref,h.objectRef);if(!verify(ctx,h))return false;fs.writeFileSync(obj,bytes,{flag:'wx'});return true},async readObject(){return fs.readFileSync(obj)},async validateSnapshot(x,b){return sha(b)===x.sourceDigest},async stageIfAbsent(x,b,s,ctx){a.equal(s,signal);if(!verify(ctx,x))return false;fs.writeFileSync(stage,b,{flag:'wx'});return true},async readStage(){return fs.readFileSync(stage)}};
 const p=await createBackupTransfer(ports,()=>now)(h,signal);a.equal(p?.deadlineMs,1500);a.equal(p?.status,'prepared');
 const restore={...h,operation:'restore-stage',attemptKey:'restore',stageRef:'stage',expectedObject:{digest:p.witness.digest,size:p.size}};
 proofs=0;const r=await createBackupTransfer(ports,()=>now)(restore,signal);a.equal(r?.deadlineMs,1500);a.deepEqual(fs.readFileSync(stage),raw);a.deepEqual(seen,['export','restore-stage']);
 // Port-specific denial at the actual irreversible write must remain unconfirmed.
 const denied={...ports,async putObjectIfAbsent(ref,b,s,ctx){a.equal(ctx.bindingKey,transferKey(h));now=ctx.deadlineMs;return false}};proofs=0;now=1000;a.equal(await createBackupTransfer(denied,()=>now)(h,signal),null);
});
