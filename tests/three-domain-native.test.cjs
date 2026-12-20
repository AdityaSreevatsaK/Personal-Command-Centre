const {test}=require('node:test'),a=require('node:assert/strict'),{readFileSync}=require('node:fs'),{join}=require('node:path'),{DatabaseSync}=require('node:sqlite');
const {Miniflare,convertV4MiniflareOptions}=require('node:module').createRequire(join(__dirname,'../node_modules/wrangler/package.json'))('miniflare');
const {noBlockingAttempts}=require('../.build/apps/api/src/core/productivity-attempt-integrity.js');
const owner='synthetic-owner',recipient='synthetic-recipient',digest='a'.repeat(64),capture='b'.repeat(64),note='allocated-note',gateway='gateway-shortcuts',gop='PUT:gateway-shortcuts:preferences',nop='POST:note:collection',fop='POST:finance:commands';
const sk=(kind,id)=>JSON.stringify([owner,kind,id]);
async function fixture(t){
 const opts=convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2025-12-01',d1Databases:{DB:'00000000-0000-4000-8000-000000000005'}});
 a.equal(opts.resourcePersistencePath,undefined);const mf=new Miniflare({...opts,enableDevRegistry:false});t.after(()=>mf.dispose());const db=await mf.getD1Database('DB');
 // Read exact DDL via SQLite schema catalog only; all reservation and guard
 // assertions below execute natively on Workerd D1, not a SQLite test mirror.
 const schema=new DatabaseSync(':memory:');
 try{for(const name of ['productivity-storage','productivity-admission','notes-storage'])schema.exec(readFileSync(join(__dirname,'../packages/testing/fixtures',name+'.sql'),'utf8'));for(const row of schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all())a.equal((await db.prepare(row.sql).run()).success,true);}
 finally{schema.close();}
 const run=async(sql,...args)=>{const x=await db.prepare(sql).bind(...args).run();a.equal(x.success,true);return x;};
 const one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 const attempt=async(kind,id,op,idem,expected,state='open')=>{const rk=JSON.stringify([owner,recipient,op,idem]);await run('INSERT INTO tx_attempt(receipt_key,owner,recipient,authority_epoch,recovery_epoch,kind,target_id,operation,idem_key,digest,capture_binding_digest,expected_revision,state,execution_used) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',rk,owner,recipient,1,1,kind,id,op,idem,digest,capture,expected,state,state==='committed'?1:0);return rk;};
 const finish=rk=>run("UPDATE tx_attempt SET state='committed',execution_used=1 WHERE receipt_key=?",rk);
 const source=async(kind,id,rev)=>{const k=sk(kind,id);await run('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)',k,owner,kind,id,rev,null,JSON.stringify({kind,targetId:id,revision:rev}));return k;};
 const receipt=(rk,k,data)=>run('INSERT INTO tx_receipt VALUES(?,?,?,?,?,?)',rk,owner,recipient,k,digest,JSON.stringify({recordKey:rk,digest,data}));
 const event=async(epoch,k,kind,operation,revision)=>{await run('INSERT INTO tx_event VALUES(?,?,?,?)',owner,epoch,k,JSON.stringify({kind,operation,revision}));await run('INSERT INTO tx_outbox VALUES(?,?,?)',owner,epoch,k);};
 return {run,one,attempt,finish,source,receipt,event};
}
test('native three-domain owner-wide reservation and terminal integrity',async t=>{
 const f=await fixture(t),{run,one,attempt,finish,source,receipt,event}=f;
 const g=await attempt(gateway,'preferences',gop,'gateway-a',1);
 await a.rejects(()=>attempt('note',note,nop,'note-a',null),/UNIQUE constraint failed/);
 await a.rejects(()=>attempt('finance','ledger',fop,'finance-a',0),/UNIQUE constraint failed/);await finish(g);
 const n=await attempt('note',note,nop,'note-a',null);await a.rejects(()=>attempt(gateway,'preferences',gop,'gateway-b',1),/UNIQUE constraint failed/);await finish(n);
 const k=await attempt('finance','ledger',fop,'finance-a',0);await a.rejects(()=>attempt(gateway,'preferences',gop,'gateway-b',1),/UNIQUE constraint failed/);await finish(k);
 a.equal((await one('SELECT count(*) AS n FROM tx_attempt')).n,3);
 const fk=await source('finance','ledger',1);await receipt(k,fk,{revision:1,affected:['c1']});await event(1,fk,'finance','add',1);
 const nk=await source('note',note,1);await receipt(n,nk,{id:note,revision:1});await event(2,nk,'note',nop,1);
 const gk=await source(gateway,'preferences',1);await receipt(g,gk,{kind:gateway,revision:1});
 const sql='SELECT '+noBlockingAttempts()+' AS clear',check=async v=>a.equal((await one(sql,owner)).clear,v);
 await check(1);a.equal((await one('SELECT count(*) AS n FROM tx_event WHERE source_key=?',gk)).n,0);
 const row=await one('SELECT payload FROM tx_receipt WHERE record_key=?',g);
 await run('UPDATE tx_receipt SET payload=? WHERE record_key=?',JSON.stringify({recordKey:g,digest,data:{kind:gateway,revision:3}}),g);await check(0);
 await run('UPDATE tx_receipt SET payload=? WHERE record_key=?',row.payload,g);await check(1);
 await run('INSERT INTO tx_event VALUES(?,?,?,?)',owner,3,nk,JSON.stringify({kind:'note',operation:'DELETE:note:'+note,revision:1}));await check(0);
 await run('DELETE FROM tx_event WHERE owner=? AND epoch=3',owner);await check(1);
 await run('DELETE FROM tx_outbox WHERE owner=? AND epoch=1',owner);await check(0);
 await run('INSERT INTO tx_outbox VALUES(?,?,?)',owner,1,fk);await check(1);
 await run('DELETE FROM tx_receipt WHERE record_key=?',g);await check(0);
 t.diagnostic(JSON.stringify({nativeD1:true,guardSqlBytes:Buffer.byteLength(sql),guardBinds:1,comparisons:8,reservationConflicts:4}));
});
