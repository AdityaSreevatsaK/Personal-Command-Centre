const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPersistentProductivityRead}=require('../.build/apps/api/src/modules/productivity/read-storage');
const {provePage}=require('../.build/apps/api/src/core/page-proof');
const owner='fixture-owner',recipient='fixture-recipient',scope={ownerScope:owner,kind:'task'};
const ids=Array.from({length:27},(_,i)=>'task-'+String(i).padStart(2,'0'));
const sourceKey=id=>JSON.stringify([owner,'task',id]);
const target=(id,revision=1)=>({sourceKey:sourceKey(id),recordKey:sourceKey(id),sortKey:id,revision});
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-page-boundary-')),db=new DatabaseSync(path.join(dir,'test.db'));
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 for(const name of ['security-auth.sql','application-preferences.sql','productivity-storage.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures',name),'utf8'));
 const now=Date.now(),principal={kind:'owner',ownerId:owner,sessionId:'fixture-session',issuer:'fixture-issuer',subject:'fixture-subject',expiresAtMs:now+3600000,revoked:false};
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,principal.issuer,principal.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',principal.sessionId,owner,principal.issuer,principal.subject,7,principal.expiresAtMs-28800000,principal.expiresAtMs,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 const binding={principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now,scopeExpiresAtMs:now+60000};
 const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);
 const port={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){a.equal(stmts.length,1);const {sql,args}=stmts[0];return [{success:true,results:db.prepare(sql).all(...args)}];}};
 const storage=createPersistentProductivityRead(port,binding,key,Date.now),stamp=new Date(now-100).toISOString();
 // Admit a separate immutable target inventory from declared fixture IDs, never from SQL output.
 const inventory=Object.freeze(ids.map(id=>Object.freeze(target(id))));
 for(const id of ids){const row={ownerScope:owner,id,kind:'task',title:'Synthetic '+id,due:null,priority:'normal',category:null,status:'open',deleted:false,revision:1,createdAt:stamp,updatedAt:stamp,generation:null,milestones:[]};db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(sourceKey(id),owner,'task',id,1,null,JSON.stringify(row));db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(sourceKey(id),owner,recipient,3,1);}
 const identity=JSON.stringify([principal,recipient,7,3,2,binding.scopeExpiresAtMs]);
 const read=async(limit,cursor=null)=>{const r=await storage.listWindow(scope,limit,cursor);a.equal(r.ok,true);return r.data;};
 const prove=(window,limit,cursor,admitted=inventory,override=p=>p)=>provePage({identity,query:{domain:'productivity',kind:'task',id:null,cursor,after:window.after,limit,nextBoundary:window.nextCursor===null?null:window.items[limit-1].id},targets:window.items.map(x=>target(x.id,x.revision)),deadline:binding.scopeExpiresAtMs,signal:new AbortController().signal,clock:Date.now,verify:async(q,key,targets)=>{const expected=admitted.filter(x=>x.sortKey>(q.after??'')).slice(0,q.limit+1);if(JSON.stringify(expected)!==JSON.stringify(targets)||q.nextBoundary!==(expected.length>q.limit?expected[q.limit-1].sortKey:null))return null;return override({bindingKey:key,targets:expected,allowed:true,observedAtMs:Date.now(),validUntilMs:binding.scopeExpiresAtMs});}});
 return {db,read,prove,inventory};
}
test('changed lookahead revision is denied even when its ID and public cursor stay unchanged',async t=>{
 const f=await fixture(t),before=await f.read(25);a.equal(before.items.length,26);a.equal(before.items[25].id,ids[25]);a.ok(await f.prove(before,25,null));
 f.db.prepare("UPDATE tx_source SET revision=2,payload=json_set(payload,'$.revision',2) WHERE id=?").run(ids[25]);
 const after=await f.read(25);a.equal(after.nextCursor,before.nextCursor);a.deepEqual(after.items.slice(0,25),before.items.slice(0,25));a.equal(after.items[25].revision,2);a.equal(await f.prove(after,25,null),null);
 f.db.prepare("UPDATE tx_source SET revision=1,payload=json_set(payload,'$.revision',1) WHERE id=?").run(ids[25]);a.deepEqual(await f.read(25),before);
});
test('same-revision lookahead payload change is observable on complete window reread',async t=>{
 const f=await fixture(t),before=await f.read(25);a.ok(await f.prove(before,25,null));
 f.db.prepare("UPDATE tx_source SET payload=json_set(payload,'$.title','Synthetic changed') WHERE id=?").run(ids[25]);
 const after=await f.read(25);a.equal(after.nextCursor,before.nextCursor);a.deepEqual(after.items.slice(0,25),before.items.slice(0,25));a.notDeepEqual(after,before);a.ok(await f.prove(after,25,null));
 // Page proof binds identity/revision, not arbitrary payload. The assembled route must compare the entire reread window.
});
test('valid different signed cursors with equal empty targets cannot replay the prior query proof',async t=>{
 const f=await fixture(t),c1=(await f.read(24)).nextCursor,c2=(await f.read(25)).nextCursor;a.notEqual(c1,c2);a.ok(c1&&c2);
 // Simulate independently admitted removal of the terminal rows, not a primary omission.
 const admitted=Object.freeze(f.inventory.slice(0,24));for(const id of ids.slice(24))f.db.prepare('DELETE FROM tx_retention WHERE source_key=?').run(sourceKey(id));
 const p1=await f.read(25,c1),p2=await f.read(25,c2);a.deepEqual(p1.items,[]);a.deepEqual(p2.items,[]);a.notEqual(p1.after,p2.after);let old;
 a.ok(await f.prove(p1,25,c1,admitted,p=>{old=p;return p;}));a.ok(await f.prove(p2,25,c2,admitted));a.equal(await f.prove(p2,25,c2,admitted,()=>old),null);
});
