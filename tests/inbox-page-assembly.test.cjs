// ASSEMBLY-01 independent domain acceptance: exact candidate inbox storage +
// shared proof, file-backed SQLite; no Worker/browser or production authority.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createInboxPageReadStorage,INBOX_READ_SQL}=require('../.build/apps/api/src/jobs/storage');
const {provePage}=require('../.build/apps/api/src/core/page-proof');
const receipt=i=>'receipt-'+String(i).padStart(3,'0');
function fixture(t,count=102){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-inbox-assembly-')),db=new DatabaseSync(path.join(dir,'primary.db'));
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})});
 const now=Date.now(),deadline=now+60000,owner='owner',recipient='recipient',sourceKey=JSON.stringify([owner,'task','task1']);
 const ctx={principal:{kind:'owner',revoked:false,ownerId:owner,sessionId:'session1',issuer:'issuer',subject:'subject',expiresAtMs:deadline+1000},recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,configRevision:3,requestNowMs:now,scopeExpiresAtMs:deadline};
 const binding={ownerScope:owner,sessionId:'session1',recipientScope:recipient,authorityEpoch:1,recoveryEpoch:2,expiresAtMs:deadline};
 db.exec(`CREATE TABLE auth_session(owner,session_id,issuer,subject,epoch,expires_at,revoked,issued_at); CREATE TABLE auth_owner_authority(owner,issuer,subject,epoch,active,reconciled); CREATE TABLE app_owner_scope(owner,authority_epoch,recipient,recovery_epoch,config_revision,enabled,reconciled); CREATE TABLE tx_occurrence(record_key TEXT PRIMARY KEY,source_key,owner,recipient,generation,revision,state,payload,UNIQUE(source_key,recipient,generation)); CREATE TABLE tx_retention(source_key,owner,recipient,recovery_epoch,allowed,PRIMARY KEY(source_key,owner,recipient));`);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?)').run(owner,'session1','issuer','subject',1,deadline+1000,0,now-1000);
 db.exec("INSERT INTO auth_owner_authority VALUES('owner','issuer','subject',1,1,1); INSERT INTO app_owner_scope VALUES('owner',1,'recipient',2,3,1,1)");
 db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(sourceKey,owner,recipient,2,1);
 db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures/inbox-read-invariant.sql'),'utf8'));
 // Seed admitted inventory independently of the primary database. It remains
 // unchanged across restore/missing-row simulations and never reads SQL rows.
 const make=i=>{const identity={ownerScope:owner,recipientScope:recipient,domain:'productivity',type:'task',sourceId:'task1',ruleId:'task.due',logicalOccurrenceId:'due',generation:i,channel:'in_app'};return {sourceKey,recordKey:JSON.stringify(Object.values(identity)),sortKey:receipt(i),revision:3,identity}};
 const admitted=Object.freeze(Array.from({length:count},(_,i)=>Object.freeze(make(i))));
 function put(i){const x=make(i),payload={identity:x.identity,recordKey:x.recordKey,ownerScope:owner,recipientScope:recipient,state:'delivered',revision:3,receiptId:x.sortKey};db.prepare('INSERT INTO tx_occurrence VALUES(?,?,?,?,?,?,?,?)').run(x.recordKey,sourceKey,owner,recipient,i,3,'delivered',JSON.stringify(payload));}
 for(let i=0;i<count;i++)put(i);
 const remove=i=>db.prepare('DELETE FROM tx_occurrence WHERE record_key=?').run(make(i).recordKey);
 let batches=[],proofs=[];const adapter={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){batches.push(stmts.map(x=>x.args));return stmts.map(x=>({success:true,results:db.prepare(x.sql).all(...x.args)}));}};
 const identity=JSON.stringify([owner,recipient,'session1',1,2,3,deadline]);
 const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 function storage(hook,alter){return createInboxPageReadStorage(adapter,ctx,(query,targets)=>provePage({identity,query,targets,deadline,signal:new AbortController().signal,clock:Date.now,verify:async(q,key,targets)=>{
  const expected=admitted.filter(x=>x.sortKey>(q.after??'')).slice(0,q.limit+1).map(({sourceKey,recordKey,sortKey,revision})=>({sourceKey,recordKey,sortKey,revision}));
  proofs.push({query:q,targets,expected});
  if(!same(targets,expected)||q.nextBoundary!==(expected.length>q.limit?expected[q.limit-1].sortKey:null))return null;
  const p={bindingKey:key,targets:expected,allowed:true,observedAtMs:Date.now(),validUntilMs:deadline};
  if(hook)await hook(q,targets);return alter?alter(p,q):p;
 }}));}
 const list=(s,cursor=null,limit=100)=>s.list(binding,cursor,limit,now);
 return {db,storage,list,proofs,batches,remove,put,make,ctx,now,sourceKey};
}
test('actual inbox maximum window includes 101st ordered proof target and re-reads exact page',async t=>{const f=fixture(t),s=f.storage(),p=await f.list(s);a.ok(p);a.equal(p.items.length,100);a.equal(p.nextCursor,receipt(99));a.equal(f.proofs[0].targets.length,101);a.equal(f.proofs[0].targets.at(-1).sortKey,receipt(100));a.equal(f.proofs[0].targets.at(-1).recordKey,f.make(100).recordKey);a.equal(f.proofs[0].query.limit,100);a.equal(f.proofs[0].query.nextBoundary,receipt(99));a.equal(f.batches.length,2);a.deepEqual(f.batches[0][0].slice(11),f.batches[1][0].slice(11));const plan=f.db.prepare('EXPLAIN QUERY PLAN '+INBOX_READ_SQL).all(...f.batches[0][0]);a.ok(plan.some(x=>x.detail.includes('tx_inbox_delivered_receipt')));});
test('primary restore omits lookahead at maximum limit or omits all rows at nonterminal cursor',async t=>{const f=fixture(t),s=f.storage();f.remove(100);a.equal(await f.list(s),null);a.equal(f.proofs[0].expected.at(-1).sortKey,receipt(100));a.equal(f.proofs[0].targets.at(-1).sortKey,receipt(101));f.remove(101);a.equal(await f.list(s,receipt(99)),null);a.equal(f.proofs[1].targets.length,0);a.equal(f.proofs[1].expected.length,2);const empty=await f.list(s,receipt(101));a.deepEqual(empty,{items:[],nextCursor:null});a.equal(f.proofs[2].query.cursor,receipt(101));});
test('terminal empty page cannot reuse independent proof for changed cursor or limit',async t=>{const f=fixture(t,2);for(const alter of [q=>({...q,cursor:receipt(8),after:receipt(8)}),q=>({...q,limit:1})]){const s=f.storage(null,(p,q)=>({...p,bindingKey:JSON.stringify([JSON.parse(p.bindingKey)[0],alter(q)])}));a.equal(await f.list(s,receipt(1)),null);}a.deepEqual(await f.list(f.storage(),receipt(1)),{items:[],nextCursor:null});});
test('lookahead disappears while independent proof is acquired; primary reread rejects',async t=>{const f=fixture(t),s=f.storage(()=>f.remove(100));a.equal(await f.list(s),null);a.equal(f.batches.length,2);a.equal(f.proofs[0].targets.length,101);});
test('terminal absence changes during proof; primary reread rejects newly restored row',async t=>{const f=fixture(t,2),s=f.storage(()=>f.put(2));a.equal(await f.list(s,receipt(1)),null);a.equal(f.proofs[0].targets.length,0);a.equal(f.batches.length,2);});
test('independent proof-time retention or authority revocation cannot return a page',async t=>{for(const sql of ["UPDATE tx_retention SET allowed=0","UPDATE auth_session SET revoked=1"]){await t.test(sql,async sub=>{const f=fixture(sub,2),s=f.storage(()=>f.db.exec(sql));a.equal(await f.list(s,null,1),null);a.equal(f.batches.length,2);})}});
