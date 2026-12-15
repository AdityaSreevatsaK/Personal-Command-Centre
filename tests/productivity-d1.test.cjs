// Real SQLite with a local D1-shaped batch shim. NOT native D1 acceptance.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {readAuthorityReceipt,readRetention,readTarget,commitGuarded,guardReplay}=require('../.build/apps/api/src/core/productivity-d1-batch');
const s={owner:'fixture-owner',recipient:'fixture-recipient',receiptKey:'fixture-receipt',sourceKey:'fixture-source',recoveryEpoch:3};
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const file of ['productivity-storage.sql','productivity-d1.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures',file),'utf8'));
 db.prepare('INSERT INTO tx_authority VALUES(?,?,?,?,?,?,?,?,?,?)').run(s.owner,s.recipient,'{}','{}',7,3,2,0,1,1);
 db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(s.sourceKey,s.owner,s.recipient,3,1);
 const port={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(statements){db.exec('BEGIN IMMEDIATE');try{const result=statements.map(({sql,args})=>{a.ok(args.length<=100);const st=db.prepare(sql);if(sql.startsWith('SELECT'))return {success:true,results:st.all(...args)};st.run(...args);return {success:true,results:[]};});db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const read=async()=>({...await readAuthorityReceipt(port,s.owner,s.receiptKey),...await readTarget(port,s)});
 const snapshot=()=>JSON.stringify(['authority','retention','source','occurrence','receipt','event','outbox','batch_guard'].map(x=>db.prepare('SELECT * FROM tx_'+x+' ORDER BY rowid').all()));
 return {db,port,read,snapshot};
}
const source={source_key:s.sourceKey,owner:s.owner,kind:'task',id:'fixture-item',revision:1,generation:null,payload:'{}'};
const write={source,notifications:[],receipt:{record_key:s.receiptKey,owner:s.owner,recipient:s.recipient,source_key:s.sourceKey,digest:'a'.repeat(64),payload:'{}'},event:{owner:s.owner,epoch:1,source_key:s.sourceKey,payload:'{}'},outbox:{owner:s.owner,epoch:1,source_key:s.sourceKey},epoch:1};
const clock=()=>[Date.now()-5000,Date.now()+60000];
const commit=(f,r,w=write,due=null)=>commitGuarded(f.port,s,r,w,...clock(),due);
test('guarded batch commits all rows, removes guard markers and replay does not mutate',async t=>{
 const f=fixture(t),r=await f.read();a.equal(await commit(f,r),true);const before=f.snapshot();a.equal(f.db.prepare('SELECT mutation_epoch FROM tx_authority').get().mutation_epoch,1);a.equal(f.db.prepare('SELECT COUNT(*) n FROM tx_batch_guard').get().n,0);a.equal(await guardReplay(f.port,s,await f.read(),...clock()),true);a.equal(f.snapshot(),before);a.equal(await commit(f,r),false);a.equal(f.snapshot(),before);
});
test('guarded batch rejects changed authority, retention and receipt before any effects',async t=>{
 const f=fixture(t),r=await f.read();f.db.exec('UPDATE tx_authority SET config_revision=3');let before=f.snapshot();a.equal(await commit(f,r),false);a.equal(f.snapshot(),before);f.db.exec('UPDATE tx_authority SET config_revision=2; UPDATE tx_retention SET allowed=0');before=f.snapshot();a.equal(await commit(f,r),false);a.equal(f.snapshot(),before);f.db.exec('UPDATE tx_retention SET allowed=1');a.equal(await commit(f,r),true);const replay=await f.read();f.db.exec('UPDATE tx_retention SET allowed=0');before=f.snapshot();a.equal(await guardReplay(f.port,s,replay,...clock()),false);a.equal(f.snapshot(),before);
});
test('guarded batch rolls back statement error and silently skipped effects',async t=>{
 const f=fixture(t),r=await f.read(),before=f.snapshot();f.db.exec("CREATE TRIGGER fail_outbox BEFORE INSERT ON tx_outbox BEGIN SELECT RAISE(ABORT,'synthetic'); END");a.equal(await commit(f,r),false);a.equal(f.snapshot(),before);f.db.exec('DROP TRIGGER fail_outbox; CREATE TRIGGER ignore_outbox BEFORE INSERT ON tx_outbox BEGIN SELECT RAISE(IGNORE); END');a.equal(await commit(f,r),false);a.equal(f.snapshot(),before);
});
test('guarded batch rejects changed latest history including a foreign-owner row, and expired time',async t=>{
 const f=fixture(t);f.db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(s.sourceKey,s.owner,'task','fixture-item',1,null,'{}');const r=await f.read();f.db.prepare('INSERT INTO tx_occurrence VALUES(?,?,?,?,?,?,?,?)').run('late',s.sourceKey,'foreign',s.recipient,2,1,'delivered','{}');const before=f.snapshot();a.equal(await commit(f,r),false);a.equal(f.snapshot(),before);a.equal(await commit(f,await f.read()),false);a.equal(f.snapshot(),before);f.db.exec('DELETE FROM tx_occurrence; DELETE FROM tx_source');const clean=await f.read(),cleanBefore=f.snapshot();a.equal(await commitGuarded(f.port,s,clean,write,Date.now()-10000,Date.now()-1,null),false);a.equal(f.snapshot(),cleanBefore);a.equal(await commit(f,clean,write,Date.now()-1000),false);a.equal(f.snapshot(),cleanBefore);
});
test('guarded batch confirmed reissue updates two occurrence rows atomically, with no stale-writer success',async t=>{
 const f=fixture(t);const old={record_key:'fixture-occurrence-0',source_key:s.sourceKey,owner:s.owner,recipient:s.recipient,generation:0,revision:1,state:'pending',payload:'{}'};
 f.db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(s.sourceKey,s.owner,'task','fixture-item',1,0,'{}');f.db.prepare('INSERT INTO tx_occurrence VALUES(?,?,?,?,?,?,?,?)').run(...Object.values(old));
 const r=await f.read(),w={...write,source:{...source,generation:1,revision:2},notifications:[{...old,state:'cancelled',revision:2},{...old,record_key:'fixture-occurrence-1',generation:1}]};
 const outcomes=await Promise.all([commit(f,r,w),commit(f,r,w)]);a.deepEqual(outcomes,[true,false]);a.deepEqual(f.db.prepare('SELECT generation,revision,state FROM tx_occurrence ORDER BY generation').all().map(x=>[x.generation,x.revision,x.state]),[[0,2,'cancelled'],[1,1,'pending']]);
 const before=f.snapshot(),{authority,receipt}=await readAuthorityReceipt(f.port,s.owner,s.receiptKey),retention=await readRetention(f.port,s);a.equal(await guardReplay(f.port,s,{authority,receipt,retention,source:null,latest:null,active:null},...clock()),true);a.equal(f.snapshot(),before);
});
