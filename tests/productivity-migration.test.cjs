const test=require('node:test'),a=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createProductivityClient}=require('../.build/apps/web/src/modules/productivity/client');
const {parseMigration,prepareImport,exportMigration,executeImport,rollbackImport}=require('../.build/apps/web/src/modules/productivity/migration');
const signal=()=>new AbortController().signal;
const row=(title,kind='task')=>({kind,title,due:null,priority:'normal',category:null});
const encode=records=>JSON.stringify({format:'pcc-productivity-v1',records});
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('CREATE TABLE items(kind TEXT,id TEXT,revision INTEGER,deleted INTEGER,payload TEXT,PRIMARY KEY(kind,id))');
 let id=0,writes=0,lostAt=0;const attempts=[];const put=(r,status='open',milestones=[])=>{const d={...r,id:'item-'+String(++id).padStart(4,'0'),revision:1,status,milestones};db.prepare('INSERT INTO items VALUES(?,?,1,0,?)').run(d.kind,d.id,JSON.stringify(d));return d};
 const active=()=>db.prepare('SELECT payload FROM items WHERE deleted=0 ORDER BY id').all().map(x=>JSON.parse(x.payload));
 const ok=data=>Response.json({ok:true,data});
 const client=createProductivityClient(()=> 'fixture-csrf',async(path,init)=>{
  const url=new URL(path,'https://fixture.invalid'),kind=url.pathname.startsWith('/api/v1/tasks')?'task':'goal';
  if(init.method==='GET'){const after=url.searchParams.get('cursor')?.split('.')[0]??'';const rows=active().filter(r=>r.kind===kind&&r.id>after);return ok({items:rows.slice(0,25),nextCursor:rows.length>25?rows[24].id+'.'+'a'.repeat(64):null});}
  writes++;a.equal(init.headers.get('X-CSRF-Token'),'fixture-csrf');a.ok(init.headers.get('Idempotency-Key'));attempts.push({key:init.headers.get('Idempotency-Key'),method:init.method,signal:init.signal});
  if(init.method==='POST'){const d=put({kind,...JSON.parse(init.body)});if(writes===lostAt)throw Error('lost acknowledgement');return ok({id:d.id,kind,revision:1});}
  const target=url.pathname.split('/').at(-1);a.equal(init.method,'DELETE');const rev=Number(JSON.parse(init.headers.get('If-Match'))),result=db.prepare('UPDATE items SET deleted=1,revision=revision+1 WHERE kind=? AND id=? AND revision=? AND deleted=0').run(kind,target,rev);if(result.changes!==1)return Response.json({ok:false,error:{code:'PRECONDITION_FAILED'}},{status:412});return ok({id:target,kind,revision:rev+1});
 });return {client,put,active,attempts,writes:()=>writes,lose:n=>{lostAt=n},edit:d=>{db.prepare('UPDATE items SET revision=2,payload=? WHERE kind=? AND id=?').run(JSON.stringify({...d,revision:2,title:'Edited'}),d.kind,d.id)}};
}
test('dry run deduplicates file and existing records; export excludes completed and milestone goals',async t=>{
 const f=fixture(t);f.put(row('Existing'));f.put(row('Completed'),'complete');f.put(row('Goal with milestones','goal'),'open',[{id:'m1',title:'M',done:false}]);
 const p=await prepareImport(f.client,parseMigration(encode([row('Existing'),row('New'),row('New'),row('Completed')])),signal());a.equal(p.adds.length,1);a.equal(p.duplicates,3);a.equal(f.writes(),0);
 const exp=await exportMigration(f.client,signal());a.equal(exp.included,1);a.equal(exp.excluded,2);a.deepEqual(parseMigration(exp.json),[row('Existing')]);
});
test('confirmed sequential import, fresh persisted readback and exact rollback preserve existing items',async t=>{
 const f=fixture(t),existing=f.put(row('Existing'));const p=await prepareImport(f.client,[row('New'),row('New goal','goal')],signal());const r=await executeImport(f.client,p,signal());a.equal(r.status,'complete');a.equal(r.confirmed.length,2);a.equal(f.active().length,3);
 const rb=await rollbackImport(f.client,r,signal());a.equal(rb.status,'complete');a.deepEqual(rb.remaining,[]);a.deepEqual(f.active(),[existing]);a.equal(f.writes(),4);
});
test('changed inventory rejects execution before writes',async t=>{
 const f=fixture(t);const p=await prepareImport(f.client,[row('New')],signal());f.put(row('Concurrent'));await a.rejects(executeImport(f.client,p,signal()),/MIGRATION_UNAVAILABLE/);a.equal(f.writes(),0);
});
test('lost acknowledgement stops batch, confirms only known receipt and never rolls back unknown item',async t=>{
 const f=fixture(t);const p=await prepareImport(f.client,[row('First'),row('Unknown'),row('Never')],signal());f.lose(2);const r=await executeImport(f.client,p,signal());a.equal(r.status,'unverified');a.equal(r.attempted,2);a.equal(r.confirmed.length,1);a.deepEqual(f.active().map(x=>x.title),['First','Unknown']);const rb=await rollbackImport(f.client,r,signal());a.equal(rb.status,'complete');a.deepEqual(f.active().map(x=>x.title),['Unknown']);a.equal(f.writes(),3);
});
test('changed created record is not deleted by rollback',async t=>{
 const f=fixture(t);const p=await prepareImport(f.client,[row('New')],signal());const r=await executeImport(f.client,p,signal());f.edit(r.confirmed[0]);const rb=await rollbackImport(f.client,r,signal());a.equal(rb.status,'unverified');a.equal(rb.remaining.length,1);a.equal(f.writes(),1);a.equal(f.active()[0].title,'Edited');
});
test('unsupported fields, date, control characters and oversize files fail closed',()=>{
 for(const x of [encode([{...row('New'),status:'complete'}]),encode([{...row('New'),due:'2026-02-30T00:00:00.000Z'}]),encode([row('a\nb')]),encode(Array.from({length:51},(_,i)=>row('Item '+i))),' '.repeat(65537)])a.throws(()=>parseMigration(x));
});

test('migration uses preallocated attempt keys and cancellation signal, retains lost-response reference and distinct rollback identity',async t=>{
 const f=fixture(t);const s=signal(),p=await prepareImport(f.client,[row('First'),row('Unknown'),row('Never')],s);a.equal(new Set(p.attempts.flatMap(x=>[x.createKey,x.rollbackKey])).size,6);f.lose(2);const r=await executeImport(f.client,p,s);a.equal(r.status,'unverified');a.equal(r.attempts[1].createKey,p.attempts[1].createKey);a.equal(r.attempts[1].receipt,null);a.deepEqual(f.attempts.map(x=>x.key),[p.attempts[0].createKey,p.attempts[1].createKey]);a.ok(f.attempts.every(x=>x.signal===s));const rb=await rollbackImport(f.client,r,s);a.equal(rb.status,'complete');a.equal(f.attempts[2].key,p.attempts[0].rollbackKey);a.equal(f.attempts[2].signal,s);a.deepEqual(f.active().map(x=>x.title),['Unknown']);
});
