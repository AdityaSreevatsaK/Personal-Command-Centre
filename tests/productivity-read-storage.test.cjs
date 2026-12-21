const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createPersistentProductivityRead}=require('../.build/apps/api/src/modules/productivity/read-storage');
const owner='fixture-owner',recipient='fixture-recipient',scope={ownerScope:owner,kind:'task'};
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-real-auth-read-')),file=path.join(dir,'test.db');let db=new DatabaseSync(file);t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 for(const name of ['security-auth.sql','application-preferences.sql','productivity-storage.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../packages/testing/fixtures',name),'utf8'));
 const now=Date.now(),principal={kind:'owner',ownerId:owner,sessionId:'fixture-session',issuer:'fixture-issuer',subject:'fixture-subject',expiresAtMs:now+3600000,revoked:false};
 db.prepare('INSERT INTO auth_owner_authority VALUES(?,?,?,?,?,?)').run(owner,principal.issuer,principal.subject,7,1,1);
 db.prepare('INSERT INTO auth_session VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-token-hash',principal.sessionId,owner,principal.issuer,principal.subject,7,principal.expiresAtMs-28800000,principal.expiresAtMs,'fixture-sealed-csrf',0);
 db.prepare('INSERT INTO app_owner_scope VALUES(?,?,?,?,?,?,?)').run(owner,recipient,7,3,2,1,1);
 const binding={principal,recipientScope:recipient,authorityEpoch:7,recoveryEpoch:3,configRevision:2,requestNowMs:now,scopeExpiresAtMs:now+60000};
 const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);let calls=0;
 let before=()=>{},after=()=>{};
 const port={prepare(sql){return {bind(...args){return {sql,args}}}},async batch(stmts){calls++;a.ok(stmts.length>=1&&stmts.length<=2);before();db.exec('BEGIN');let result;try{result=stmts.map(({sql,args})=>{a.match(sql,/^SELECT/);a.doesNotMatch(sql,/\b(?:tx_authority|sealed_csrf|token_hash|csrf)\b/);const rows=db.prepare(sql).all(...args);for(const r of rows){a.equal('sealed_csrf' in r,false);a.equal('token_hash' in r,false);a.equal('session' in r,false);}return {success:true,results:rows};});db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}after();return result;}};
 const read=(b=binding,clock=Date.now)=>createPersistentProductivityRead(port,b,key,clock);
 function insert(id,{kind='task',deleted=false,allowed=1,recovery=3}={}){
  const source=JSON.stringify([owner,kind,id]),stamp=new Date(now-100).toISOString(),record={ownerScope:owner,id,kind,title:'Synthetic '+id,due:null,priority:'normal',category:null,status:'open',deleted,revision:1,createdAt:stamp,updatedAt:stamp,generation:null,milestones:[]};
  db.prepare('INSERT INTO tx_source VALUES(?,?,?,?,?,?,?)').run(source,owner,kind,id,1,null,JSON.stringify(record));
  db.prepare('INSERT INTO tx_retention VALUES(?,?,?,?,?)').run(source,owner,recipient,recovery,allowed);
 }
 return {now,binding,read,insert,db:()=>db,calls:()=>calls,setBefore:fn=>{before=fn},setAfter:fn=>{after=fn},reopen(){db.close();db=new DatabaseSync(file);}};
}
const unavailable={ok:false,code:'UNAVAILABLE'};
test('canonical auth tables alone authorise retained reads without credential projection; empty is distinct',async t=>{
 const f=await fixture(t);a.deepEqual(await f.read().list(scope,25,null),{ok:true,data:{items:[],nextCursor:null}});
 f.insert('a');f.insert('b');f.insert('hidden',{allowed:0});f.insert('stale',{recovery:2});f.insert('deleted',{deleted:true});f.insert('goal',{kind:'goal'});
 // There is deliberately no old synthetic session mirror, even after DB reopen.
 a.equal(f.db().prepare('SELECT count(*) n FROM tx_authority').get().n,0);const first=await f.read().list(scope,1,null);a.ok(first.ok);a.equal(first.data.items[0].id,'a');a.match(first.data.nextCursor,/^a\.[a-f0-9]{64}$/);
 f.reopen();const second=await f.read().list(scope,1,first.data.nextCursor);a.ok(second.ok);a.deepEqual(second.data.items.map(i=>i.id),['b']);a.equal(second.data.nextCursor,null);
 a.equal((await f.read().read({...scope,kind:'goal'},'goal')).data.id,'goal');for(const id of ['deleted','hidden','stale'])a.deepEqual(await f.read().read(scope,id),{ok:true,data:null});
});
test('actual same-statement authority rejects every stale canonical session and scope gate',async t=>{
 const f=await fixture(t);f.insert('a');const db=f.db();
 for(const [change,undo] of [
  ["UPDATE auth_session SET revoked=1","UPDATE auth_session SET revoked=0"],
  ["UPDATE auth_session SET session_id='other-session'","UPDATE auth_session SET session_id='fixture-session'"],
  ["UPDATE auth_session SET issuer='other-issuer'","UPDATE auth_session SET issuer='fixture-issuer'"],
  ["UPDATE auth_session SET subject='other-subject'","UPDATE auth_session SET subject='fixture-subject'"],
  ["UPDATE auth_session SET expires_at=expires_at+1,issued_at=issued_at+1","UPDATE auth_session SET expires_at=expires_at-1,issued_at=issued_at-1"],
  ["UPDATE auth_owner_authority SET active=0","UPDATE auth_owner_authority SET active=1"],
  ["UPDATE auth_owner_authority SET reconciled=0","UPDATE auth_owner_authority SET reconciled=1"],
  ["UPDATE auth_owner_authority SET epoch=8","UPDATE auth_owner_authority SET epoch=7"],
  ["UPDATE app_owner_scope SET enabled=0","UPDATE app_owner_scope SET enabled=1"],
  ["UPDATE app_owner_scope SET reconciled=0","UPDATE app_owner_scope SET reconciled=1"],
  ["UPDATE app_owner_scope SET recipient='other'","UPDATE app_owner_scope SET recipient='fixture-recipient'"],
  ["UPDATE app_owner_scope SET authority_epoch=8","UPDATE app_owner_scope SET authority_epoch=7"],
  ["UPDATE app_owner_scope SET recovery_epoch=4","UPDATE app_owner_scope SET recovery_epoch=3"],
  ["UPDATE app_owner_scope SET config_revision=3","UPDATE app_owner_scope SET config_revision=2"]]){
   db.exec(change);a.deepEqual(await f.read().read(scope,'a'),unavailable,change);db.exec(undo);
 }
 a.equal((await f.read().read(scope,'a')).ok,true);
 f.setBefore(()=>db.exec('UPDATE auth_session SET revoked=1'));a.deepEqual(await f.read().read(scope,'a'),unavailable);
});
test('independent scope expiry rejects before read, in DB clock, after read and after signing cursor',async t=>{
 const f=await fixture(t);f.insert('a');f.insert('b');const b=f.binding,expiry=b.scopeExpiresAtMs;
 const n=f.calls();for(const grant of [expiry, b.principal.expiresAtMs+1])a.deepEqual(await f.read({...b,scopeExpiresAtMs:grant},()=>expiry).list(scope,1,null),unavailable);a.equal(f.calls(),n);
 // The app clock is still inside the grant, but the SQL clock is already beyond it.
 const past=Date.now()-10;a.deepEqual(await f.read({...b,requestNowMs:past-100,scopeExpiresAtMs:past},()=>past-1).read(scope,'a'),unavailable);a.equal(f.calls(),n+1);
 let clock=()=>Date.now();const now=()=>clock();f.setAfter(()=>{clock=()=>expiry;});a.deepEqual(await f.read(b,now).list(scope,1,null),unavailable);
 f.setAfter(()=>{});let times=0;const ticks=()=>++times<3?Date.now():expiry;a.deepEqual(await f.read(b,ticks).list(scope,1,null),unavailable);a.equal(times,3);
});
test('canonical cursor rejects cross-kind, session and config tampering before SQL',async t=>{
 const f=await fixture(t);f.insert('a');f.insert('b');const p=await f.read().list(scope,1,null);a.ok(p.ok);const c=p.data.nextCursor,n=f.calls();
 for(const [reader,s,value] of [[f.read(),scope,'b'+c.slice(1)],[f.read(),{...scope,kind:'goal'},c],[f.read({...f.binding,configRevision:3}),scope,c],[f.read({...f.binding,principal:{...f.binding.principal,sessionId:'other-session'}}),scope,c]])a.deepEqual(await reader.list(s,1,value),{ok:false,code:'INVALID_INPUT'});
 a.deepEqual(await f.read().list({ownerScope:'other',kind:'task'},1,null),{ok:false,code:'FORBIDDEN'});a.deepEqual(await f.read().list(scope,26,null),{ok:false,code:'INVALID_INPUT'});a.equal(f.calls(),n);
});
test('malformed canonical payload denies whole page; missing, foreign and other-recipient retention remain hidden',async t=>{
 const f=await fixture(t);f.insert('a');f.insert('bad');f.insert('missing');f.insert('other-recipient');f.insert('foreign');const db=f.db();
 db.prepare('DELETE FROM tx_retention WHERE source_key=?').run(JSON.stringify([owner,'task','missing']));
 db.prepare('UPDATE tx_retention SET recipient=? WHERE source_key=?').run('other',JSON.stringify([owner,'task','other-recipient']));
 db.prepare('UPDATE tx_source SET owner=?,source_key=?,payload=json_set(payload,\'$.ownerScope\',?) WHERE id=?').run('other',JSON.stringify(['other','task','foreign']),'other','foreign');
 for(const id of ['missing','other-recipient','foreign'])a.deepEqual(await f.read().read(scope,id),{ok:true,data:null});
 db.prepare("UPDATE tx_source SET payload=json_set(payload,'$.revision',2) WHERE id='bad'").run();a.deepEqual(await f.read().list(scope,25,null),unavailable);a.deepEqual(await f.read().read(scope,'bad'),unavailable);a.equal((await f.read().read(scope,'a')).ok,true);
});

// S07: Internal bounded 75-row reminder window, public cap unchanged.
test('derived reminder scan keeps canonical cursor, public page cap and exact 200-record projection',async t=>{
 const f=await fixture(t);for(let i=0;i<200;i++)f.insert('fixture-'+String(i).padStart(3,'0'));
 const read=f.read(),ids=[],oldIds=[];let cursor=null,n=f.calls();
 do{const x=await read.reminderWindow(scope,cursor);a.ok(x.ok);a.ok(x.data.items.length<=75);ids.push(...x.data.items.map(y=>y.id));cursor=x.data.nextCursor;}while(cursor!==null);
 a.equal(f.calls()-n,3);a.equal(ids.length,200);
 cursor=null;n=f.calls();do{const x=await read.list(scope,25,cursor);a.ok(x.ok);oldIds.push(...x.data.items.map(y=>y.id));cursor=x.data.nextCursor;}while(cursor!==null);
 a.equal(f.calls()-n,8);a.deepEqual(ids,oldIds);n=f.calls();a.deepEqual(await read.list(scope,75,null),{ok:false,code:'INVALID_INPUT'});a.equal(f.calls(),n);
 const first=await read.reminderWindow(scope,null);a.ok(first.ok);a.deepEqual(await read.reminderWindow({...scope,kind:'goal'},first.data.nextCursor),{ok:false,code:'INVALID_INPUT'});
 f.db().exec('UPDATE auth_session SET revoked=1');a.deepEqual(await read.reminderWindow(scope,null),unavailable);
});

test('paired reminder scan uses one guarded batch per round, preserves exact pages and rejects malformed second kind',async t=>{
 const f=await fixture(t),goalScope={...scope,kind:'goal'};for(let i=0;i<200;i++){const suffix=String(i).padStart(3,'0');f.insert('t'+suffix);f.insert('g'+suffix,{kind:'goal'});}
 const read=f.read(),byKind={task:[],goal:[]};let taskNext=null,goalNext=null,n=f.calls();
 for(let i=0;i<3;i++){const result=await read.reminderRound([{scope,next:taskNext},{scope:goalScope,next:goalNext}]);a.ok(result.ok);a.deepEqual(result.data.map(x=>x.kind),['task','goal']);for(const {kind,page} of result.data){a.ok(page.items.length<=75);byKind[kind].push(...page.items.map(x=>x.id));if(kind==='task')taskNext=page.nextCursor;else goalNext=page.nextCursor;}}
 a.equal(f.calls()-n,3);a.equal(taskNext,null);a.equal(goalNext,null);a.equal(byKind.task.length,200);a.equal(byKind.goal.length,200);
 n=f.calls();for(const selected of [scope,goalScope]){const ids=[];let next=null;do{const q=await read.reminderWindow(selected,next);a.ok(q.ok);ids.push(...q.data.items.map(x=>x.id));next=q.data.nextCursor;}while(next!==null);a.deepEqual(ids,byKind[selected.kind]);}a.equal(f.calls()-n,6);
 const first=await read.reminderWindow(scope,null);a.ok(first.ok&&first.data.nextCursor);n=f.calls();a.deepEqual(await read.reminderRound([{scope:goalScope,next:first.data.nextCursor}]),{ok:false,code:'INVALID_INPUT'});a.equal(f.calls(),n);
 a.deepEqual(await read.reminderRound([{scope,next:null},{scope,next:null}]),{ok:false,code:'FORBIDDEN'});
 f.db().prepare("UPDATE tx_source SET payload=json_set(payload,'$.title','') WHERE kind='goal' AND id='g000'").run();a.deepEqual(await read.reminderRound([{scope,next:null},{scope:goalScope,next:null}]),unavailable);
});
